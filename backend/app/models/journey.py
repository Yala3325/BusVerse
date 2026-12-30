"""Pydantic models for Nearby Stops, Stop Arrivals, Availability Classification, and Journey Planning."""

from typing import Literal

from pydantic import BaseModel

AvailabilityStatus = Literal[
    "LIVE_APPROACHING",
    "SCHEDULED",
    "SCHEDULED_UNCONFIRMED",
    "DELAYED",
    "TRACKING_UNAVAILABLE",
    "PASSED_BOARDING_STOP",
    "COMPLETED",
    "CANCELLED",
    "UNVERIFIED",
]

RejectionReasonCode = Literal[
    "WRONG_DIRECTION",
    "SOURCE_NOT_SERVED",
    "DESTINATION_NOT_SERVED",
    "INVALID_SERVICE_DATE",
    "BOARDING_NOT_ALLOWED",
    "ALREADY_DEPARTED",
    "PASSED_BOARDING_STOP",
    "TRIP_COMPLETED",
    "TRIP_CANCELLED",
    "DUPLICATE_TRIP",
    "STALE_GPS",
    "UNCONFIRMED_OPERATION",
]


class StopSummary(BaseModel):
    """Stop metadata with optional calculated distance from user coordinates."""

    stopId: str
    stopName: str
    latitude: float
    longitude: float
    distanceKm: float | None = None


class StopArrivalItem(BaseModel):
    """Upcoming scheduled or provider-estimated arrival at a bus stop."""

    tripId: str
    routeId: str
    shortName: str
    longName: str
    headsign: str | None
    scheduledArrival: str | None
    scheduledDeparture: str | None
    source: Literal["official_schedule", "provider_estimate"] = "official_schedule"
    liveVehicleId: str | None = None
    providerEtaAt: str | None = None
    delaySeconds: int | None = None


class NearbyStopDetail(BaseModel):
    """Nearby stop paired with upcoming departures/arrivals."""

    stop: StopSummary
    arrivals: list[StopArrivalItem]


class JourneyLeg(BaseModel):
    """Single bus or walking leg within a direct or transfer journey."""

    mode: Literal["bus", "walk"] = "bus"
    routeId: str
    shortName: str
    longName: str
    tripId: str
    fromStopId: str
    fromStopName: str
    toStopId: str
    toStopName: str
    fromStopSequence: int | None = None
    toStopSequence: int | None = None
    departureTime: str | None
    arrivalTime: str | None
    delayedDepartureTime: str | None = None
    durationMinutes: int | None
    stopCount: int
    serviceNumber: str | None = None
    busCategory: str | None = None
    serviceDate: str | None = None
    boardingDate: str | None = None
    availabilityStatus: AvailabilityStatus = "SCHEDULED_UNCONFIRMED"
    scheduleConfirmed: bool = False
    occupancyStatus: str | None = None
    seatsFree: int | None = None
    seatsTotal: int | None = None
    liveVehicleId: str | None = None
    liveRegistration: str | None = None
    liveSpeedKmh: float | None = None
    liveFreshness: str | None = None
    liveObservedAt: str | None = None
    delaySeconds: int | None = None
    everyMinutes: int | None = None
    alternativeRoutes: list[str] = []


class JourneyOption(BaseModel):
    """Direct or transfer APSRTC journey option derived from GTFS or Reclaim planner."""

    kind: Literal["direct", "transfer"]
    label: str | None = None
    totalDurationMinutes: int | None
    transferWaitMinutes: int | None = None
    walkMinutes: int | None = None
    rideMinutes: int | None = None
    availabilityStatus: AvailabilityStatus = "SCHEDULED_UNCONFIRMED"
    scheduleConfirmed: bool = False
    legs: list[JourneyLeg]
    scheduleSource: str = "official_schedule"


class JourneySearchCounts(BaseModel):
    """Strict separated passenger-facing availability counts."""

    liveApproachingCount: int = 0
    upcomingScheduledCount: int = 0
    unconfirmedTimetableCount: int = 0
    connectingCount: int = 0
    directTotalCount: int = 0


class RejectedTripDiagnostic(BaseModel):
    """Development diagnostic record explaining why a candidate trip was filtered."""

    tripId: str
    routeId: str | None = None
    reason: RejectionReasonCode
    detail: str | None = None


class JourneyDiagnostics(BaseModel):
    """Development-only audit summary for journey candidate filtering."""

    totalRawCandidates: int = 0
    selectedOriginStopIds: list[str] = []
    selectedDestinationStopIds: list[str] = []
    tripsServingBothStops: int = 0
    wrongDirectionExcluded: int = 0
    invalidDateExcluded: int = 0
    boardingRestrictedExcluded: int = 0
    passedBoardingStopExcluded: int = 0
    alreadyDepartedExcluded: int = 0
    completedExcluded: int = 0
    cancelledExcluded: int = 0
    duplicatesExcluded: int = 0
    staleGpsCount: int = 0
    validLiveMatches: int = 0
    scheduledConfirmedCount: int = 0
    unconfirmedCount: int = 0
    finalDirectCount: int = 0
    finalConnectingCount: int = 0
    rejectedSamples: list[RejectedTripDiagnostic] = []


class JourneySearchResponse(BaseModel):
    """Full categorized journey search response with honest counts and separated sections."""

    journeyDate: str
    searchTimeIst: str
    calendarReliability: str = "single_daily_unconfirmed"
    directOptions: list[JourneyOption]
    transferOptions: list[JourneyOption]
    counts: JourneySearchCounts
    attribution: str = "APSRTC GTFS & Live Track via reclaim.city (ODbL v1.0 / DbCL v1.0)"
    diagnostics: JourneyDiagnostics | None = None


class NearbyBusItem(BaseModel):
    """Live bus ranked by Haversine distance from a reference coordinate."""

    distanceKm: float
    vehicleId: str
    registrationNumber: str | None
    serviceNumber: str | None
    routeId: str | None
    busCategory: str
    speedKmh: float | None
    freshness: str
    observedAt: str | None
    latitude: float
    longitude: float
