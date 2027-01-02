"""GTFS-backed stop search, Asia/Kolkata calendar validation, RT fusion, and honest journey planning."""

import math
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import alias, and_, literal, or_, select, text

from app.database.gtfs_db import (
    create_gtfs_engine,
    gtfs_calendar,
    gtfs_calendar_dates,
    gtfs_meta,
    gtfs_routes,
    gtfs_stop_times,
    gtfs_stops,
    gtfs_trips,
)
from app.models.journey import (
    AvailabilityStatus,
    JourneyDiagnostics,
    JourneyLeg,
    JourneyOption,
    JourneySearchCounts,
    JourneySearchResponse,
    NearbyStopDetail,
    RejectedTripDiagnostic,
    RejectionReasonCode,
    StopArrivalItem,
    StopSummary,
)
from app.models.live import VehicleObservation
from app.services.gtfs_queries import is_gtfs_ready

EARTH_RADIUS_KM = 6371.0
IST_ZONE = ZoneInfo("Asia/Kolkata")
BOARDING_GRACE_SECONDS = 180
MAX_TRANSFER_WAIT_MIN = 180
MIN_TRANSFER_WAIT_MIN = 10

# Canonical bilingual (Telugu / alternate English spellings) -> GTFS stop search tokens
_TOWN_ALIAS_GROUPS: list[tuple[str, ...]] = [
    ("kadapa", "cuddapah", "కడప"),
    ("kalyandurg", "kalyandurgam", "kalyanadurgam", "kalyanadurg", "కళ్యాణదుర్గం", "కల్యాణదుర్గం"),
    ("kambadur", "kamabadur", "కంబదూరు"),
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
    ("rajampet", "rajampeta", "రాజంపేట"),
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

_WEEKDAY_FIELDS = (
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
)


def now_ist(reference_now_ist: datetime | None = None) -> datetime:
    """Return timezone-aware current Asia/Kolkata datetime."""
    if reference_now_ist is not None:
        if reference_now_ist.tzinfo is None:
            return reference_now_ist.replace(tzinfo=IST_ZONE)
        return reference_now_ist.astimezone(IST_ZONE)
    return datetime.now(IST_ZONE)


def infer_gtfs_category(
    route_desc: str | None,
    route_long_name: str | None,
    live_match: VehicleObservation | None,
    trip_type: str | None = None,
) -> str | None:
    """Return verified APSRTC category from live feed, trip_type, or GTFS route description."""
    if live_match and live_match.busCategory != "unclassified":
        return live_match.busCategory
    combined = f"{trip_type or ''} {route_desc or ''} {route_long_name or ''}".lower()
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

    for alias_key, group in _ALIAS_MAP.items():
        if alias_key == lowered or (len(lowered) >= 4 and alias_key.startswith(lowered)):
            for candidate in group:
                if candidate.isascii() and candidate not in [t.lower() for t in terms]:
                    terms.append(candidate)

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


def format_seconds_as_hhmmss(total_seconds: int) -> str:
    """Format seconds since service-day midnight as HH:MM:SS."""
    clamped = max(0, int(total_seconds))
    hrs = clamped // 3600
    mins = (clamped % 3600) // 60
    secs = clamped % 60
    return f"{hrs:02d}:{mins:02d}:{secs:02d}"


def _compute_duration_minutes(dep_time: str | None, arr_time: str | None) -> int | None:
    dep_s = parse_gtfs_time_seconds(dep_time)
    arr_s = parse_gtfs_time_seconds(arr_time)
    if dep_s is None or arr_s is None or arr_s < dep_s:
        return None
    return max(1, round((arr_s - dep_s) / 60))


def _table_columns(conn: object, table_name: str) -> set[str]:
    try:
        rows = conn.execute(text(f"PRAGMA table_info({table_name})")).all()
        return {str(r[1]) for r in rows if len(r) > 1}
    except Exception:
        return set()


def search_stops(query: str, limit: int = 20, db_path: Path | None = None) -> list[StopSummary]:
    """Search static GTFS bus stops prioritizing prefix & major town matches with Telugu/alias support."""
    if not is_gtfs_ready(db_path):
        return []

    engine = create_gtfs_engine(db_path)
    cleaned = query.strip()
    terms = expand_town_search_terms(cleaned)
    major_hubs = {
        "kadapa",
        "kalyandurgam",
        "kambadur",
        "kadiri",
        "kakinada",
        "kanigiri",
        "tirupati",
        "tirupathi",
        "vijayawada",
        "visakhapatnam",
        "anantapur",
        "guntur",
        "kurnool",
        "nellore",
        "rajahmundry",
        "rajampet",
    }

    rows: list[Any] = []
    with engine.connect() as conn:
        if terms:
            prefix_clauses = [gtfs_stops.c.stop_name.ilike(f"{t}%") for t in terms]
            prefix_rows = conn.execute(
                select(gtfs_stops)
                .where(or_(*prefix_clauses))
                .order_by(gtfs_stops.c.stop_name)
                .limit(max(limit * 4, 80))
            ).all()
            seen_ids = {r.stop_id for r in prefix_rows}
            rows.extend(prefix_rows)

            if len(rows) < limit:
                sub_clauses = []
                for t in terms:
                    sub_clauses.append(gtfs_stops.c.stop_name.ilike(f"%{t}%"))
                    sub_clauses.append(gtfs_stops.c.stop_id.ilike(f"%{t}%"))
                sub_rows = conn.execute(
                    select(gtfs_stops)
                    .where(or_(*sub_clauses))
                    .order_by(gtfs_stops.c.stop_name)
                    .limit(max(limit * 4, 80))
                ).all()
                for r in sub_rows:
                    if r.stop_id not in seen_ids:
                        rows.append(r)
                        seen_ids.add(r.stop_id)
        else:
            rows = conn.execute(
                select(gtfs_stops).order_by(gtfs_stops.c.stop_name).limit(limit)
            ).all()

    primary_lower = terms[0].lower() if terms else ""
    ascii_lower = next((t.lower() for t in terms if t.isascii()), primary_lower)

    def _rank(row: object) -> tuple[int, int, int, int, str]:
        name_l = row.stop_name.lower()
        exact = 0 if (name_l == ascii_lower or any(name_l == t.lower() for t in terms)) else 1
        starts = 0 if any(name_l.startswith(t.lower()) for t in terms) else 1
        hub = 0 if name_l in major_hubs else 1
        return (exact, starts, hub, len(name_l), name_l)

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


def _extract_vehicle_service_date(v: VehicleObservation) -> str | None:
    """Resolve YYYYMMDD service date from GTFS-RT trip.startDate or <ddmmyyyy>_<tripId>."""
    if v.startDate and len(v.startDate) == 8 and v.startDate.isdigit():
        return v.startDate
    m = re.match(r"^(\d{2})(\d{2})(\d{4})_", v.vehicleId or "")
    if m:
        dd, mm, yyyy = m.groups()
        return f"{yyyy}{mm}{dd}"
    return None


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
        if live_match and not live_match.isPassengerService:
            live_match = None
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
            v.tripId: v
            for v in (live_vehicles or [])
            if v.tripId is not None and v.isPassengerService
        }
        now_dt = now_ist()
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


