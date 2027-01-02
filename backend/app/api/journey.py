"""Nearby Buses, Nearby Stops, and Origin-Destination Journey Planner endpoints."""

import asyncio

from fastapi import APIRouter, Query
from fastapi.concurrency import run_in_threadpool

from app.core.config import settings
from app.models.journey import (
    JourneyLeg,
    JourneyOption,
    JourneySearchCounts,
    JourneySearchResponse,
    NearbyBusItem,
    NearbyStopDetail,
    StopArrivalItem,
    StopSummary,
)
from app.services.feed_poller import feed_cache
from app.services.gtfs_queries import is_gtfs_ready
from app.services.journey_service import (
    get_nearby_stops,
    haversine_km,
    now_ist,
    plan_journey,
    plan_journey_detailed,
    search_stops,
)
from app.services.reclaim_transit import reclaim_transit_client

router = APIRouter(prefix="/api/v1", tags=["journey"])


@router.get("/buses/nearby", response_model=list[NearbyBusItem])
async def buses_nearby(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    radius_km: float = Query(default=10.0, gt=0.1, le=100.0),
    limit: int = Query(default=20, ge=1, le=50),
) -> list[NearbyBusItem]:
    """Return live APSRTC passenger buses closest to coordinates using Haversine distance."""
    snapshot = await feed_cache.get_live_vehicles()
    ranked: list[tuple[float, NearbyBusItem]] = []
    for v in snapshot.vehicles:
        if not v.isPassengerService or v.freshness == "unavailable":
            continue
        if v.latitude is None or v.longitude is None:
            continue
        dist = haversine_km(lat, lon, v.latitude, v.longitude)
        if dist <= radius_km:
            ranked.append(
                (
                    dist,
                    NearbyBusItem(
                        distanceKm=dist,
                        vehicleId=v.vehicleId,
                        registrationNumber=v.registrationNumber,
                        serviceNumber=v.serviceNumber,
                        routeId=v.routeId,
                        busCategory=v.busCategory,
                        speedKmh=v.speedKmh,
                        freshness=v.freshness,
                        observedAt=v.observedAt,
                        latitude=v.latitude,
                        longitude=v.longitude,
                    ),
                )
            )
    ranked.sort(key=lambda pair: pair[0])
    return [item for _, item in ranked[:limit]]


@router.get("/stops/search", response_model=list[StopSummary])
async def stops_search(
    q: str = Query(default="", description="Stop name, town, or stop ID search query"),
    limit: int = Query(default=20, ge=1, le=50),
) -> list[StopSummary]:
    """Search static GTFS bus stops, falling back to Reclaim Transit /stops when needed."""
    local = search_stops(query=q, limit=limit)
    if local or is_gtfs_ready() or not q.strip():
        return local

    remote = await reclaim_transit_client.get_json(
        "/stops", {"system": "apsrtc", "q": q.strip(), "limit": min(limit, 25)}
    )
    if not remote:
        return []
    places = remote.get("places") if isinstance(remote.get("places"), list) else []
    results: list[StopSummary] = []
    for p in places:
        if not isinstance(p, dict) or p.get("lat") is None or p.get("lon") is None:
            continue
        stop_ids = p.get("stop_ids") if isinstance(p.get("stop_ids"), list) else []
        results.append(
            StopSummary(
                stopId=str(stop_ids[0]) if stop_ids else str(p.get("name", "")),
                stopName=str(p.get("name", "")),
                latitude=float(p["lat"]),
                longitude=float(p["lon"]),
            )
        )
    return results


