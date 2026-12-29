"""Static GTFS route explorer, stop timeline, and live trip-matching endpoints."""

from fastapi import APIRouter, HTTPException, Query

from app.models.gtfs import (
    BatchShapesRequest,
    BatchShapesResponse,
    GtfsAvailabilityResponse,
    RouteDetailResponse,
    RouteSummary,
)
from app.services.gtfs_queries import (
    get_batch_shapes,
    get_gtfs_status,
    get_route_detail,
    get_trip_detail,
    search_routes,
)

router = APIRouter(prefix="/api/v1", tags=["routes"])


@router.get("/gtfs/status", response_model=GtfsAvailabilityResponse)
def gtfs_status() -> GtfsAvailabilityResponse:
    """Return local static GTFS database readiness and counts."""
    return get_gtfs_status()


@router.get("/routes", response_model=list[RouteSummary])
def list_routes(
    q: str = Query(default="", description="Search by route number, route name, city, or stop"),
    limit: int = Query(default=30, ge=1, le=100),
) -> list[RouteSummary]:
    """Search APSRTC GTFS routes by route, stop, or city."""
    return search_routes(query=q, limit=limit)


@router.get("/routes/{route_id}", response_model=RouteDetailResponse)
def route_detail(route_id: str) -> RouteDetailResponse:
    """Return route shape geometry and ordered stop schedule."""
    detail = get_route_detail(route_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Route not found or GTFS dataset not imported.")
    return detail


@router.get("/shapes/batch", response_model=BatchShapesResponse)
def batch_shapes_get(
    trip_ids: str = Query(default="", description="Comma-separated GTFS trip IDs"),
    route_ids: str = Query(default="", description="Comma-separated GTFS route IDs"),
) -> BatchShapesResponse:
    """Return cached GTFS polylines for visible moving buses via GET (cacheable, no preflight)."""
    trips = [x.strip() for x in trip_ids.split(",") if x.strip()]
    routes = [x.strip() for x in route_ids.split(",") if x.strip()]
    by_trip, by_route = get_batch_shapes(trips, routes)
    return BatchShapesResponse(byTrip=by_trip, byRoute=by_route)


@router.post("/shapes/batch", response_model=BatchShapesResponse)
def batch_shapes(payload: BatchShapesRequest) -> BatchShapesResponse:
    """Return cached GTFS polylines for visible moving buses in one round trip."""
    by_trip, by_route = get_batch_shapes(payload.tripIds, payload.routeIds)
    return BatchShapesResponse(byTrip=by_trip, byRoute=by_route)


@router.get("/trips/{trip_id}", response_model=RouteDetailResponse)
def trip_detail(trip_id: str) -> RouteDetailResponse:
    """Match a live vehicle trip_id to its GTFS route geometry and ordered stops."""
    detail = get_trip_detail(trip_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Trip not found or GTFS dataset not imported.")
    return detail


@router.get("/shapes/batch", response_model=BatchShapesResponse)
def batch_shapes_get(
    trip_ids: str = Query(default="", description="Comma-separated GTFS trip IDs"),
    route_ids: str = Query(default="", description="Comma-separated GTFS route IDs"),
) -> BatchShapesResponse:
    """Return cached GTFS polylines for visible moving buses via GET (cacheable, no preflight)."""
    trips = [x.strip() for x in trip_ids.split(",") if x.strip()]
    routes = [x.strip() for x in route_ids.split(",") if x.strip()]
    by_trip, by_route = get_batch_shapes(trips, routes)
    return BatchShapesResponse(byTrip=by_trip, byRoute=by_route)


@router.post("/shapes/batch", response_model=BatchShapesResponse)
def batch_shapes(payload: BatchShapesRequest) -> BatchShapesResponse:
    """Return cached GTFS polylines for visible moving buses in one round trip."""
    by_trip, by_route = get_batch_shapes(payload.tripIds, payload.routeIds)
    return BatchShapesResponse(byTrip=by_trip, byRoute=by_route)