def _stop_matches_station_group(stop_name: str, terms_lower: list[str]) -> bool:
    """
    Match a stop belonging to a selected town hub ONLY via whole-token / station naming boundaries
    (never arbitrary mid-word substring collisions across unrelated villages).
    """
    norm = re.sub(r"\s+", " ", stop_name.strip().lower())
    for term in terms_lower:
        if not term:
            continue
        if norm == term:
            return True
        if (
            norm.startswith(f"{term} ")
            or norm.startswith(f"{term}(")
            or norm.startswith(f"{term}-")
            or norm.startswith(f"{term},")
            or norm.startswith(f"{term}/")
        ):
            # Exclude distant suburbs/colleges unless main bus station / stand / bypass / circle / junction
            suffix = norm[len(term) :].strip(" -/,()")
            if any(
                hub in suffix
                for hub in (
                    "bus station",
                    "bus stand",
                    "old bus stand",
                    "new bus stand",
                    "bs",
                    "pnbs",
                    "apsrtc",
                    "stand",
                    "depot",
                    "junction",
                    "jn",
                    "circle",
                    "bypass",
                )
            ):
                return True
        if f", {term}" in norm or f",{term}" in norm:
            if "apsrtc" in norm or "bus station" in norm or "bus stand" in norm:
                return True
    return False


def _resolve_candidate_stop_ids(
    conn: object,
    stop_id: str,
    stop_name: str | None,
    limit: int = 8,
) -> tuple[list[str], StopSummary | None]:
    """
    Resolve canonical GTFS stop IDs strictly:
    - Exact selected stop_id is always primary.
    - Expands only to verified station-group matches (never unrelated substring stops).
    """
    ids: list[str] = []
    primary_summary: StopSummary | None = None

    exact_row = conn.execute(
        select(gtfs_stops).where(gtfs_stops.c.stop_id == stop_id)
    ).first()
    if exact_row:
        ids.append(exact_row.stop_id)
        primary_summary = StopSummary(
            stopId=exact_row.stop_id,
            stopName=exact_row.stop_name,
            latitude=float(exact_row.stop_lat),
            longitude=float(exact_row.stop_lon),
        )
        base_query = stop_name or exact_row.stop_name
    else:
        base_query = stop_name or stop_id

    terms = [t.lower() for t in expand_town_search_terms(base_query) if t.isascii()]
    if terms:
        clauses = [gtfs_stops.c.stop_name.ilike(f"%{term}%") for term in terms]
        rows = conn.execute(select(gtfs_stops).where(or_(*clauses)).limit(60)).all()
        for r in rows:
            if r.stop_id in ids:
                continue
            if _stop_matches_station_group(r.stop_name, terms):
                ids.append(r.stop_id)
                if primary_summary is None:
                    primary_summary = StopSummary(
                        stopId=r.stop_id,
                        stopName=r.stop_name,
                        latitude=float(r.stop_lat),
                        longitude=float(r.stop_lon),
                    )
            if len(ids) >= limit:
                break

        # Fallback if exact stop_id wasn't in DB and strict hub match found none: take best exact-ranked hit
        if not ids and rows:
            ranked = sorted(
                rows,
                key=lambda row: (
                    0 if row.stop_name.lower() in terms else 1,
                    len(row.stop_name),
                    row.stop_name.lower(),
                ),
            )
            best = ranked[0]
            ids.append(best.stop_id)
            primary_summary = StopSummary(
                stopId=best.stop_id,
                stopName=best.stop_name,
                latitude=float(best.stop_lat),
                longitude=float(best.stop_lon),
            )

    if not ids and stop_id and primary_summary is not None:
        ids.append(stop_id)
    return ids, primary_summary


def _load_calendar_context(conn: object) -> tuple[
    str,
    dict[str, dict[str, Any]],
    dict[tuple[str, str], int],
]:
    cal_rel = (
        conn.execute(
            select(gtfs_meta.c.value).where(gtfs_meta.c.key == "calendar_reliability")
        ).scalar_one_or_none()
        or "single_daily_unconfirmed"
    )
    cal_map: dict[str, dict[str, Any]] = {}
    try:
        for row in conn.execute(select(gtfs_calendar)).all():
            cal_map[row.service_id] = {
                "monday": row.monday,
                "tuesday": row.tuesday,
                "wednesday": row.wednesday,
                "thursday": row.thursday,
                "friday": row.friday,
                "saturday": row.saturday,
                "sunday": row.sunday,
                "start_date": row.start_date,
                "end_date": row.end_date,
            }
    except Exception:
        cal_map = {}

    exc_map: dict[tuple[str, str], int] = {}
    try:
        for row in conn.execute(select(gtfs_calendar_dates)).all():
            exc_map[(row.service_id, row.date)] = int(row.exception_type)
    except Exception:
        exc_map = {}

    return cal_rel, cal_map, exc_map