@router.get("/stops/nearby", response_model=list[NearbyStopDetail])
async def stops_nearby(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    radius_km: float = Query(default=5.0, gt=0.1, le=50.0),
    limit: int = Query(default=10, ge=1, le=30),
) -> list[NearbyStopDetail]:
    """Return nearby bus stops ranked by Haversine distance with available arrival times."""
    snapshot = await feed_cache.get_live_vehicles()
    if is_gtfs_ready():
        return get_nearby_stops(
            latitude=lat,
            longitude=lon,
            radius_km=radius_km,
            limit=limit,
            live_vehicles=snapshot.vehicles,
        )

    remote_stops = await reclaim_transit_client.get_json(
        "/stops", {"system": "apsrtc", "lat": lat, "lon": lon, "limit": min(limit, 10)}
    )
    if not remote_stops:
        return []
    places = remote_stops.get("places") if isinstance(remote_stops.get("places"), list) else []
    details: list[NearbyStopDetail] = []
    for p in places[:5]:
        if not isinstance(p, dict) or p.get("lat") is None or p.get("lon") is None:
            continue
        stop_lat, stop_lon = float(p["lat"]), float(p["lon"])
        dist = haversine_km(lat, lon, stop_lat, stop_lon)
        if dist > radius_km:
            continue
        stop_ids = p.get("stop_ids") if isinstance(p.get("stop_ids"), list) else []
        stop_name = str(p.get("name", ""))
        stop_id = str(stop_ids[0]) if stop_ids else stop_name

        arrivals: list[StopArrivalItem] = []
        dep_data = await reclaim_transit_client.get_json(
            "/departures", {"system": "apsrtc", "stop": stop_id, "limit": 6}
        )
        if dep_data:
            live_block = dep_data.get("live") if isinstance(dep_data.get("live"), dict) else {}
            for b in live_block.get("buses", [])[:4]:
                if not isinstance(b, dict):
                    continue
                delay_min = b.get("delay_min")
                arrivals.append(
                    StopArrivalItem(
                        tripId=str(b.get("trip") or ""),
                        routeId=str(b.get("route_id") or b.get("route") or ""),
                        shortName=str(b.get("route") or ""),
                        longName=str(b.get("bus") or b.get("route") or ""),
                        headsign=None,
                        scheduledArrival=None,
                        scheduledDeparture=str(b.get("at") or ""),
                        source="provider_estimate",
                        liveVehicleId=str(b.get("bus")) if b.get("bus") else None,
                        delaySeconds=int(delay_min * 60) if isinstance(delay_min, (int, float)) else None,
                    )
                )

        details.append(
            NearbyStopDetail(
                stop=StopSummary(
                    stopId=stop_id,
                    stopName=stop_name,
                    latitude=stop_lat,
                    longitude=stop_lon,
                    distanceKm=dist,
                ),
                arrivals=arrivals,
            )
        )
    return details


def _parse_reclaim_plan_options(
    remote: dict[str, object] | None,
) -> list[JourneyOption]:
    if not remote:
        return []
    options_raw = remote.get("options") if isinstance(remote.get("options"), list) else []
    parsed_options: list[JourneyOption] = []
    for opt in options_raw:
        if not isinstance(opt, dict):
            continue
        legs_raw = opt.get("legs") if isinstance(opt.get("legs"), list) else []
        legs: list[JourneyLeg] = []
        for leg in legs_raw:
            if not isinstance(leg, dict):
                continue
            if "walk_min" in leg and "bus" not in leg:
                legs.append(
                    JourneyLeg(
                        mode="walk",
                        routeId="walk",
                        shortName="Walk",
                        longName=f"{leg.get('walk_m', '')} m",
                        tripId="walk",
                        fromStopId="",
                        fromStopName=str(leg.get("role") or "Walk"),
                        toStopId="",
                        toStopName="",
                        departureTime=None,
                        arrivalTime=None,
                        durationMinutes=int(leg["walk_min"]) if isinstance(leg.get("walk_min"), (int, float)) else None,
                        stopCount=0,
                        availabilityStatus="SCHEDULED_UNCONFIRMED",
                        scheduleConfirmed=False,
                    )
                )
            else:
                alts = leg.get("other_routes_same_stretch")
                legs.append(
                    JourneyLeg(
                        mode="bus",
                        routeId=str(leg.get("bus") or ""),
                        shortName=str(leg.get("bus") or ""),
                        longName=str(leg.get("towards") or ""),
                        tripId=str(leg.get("bus") or ""),
                        fromStopId=str(leg.get("board_stop_id") or ""),
                        fromStopName=str(leg.get("board") or ""),
                        toStopId=str(leg.get("alight_stop_id") or ""),
                        toStopName=str(leg.get("alight") or ""),
                        departureTime=str(leg.get("board_at")) if leg.get("board_at") else None,
                        arrivalTime=str(leg.get("arrive_at")) if leg.get("arrive_at") else None,
                        durationMinutes=None,
                        stopCount=int(leg["stops"]) if isinstance(leg.get("stops"), int) else 0,
                        availabilityStatus="SCHEDULED_UNCONFIRMED",
                        scheduleConfirmed=False,
                        everyMinutes=int(leg["every_min"]) if isinstance(leg.get("every_min"), (int, float)) else None,
                        alternativeRoutes=[str(r) for r in alts] if isinstance(alts, list) else [],
                    )
                )

        changes = opt.get("changes")
        parsed_options.append(
            JourneyOption(
                kind="transfer" if isinstance(changes, int) and changes > 0 else "direct",
                label=str(opt.get("label")) if opt.get("label") else None,
                totalDurationMinutes=int(opt["total_min"]) if isinstance(opt.get("total_min"), (int, float)) else None,
                transferWaitMinutes=int(opt["wait_min"]) if isinstance(opt.get("wait_min"), (int, float)) else None,
                walkMinutes=int(opt["walk_min"]) if isinstance(opt.get("walk_min"), (int, float)) else None,
                rideMinutes=int(opt["ride_min"]) if isinstance(opt.get("ride_min"), (int, float)) else None,
                availabilityStatus="SCHEDULED_UNCONFIRMED",
                scheduleConfirmed=False,
                legs=legs,
                scheduleSource="reclaim_plan_unconfirmed",
            )
        )
    return parsed_options


