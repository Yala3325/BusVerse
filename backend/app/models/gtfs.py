"""Pydantic response schemas for static GTFS routes, stops, and trip timelines."""

from pydantic import BaseModel


class GtfsAvailabilityResponse(BaseModel):
    """Availability status of the local indexed GTFS static dataset."""

    available: bool
    routeCount: int
    stopCount: int
    tripCount: int
    feedVersion: str | None = None
    calendarReliability: str | None = None
    message: str | None = None


class RouteSummary(BaseModel):
    """Summary metadata for a single APSRTC static GTFS route."""

    routeId: str
    shortName: str
    longName: str
    routeDesc: str
    tripCount: int
    originStop: str | None = None
    destinationStop: str | None = None


class OrderedStop(BaseModel):
    """Scheduled stop entry along a route or trip timeline."""

    stopId: str
    stopName: str
    stopSequence: int
    latitude: float
    longitude: float
    arrivalTime: str | None
    departureTime: str | None


class RouteDetailResponse(BaseModel):
    """Route geometry, ordered stops, and schedule metadata."""

    route: RouteSummary
    sampleTripId: str | None
    headsign: str | None
    geometry: list[list[float]]
    stops: list[OrderedStop]
    scheduleSource: str = "official_schedule"


class BatchShapesRequest(BaseModel):
    """Batch request for verified GTFS road geometries by trip and route IDs."""

    tripIds: list[str] = []
    routeIds: list[str] = []


class BatchShapesResponse(BaseModel):
    """Batch response mapping tripIds and routeIds to [lon, lat] polylines."""

    byTrip: dict[str, list[list[float]]]
    byRoute: dict[str, list[list[float]]]