def _is_service_running_on_date(
    service_id: str,
    service_date: date,
    calendar_reliability: str,
    cal_map: dict[str, dict[str, Any]],
    exc_map: dict[tuple[str, str], int],
) -> tuple[bool, bool]:
    """
    Evaluate `(runs_on_date, calendar_confirmed)` for `(service_id, service_date)`:
    - Checks explicit GTFS `calendar_dates` exceptions (1=added, 2=removed) first.
    - Checks `calendar.txt` start_date/end_date bounds and day-of-week flag.
    - When GTFS feed has only a uniform daily catch-all calendar, returns `(True, False)`
      so the service is marked as unconfirmed operation unless live GPS confirms it.
    """
    yyyymmdd = service_date.strftime("%Y%m%d")
    exc = exc_map.get((service_id, yyyymmdd))
    if exc == 2:
        return False, True
    if exc == 1:
        return True, True

    cal = cal_map.get(service_id) if service_id else None
    if cal is None:
        if not cal_map:
            return True, False
        # If other service calendars exist, an unknown service_id without exception=1 is not active unless missing service_id
        if not service_id:
            return True, False
        return False, True

    start_d = cal.get("start_date") or ""
    end_d = cal.get("end_date") or ""
    if start_d and yyyymmdd < start_d:
        return False, True
    if end_d and yyyymmdd > end_d:
        return False, True

    weekday_col = _WEEKDAY_FIELDS[service_date.weekday()]
    if int(cal.get(weekday_col, 0)) != 1:
        return False, True

    return True, calendar_reliability == "verified_calendar"


def _attach_live_leg_info(
    *,
    short_name: str,
    long_name: str,
    route_desc: str,
    trip_type: str,
    trip_id: str,
    route_id: str,
    from_stop_id: str,
    from_name: str,
    to_stop_id: str,
    to_name: str,
    from_seq: int,
    to_seq: int,
    departure_time: str | None,
    arrival_time: str | None,
    delayed_departure_time: str | None,
    duration_min: int | None,
    stop_count: int,
    service_date_iso: str,
    boarding_date_iso: str,
    availability_status: AvailabilityStatus,
    schedule_confirmed: bool,
    live_match: VehicleObservation | None,
    delay_seconds: int | None,
) -> JourneyLeg:
    has_live_gps = (
        live_match is not None
        and live_match.isPassengerService
        and live_match.latitude is not None
        and live_match.longitude is not None
    )
    service_num = (live_match.serviceNumber if live_match else None) or (short_name or None)
    category = infer_gtfs_category(route_desc, long_name, live_match, trip_type=trip_type)

    return JourneyLeg(
        routeId=route_id,
        shortName=short_name,
        longName=long_name or f"{from_name} – {to_name}",
        tripId=trip_id,
        fromStopId=from_stop_id,
        fromStopName=from_name,
        toStopId=to_stop_id,
        toStopName=to_name,
        fromStopSequence=from_seq,
        toStopSequence=to_seq,
        departureTime=departure_time or None,
        arrivalTime=arrival_time or None,
        delayedDepartureTime=delayed_departure_time,
        durationMinutes=duration_min,
        stopCount=stop_count,
        serviceNumber=service_num,
        busCategory=category,
        serviceDate=service_date_iso,
        boardingDate=boarding_date_iso,
        availabilityStatus=availability_status,
        scheduleConfirmed=schedule_confirmed,
        occupancyStatus=live_match.occupancyStatus if live_match else None,
        seatsFree=live_match.seatsFree if live_match else None,
        seatsTotal=live_match.seatsTotal if live_match else None,
        liveVehicleId=live_match.vehicleId if has_live_gps and live_match else None,
        liveRegistration=live_match.registrationNumber if has_live_gps and live_match else None,
        liveSpeedKmh=live_match.speedKmh if has_live_gps and live_match else None,
        liveFreshness=live_match.freshness if has_live_gps and live_match else None,
        liveObservedAt=live_match.observedAt if has_live_gps and live_match else None,
        delaySeconds=delay_seconds,
    )


