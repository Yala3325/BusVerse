"""GTFS-backed stop search, town/Telugu alias matching, nearby stops, and 0/1-transfer journey planning."""

import math
import re
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import alias, and_, or_, select

from app.database.gtfs_db import (
    create_gtfs_engine,
    gtfs_routes,
    gtfs_stop_times,
    gtfs_stops,
    gtfs_trips,
)
from app.models.journey import (
    JourneyLeg,
    JourneyOption,
    NearbyStopDetail,
    StopArrivalItem,
    StopSummary,
)
from app.models.live import VehicleObservation
from app.services.gtfs_queries import is_gtfs_ready

EARTH_RADIUS_KM = 6371.0

# Canonical bilingual (Telugu / alternate English spellings) -> GTFS stop search tokens
_TOWN_ALIAS_GROUPS: list[tuple[str, ...]] = [
    ("kadapa", "cuddapah", "కడప"),
    ("kalyandurg", "kalyandurgam", "kalyanadurgam", "kalyanadurg", "కళ్యాణదుర్గం", "కల్యాణదుర్గం"),
    ("vijayawada", "bezwada", "pnbs", "autonagar", "విజయవాడ"),
    ("visakhapatnam", "vizag", "waltair", "విశాఖపట్నం", "వైజాగ్"),
    ("tirupati", "tirupathi", "తిరుపతి"),
    ("tirumala", "తిరుమల"),
    ("guntur", "గుంటూరు"),
    ("anantapur", "ananthapur", "ananthapuram", "anantapuramu", "అనంతపురం"),
    ("kurnool", "కర్నూలు"),
    ("nellore", "నెల్లూరు"),
    ("rajahmundry", "rajamahendravaram", "రాజమండ్రి", "రాజమహేంద్రవరం"),
    ("kakinada", "కాకినాడ"),
    ("ongole", "ఒంగోలు"),
    ("chittoor", "చిత్తూరు"),
    ("srikakulam", "శ్రీకాకుళం"),
    ("vizianagaram", "విజయనగరం"),
    ("eluru", "ఏలూరు"),
    ("machilipatnam", "bandar", "మచిలీపట్నం"),
    ("proddatur", "proddutur", "ప్రొద్దుటూరు"),
    ("nandyal", "nandyala", "నంద్యాల"),
    ("hindupur", "hindupuram", "హిందూపురం"),
    ("guntakal", "gunthakal", "గుంతకల్లు"),
    ("tadipatri", "tadpatri", "తాడిపత్రి"),
    ("adoni", "ఆదోని"),
    ("madanapalle", "madanapalli", "మదనపల్లె"),
    ("dharmavaram", "ధర్మవరం"),
    ("puttaparthi", "puttaparti", "పుట్టపర్తి"),
    ("rayadurg", "rayadurgam", "రాయదుర్గం"),
    ("uravakonda", "ఉరవకొండ"),
    ("kadiri", "కదిరి"),
    ("pulivendula", "pulivendla", "పులివెందుల"),
    ("rayachoti", "rayachoty", "రాయచోటి"),
    ("badvel", "బద్వేల్"),
    ("mydukur", "maidukur", "మైదుకూరు"),
    ("jammalamadugu", "జమ్మలమడుగు"),
    ("narasaraopet", "narasaraopeta", "నరసరావుపేట"),
    ("tenali", "తెనాలి"),
    ("chirala", "చీరాల"),
    ("bapatla", "బాపట్ల"),
    ("bhimavaram", "భీమవరం"),
    ("tadepalligudem", "తాడేపల్లిగూడెం"),
    ("tanuku", "తణుకు"),
    ("amalapuram", "అమలాపురం"),
    ("tuni", "తుని"),
    ("anakapalle", "anakapalli", "అనకాపల్లి"),
    ("srisailam", "శ్రీశైలం"),
    ("markapur", "markapuram", "మార్కాపురం"),
    ("kavali", "కావలి"),
    ("gudur", "గూడూరు"),
    ("atmakur", "ఆత్మకూరు"),
    ("amaravati", "amaravathi", "అమరావతి"),
    ("hyderabad", "mgbs", "jbs", "హైదరాబాద్"),
    ("bengaluru", "bangalore", "kempegowda", "బెంగళూరు"),
    ("chennai", "madras", "koyambedu", "చెన్నై"),
    ("bellary", "ballari", "బళ్ళారి"),
]