@router.get("/journey/search", response_model=JourneySearchResponse)
async def journey_search(
    from_stop: str = Query(..., min_length=1),
    to_stop: str = Query(..., min_length=1),
    from_name: str | None = Query(default=None),
    to_name: str | None = Query(default=None),
    journey_date: str | None = Query(default=None, description="Optional YYYY-MM-DD journey date"),
    only_upcoming: bool = Query(default=True),
    include_transfers: bool = Query(default=True),
    limit: int = Query(default=20, ge=1, le=40),
    debug: bool = Query(default=False),
) -> JourneySearchResponse:
    """
    Search APSRTC journeys with separated direct/connecting sections, Asia/Kolkata calendar & time
    validation, GTFS-RT CANCELED/SKIPPED/passed-stop exclusions, and honest status classification.
    """
    try:
        snapshot = await asyncio.wait_for(feed_cache.get_live_vehicles(), timeout=0.45)
    except (asyncio.TimeoutError, Exception):
        snapshot = None
    live_list = snapshot.vehicles if snapshot else []
    tu_index = feed_cache.get_cached_trip_updates_index()
    include_diag = debug and settings.app_env != "production"

    if is_gtfs_ready():
        return await run_in_threadpool(
            plan_journey_detailed,
            from_stop_id=from_stop,
            to_stop_id=to_stop,
            from_name=from_name,
            to_name=to_name,
            journey_date=journey_date,
            live_vehicles=live_list,
            trip_updates_index=tu_index,
            limit=limit,
            only_upcoming=only_upcoming,
            include_transfers=include_transfers,
            include_diagnostics=include_diag,
        )

    remote = await reclaim_transit_client.get_json(
        "/plan",
        {
            "system": "apsrtc",
            "from": from_name or from_stop,
            "to": to_name or to_stop,
            "max": min(limit, 6),
        },
    )
    fallback_opts = _parse_reclaim_plan_options(remote)
    direct = [o for o in fallback_opts if o.kind == "direct"]
    transfers = [o for o in fallback_opts if o.kind == "transfer"]
    ist_cur = now_ist()
    return JourneySearchResponse(
        journeyDate=(journey_date or ist_cur.date().isoformat()),
        searchTimeIst=ist_cur.strftime("%H:%M:%S"),
        calendarReliability="single_daily_unconfirmed",
        directOptions=direct,
        transferOptions=transfers,
        counts=JourneySearchCounts(
            liveApproachingCount=0,
            upcomingScheduledCount=0,
            unconfirmedTimetableCount=len(direct),
            connectingCount=len(transfers),
            directTotalCount=len(direct),
        ),
    )


@router.get("/journey", response_model=list[JourneyOption])
async def journey_plan(
    from_stop: str = Query(..., min_length=1),
    to_stop: str = Query(..., min_length=1),
    from_name: str | None = Query(default=None),
    to_name: str | None = Query(default=None),
    journey_date: str | None = Query(default=None, description="Optional YYYY-MM-DD journey date"),
    only_upcoming: bool | None = Query(default=None),
    limit: int = Query(default=12, ge=1, le=30),
) -> list[JourneyOption]:
    """Plan direct and transfer APSRTC journeys using local GTFS or Reclaim /transit/v1/plan."""
    try:
        snapshot = await asyncio.wait_for(feed_cache.get_live_vehicles(), timeout=0.45)
    except (asyncio.TimeoutError, Exception):
        snapshot = None
    live_list = snapshot.vehicles if snapshot else []
    tu_index = feed_cache.get_cached_trip_updates_index()
    if is_gtfs_ready():
        return await run_in_threadpool(
            plan_journey,
            from_stop_id=from_stop,
            to_stop_id=to_stop,
            from_name=from_name,
            to_name=to_name,
            journey_date=journey_date,
            live_vehicles=live_list,
            trip_updates_index=tu_index,
            only_upcoming=only_upcoming,
            limit=limit,
        )

    remote = await reclaim_transit_client.get_json(
        "/plan",
        {
            "system": "apsrtc",
            "from": from_name or from_stop,
            "to": to_name or to_stop,
            "max": min(limit, 6),
        },
    )
    return _parse_reclaim_plan_options(remote)
