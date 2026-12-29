"""Live APSRTC GTFS-RT polling, normalization, freshness classification, and ephemeral cache."""

import asyncio
import math
import time
from datetime import datetime, timezone
from typing import Any

import httpx

from app.core.config import settings
from app.models.live import (
    BusCategory,
    FeedStatusResponse,
    GpsFreshness,
    VehicleObservation,
    VehiclesResponse,
)

FRESH_THRESHOLD_SECONDS = 120
STALE_THRESHOLD_SECONDS = 600

# Generous South/Central India bounds covering APSRTC intrastate and interstate corridors.
MIN_LAT, MAX_LAT = 8.0, 25.0
MIN_LON, MAX_LON = 73.0, 89.0

CATEGORY_KEYWORDS: tuple[tuple[str, BusCategory], ...] = (
    ("PALLEVELUGU", "pallevelugu"),
    ("SUPER LUXURY", "super_luxury"),
    ("ULTRA DELUXE", "ultra_deluxe"),
    ("AMARAVATHI", "amaravathi"),
    ("GARUDA", "garuda"),
    ("INDRA", "indra"),
    ("ELECTRIC", "electric"),
    ("EV ", "electric"),
    ("EXPRESS", "express"),
)


def _epoch_to_iso(epoch_seconds: float) -> str:
    return datetime.fromtimestamp(epoch_seconds, tz=timezone.utc).isoformat()


def _parse_epoch(raw_value: Any) -> float | None:
    if raw_value is None:
        return None
    try:
        parsed = float(raw_value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed) or parsed <= 0:
        return None
    return parsed


def _is_valid_coordinate(lat: Any, lon: Any) -> bool:
    if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
        return False
    if not (math.isfinite(lat) and math.isfinite(lon)):
        return False
    if lat == 0.0 and lon == 0.0:
        return False
    return MIN_LAT <= lat <= MAX_LAT and MIN_LON <= lon <= MAX_LON


def map_bus_category(raw_info: dict[str, Any] | None) -> BusCategory:
    """Map verified vehicles_info metadata to an APSRTC category without guessing."""
    if not isinstance(raw_info, dict):
        return "unclassified"

    if raw_info.get("electric") is True:
        return "electric"

    candidate_fields = [
        raw_info.get("service"),
        raw_info.get("bus_type"),
        raw_info.get("type"),
        raw_info.get("category"),
        raw_info.get("service_type"),
        raw_info.get("coach"),
    ]
    joined = " ".join(str(val).upper() for val in candidate_fields if val)
    for keyword, category in CATEGORY_KEYWORDS:
        if keyword in joined:
            return category
    return "unclassified"


def classify_freshness(
    observed_epoch: float | None,
    reference_epoch: float,
    has_valid_coords: bool,
) -> GpsFreshness:
    """Classify GPS observation as fresh, stale, or unavailable."""
    if not has_valid_coords or observed_epoch is None:
        return "unavailable"
    age_seconds = reference_epoch - observed_epoch
    if age_seconds < -120:
        return "unavailable"
    if age_seconds <= FRESH_THRESHOLD_SECONDS:
        return "fresh"
    if age_seconds <= STALE_THRESHOLD_SECONDS:
        return "stale"
    return "unavailable"


