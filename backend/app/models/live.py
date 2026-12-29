"""Pydantic models for normalized APSRTC live GPS telemetry and feed health."""

from typing import Literal

from pydantic import BaseModel

GpsFreshness = Literal["fresh", "stale", "unavailable"]
FeedState = Literal["online", "degraded", "unavailable"]
EtaSource = Literal["official_schedule", "provider_estimate", "ml_prediction"]
BusCategory = Literal[
    "pallevelugu",
    "express",
    "super_luxury",
    "ultra_deluxe",
    "indra",
    "garuda",
    "amaravathi",
    "electric",
    "unclassified",
]


class FeedStatusResponse(BaseModel):
    """Health and freshness summary for the live APSRTC feed."""

    state: FeedState
    sourceUrl: str
    lastCheckedAt: str
    lastSuccessAt: str | None
    reportedVehicleCount: int | None
    freshVehicleCount: int
    staleVehicleCount: int
    unavailableVehicleCount: int
    newestFixAgeSeconds: int | None
    message: str | None


class VehicleObservation(BaseModel):
    """Normalized live vehicle observation with explicit nullable fields."""

    vehicleId: str
    registrationNumber: str | None
    tripId: str | None
    routeId: str | None
    serviceNumber: str | None
    busCategory: BusCategory
    ac: bool | None
    lowFloor: bool | None = None
    operator: str | None = None
    vehicleStatus: str | None = None
    depot: str | None
    latitude: float | None
    longitude: float | None
    bearing: float | None
    speedKmh: float | None
    observedAt: str | None
    receivedAt: str
    freshness: GpsFreshness
    currentStatus: str | None
    currentStopSequence: int | None
    upcomingStopId: str | None
    upcomingStopName: str | None = None
    routeOrigin: str | None = None
    routeDestination: str | None = None
    upcomingStopDelaySec: int | None
    scheduledArrivalAt: str | None = None
    upcomingEtaAt: str | None
    etaSource: EtaSource | None


class VehiclesResponse(BaseModel):
    """Combined live vehicles payload with feed health metadata."""

    status: FeedStatusResponse
    vehicles: list[VehicleObservation]