def plan_journey_detailed(
    from_stop_id: str,
    to_stop_id: str,
    from_name: str | None = None,
    to_name: str | None = None,
    journey_date: str | None = None,
    live_vehicles: list[VehicleObservation] | None = None,
    trip_updates_index: dict[str, dict[str, Any]] | None = None,
    limit: int = 20,
    only_upcoming: bool = True,
    include_transfers: bool = True,
    include_diagnostics: bool = False,
    reference_now_ist: datetime | None = None,
    db_path: Path | None = None,
) -> JourneySearchResponse:
    """
    Accurate, zero-fabrication APSRTC journey planner enforcing:
    1. Canonical stop & directional sequence validation (`seq_a < seq_b`, `pickup_type`/`drop_off_type`).
    2. Asia/Kolkata timezone with overnight `>= 24:00:00` boarding-date normalization.
    3. Service calendar + `calendar_dates` validation + explicit `SCHEDULED_UNCONFIRMED` disclosure
       when upstream uses a single daily catch-all calendar.
    4. Exact `(tripId, startDate)` GTFS-RT matching, excluding cancelled trips, skipped stops,
       depot vehicles, passed boarding stops, completed trips, and already-departed buses.
    5. Deduplication across stops/transfers and bounded non-absurd 1-transfer routing.
    """
    ist_now = now_ist(reference_now_ist)
    today_ist = ist_now.date()
    now_ist_sec = ist_now.hour * 3600 + ist_now.minute * 60 + ist_now.second

    target_date = today_ist
    if journey_date:
        try:
            target_date = date.fromisoformat(journey_date.strip())
        except ValueError:
            target_date = today_ist

    is_today = target_date == today_ist
    is_past_date = target_date < today_ist

    diag = JourneyDiagnostics()
    empty_response = JourneySearchResponse(
        journeyDate=target_date.isoformat(),
        searchTimeIst=ist_now.strftime("%H:%M:%S"),
        directOptions=[],
        transferOptions=[],
        counts=JourneySearchCounts(),
        diagnostics=diag if include_diagnostics else None,
    )

    if not is_gtfs_ready(db_path) or is_past_date:
        return empty_response

    # Index passenger-service live vehicles strictly by (tripId, serviceDate)
    live_by_trip_date: dict[tuple[str, str], VehicleObservation] = {}
    live_by_trip_fallback: dict[str, VehicleObservation] = {}
    for v in live_vehicles or []:
        if not v.tripId or not v.isPassengerService or v.scheduleRelationship == "CANCELED":
            continue
        v_date = _extract_vehicle_service_date(v)
        if v_date:
            existing = live_by_trip_date.get((v.tripId, v_date))
            if existing is None or (existing.freshness != "fresh" and v.freshness == "fresh"):
                live_by_trip_date[(v.tripId, v_date)] = v
        if v.tripId not in live_by_trip_fallback:
            live_by_trip_fallback[v.tripId] = v

    tu_index = trip_updates_index or {}

    def _record_rejection(trip_id: str, route_id: str | None, reason: RejectionReasonCode, detail: str) -> None:
        if reason == "WRONG_DIRECTION":
            diag.wrongDirectionExcluded += 1
        elif reason == "INVALID_SERVICE_DATE":
            diag.invalidDateExcluded += 1
        elif reason == "BOARDING_NOT_ALLOWED":
            diag.boardingRestrictedExcluded += 1
        elif reason == "PASSED_BOARDING_STOP":
            diag.passedBoardingStopExcluded += 1
        elif reason == "ALREADY_DEPARTED":
            diag.alreadyDepartedExcluded += 1
        elif reason == "TRIP_COMPLETED":
            diag.completedExcluded += 1
        elif reason == "TRIP_CANCELLED":
            diag.cancelledExcluded += 1
        elif reason == "DUPLICATE_TRIP":
            diag.duplicatesExcluded += 1
        if len(diag.rejectedSamples) < 40:
            diag.rejectedSamples.append(
                RejectedTripDiagnostic(tripId=trip_id, routeId=route_id, reason=reason, detail=detail)
            )

    engine = create_gtfs_engine(db_path)
    st_origin = alias(gtfs_stop_times, "st_origin")
    st_dest = alias(gtfs_stop_times, "st_dest")
    stop_origin = alias(gtfs_stops, "stop_origin")
    stop_dest = alias(gtfs_stops, "stop_dest")

    direct_results: list[tuple[int, JourneyOption]] = []
    transfer_results: list[tuple[int, JourneyOption]] = []

    with engine.connect() as conn:
        cal_rel, cal_map, exc_map = _load_calendar_context(conn)
        origin_ids, origin_summary = _resolve_candidate_stop_ids(conn, from_stop_id, from_name, limit=8)
        dest_ids, dest_summary = _resolve_candidate_stop_ids(conn, to_stop_id, to_name, limit=8)

        origin_set = set(origin_ids)
        dest_filtered = [sid for sid in dest_ids if sid not in origin_set]
        diag.selectedOriginStopIds = origin_ids
        diag.selectedDestinationStopIds = dest_filtered

        if not origin_ids or not dest_filtered:
            return JourneySearchResponse(
                journeyDate=target_date.isoformat(),
                searchTimeIst=ist_now.strftime("%H:%M:%S"),
                calendarReliability=cal_rel,
                directOptions=[],
                transferOptions=[],
                counts=JourneySearchCounts(),
                diagnostics=diag if include_diagnostics else None,
            )

        trip_cols = _table_columns(conn, "gtfs_trips")
        st_cols = _table_columns(conn, "gtfs_stop_times")

        t_service = gtfs_trips.c.service_id if "service_id" in trip_cols else literal("").label("service_id")
        t_short = gtfs_trips.c.trip_short_name if "trip_short_name" in trip_cols else literal("").label("trip_short_name")
        t_type = gtfs_trips.c.trip_type if "trip_type" in trip_cols else literal("").label("trip_type")
        st_pickup = st_origin.c.pickup_type if "pickup_type" in st_cols else literal("0").label("pickup_type")
        st_dropoff = st_dest.c.drop_off_type if "drop_off_type" in st_cols else literal("0").label("drop_off_type")

        # Fetch all candidate trips serving both stops in either direction so we can diagnose wrong-direction too
        all_pair_rows = conn.execute(
            select(
                gtfs_trips.c.trip_id,
                gtfs_trips.c.route_id,
                t_service,
                t_short,
                t_type,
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
                st_pickup,
                st_dropoff,
            )
            .select_from(st_origin)
            .join(st_dest, st_origin.c.trip_id == st_dest.c.trip_id)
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
        ).all()

        diag.totalRawCandidates = len(all_pair_rows)

        # Group stop-pair occurrences per trip to handle reverse direction & circular repeated stops accurately
        pairs_by_trip: dict[str, list[Any]] = {}
        for row in all_pair_rows:
            pairs_by_trip.setdefault(row.trip_id, []).append(row)

        diag.tripsServingBothStops = len(pairs_by_trip)

        # Precompute max stop_sequence per trip for trip completion detection when live matched
        matched_trip_ids = [
            tid for tid in pairs_by_trip if any(v.tripId == tid for v in (live_vehicles or []))
        ]
        max_seq_by_trip: dict[str, int] = {}
        if matched_trip_ids:
            seq_rows = conn.execute(
                select(gtfs_stop_times.c.trip_id, gtfs_stop_times.c.stop_sequence).where(
                    gtfs_stop_times.c.trip_id.in_(matched_trip_ids)
                )
            ).all()
            for sr in seq_rows:
                cur = max_seq_by_trip.get(sr.trip_id, 0)
                if int(sr.stop_sequence) > cur:
                    max_seq_by_trip[sr.trip_id] = int(sr.stop_sequence)

        matched_trip_set = set(matched_trip_ids)
        dedup_signatures: set[tuple[str, str, str, str, str]] = set()
        seen_trip_service_keys: set[tuple[str, str]] = set()

        # Process trips with live vehicle candidates before unmatched duplicates so live matches win deduplication
        ordered_trips = sorted(
            pairs_by_trip.items(),
            key=lambda kv: (0 if kv[0] in matched_trip_set else 1, kv[0]),
        )
        for trip_id, trip_rows in ordered_trips:
            forward_rows = [r for r in trip_rows if int(r.seq_a) < int(r.seq_b)]
            if not forward_rows:
                _record_rejection(
                    trip_id,
                    trip_rows[0].route_id,
                    "WRONG_DIRECTION",
                    f"Destination precedes or equals source for stops {from_name or from_stop_id} -> {to_name or to_stop_id}.",
                )
                continue

            # Sort candidate (seq_a, seq_b) pairs chronologically on repeated/loop trips
            forward_rows.sort(
                key=lambda r: (
                    parse_gtfs_time_seconds(r.departure_time) or 999_999,
                    int(r.seq_b) - int(r.seq_a),
                    0 if (r.from_stop_id == from_stop_id and r.to_stop_id == to_stop_id) else 1,
                )
            )

            # Evaluate each service_date window:
            # 1) target_date with dep < 24:00:00
            # 2) target_date - 1 with dep >= 24:00:00 (post-midnight service continuing into target_date)
            for row in forward_rows:
                if str(row.pickup_type or "0") == "1" or str(row.drop_off_type or "0") == "1":
                    _record_rejection(
                        trip_id,
                        row.route_id,
                        "BOARDING_NOT_ALLOWED",
                        "Pickup/drop-off prohibited by GTFS stop_times restriction.",
                    )
                    continue

                dep_sec_raw = parse_gtfs_time_seconds(row.departure_time)
                arr_sec_raw = parse_gtfs_time_seconds(row.arrival_time)
                if dep_sec_raw is None:
                    continue

                if dep_sec_raw >= 86400:
                    # Boarding occurs past midnight -> corresponds to service_date = target_date - 1
                    service_date = target_date - timedelta(days=1)
                    norm_dep_sec = dep_sec_raw - 86400
                    norm_dep_str = format_seconds_as_hhmmss(norm_dep_sec)
                    norm_arr_str = (
                        format_seconds_as_hhmmss(arr_sec_raw - 86400)
                        if arr_sec_raw is not None
                        else row.arrival_time
                    )
                else:
                    service_date = target_date
                    norm_dep_sec = dep_sec_raw
                    norm_dep_str = row.departure_time
                    norm_arr_str = row.arrival_time

                service_date_ymd = service_date.strftime("%Y%m%d")
                service_date_iso = service_date.isoformat()

                runs, cal_confirmed = _is_service_running_on_date(
                    row.service_id or "",
                    service_date,
                    cal_rel,
                    cal_map,
                    exc_map,
                )
                if not runs:
                    _record_rejection(
                        trip_id,
                        row.route_id,
                        "INVALID_SERVICE_DATE",
                        f"Service {row.service_id} inactive on {service_date_iso}.",
                    )
                    continue

                trip_srv_key = (trip_id, service_date_iso)
                if trip_srv_key in seen_trip_service_keys:
                    continue

                allow_rt = target_date in {today_ist, today_ist + timedelta(days=1)} and (
                    service_date == today_ist
                )
                live_match = live_by_trip_date.get((trip_id, service_date_ymd)) if allow_rt else None
                if (
                    allow_rt
                    and live_match is None
                    and service_date == today_ist
                    and trip_id in live_by_trip_fallback
                    and _extract_vehicle_service_date(live_by_trip_fallback[trip_id]) is None
                ):
                    live_match = live_by_trip_fallback[trip_id]

                tu_entry = (
                    (
                        tu_index.get(f"tripdate:{trip_id}:{service_date_ymd}")
                        or tu_index.get(f"trip:{trip_id}")
                    )
                    if allow_rt
                    else None
                )
                if tu_entry and tu_entry.get("startDate") and tu_entry.get("startDate") != service_date_ymd:
                    tu_entry = None

                if tu_entry and tu_entry.get("scheduleRelationship") == "CANCELED":
                    _record_rejection(
                        trip_id,
                        row.route_id,
                        "TRIP_CANCELLED",
                        f"TripUpdate marked trip {trip_id} on {service_date_iso} CANCELED.",
                    )
                    continue

                if tu_entry:
                    skipped_sids = set(tu_entry.get("skippedStops") or [])
                    skipped_seqs = set(tu_entry.get("skippedSequences") or [])
                    if (
                        row.from_stop_id in skipped_sids
                        or row.to_stop_id in skipped_sids
                        or int(row.seq_a) in skipped_seqs
                        or int(row.seq_b) in skipped_seqs
                    ):
                        _record_rejection(
                            trip_id,
                            row.route_id,
                            "BOARDING_NOT_ALLOWED",
                            "StopTimeUpdate marked boarding or alighting stop SKIPPED.",
                        )
                        continue

                # Determine stop-specific delay from TripUpdates or matched live vehicle
                delay_sec: int | None = None
                if tu_entry:
                    by_seq = tu_entry.get("bySeq") or {}
                    by_stop = tu_entry.get("byStop") or {}
                    stop_tu = by_seq.get(int(row.seq_a)) or by_stop.get(row.from_stop_id)
                    if stop_tu and isinstance(stop_tu.get("delay"), int):
                        delay_sec = int(stop_tu["delay"])
                    elif isinstance(tu_entry.get("delay"), int):
                        delay_sec = int(tu_entry["delay"])
                if delay_sec is None and live_match and live_match.upcomingStopDelaySec is not None:
                    delay_sec = int(live_match.upcomingStopDelaySec)

                delayed_dep_str: str | None = None
                effective_dep_sec = norm_dep_sec
                if delay_sec is not None and delay_sec != 0:
                    effective_dep_sec = norm_dep_sec + delay_sec
                    delayed_dep_str = format_seconds_as_hhmmss(effective_dep_sec % 86400)

                if allow_rt and live_match:
                    if live_match.freshness == "stale":
                        diag.staleGpsCount += 1
                    elif live_match.freshness == "unavailable":
                        live_match = None

                # Evaluate completed / passed boarding stop / already departed checks for today's travel
                seq_a = int(row.seq_a)
                seq_b = int(row.seq_b)
                is_live_fresh = bool(live_match and live_match.freshness == "fresh")
                is_live_active = bool(live_match and live_match.freshness in ("fresh", "stale"))

                if is_today and is_live_active and live_match is not None:
                    max_seq = max_seq_by_trip.get(trip_id, seq_b)
                    cur_seq = live_match.currentStopSequence
                    if cur_seq is not None and cur_seq >= max_seq and live_match.currentStatus == "STOPPED_AT":
                        _record_rejection(
                            trip_id,
                            row.route_id,
                            "TRIP_COMPLETED",
                            f"Vehicle at final stop sequence {cur_seq}/{max_seq}.",
                        )
                        continue
                    if cur_seq is not None and cur_seq > seq_a:
                        _record_rejection(
                            trip_id,
                            row.route_id,
                            "PASSED_BOARDING_STOP",
                            f"Vehicle currentStopSequence={cur_seq} already past boarding seq={seq_a}.",
                        )
                        continue

                if is_today and only_upcoming:
                    confirmed_still_approaching = bool(
                        is_live_active
                        and live_match is not None
                        and live_match.currentStopSequence is not None
                        and live_match.currentStopSequence <= seq_a
                        and (delay_sec or 0) > 0
                    )
                    if effective_dep_sec < (now_ist_sec - BOARDING_GRACE_SECONDS) and not confirmed_still_approaching:
                        _record_rejection(
                            trip_id,
                            row.route_id,
                            "ALREADY_DEPARTED",
                            f"Boarding time {norm_dep_str} IST already passed current time {ist_now.strftime('%H:%M:%S')} IST.",
                        )
                        continue

                short_name = (row.trip_short_name or row.route_short_name or "").strip()
                # Deduplicate identical corridor departures across merged/legacy routes and duplicate tripIds
                sig_key = (
                    short_name or row.route_id,
                    row.from_stop_id,
                    row.to_stop_id,
                    norm_dep_str or "",
                    norm_arr_str or "",
                )
                if sig_key in dedup_signatures:
                    _record_rejection(
                        trip_id,
                        row.route_id,
                        "DUPLICATE_TRIP",
                        f"Duplicate corridor departure on {short_name or row.route_id} at {norm_dep_str}.",
                    )
                    continue

                seen_trip_service_keys.add(trip_srv_key)
                dedup_signatures.add(sig_key)

                dur = _compute_duration_minutes(row.departure_time, row.arrival_time)

                # Classify honest Stage 13 availability status
                if is_live_fresh:
                    status: AvailabilityStatus = "LIVE_APPROACHING"
                    confirmed_flag = True
                    diag.validLiveMatches += 1
                elif live_match is not None and live_match.freshness == "stale":
                    # Bus started trip today, GPS > 2m old
                    if delay_sec is not None and delay_sec >= 300:
                        status = "DELAYED"
                    else:
                        status = "SCHEDULED" if cal_confirmed else "LIVE_APPROACHING"
                    confirmed_flag = True
                    diag.validLiveMatches += 1
                elif cal_confirmed:
                    status = "DELAYED" if (delay_sec is not None and delay_sec >= 300) else "SCHEDULED"
                    confirmed_flag = True
                    diag.scheduledConfirmedCount += 1
                else:
                    status = "SCHEDULED_UNCONFIRMED"
                    confirmed_flag = False
                    diag.unconfirmedCount += 1

                leg = _attach_live_leg_info(
                    short_name=short_name,
                    long_name=(row.route_long_name or "").strip(),
                    route_desc=(row.route_desc or "").strip(),
                    trip_type=(row.trip_type or "").strip(),
                    trip_id=trip_id,
                    route_id=row.route_id,
                    from_stop_id=row.from_stop_id,
                    from_name=row.from_name,
                    to_stop_id=row.to_stop_id,
                    to_name=row.to_name,
                    from_seq=seq_a,
                    to_seq=seq_b,
                    departure_time=norm_dep_str,
                    arrival_time=norm_arr_str,
                    delayed_departure_time=delayed_dep_str,
                    duration_min=dur,
                    stop_count=max(1, seq_b - seq_a),
                    service_date_iso=service_date_iso,
                    boarding_date_iso=target_date.isoformat(),
                    availability_status=status,
                    schedule_confirmed=confirmed_flag,
                    live_match=live_match,
                    delay_seconds=delay_sec,
                )
                direct_results.append(
                    (
                        norm_dep_sec,
                        JourneyOption(
                            kind="direct",
                            totalDurationMinutes=dur,
                            transferWaitMinutes=None,
                            availabilityStatus=status,
                            scheduleConfirmed=confirmed_flag,
                            legs=[leg],
                        ),
                    )
                )
                break  # Keep earliest valid eligible leg on this trip instance

        direct_results.sort(key=lambda pair: (0 if pair[1].scheduleConfirmed else 1, pair[0]))
        final_direct = [opt for _, opt in direct_results[:limit]]

        # Fast indexed two-pass 1-transfer builder (<50ms vs slow 4-way SQLite cartesian join)
        if include_transfers:
            st_hub_arr = alias(gtfs_stop_times, "st_hub_arr")
            st_hub_dep = alias(gtfs_stop_times, "st_hub_dep")
            stop_hub = alias(gtfs_stops, "stop_hub")
            trip1 = alias(gtfs_trips, "trip1")
            trip2 = alias(gtfs_trips, "trip2")
            route1 = alias(gtfs_routes, "route1")
            route2 = alias(gtfs_routes, "route2")

            leg1_rows = conn.execute(
                select(
                    trip1.c.trip_id.label("t1_id"),
                    trip1.c.route_id.label("r1_id"),
                    (trip1.c.service_id if "service_id" in trip_cols else literal("")).label("s1_id"),
                    (trip1.c.trip_short_name if "trip_short_name" in trip_cols else literal("")).label("t1_short"),
                    (trip1.c.trip_type if "trip_type" in trip_cols else literal("")).label("t1_type"),
                    route1.c.route_short_name.label("r1_short"),
                    route1.c.route_long_name.label("r1_long"),
                    route1.c.route_desc.label("r1_desc"),
                    st_origin.c.stop_id.label("from_stop_id"),
                    stop_origin.c.stop_name.label("from_name"),
                    stop_hub.c.stop_id.label("hub_id"),
                    stop_hub.c.stop_name.label("hub_name"),
                    stop_hub.c.stop_lat.label("hub_lat"),
                    stop_hub.c.stop_lon.label("hub_lon"),
                    st_origin.c.departure_time.label("l1_dep"),
                    st_hub_arr.c.arrival_time.label("l1_arr"),
                    st_origin.c.stop_sequence.label("s1_a"),
                    st_hub_arr.c.stop_sequence.label("s1_b"),
                )
                .select_from(st_origin)
                .join(
                    st_hub_arr,
                    and_(
                        st_origin.c.trip_id == st_hub_arr.c.trip_id,
                        st_origin.c.stop_sequence < st_hub_arr.c.stop_sequence,
                    ),
                )
                .join(trip1, st_origin.c.trip_id == trip1.c.trip_id)
                .join(route1, trip1.c.route_id == route1.c.route_id)
                .join(stop_origin, st_origin.c.stop_id == stop_origin.c.stop_id)
                .join(stop_hub, st_hub_arr.c.stop_id == stop_hub.c.stop_id)
                .where(st_origin.c.stop_id.in_(origin_ids))
            ).all()

            leg2_rows = conn.execute(
                select(
                    trip2.c.trip_id.label("t2_id"),
                    trip2.c.route_id.label("r2_id"),
                    (trip2.c.service_id if "service_id" in trip_cols else literal("")).label("s2_id"),
                    (trip2.c.trip_short_name if "trip_short_name" in trip_cols else literal("")).label("t2_short"),
                    (trip2.c.trip_type if "trip_type" in trip_cols else literal("")).label("t2_type"),
                    route2.c.route_short_name.label("r2_short"),
                    route2.c.route_long_name.label("r2_long"),
                    route2.c.route_desc.label("r2_desc"),
                    st_hub_dep.c.stop_id.label("hub_id"),
                    st_dest.c.stop_id.label("to_stop_id"),
                    stop_dest.c.stop_name.label("to_name"),
                    st_hub_dep.c.departure_time.label("l2_dep"),
                    st_dest.c.arrival_time.label("l2_arr"),
                    st_hub_dep.c.stop_sequence.label("s2_a"),
                    st_dest.c.stop_sequence.label("s2_b"),
                )
                .select_from(st_dest)
                .join(
                    st_hub_dep,
                    and_(
                        st_dest.c.trip_id == st_hub_dep.c.trip_id,
                        st_hub_dep.c.stop_sequence < st_dest.c.stop_sequence,
                    ),
                )
                .join(trip2, st_dest.c.trip_id == trip2.c.trip_id)
                .join(route2, trip2.c.route_id == route2.c.route_id)
                .join(stop_dest, st_dest.c.stop_id == stop_dest.c.stop_id)
                .where(st_dest.c.stop_id.in_(dest_filtered))
            ).all()

            straight_km = (
                haversine_km(
                    origin_summary.latitude,
                    origin_summary.longitude,
                    dest_summary.latitude,
                    dest_summary.longitude,
                )
                if origin_summary and dest_summary
                else None
            )
            fastest_direct_min = min(
                (o.totalDurationMinutes for o in final_direct if o.totalDurationMinutes is not None),
                default=None,
            )

            leg2_by_hub: dict[str, list[Any]] = {}
            for r2 in leg2_rows:
                runs2, conf2 = _is_service_running_on_date(r2.s2_id or "", target_date, cal_rel, cal_map, exc_map)
                if not runs2:
                    continue
                l2_dep_sec = parse_gtfs_time_seconds(r2.l2_dep)
                l2_arr_sec = parse_gtfs_time_seconds(r2.l2_arr)
                if l2_dep_sec is None or l2_arr_sec is None or l2_arr_sec < l2_dep_sec:
                    continue
                leg2_by_hub.setdefault(r2.hub_id, []).append((r2, conf2, l2_dep_sec, l2_arr_sec))

            best_hub_per_trip_pair: dict[tuple[str, str], tuple[int, JourneyOption]] = {}
            target_ymd = target_date.strftime("%Y%m%d")

            for tr1 in leg1_rows:
                hub_candidates = leg2_by_hub.get(tr1.hub_id)
                if not hub_candidates:
                    continue

                l1_dep_sec = parse_gtfs_time_seconds(tr1.l1_dep)
                l1_arr_sec = parse_gtfs_time_seconds(tr1.l1_arr)
                if l1_dep_sec is None or l1_arr_sec is None or l1_dep_sec >= 86400 or l1_arr_sec < l1_dep_sec:
                    continue
                if is_today and only_upcoming and l1_dep_sec < (now_ist_sec - BOARDING_GRACE_SECONDS):
                    continue

                runs1, conf1 = _is_service_running_on_date(tr1.s1_id or "", target_date, cal_rel, cal_map, exc_map)
                if not runs1:
                    continue
                if is_today and (
                    (tu_index.get(f"tripdate:{tr1.t1_id}:{target_ymd}") or {}).get("scheduleRelationship") == "CANCELED"
                ):
                    continue

                if origin_summary and dest_summary and straight_km and straight_km >= 10:
                    via_km = haversine_km(
                        origin_summary.latitude,
                        origin_summary.longitude,
                        float(tr1.hub_lat),
                        float(tr1.hub_lon),
                    ) + haversine_km(
                        float(tr1.hub_lat),
                        float(tr1.hub_lon),
                        dest_summary.latitude,
                        dest_summary.longitude,
                    )
                    if via_km > straight_km * 1.85:
                        continue

                l1_match = live_by_trip_date.get((tr1.t1_id, target_ymd)) if is_today else None
                if is_today and l1_match and l1_match.currentStopSequence is not None and l1_match.currentStopSequence > int(tr1.s1_a):
                    continue

                for r2, conf2, l2_dep_sec, l2_arr_sec in hub_candidates:
                    if tr1.r1_id == r2.r2_id:
                        continue
                    wait_min = round((l2_dep_sec - l1_arr_sec) / 60)
                    total_dur = max(1, round((l2_arr_sec - l1_dep_sec) / 60))
                    if wait_min < MIN_TRANSFER_WAIT_MIN or wait_min > MAX_TRANSFER_WAIT_MIN:
                        continue
                    if fastest_direct_min is not None and total_dur > max(fastest_direct_min * 1.75, fastest_direct_min + 120):
                        continue
                    if is_today and (
                        (tu_index.get(f"tripdate:{r2.t2_id}:{target_ymd}") or {}).get("scheduleRelationship") == "CANCELED"
                    ):
                        continue

                    pair_key = (tr1.t1_id, r2.t2_id)
                    existing_best = best_hub_per_trip_pair.get(pair_key)
                    if existing_best and existing_best[0] <= wait_min:
                        continue

                    l2_match = live_by_trip_date.get((r2.t2_id, target_ymd)) if is_today else None

                    l1_status: AvailabilityStatus = (
                        "LIVE_APPROACHING"
                        if (l1_match and l1_match.freshness == "fresh")
                        else ("SCHEDULED" if conf1 else "SCHEDULED_UNCONFIRMED")
                    )
                    l2_status: AvailabilityStatus = (
                        "LIVE_APPROACHING"
                        if (l2_match and l2_match.freshness == "fresh")
                        else ("SCHEDULED" if conf2 else "SCHEDULED_UNCONFIRMED")
                    )
                    pair_confirmed = (conf1 or bool(l1_match)) and (conf2 or bool(l2_match))
                    pair_status: AvailabilityStatus = (
                        "LIVE_APPROACHING"
                        if l1_status == "LIVE_APPROACHING"
                        else ("SCHEDULED" if pair_confirmed else "SCHEDULED_UNCONFIRMED")
                    )

                    leg1 = _attach_live_leg_info(
                        short_name=(tr1.t1_short or tr1.r1_short or "").strip(),
                        long_name=(tr1.r1_long or "").strip(),
                        route_desc=(tr1.r1_desc or "").strip(),
                        trip_type=(tr1.t1_type or "").strip(),
                        trip_id=tr1.t1_id,
                        route_id=tr1.r1_id,
                        from_stop_id=tr1.from_stop_id,
                        from_name=tr1.from_name,
                        to_stop_id=tr1.hub_id,
                        to_name=tr1.hub_name,
                        from_seq=int(tr1.s1_a),
                        to_seq=int(tr1.s1_b),
                        departure_time=tr1.l1_dep,
                        arrival_time=tr1.l1_arr,
                        delayed_departure_time=None,
                        duration_min=_compute_duration_minutes(tr1.l1_dep, tr1.l1_arr),
                        stop_count=max(1, int(tr1.s1_b) - int(tr1.s1_a)),
                        service_date_iso=target_date.isoformat(),
                        boarding_date_iso=target_date.isoformat(),
                        availability_status=l1_status,
                        schedule_confirmed=conf1 or bool(l1_match),
                        live_match=l1_match,
                        delay_seconds=l1_match.upcomingStopDelaySec if l1_match else None,
                    )
                    leg2 = _attach_live_leg_info(
                        short_name=(r2.t2_short or r2.r2_short or "").strip(),
                        long_name=(r2.r2_long or "").strip(),
                        route_desc=(r2.r2_desc or "").strip(),
                        trip_type=(r2.t2_type or "").strip(),
                        trip_id=r2.t2_id,
                        route_id=r2.r2_id,
                        from_stop_id=tr1.hub_id,
                        from_name=tr1.hub_name,
                        to_stop_id=r2.to_stop_id,
                        to_name=r2.to_name,
                        from_seq=int(r2.s2_a),
                        to_seq=int(r2.s2_b),
                        departure_time=r2.l2_dep,
                        arrival_time=r2.l2_arr,
                        delayed_departure_time=None,
                        duration_min=_compute_duration_minutes(r2.l2_dep, r2.l2_arr),
                        stop_count=max(1, int(r2.s2_b) - int(r2.s2_a)),
                        service_date_iso=target_date.isoformat(),
                        boarding_date_iso=target_date.isoformat(),
                        availability_status=l2_status,
                        schedule_confirmed=conf2 or bool(l2_match),
                        live_match=l2_match,
                        delay_seconds=l2_match.upcomingStopDelaySec if l2_match else None,
                    )

                    best_hub_per_trip_pair[pair_key] = (
                        wait_min,
                        JourneyOption(
                            kind="transfer",
                            totalDurationMinutes=total_dur,
                            transferWaitMinutes=wait_min,
                            availabilityStatus=pair_status,
                            scheduleConfirmed=pair_confirmed,
                            legs=[leg1, leg2],
                        ),
                    )

            deduped_transfers = sorted(
                (opt for _, opt in best_hub_per_trip_pair.values()),
                key=lambda o: (o.totalDurationMinutes or 999_999, o.transferWaitMinutes or 999_999),
            )
            # Keep at most 1 transfer per corridor pair (r1_id, r2_id) to avoid bloated lists
            seen_route_pairs: set[tuple[str, str]] = set()
            for opt in deduped_transfers:
                rk = (opt.legs[0].routeId, opt.legs[1].routeId)
                if rk in seen_route_pairs:
                    continue
                seen_route_pairs.add(rk)
                transfer_results.append((opt.totalDurationMinutes or 999_999, opt))
                if len(transfer_results) >= 6:
                    break

    final_transfers = [opt for _, opt in transfer_results]

    live_approaching = sum(1 for o in final_direct if o.availabilityStatus == "LIVE_APPROACHING")
    upcoming_sched = sum(1 for o in final_direct if o.availabilityStatus in ("SCHEDULED", "DELAYED"))
    unconfirmed_tt = sum(1 for o in final_direct if o.availabilityStatus == "SCHEDULED_UNCONFIRMED")

    diag.finalDirectCount = len(final_direct)
    diag.finalConnectingCount = len(final_transfers)

    return JourneySearchResponse(
        journeyDate=target_date.isoformat(),
        searchTimeIst=ist_now.strftime("%H:%M:%S"),
        calendarReliability=cal_rel if is_gtfs_ready(db_path) else "unavailable",
        directOptions=final_direct,
        transferOptions=final_transfers,
        counts=JourneySearchCounts(
            liveApproachingCount=live_approaching,
            upcomingScheduledCount=upcoming_sched,
            unconfirmedTimetableCount=unconfirmed_tt,
            connectingCount=len(final_transfers),
            directTotalCount=len(final_direct),
        ),
        diagnostics=diag if include_diagnostics else None,
    )