_ALIAS_MAP: dict[str, tuple[str, ...]] = {}
for _group in _TOWN_ALIAS_GROUPS:
    for _token in _group:
        _ALIAS_MAP[_token] = _group

_CATEGORY_KEYWORDS: list[tuple[str, str]] = [
    ("garuda plus", "garuda_plus"),
    ("garuda", "garuda"),
    ("amaravathi", "amaravathi"),
    ("amaravati", "amaravathi"),
    ("vennela", "vennela"),
    ("dolphin", "dolphin_cruise"),
    ("indra", "indra"),
    ("metro luxury", "metro_luxury"),
    ("green metro", "metro_luxury"),
    ("metro express", "metro_express"),
    ("city ordinary", "city_ordinary"),
    ("night rider", "night_rider"),
    ("super luxury", "super_luxury"),
    ("ultra deluxe", "ultra_deluxe"),
    ("palle velugu", "pallevelugu"),
    ("pallevelugu", "pallevelugu"),
    ("telugu velugu", "pallevelugu"),
    ("electric", "electric"),
    ("express", "express"),
]


def infer_gtfs_category(
    route_desc: str | None,
    route_long_name: str | None,
    live_match: VehicleObservation | None,
) -> str | None:
    """Return verified APSRTC category from live feed or explicit GTFS route description."""
    if live_match and live_match.busCategory != "unclassified":
        return live_match.busCategory
    combined = f"{route_desc or ''} {route_long_name or ''}".lower()
    for needle, canonical in _CATEGORY_KEYWORDS:
        if needle in combined:
            return canonical
    return None


def expand_town_search_terms(raw_query: str) -> list[str]:
    """Expand Telugu names and South-Indian spelling variations into verified GTFS search terms."""
    cleaned = raw_query.strip()
    if not cleaned:
        return []
    lowered = cleaned.lower()
    terms: list[str] = [cleaned]

    # Exact or prefix lookup in curated bilingual AP town alias table
    for alias_key, group in _ALIAS_MAP.items():
        if alias_key == lowered or (len(lowered) >= 3 and alias_key.startswith(lowered)):
            for candidate in group:
                if candidate.isascii() and candidate not in [t.lower() for t in terms]:
                    terms.append(candidate)

    # Generic phonetic/suffix normalization for untranslated Telugu town variants (e.g. Kalyandurgam -> Kalyandurg)
    if re.fullmatch(r"[a-zA-Z\s.\-]+", cleaned):
        stem = lowered
        if stem.endswith("am") and len(stem) > 5:
            terms.append(stem[:-2])
        if stem.endswith("mu") and len(stem) > 5:
            terms.append(stem[:-2])
        if stem.endswith("palli"):
            terms.append(stem[:-5] + "palle")
        elif stem.endswith("palle"):
            terms.append(stem[:-5] + "palli")
        if "th" in stem:
            terms.append(stem.replace("th", "t"))

    deduped: list[str] = []
    seen: set[str] = set()
    for item in terms:
        k = item.strip().lower()
        if k and k not in seen:
            seen.add(k)
            deduped.append(item.strip())
    return deduped[:8]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance in kilometers between two WGS84 coordinates."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2.0) ** 2
    return round(2.0 * EARTH_RADIUS_KM * math.atan2(math.sqrt(a), math.sqrt(1.0 - a)), 2)


def parse_gtfs_time_seconds(raw_time: str | None) -> int | None:
    """Parse GTFS HH:MM:SS (supporting >=24:00:00 post-midnight values) into seconds."""
    if not raw_time:
        return None
    parts = raw_time.strip().split(":")
    if len(parts) != 3:
        return None
    try:
        hours, minutes, seconds = int(parts[0]), int(parts[1]), int(parts[2])
        if hours < 0 or not (0 <= minutes < 60) or not (0 <= seconds < 60):
            return None
        return hours * 3600 + minutes * 60 + seconds
    except ValueError:
        return None


