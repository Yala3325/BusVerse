"""Live APSRTC telemetry endpoints backed by ephemeral TTL caching and GTFS enrichment."""

from fastapi import APIRouter, Query

from app.models.live import FeedStatusResponse, GpsFreshness, VehicleObservation, VehiclesResponse
from app.services.feed_poller import feed_cache
from app.services.gtfs_queries import enrich_live_vehicle_metadata, lookup_scheduled_arrivals

router = APIRouter(prefix="/api/v1", tags=["live"])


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
async def get_feed_status() -> FeedStatusResponse:
    """Return live GPS feed health and freshness counters."""
    snapshot = await feed_cache.get_live_vehicles()
    return snapshot.status


@router.get("/vehicles", response_model=VehiclesResponse)
async def get_live_vehicles(
    freshness: GpsFreshness | None = Query(
        default=None, description="Optional GPS freshness filter"
    ),
) -> VehiclesResponse:
    """Return cached normalized APSRTC vehicle positions enriched with GTFS stop/route names."""
    snapshot = await feed_cache.get_live_vehicles()
    base_list = (
        snapshot.vehicles
        if freshness is None
        else [veh for veh in snapshot.vehicles if veh.freshness == freshness]
    )
    return VehiclesResponse(status=snapshot.status, vehicles=enrich_with_gtfs(base_list))