def _index_trip_updates(trip_updates_payload: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """Index trip updates by tripId and vehicleId for O(1) lookup."""
    indexed: dict[str, dict[str, Any]] = {}
    if not isinstance(trip_updates_payload, dict):
        return indexed

    for entity in trip_updates_payload.get("entity", []):
        tu = entity.get("tripUpdate") if isinstance(entity, dict) else None
        if not isinstance(tu, dict):
            continue
        stop_updates = tu.get("stopTimeUpdate")
        if not isinstance(stop_updates, list) or not stop_updates:
            continue

        first_stop = stop_updates[0] if isinstance(stop_updates[0], dict) else None
        if not first_stop:
            continue

        arrival = first_stop.get("arrival") if isinstance(first_stop.get("arrival"), dict) else {}
        summary = {
            "stopId": str(first_stop["stopId"]) if first_stop.get("stopId") is not None else None,
            "delay": arrival.get("delay") if isinstance(arrival.get("delay"), int) else None,
            "etaEpoch": _parse_epoch(arrival.get("time")),
        }

        trip = tu.get("trip") if isinstance(tu.get("trip"), dict) else {}
        vehicle = tu.get("vehicle") if isinstance(tu.get("vehicle"), dict) else {}
        if trip.get("tripId"):
            indexed[f"trip:{trip['tripId']}"] = summary
        if vehicle.get("id"):
            indexed[f"veh:{vehicle['id']}"] = summary
    return indexed


def _index_vehicles_info(info_payload: Any) -> dict[str, dict[str, Any]]:
    """Support vehicles_info.json keyed under 'v' (Stage 2 observed), 'vehicles', or root dict."""
    if not isinstance(info_payload, dict):
        return {}
    if isinstance(info_payload.get("v"), dict):
        return info_payload["v"]
    if isinstance(info_payload.get("vehicles"), dict):
        return info_payload["vehicles"]
    return {k: v for k, v in info_payload.items() if isinstance(v, dict)}


def normalize_feeds(
    positions_payload: dict[str, Any],
    trip_updates_payload: dict[str, Any] | None = None,
    vehicles_info_payload: dict[str, Any] | None = None,
    status_payload: dict[str, Any] | None = None,
    now_epoch: float | None = None,
    source_url: str = "",
) -> VehiclesResponse:
    """Normalize raw Stage 2 GTFS-RT payloads into BusVerse's strict telemetry contract."""
    reference_epoch = now_epoch if now_epoch is not None else time.time()
    received_iso = _epoch_to_iso(reference_epoch)

    trip_index = _index_trip_updates(trip_updates_payload)
    info_index = _index_vehicles_info(vehicles_info_payload)

    vehicles: list[VehicleObservation] = []
    fresh_count = 0
    stale_count = 0
    unavailable_count = 0
    newest_fix_epoch: float | None = None

    for entity in positions_payload.get("entity", []):
        if not isinstance(entity, dict):
            continue
        veh_wrap = entity.get("vehicle")
        if not isinstance(veh_wrap, dict):
            continue

        veh_meta = veh_wrap.get("vehicle") if isinstance(veh_wrap.get("vehicle"), dict) else {}
        vehicle_id = str(veh_meta.get("id") or entity.get("id") or "").strip()
        if not vehicle_id:
            continue

        pos = veh_wrap.get("position") if isinstance(veh_wrap.get("position"), dict) else {}
        raw_lat = pos.get("latitude")
        raw_lon = pos.get("longitude")
        valid_coords = _is_valid_coordinate(raw_lat, raw_lon)

        observed_epoch = _parse_epoch(veh_wrap.get("timestamp"))
        freshness = classify_freshness(observed_epoch, reference_epoch, valid_coords)

        if freshness == "fresh":
            fresh_count += 1
        elif freshness == "stale":
            stale_count += 1
        else:
            unavailable_count += 1

        if observed_epoch is not None and (newest_fix_epoch is None or observed_epoch > newest_fix_epoch):
            newest_fix_epoch = observed_epoch

        bearing = pos.get("bearing")
        bearing_val = float(bearing) if isinstance(bearing, (int, float)) and math.isfinite(bearing) else None

        speed_ms = pos.get("speed")
        speed_kmh = (
            round(float(speed_ms) * 3.6, 1)
            if isinstance(speed_ms, (int, float)) and math.isfinite(speed_ms) and speed_ms >= 0
            else None
        )

        trip_meta = veh_wrap.get("trip") if isinstance(veh_wrap.get("trip"), dict) else {}
        trip_id = str(trip_meta["tripId"]) if trip_meta.get("tripId") else None
        route_id = str(trip_meta["routeId"]) if trip_meta.get("routeId") else None

        info_row = info_index.get(vehicle_id)
        raw_service_num = (
            info_row.get("route")
            or info_row.get("service_number")
            or info_row.get("route_number")
            if isinstance(info_row, dict)
            else None
        )
        service_number = str(raw_service_num).strip() if raw_service_num else None
        ac_val = info_row.get("ac") if isinstance(info_row, dict) and isinstance(info_row.get("ac"), bool) else None
        low_floor_val = (
            info_row.get("low_floor")
            if isinstance(info_row, dict) and isinstance(info_row.get("low_floor"), bool)
            else None
        )
        operator_val = (
            str(info_row["operator"]).strip()
            if isinstance(info_row, dict) and info_row.get("operator")
            else None
        )
        veh_status_val = (
            str(info_row["status"]).strip()
            if isinstance(info_row, dict) and info_row.get("status")
            else None
        )
        depot_val = str(info_row["depot"]).strip() if isinstance(info_row, dict) and info_row.get("depot") else None

        tu_match = (trip_index.get(f"trip:{trip_id}") if trip_id else None) or trip_index.get(
            f"veh:{vehicle_id}"
        )
        eta_iso = _epoch_to_iso(tu_match["etaEpoch"]) if tu_match and tu_match["etaEpoch"] else None
        next_stop_name_hint = (
            str(info_row["next_stop"]).strip()
            if isinstance(info_row, dict) and info_row.get("next_stop")
            else None
        )
        if not eta_iso and isinstance(info_row, dict) and info_row.get("next_stop_at"):
            parsed_info_eta = _parse_epoch(info_row.get("next_stop_at"))
            if parsed_info_eta:
                eta_iso = _epoch_to_iso(parsed_info_eta)

        reg_raw = veh_meta.get("licensePlate") or veh_meta.get("label")
        registration = str(reg_raw).strip() if reg_raw else None

        vehicles.append(
            VehicleObservation(
                vehicleId=vehicle_id,
                registrationNumber=registration,
                tripId=trip_id,
                routeId=route_id,
                serviceNumber=service_number,
                busCategory=map_bus_category(info_row),
                ac=ac_val,
                lowFloor=low_floor_val,
                operator=operator_val,
                vehicleStatus=veh_status_val,
                depot=depot_val,
                latitude=float(raw_lat) if valid_coords else None,
                longitude=float(raw_lon) if valid_coords else None,
                bearing=bearing_val,
                speedKmh=speed_kmh,
                observedAt=_epoch_to_iso(observed_epoch) if observed_epoch is not None else None,
                receivedAt=received_iso,
                freshness=freshness,
                currentStatus=str(veh_wrap["currentStatus"]) if veh_wrap.get("currentStatus") else None,
                currentStopSequence=(
                    veh_wrap["currentStopSequence"]
                    if isinstance(veh_wrap.get("currentStopSequence"), int)
                    else None
                ),
                upcomingStopId=(
                    str(veh_wrap["stopId"])
                    if veh_wrap.get("stopId") is not None
                    else (tu_match["stopId"] if tu_match else None)
                ),
                upcomingStopName=next_stop_name_hint,
                upcomingStopDelaySec=tu_match["delay"] if tu_match else None,
                upcomingEtaAt=eta_iso,
                etaSource="provider_estimate" if (eta_iso or (tu_match and tu_match["delay"] is not None)) else None,
            )
        )

    reported_count = (
        status_payload.get("vehicles")
        if isinstance(status_payload, dict) and isinstance(status_payload.get("vehicles"), int)
        else len(vehicles)
    )
    newest_age = (
        max(0, int(reference_epoch - newest_fix_epoch))
        if newest_fix_epoch is not None
        else None
    )

    state = "online" if fresh_count > 0 else ("degraded" if vehicles else "unavailable")
    status = FeedStatusResponse(
        state=state,
        sourceUrl=source_url,
        lastCheckedAt=received_iso,
        lastSuccessAt=received_iso,
        reportedVehicleCount=reported_count,
        freshVehicleCount=fresh_count,
        staleVehicleCount=stale_count,
        unavailableVehicleCount=unavailable_count,
        newestFixAgeSeconds=newest_age,
        message=None if vehicles else "Upstream feed returned zero vehicle observations.",
    )
    return VehiclesResponse(status=status, vehicles=vehicles)


class EphemeralFeedCache:
    """In-memory TTL cache polling APSRTC upstream feeds safely every 15-30s."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._cached: VehiclesResponse | None = None
        self._cached_at_monotonic: float = 0.0
        self._last_success_iso: str | None = None

    def clear(self) -> None:
        """Reset cached snapshot (primarily for deterministic testing)."""
        self._cached = None
        self._cached_at_monotonic = 0.0

    async def get_live_vehicles(self, force_refresh: bool = False) -> VehiclesResponse:
        """Return cached vehicles if fresh within TTL, otherwise poll upstream feeds."""
        now_mono = time.monotonic()
        ttl = settings.upstream_poll_interval_seconds
        if not force_refresh and self._cached is not None and (now_mono - self._cached_at_monotonic) < ttl:
            return self._cached

        async with self._lock:
            now_mono = time.monotonic()
            if not force_refresh and self._cached is not None and (now_mono - self._cached_at_monotonic) < ttl:
                return self._cached

            try:
                async with httpx.AsyncClient(timeout=settings.upstream_timeout_seconds) as client:
                    pos_resp, tu_resp, info_resp, status_resp = await asyncio.gather(
                        client.get(settings.apsrtc_vehicles_url),
                        client.get(settings.apsrtc_trip_updates_url),
                        client.get(settings.apsrtc_vehicles_info_url),
                        client.get(settings.apsrtc_status_url),
                        return_exceptions=True,
                    )

                if isinstance(pos_resp, Exception) or pos_resp.status_code != 200:
                    raise RuntimeError("Primary vehicle_positions feed unavailable")

                positions_json = pos_resp.json()
                tu_json = (
                    tu_resp.json()
                    if not isinstance(tu_resp, Exception) and tu_resp.status_code == 200
                    else None
                )
                info_json = (
                    info_resp.json()
                    if not isinstance(info_resp, Exception) and info_resp.status_code == 200
                    else None
                )
                status_json = (
                    status_resp.json()
                    if not isinstance(status_resp, Exception) and status_resp.status_code == 200
                    else None
                )

                normalized = normalize_feeds(
                    positions_payload=positions_json,
                    trip_updates_payload=tu_json,
                    vehicles_info_payload=info_json,
                    status_payload=status_json,
                    source_url=settings.apsrtc_vehicles_url,
                )
                self._cached = normalized
                self._cached_at_monotonic = time.monotonic()
                self._last_success_iso = normalized.status.lastSuccessAt
                return normalized
            except Exception as exc:
                checked_iso = _epoch_to_iso(time.time())
                unavailable_status = FeedStatusResponse(
                    state="unavailable",
                    sourceUrl=settings.apsrtc_vehicles_url,
                    lastCheckedAt=checked_iso,
                    lastSuccessAt=self._last_success_iso,
                    reportedVehicleCount=0,
                    freshVehicleCount=0,
                    staleVehicleCount=0,
                    unavailableVehicleCount=0,
                    newestFixAgeSeconds=None,
                    message=f"Live GPS feed unavailable ({exc.__class__.__name__}).",
                )
                # Never fabricate vehicles when upstream is unreachable.
                return VehiclesResponse(status=unavailable_status, vehicles=[])


feed_cache = EphemeralFeedCache()
