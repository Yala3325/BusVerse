"""Pydantic models for Nearby Stops, Stop Arrivals, and Source-to-Destination Journey Planning."""

from typing import Literal

from pydantic import BaseModel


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
    departureTime: str | None
    arrivalTime: str | None
    durationMinutes: int | None
    stopCount: int
    serviceNumber: str | None = None
    busCategory: str | None = None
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
    legs: list[JourneyLeg]
    scheduleSource: str = "official_schedule"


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
