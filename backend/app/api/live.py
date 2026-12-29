"""Live APSRTC telemetry endpoints backed by ephemeral TTL caching and GTFS enrichment."""

import asyncio

from fastapi import APIRouter, Query

from app.core.config import settings
from app.models.live import (
    FeedHealthReport,
    FeedStatusResponse,
    GpsFreshness,
    TripUpdatesResponse,
    VehicleObservation,
    VehiclesResponse,
)
from app.services.feed_poller import feed_cache
from app.services.gtfs_queries import enrich_live_vehicle_metadata, lookup_scheduled_arrivals

router = APIRouter(prefix="/api/v1", tags=["live"])

_ENRICHED_CACHE_KEY: tuple[str, str | None, str, int, str] | None = None
_ENRICHED_CACHE_LIST: list[VehicleObservation] = []


def enrich_with_gtfs(vehicles: list[VehicleObservation]) -> list[VehicleObservation]:
    """Attach verified GTFS stop names, origin/destination, service short names, and scheduled arrival."""
    if not vehicles:
        return vehicles
    stop_ids = {v.upcomingStopId for v in vehicles if v.upcomingStopId}
    route_ids = {v.routeId for v in vehicles if v.routeId}
    trip_ids = {v.tripId for v in vehicles if v.tripId}
    stop_map, route_meta, trip_eps = enrich_live_vehicle_metadata(stop_ids, route_ids, trip_ids)

    trip_stop_pairs = [
        (v.tripId, v.upcomingStopId) for v in vehicles if v.tripId and v.upcomingStopId
    ]
    scheduled_map = lookup_scheduled_arrivals(trip_stop_pairs)
    if not stop_map and not route_meta and not trip_eps and not scheduled_map:
        return vehicles

    enriched: list[VehicleObservation] = []
    for veh in vehicles:
        stop_name = stop_map.get(veh.upcomingStopId) if veh.upcomingStopId else None
        t_origin, t_dest = trip_eps.get(veh.tripId, (None, None)) if veh.tripId else (None, None)
        r_short, _r_long, r_origin, r_dest = (
            route_meta.get(veh.routeId, ("", "", None, None))
            if veh.routeId
            else ("", "", None, None)
        )
        origin = t_origin or r_origin
        dest = t_dest or r_dest
        service_number = veh.serviceNumber or (r_short if r_short else None)
        scheduled_at = (
            scheduled_map.get((veh.tripId, veh.upcomingStopId))
            if veh.tripId and veh.upcomingStopId
            else None
        )
        if stop_name or origin or dest or scheduled_at or (service_number != veh.serviceNumber):
            enriched.append(
                veh.model_copy(
                    update={
                        "upcomingStopName": stop_name or veh.upcomingStopName,
                        "routeOrigin": origin or veh.routeOrigin,
                        "routeDestination": dest or veh.routeDestination,
                        "serviceNumber": service_number,
                        "scheduledArrivalAt": scheduled_at or veh.scheduledArrivalAt,
                    }
                )
            )
        else:
            enriched.append(veh)
    return enriched


@router.get("/status", response_model=FeedStatusResponse)
async def get_feed_status(force_refresh: bool = Query(default=False)) -> FeedStatusResponse:
    """Return live GPS feed health and freshness counters."""
    snapshot = await feed_cache.get_live_vehicles(force_refresh=force_refresh)
    return snapshot.status


@router.get("/feed/health", response_model=FeedHealthReport)
async def get_feed_health() -> FeedHealthReport:
    """Return operational metrics, failover counts, and circuit breaker state."""
    return await feed_cache.get_health_report()


@router.get("/trip-updates", response_model=TripUpdatesResponse)
async def get_trip_updates(limit: int = Query(default=500, ge=1, le=2000)) -> TripUpdatesResponse:
    """Return cached normalized APSRTC trip arrival updates and delay estimates."""
    return await feed_cache.get_trip_updates_summary(limit=limit)


@router.get("/vehicles", response_model=VehiclesResponse)
async def get_live_vehicles(
    freshness: GpsFreshness | None = Query(
        default=None, description="Optional GPS freshness filter"
    ),
    force_refresh: bool = Query(default=False, description="Bypass TTL/cooldown for immediate reconnect"),
) -> VehiclesResponse:
    """Return cached normalized APSRTC vehicle positions enriched cleanly once per snapshot."""
    global _ENRICHED_CACHE_KEY, _ENRICHED_CACHE_LIST

    snapshot = await feed_cache.get_live_vehicles(force_refresh=force_refresh)
    first_id = snapshot.vehicles[0].vehicleId if snapshot.vehicles else ""
    cache_key = (
        settings.database_url,
        snapshot.status.lastSuccessAt,
        snapshot.status.sourceUrl,
        len(snapshot.vehicles),
        first_id,
    )

    if _ENRICHED_CACHE_KEY == cache_key and len(_ENRICHED_CACHE_LIST) == len(snapshot.vehicles):
        # Preserve dynamic freshness transitions on cached vehicles without re-querying SQLite.
        enriched_all = [
            cached_v.model_copy(update={"freshness": raw_v.freshness})
            if cached_v.freshness != raw_v.freshness
            else cached_v
            for cached_v, raw_v in zip(_ENRICHED_CACHE_LIST, snapshot.vehicles)
        ]
    else:
        enriched_all = await asyncio.to_thread(enrich_with_gtfs, snapshot.vehicles)
        _ENRICHED_CACHE_KEY = cache_key
        _ENRICHED_CACHE_LIST = enriched_all

    base_list = (
        enriched_all
        if freshness is None
        else [veh for veh in enriched_all if veh.freshness == freshness]
    )
    return VehiclesResponse(status=snapshot.status, vehicles=base_list)