def _compute_duration_minutes(dep_time: str | None, arr_time: str | None) -> int | None:
    dep_s = parse_gtfs_time_seconds(dep_time)
    arr_s = parse_gtfs_time_seconds(arr_time)
    if dep_s is None or arr_s is None or arr_s < dep_s:
        return None
    return max(1, round((arr_s - dep_s) / 60))


def search_stops(query: str, limit: int = 20, db_path: Path | None = None) -> list[StopSummary]:
    """Search static GTFS bus stops with Telugu and alternate spelling support."""
    if not is_gtfs_ready(db_path):
        return []

    engine = create_gtfs_engine(db_path)
    cleaned = query.strip()
    stmt = select(gtfs_stops)
    terms = expand_town_search_terms(cleaned)
    if terms:
        clauses = []
        for term in terms:
            pattern = f"%{term}%"
            clauses.append(gtfs_stops.c.stop_name.ilike(pattern))
            clauses.append(gtfs_stops.c.stop_id.ilike(pattern))
        stmt = stmt.where(or_(*clauses))

    # Prefer shorter exact town hub names before long local sub-stops
    stmt = stmt.order_by(gtfs_stops.c.stop_name).limit(max(limit * 3, 60))

    with engine.connect() as conn:
        rows = conn.execute(stmt).all()

    primary_lower = terms[0].lower() if terms else ""
    ascii_lower = next((t.lower() for t in terms if t.isascii()), primary_lower)

    def _rank(row: object) -> tuple[int, int, str]:
        name_l = row.stop_name.lower()
        exact = 0 if (name_l == ascii_lower or any(name_l == t.lower() for t in terms)) else 1
        starts = 0 if any(name_l.startswith(t.lower()) for t in terms) else 1
        return (exact, starts, len(name_l), name_l)

    ranked_rows = sorted(rows, key=_rank)[:limit]
    return [
        StopSummary(
            stopId=r.stop_id,
            stopName=r.stop_name,
            latitude=float(r.stop_lat),
            longitude=float(r.stop_lon),
        )
        for r in ranked_rows
    ]


def _arrivals_for_stop(
    conn: object,
    stop_id: str,
    live_by_trip: dict[str, VehicleObservation],
    now_seconds: int,
    limit: int = 6,
) -> list[StopArrivalItem]:
    rows = conn.execute(
        select(
            gtfs_stop_times.c.trip_id,
            gtfs_stop_times.c.arrival_time,
            gtfs_stop_times.c.departure_time,
            gtfs_trips.c.route_id,
            gtfs_trips.c.trip_headsign,
            gtfs_routes.c.route_short_name,
            gtfs_routes.c.route_long_name,
        )
        .join(gtfs_trips, gtfs_stop_times.c.trip_id == gtfs_trips.c.trip_id)
        .join(gtfs_routes, gtfs_trips.c.route_id == gtfs_routes.c.route_id)
        .where(gtfs_stop_times.c.stop_id == stop_id)
        .order_by(gtfs_stop_times.c.departure_time)
        .limit(40)
    ).all()

    upcoming: list[tuple[int, StopArrivalItem]] = []
    fallback: list[StopArrivalItem] = []

    for r in rows:
        live_match = live_by_trip.get(r.trip_id)
        has_provider_eta = live_match is not None and (
            live_match.upcomingEtaAt is not None or live_match.upcomingStopDelaySec is not None
        )
        item = StopArrivalItem(
            tripId=r.trip_id,
            routeId=r.route_id,
            shortName=r.route_short_name or "",
            longName=r.route_long_name or (r.trip_headsign or ""),
            headsign=r.trip_headsign or None,
            scheduledArrival=r.arrival_time or None,
            scheduledDeparture=r.departure_time or None,
            source="provider_estimate" if has_provider_eta else "official_schedule",
            liveVehicleId=live_match.vehicleId if live_match else None,
            providerEtaAt=live_match.upcomingEtaAt if live_match else None,
            delaySeconds=live_match.upcomingStopDelaySec if live_match else None,
        )
        fallback.append(item)
        dep_sec = parse_gtfs_time_seconds(r.departure_time or r.arrival_time)
        if dep_sec is not None and dep_sec >= now_seconds:
            upcoming.append((dep_sec, item))

    if upcoming:
        upcoming.sort(key=lambda pair: pair[0])
        return [pair[1] for pair in upcoming[:limit]]
    return fallback[:limit]


