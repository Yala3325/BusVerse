"""Pydantic models for normalized APSRTC live GPS telemetry and fault-tolerant feed health."""

from typing import Literal

from pydantic import BaseModel

GpsFreshness = Literal["fresh", "stale", "unavailable"]
FeedState = Literal["online", "degraded", "unavailable"]
FeedSourceKind = Literal["primary", "failover", "cache", "none"]
CircuitState = Literal["closed", "open", "half_open"]
EtaSource = Literal["official_schedule", "provider_estimate", "ml_prediction"]
BusCategory = Literal[
    "pallevelugu",
    "express",
    "ultra_deluxe",
    "super_luxury",
    "indra",
    "garuda",
    "garuda_plus",
    "amaravathi",
    "night_rider",
    "metro_express",
    "city_ordinary",
    "vennela",
    "dolphin_cruise",
    "metro_luxury",
    "electric",
    "unclassified",
]


class FeedStatusResponse(BaseModel):
    """Health and freshness summary for the live APSRTC feed."""

    state: FeedState
    sourceUrl: str
    activeSource: FeedSourceKind = "none"
    usingCachedSnapshot: bool = False
    consecutiveFailures: int = 0
    circuitState: CircuitState = "closed"
    retryInSeconds: int | None = None
    lastErrorCode: str | None = None
    lastCheckedAt: str
    lastSuccessAt: str | None
    reportedVehicleCount: int | None
    freshVehicleCount: int
    staleVehicleCount: int
    unavailableVehicleCount: int
    newestFixAgeSeconds: int | None
    message: str | None


class FeedHealthReport(BaseModel):
    """Operational telemetry for the centralized APSRTC feed manager."""

    status: FeedStatusResponse
    primaryUrl: str
    fallbackUrl: str | None
    pollIntervalSeconds: int
    totalPolls: int
    successfulPolls: int
    failedPolls: int
    failoverActivations: int
    validationRejections: int
    preservedCacheHits: int
    lastLatencyMs: int | None
    lastRecoveryAt: str | None
    hasPreservedSnapshot: bool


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
    startDate: str | None = None
    scheduleRelationship: str | None = None
    occupancyStatus: str | None = None
    seatsFree: int | None = None
    seatsTotal: int | None = None
    isPassengerService: bool = True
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


class TripUpdateItem(BaseModel):
    """Normalized GTFS-RT arrival prediction, cancellation, skip, and delay record."""

    tripId: str | None
    startDate: str | None = None
    scheduleRelationship: str | None = None
    vehicleId: str | None
    upcomingStopId: str | None
    delaySeconds: int | None
    etaAt: str | None
    skippedStopIds: list[str] = []
    skippedStopSequences: list[int] = []


class TripUpdatesResponse(BaseModel):
    """Cached APSRTC trip-updates response with feed status."""

    status: FeedStatusResponse
    count: int
    updates: list[TripUpdateItem]

