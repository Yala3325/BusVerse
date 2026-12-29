"""Unified categorized search across live buses, static routes, and stops/towns."""

from fastapi import APIRouter, Query
from pydantic import BaseModel

from app.api.live import enrich_with_gtfs
from app.models.gtfs import RouteSummary
from app.models.journey import StopSummary
from app.models.live import VehicleObservation
from app.services.feed_poller import feed_cache
from app.services.gtfs_queries import is_gtfs_ready, search_routes
from app.services.journey_service import search_stops
from app.services.reclaim_transit import reclaim_transit_client

router = APIRouter(prefix="/api/v1", tags=["search"])


class UnifiedSearchResponse(BaseModel):
    """Categorized search results spanning live buses, GTFS routes, and bus stops/towns."""

    query: str
    buses: list[VehicleObservation]
    routes: list[RouteSummary]
    stops: list[StopSummary]


@router.get("/search", response_model=UnifiedSearchResponse)
async def unified_search(
    q: str = Query(..., min_length=1, description="Bus, service, route, town, or stop query"),
    limit: int = Query(default=8, ge=1, le=20),
) -> UnifiedSearchResponse:
    """Search across live APSRTC vehicles, GTFS routes, and stops/towns simultaneously."""
    needle = q.strip().lower()
    snapshot = await feed_cache.get_live_vehicles()

    enriched_vehicles = enrich_with_gtfs(snapshot.vehicles)
    matching_buses: list[VehicleObservation] = []
    for bus in enriched_vehicles:
        haystack = (
            bus.registrationNumber,
            bus.serviceNumber,
            bus.routeOrigin,
            bus.routeDestination,
            bus.depot,
            bus.upcomingStopName,
        )
        if any(field and needle in field.lower() for field in haystack):
            matching_buses.append(bus)
            if len(matching_buses) >= limit:
                break

    routes = search_routes(query=q, limit=limit) if is_gtfs_ready() else []
    stops = search_stops(query=q, limit=limit) if is_gtfs_ready() else []

    if not stops and not is_gtfs_ready():
        remote = await reclaim_transit_client.get_json(
            "/stops", {"system": "apsrtc", "q": q.strip(), "limit": limit}
        )
        if remote and isinstance(remote.get("places"), list):
            for p in remote["places"]:
                if not isinstance(p, dict) or p.get("lat") is None or p.get("lon") is None:
                    continue
                stop_ids = p.get("stop_ids") if isinstance(p.get("stop_ids"), list) else []
                stops.append(
                    StopSummary(
                        stopId=str(stop_ids[0]) if stop_ids else str(p.get("name", "")),
                        stopName=str(p.get("name", "")),
                        latitude=float(p["lat"]),
                        longitude=float(p["lon"]),
                    )
                )

    return UnifiedSearchResponse(
        query=q.strip(),
        buses=matching_buses,
        routes=routes,
        stops=stops,
    )