def get_nearby_stops(
    latitude: float,
    longitude: float,
    radius_km: float = 5.0,
    limit: int = 10,
    live_vehicles: list[VehicleObservation] | None = None,
    reference_seconds: int | None = None,
    db_path: Path | None = None,
) -> list[NearbyStopDetail]:
    """Find nearest GTFS stops within radius_km and attach upcoming scheduled/RT arrivals."""
    if not is_gtfs_ready(db_path):
        return []

    lat_delta = radius_km / 111.0
    lon_delta = radius_km / max(20.0, 111.0 * math.cos(math.radians(latitude)))

    engine = create_gtfs_engine(db_path)
    with engine.connect() as conn:
        candidates = conn.execute(
            select(gtfs_stops).where(
                and_(
                    gtfs_stops.c.stop_lat.between(latitude - lat_delta, latitude + lat_delta),
                    gtfs_stops.c.stop_lon.between(longitude - lon_delta, longitude + lon_delta),
                )
            )
        ).all()

        ranked: list[tuple[float, object]] = []
        for stop_row in candidates:
            dist = haversine_km(latitude, longitude, float(stop_row.stop_lat), float(stop_row.stop_lon))
            if dist <= radius_km:
                ranked.append((dist, stop_row))

        ranked.sort(key=lambda pair: pair[0])
        selected = ranked[:limit]

        live_by_trip = {
            v.tripId: v for v in (live_vehicles or []) if v.tripId is not None
        }
        now_dt = datetime.now()
        now_sec = (
            reference_seconds
            if reference_seconds is not None
            else now_dt.hour * 3600 + now_dt.minute * 60 + now_dt.second
        )

        return [
            NearbyStopDetail(
                stop=StopSummary(
                    stopId=row.stop_id,
                    stopName=row.stop_name,
                    latitude=float(row.stop_lat),
                    longitude=float(row.stop_lon),
                    distanceKm=dist,
                ),
                arrivals=_arrivals_for_stop(conn, row.stop_id, live_by_trip, now_sec),
            )
            for dist, row in selected
        ]


def _resolve_candidate_stop_ids(
    conn: object,
    stop_id: str,
    stop_name: str | None,
    limit: int = 12,
) -> list[str]:
    """Expand a selected stop ID or town query into verified GTFS stop IDs for town-wide matching."""
    ids: list[str] = []
    exact_row = conn.execute(
        select(gtfs_stops.c.stop_id, gtfs_stops.c.stop_name).where(gtfs_stops.c.stop_id == stop_id)
    ).first()
    if exact_row:
        ids.append(exact_row.stop_id)
        base_query = stop_name or exact_row.stop_name
    else:
        base_query = stop_name or stop_id

    terms = expand_town_search_terms(base_query)
    if terms:
        clauses = [gtfs_stops.c.stop_name.ilike(f"%{term}%") for term in terms]
        rows = conn.execute(
            select(gtfs_stops.c.stop_id, gtfs_stops.c.stop_name).where(or_(*clauses)).limit(40)
        ).all()
        for r in rows:
            if r.stop_id not in ids:
                ids.append(r.stop_id)
            if len(ids) >= limit:
                break

    return ids or ([stop_id] if stop_id else [])