def plan_journey(
    from_stop_id: str,
    to_stop_id: str,
    from_name: str | None = None,
    to_name: str | None = None,
    journey_date: str | None = None,
    live_vehicles: list[VehicleObservation] | None = None,
    trip_updates_index: dict[str, dict[str, Any]] | None = None,
    limit: int = 12,
    only_upcoming: bool | None = None,
    reference_now_ist: datetime | None = None,
    db_path: Path | None = None,
) -> list[JourneyOption]:
    """
    Compatibility wrapper returning ordered direct + bounded connecting options.
    - When `journey_date` or `only_upcoming=True` is supplied, enforces strict IST departure cutoffs.
    - When `journey_date` is omitted (e.g. legacy static schedule checks), preserves full daily options unless `only_upcoming=True`.
    """
    effective_upcoming = (journey_date is not None) if only_upcoming is None else only_upcoming
    res = plan_journey_detailed(
        from_stop_id=from_stop_id,
        to_stop_id=to_stop_id,
        from_name=from_name,
        to_name=to_name,
        journey_date=journey_date,
        live_vehicles=live_vehicles,
        trip_updates_index=trip_updates_index,
        limit=limit,
        only_upcoming=effective_upcoming,
        include_transfers=True,
        include_diagnostics=False,
        reference_now_ist=reference_now_ist,
        db_path=db_path,
    )
    combined = list(res.directOptions)
    for tr in res.transferOptions:
        if len(combined) >= limit:
            break
        combined.append(tr)
    return combined[:limit]