def _attach_live_leg_info(
    short_name: str,
    long_name: str,
    route_desc: str,
    trip_id: str,
    route_id: str,
    from_stop_id: str,
    from_name: str,
    to_stop_id: str,
    to_name: str,
    departure_time: str | None,
    arrival_time: str | None,
    duration_min: int | None,
    stop_count: int,
    live_by_trip: dict[str, VehicleObservation],
    allow_live_match: bool,
) -> JourneyLeg:
    live_match = live_by_trip.get(trip_id) if allow_live_match else None
    has_live_gps = (
        live_match is not None
        and live_match.latitude is not None
        and live_match.longitude is not None
    )
    service_num = (live_match.serviceNumber if live_match else None) or (short_name or None)
    category = infer_gtfs_category(route_desc, long_name, live_match)

    return JourneyLeg(
        routeId=route_id,
        shortName=short_name,
        longName=long_name or f"{from_name} – {to_name}",
        tripId=trip_id,
        fromStopId=from_stop_id,
        fromStopName=from_name,
        toStopId=to_stop_id,
        toStopName=to_name,
        departureTime=departure_time or None,
        arrivalTime=arrival_time or None,
        durationMinutes=duration_min,
        stopCount=stop_count,
        serviceNumber=service_num,
        busCategory=category,
        liveVehicleId=live_match.vehicleId if has_live_gps and live_match else None,
        liveRegistration=live_match.registrationNumber if has_live_gps and live_match else None,
        liveSpeedKmh=live_match.speedKmh if has_live_gps and live_match else None,
        liveFreshness=live_match.freshness if has_live_gps and live_match else None,
        liveObservedAt=live_match.observedAt if has_live_gps and live_match else None,
        delaySeconds=live_match.upcomingStopDelaySec if has_live_gps and live_match else None,
    )


def plan_journey(
    from_stop_id: str,
    to_stop_id: str,
    from_name: str | None = None,
    to_name: str | None = None,
    journey_date: str | None = None,
    live_vehicles: list[VehicleObservation] | None = None,
    limit: int = 12,
    db_path: Path | None = None,
) -> list[JourneyOption]:
    """
    Find direct and 1-transfer APSRTC services where source stop occurs before destination stop
    (including intermediate boarding/alighting stops), matching live GPS trips when date is today.
    """
    if not is_gtfs_ready(db_path):
        return []

    today_iso = date.today().isoformat()
    allow_live_match = (journey_date is None) or (journey_date == today_iso)
    live_by_trip = {
        v.tripId: v for v in (live_vehicles or []) if v.tripId is not None
    }

    engine = create_gtfs_engine(db_path)
    st_origin = alias(gtfs_stop_times, "st_origin")
    st_dest = alias(gtfs_stop_times, "st_dest")
    stop_origin = alias(gtfs_stops, "stop_origin")
    stop_dest = alias(gtfs_stops, "stop_dest")

    results: list[JourneyOption] = []
    seen_trip_ids: set[str] = set()

    with engine.connect() as conn:
        origin_ids = _resolve_candidate_stop_ids(conn, from_stop_id, from_name, limit=12)
        dest_ids = _resolve_candidate_stop_ids(conn, to_stop_id, to_name, limit=12)

        # Ensure origin & dest candidate pools don't trivially collide on the same stop ID
        origin_set = set(origin_ids)
        dest_filtered = [sid for sid in dest_ids if sid not in origin_set]
        if not origin_ids or not dest_filtered:
            return []

        direct_rows = conn.execute(
            select(
                gtfs_trips.c.trip_id,
                gtfs_trips.c.route_id,
                gtfs_routes.c.route_short_name,
                gtfs_routes.c.route_long_name,
                gtfs_routes.c.route_desc,
                st_origin.c.stop_id.label("from_stop_id"),
                st_dest.c.stop_id.label("to_stop_id"),
                stop_origin.c.stop_name.label("from_name"),
                stop_dest.c.stop_name.label("to_name"),
                st_origin.c.departure_time,
                st_dest.c.arrival_time,
                st_origin.c.stop_sequence.label("seq_a"),
                st_dest.c.stop_sequence.label("seq_b"),
            )
            .select_from(st_origin)
            .join(
                st_dest,
                and_(
                    st_origin.c.trip_id == st_dest.c.trip_id,
                    st_origin.c.stop_sequence < st_dest.c.stop_sequence,
                ),
            )
            .join(gtfs_trips, st_origin.c.trip_id == gtfs_trips.c.trip_id)
            .join(gtfs_routes, gtfs_trips.c.route_id == gtfs_routes.c.route_id)
            .join(stop_origin, st_origin.c.stop_id == stop_origin.c.stop_id)
            .join(stop_dest, st_dest.c.stop_id == stop_dest.c.stop_id)
            .where(
                and_(
                    st_origin.c.stop_id.in_(origin_ids),
                    st_dest.c.stop_id.in_(dest_filtered),
                )
            )
            .order_by(st_origin.c.departure_time)
            .limit(limit * 3)
        ).all()

        # Sort direct services chronologically by earliest departure, then shortest duration, then exact stop match
        def _direct_sort_key(row: object) -> tuple[int, int, int, str]:
            dep_sec = parse_gtfs_time_seconds(row.departure_time)
            dur = _compute_duration_minutes(row.departure_time, row.arrival_time)
            exact_pair = 0 if (row.from_stop_id == from_stop_id and row.to_stop_id == to_stop_id) else 1
            return (
                dep_sec if dep_sec is not None else 999_999,
                dur if dur is not None else 999_999,
                exact_pair,
                row.trip_id,
            )

        for row in sorted(direct_rows, key=_direct_sort_key):
            if row.trip_id in seen_trip_ids:
                continue
            seen_trip_ids.add(row.trip_id)
            dur = _compute_duration_minutes(row.departure_time, row.arrival_time)
            leg = _attach_live_leg_info(
                short_name=(row.route_short_name or "").strip(),
                long_name=(row.route_long_name or "").strip(),
                route_desc=(row.route_desc or "").strip(),
                trip_id=row.trip_id,
                route_id=row.route_id,
                from_stop_id=row.from_stop_id,
                from_name=row.from_name,
                to_stop_id=row.to_stop_id,
                to_name=row.to_name,
                departure_time=row.departure_time,
                arrival_time=row.arrival_time,
                duration_min=dur,
                stop_count=max(1, int(row.seq_b) - int(row.seq_a)),
                live_by_trip=live_by_trip,
                allow_live_match=allow_live_match,
            )
            results.append(
                JourneyOption(
                    kind="direct",
                    totalDurationMinutes=dur,
                    legs=[leg],
                )
            )
            if len(results) >= limit:
                break

        if len(results) < limit:
            # Connecting (1-transfer) options at intermediate hubs with 5-240 min transfer wait
            st_hub_arr = alias(gtfs_stop_times, "st_hub_arr")
            st_hub_dep = alias(gtfs_stop_times, "st_hub_dep")
            stop_hub = alias(gtfs_stops, "stop_hub")
            trip1 = alias(gtfs_trips, "trip1")
            trip2 = alias(gtfs_trips, "trip2")
            route1 = alias(gtfs_routes, "route1")
            route2 = alias(gtfs_routes, "route2")

            transfer_rows = conn.execute(
                select(
                    trip1.c.trip_id.label("t1_id"),
                    trip1.c.route_id.label("r1_id"),
                    route1.c.route_short_name.label("r1_short"),
                    route1.c.route_long_name.label("r1_long"),
                    route1.c.route_desc.label("r1_desc"),
                    trip2.c.trip_id.label("t2_id"),
                    trip2.c.route_id.label("r2_id"),
                    route2.c.route_short_name.label("r2_short"),
                    route2.c.route_long_name.label("r2_long"),
                    route2.c.route_desc.label("r2_desc"),
                    st_origin.c.stop_id.label("from_stop_id"),
                    st_dest.c.stop_id.label("to_stop_id"),
                    stop_origin.c.stop_name.label("from_name"),
                    stop_hub.c.stop_id.label("hub_id"),
                    stop_hub.c.stop_name.label("hub_name"),
                    stop_dest.c.stop_name.label("to_name"),
                    st_origin.c.departure_time.label("l1_dep"),
                    st_hub_arr.c.arrival_time.label("l1_arr"),
                    st_hub_dep.c.departure_time.label("l2_dep"),
                    st_dest.c.arrival_time.label("l2_arr"),
                    st_origin.c.stop_sequence.label("s1_a"),
                    st_hub_arr.c.stop_sequence.label("s1_b"),
                    st_hub_dep.c.stop_sequence.label("s2_a"),
                    st_dest.c.stop_sequence.label("s2_b"),
                )
                .select_from(st_origin)
                .join(
                    st_hub_arr,
                    and_(
                        st_origin.c.trip_id == st_hub_arr.c.trip_id,
                        st_origin.c.stop_sequence < st_hub_arr.c.stop_sequence,
                    ),
                )
                .join(st_hub_dep, st_hub_arr.c.stop_id == st_hub_dep.c.stop_id)
                .join(
                    st_dest,
                    and_(
                        st_hub_dep.c.trip_id == st_dest.c.trip_id,
                        st_hub_dep.c.stop_sequence < st_dest.c.stop_sequence,
                    ),
                )
                .join(trip1, st_origin.c.trip_id == trip1.c.trip_id)
                .join(trip2, st_hub_dep.c.trip_id == trip2.c.trip_id)
                .join(route1, trip1.c.route_id == route1.c.route_id)
                .join(route2, trip2.c.route_id == route2.c.route_id)
                .join(stop_origin, st_origin.c.stop_id == stop_origin.c.stop_id)
                .join(stop_hub, st_hub_arr.c.stop_id == stop_hub.c.stop_id)
                .join(stop_dest, st_dest.c.stop_id == stop_dest.c.stop_id)
                .where(
                    and_(
                        st_origin.c.stop_id.in_(origin_ids),
                        st_dest.c.stop_id.in_(dest_filtered),
                        trip1.c.route_id != trip2.c.route_id,
                        st_hub_arr.c.arrival_time <= st_hub_dep.c.departure_time,
                    )
                )
                .limit(600)
            ).all()

            seen_pairs: set[tuple[str, str, str]] = set()
            for tr in transfer_rows:
                wait_min = _compute_duration_minutes(tr.l1_arr, tr.l2_dep)
                if wait_min is None or wait_min < 5 or wait_min > 240:
                    continue
                pair_key = (tr.r1_id, tr.hub_id, tr.r2_id)
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)

                leg1_dur = _compute_duration_minutes(tr.l1_dep, tr.l1_arr)
                leg2_dur = _compute_duration_minutes(tr.l2_dep, tr.l2_arr)
                total_dur = _compute_duration_minutes(tr.l1_dep, tr.l2_arr)

                leg1 = _attach_live_leg_info(
                    short_name=(tr.r1_short or "").strip(),
                    long_name=(tr.r1_long or "").strip(),
                    route_desc=(tr.r1_desc or "").strip(),
                    trip_id=tr.t1_id,
                    route_id=tr.r1_id,
                    from_stop_id=tr.from_stop_id,
                    from_name=tr.from_name,
                    to_stop_id=tr.hub_id,
                    to_name=tr.hub_name,
                    departure_time=tr.l1_dep,
                    arrival_time=tr.l1_arr,
                    duration_min=leg1_dur,
                    stop_count=max(1, int(tr.s1_b) - int(tr.s1_a)),
                    live_by_trip=live_by_trip,
                    allow_live_match=allow_live_match,
                )
                leg2 = _attach_live_leg_info(
                    short_name=(tr.r2_short or "").strip(),
                    long_name=(tr.r2_long or "").strip(),
                    route_desc=(tr.r2_desc or "").strip(),
                    trip_id=tr.t2_id,
                    route_id=tr.r2_id,
                    from_stop_id=tr.hub_id,
                    from_name=tr.hub_name,
                    to_stop_id=tr.to_stop_id,
                    to_name=tr.to_name,
                    departure_time=tr.l2_dep,
                    arrival_time=tr.l2_arr,
                    duration_min=leg2_dur,
                    stop_count=max(1, int(tr.s2_b) - int(tr.s2_a)),
                    live_by_trip=live_by_trip,
                    allow_live_match=allow_live_match,
                )
                results.append(
                    JourneyOption(
                        kind="transfer",
                        totalDurationMinutes=total_dur,
                        transferWaitMinutes=wait_min,
                        legs=[leg1, leg2],
                    )
                )
                if len(results) >= limit:
                    break

    return results
