"""Fault-tolerant APSRTC GTFS-RT polling, validation, failover, and shared caching."""

import asyncio
import json
import logging
import math
import os
import random
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from app.core.config import settings
from app.models.live import (
    BusCategory,
    CircuitState,
    FeedHealthReport,
    FeedSourceKind,
    FeedStatusResponse,
    GpsFreshness,
    TripUpdateItem,
    TripUpdatesResponse,
    VehicleObservation,
    VehiclesResponse,
)

logger = logging.getLogger("busverse.feed")

FRESH_THRESHOLD_SECONDS = 120
STALE_THRESHOLD_SECONDS = 600
AUX_CACHE_MAX_AGE_SECONDS = 300
RETRYABLE_STATUS_CODES = frozenset({408, 425, 429, 500, 502, 503, 504})

# Generous South/Central India bounds covering APSRTC intrastate and interstate corridors.
MIN_LAT, MAX_LAT = 8.0, 25.0
MIN_LON, MAX_LON = 73.0, 89.0

CATEGORY_KEYWORDS: tuple[tuple[str, BusCategory], ...] = (
    ("GARUDA PLUS", "garuda_plus"),
    ("GARUDA-PLUS", "garuda_plus"),
    ("GARUDA", "garuda"),
    ("AMARAVATHI", "amaravathi"),
    ("AMARAVATI", "amaravathi"),
    ("VENNELA", "vennela"),
    ("DOLPHIN CRUISE", "dolphin_cruise"),
    ("DOLPHIN", "dolphin_cruise"),
    ("INDRA", "indra"),
    ("METRO LUXURY", "metro_luxury"),
    ("GREEN METRO", "metro_luxury"),
    ("METRO EXPRESS", "metro_express"),
    ("METRO DELUXE", "metro_express"),
    ("CITY ORDINARY", "city_ordinary"),
    ("NIGHT RIDER", "night_rider"),
    ("NIGHTRIDER", "night_rider"),
    ("SUPER LUXURY", "super_luxury"),
    ("SUPERLUXURY", "super_luxury"),
    ("ULTRA DELUXE", "ultra_deluxe"),
    ("DELUXE", "ultra_deluxe"),
    ("PALLE VELUGU", "pallevelugu"),
    ("PALLEVELUGU", "pallevelugu"),
    ("TELUGU VELUGU", "pallevelugu"),
    ("GREEN SAPTAGIRI", "electric"),
    ("ELECTRIC", "electric"),
    ("EV ", "electric"),
    ("EXPRESS", "express"),
)


class PayloadValidationError(ValueError):
    """Raised when an upstream GPS payload violates schema or sanity checks."""


class UpstreamFetchError(RuntimeError):
    """Raised when an upstream HTTP request fails with a structured error code."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail


def _log_feed_event(level: int, event: str, **fields: Any) -> None:
    """Emit structured JSON log entries for feed health monitoring."""
    payload = {
        "event": event,
        "ts": _epoch_to_iso(time.time()),
        **{k: v for k, v in fields.items() if v is not None},
    }
    logger.log(level, json.dumps(payload, default=str))


def _epoch_to_iso(epoch_seconds: float) -> str:
    return datetime.fromtimestamp(epoch_seconds, tz=timezone.utc).isoformat()


def _parse_epoch(raw_value: Any) -> float | None:
    if raw_value is None or isinstance(raw_value, bool):
        return None
    if isinstance(raw_value, str):
        stripped = raw_value.strip()
        if not stripped:
            return None
        try:
            parsed = float(stripped)
            if math.isfinite(parsed) and parsed > 0:
                return parsed * 0.001 if parsed > 1e12 else parsed
        except ValueError:
            try:
                iso_dt = datetime.fromisoformat(stripped.replace("Z", "+00:00"))
                if iso_dt.tzinfo is None:
                    iso_dt = iso_dt.replace(tzinfo=timezone.utc)
                return iso_dt.timestamp()
            except ValueError:
                return None
    try:
        parsed = float(raw_value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed) or parsed <= 0:
        return None
    return parsed * 0.001 if parsed > 1e12 else parsed


def _parse_iso_to_epoch(iso_value: str | None) -> float | None:
    if not iso_value:
        return None
    try:
        dt = datetime.fromisoformat(iso_value.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return None


def _is_valid_coordinate(lat: Any, lon: Any) -> bool:
    if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
        return False
    if isinstance(lat, bool) or isinstance(lon, bool):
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
    """Index trip updates (delays, CANCELED trips, SKIPPED stops, startDate, per-stop ETA) by trip/date/vehicle."""
    indexed: dict[str, dict[str, Any]] = {}
    if not isinstance(trip_updates_payload, dict):
        return indexed

    entities = trip_updates_payload.get("entity")
    if not isinstance(entities, list):
        return indexed

    for entity in entities:
        tu = entity.get("tripUpdate") if isinstance(entity, dict) else None
        if not isinstance(tu, dict):
            continue

        trip = tu.get("trip") if isinstance(tu.get("trip"), dict) else {}
        vehicle = tu.get("vehicle") if isinstance(tu.get("vehicle"), dict) else {}
        schedule_rel = str(trip.get("scheduleRelationship") or "SCHEDULED").upper()
        start_date = str(trip["startDate"]).strip() if trip.get("startDate") else None
        trip_id = str(trip["tripId"]).strip() if trip.get("tripId") else None
        vehicle_id = str(vehicle["id"]).strip() if vehicle.get("id") else None

        stop_updates = tu.get("stopTimeUpdate")
        valid_updates = (
            [su for su in stop_updates if isinstance(su, dict)]
            if isinstance(stop_updates, list)
            else []
        )
        if schedule_rel != "CANCELED" and not valid_updates:
            continue

        skipped_stops: list[str] = []
        skipped_sequences: list[int] = []
        by_stop: dict[str, dict[str, Any]] = {}
        by_seq: dict[int, dict[str, Any]] = {}
        first_scheduled: dict[str, Any] | None = None

        for su in valid_updates:
            su_rel = str(su.get("scheduleRelationship") or "SCHEDULED").upper()
            sid = str(su["stopId"]).strip() if su.get("stopId") is not None else None
            seq = su.get("stopSequence") if isinstance(su.get("stopSequence"), int) else None
            if su_rel == "SKIPPED":
                if sid:
                    skipped_stops.append(sid)
                if seq is not None:
                    skipped_sequences.append(seq)
                continue

            arrival = su.get("arrival") if isinstance(su.get("arrival"), dict) else {}
            departure = su.get("departure") if isinstance(su.get("departure"), dict) else {}
            delay_val = (
                arrival.get("delay")
                if isinstance(arrival.get("delay"), int)
                else (departure.get("delay") if isinstance(departure.get("delay"), int) else None)
            )
            eta_epoch = _parse_epoch(arrival.get("time")) or _parse_epoch(departure.get("time"))
            entry = {
                "stopId": sid,
                "stopSequence": seq,
                "delay": delay_val,
                "etaEpoch": eta_epoch,
                "scheduleRelationship": su_rel,
            }
            if first_scheduled is None:
                first_scheduled = entry
            if sid and sid not in by_stop:
                by_stop[sid] = entry
            if seq is not None and seq not in by_seq:
                by_seq[seq] = entry

        summary = {
            "stopId": first_scheduled["stopId"] if first_scheduled else None,
            "delay": first_scheduled["delay"] if first_scheduled else None,
            "etaEpoch": first_scheduled["etaEpoch"] if first_scheduled else None,
            "tripId": trip_id,
            "startDate": start_date,
            "scheduleRelationship": schedule_rel,
            "skippedStops": skipped_stops,
            "skippedSequences": skipped_sequences,
            "byStop": by_stop,
            "bySeq": by_seq,
        }

        if trip_id and start_date:
            indexed[f"tripdate:{trip_id}:{start_date}"] = summary
        if trip_id:
            indexed[f"trip:{trip_id}"] = summary
        if vehicle_id:
            indexed[f"veh:{vehicle_id}"] = summary
    return indexed


def _index_vehicles_info(info_payload: Any) -> dict[str, dict[str, Any]]:
    """Support vehicles_info.json keyed under 'v', 'vehicles', or root dict."""
    if not isinstance(info_payload, dict):
        return {}
    if isinstance(info_payload.get("v"), dict):
        return info_payload["v"]
    if isinstance(info_payload.get("vehicles"), dict):
        return info_payload["vehicles"]
    return {k: v for k, v in info_payload.items() if isinstance(v, dict)}


def _validate_positions_structure(positions_payload: Any) -> list[dict[str, Any]]:
    """Ensure GTFS-RT positions payload has valid structure before normalization."""
    if not isinstance(positions_payload, dict):
        raise PayloadValidationError("GTFS-RT payload root must be a JSON object")
    if positions_payload.get("error"):
        raise PayloadValidationError(f"Upstream payload reported error: {positions_payload.get('error')}")
    entities = positions_payload.get("entity")
    if not isinstance(entities, list):
        raise PayloadValidationError("GTFS-RT payload missing 'entity' list")
    return entities


def _extract_rest_records(payload: Any) -> list[dict[str, Any]]:
    """Extract normalized candidate rows from REST failover payloads."""
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if isinstance(payload, dict):
        if payload.get("error"):
            raise PayloadValidationError(f"Failover payload reported error: {payload.get('error')}")
        for key in ("buses", "vehicles", "data", "results"):
            items = payload.get(key)
            if isinstance(items, list):
                return [row for row in items if isinstance(row, dict)]
    raise PayloadValidationError("Failover payload did not match GTFS-RT or REST bus list schema")


def normalize_failover_feeds(
    raw_payload: Any,
    trip_updates_payload: dict[str, Any] | None = None,
    vehicles_info_payload: dict[str, Any] | None = None,
    status_payload: dict[str, Any] | None = None,
    now_epoch: float | None = None,
    source_url: str = "",
) -> VehiclesResponse:
    """Normalize an authorized fallback feed (either GTFS-RT JSON mirror or Reclaim REST buses)."""
    if isinstance(raw_payload, dict) and isinstance(raw_payload.get("entity"), list):
        result = normalize_feeds(
            positions_payload=raw_payload,
            trip_updates_payload=trip_updates_payload,
            vehicles_info_payload=vehicles_info_payload,
            status_payload=status_payload,
            now_epoch=now_epoch,
            source_url=source_url,
        )
        result.status.activeSource = "failover"
        return result

    reference_epoch = now_epoch if now_epoch is not None else time.time()
    received_iso = _epoch_to_iso(reference_epoch)
    feed_age_s = (
        float(raw_payload.get("feed_age_s"))
        if isinstance(raw_payload, dict) and isinstance(raw_payload.get("feed_age_s"), (int, float))
        else 0.0
    )
    records = _extract_rest_records(raw_payload)
    if not records:
        raise PayloadValidationError("Failover endpoint returned zero vehicle records")

    trip_index = _index_trip_updates(trip_updates_payload)
    info_index = _index_vehicles_info(vehicles_info_payload)

    vehicles: list[VehicleObservation] = []
    fresh_count = 0
    stale_count = 0
    unavailable_count = 0
    valid_coord_count = 0
    newest_fix_epoch: float | None = None

    for item in records:
        vehicle_id = str(
            item.get("id")
            or item.get("vehicle_id")
            or item.get("vehicleId")
            or item.get("bus")
            or ""
        ).strip()
        if not vehicle_id:
            continue

        raw_lat = item.get("lat") if item.get("lat") is not None else item.get("latitude")
        raw_lon = (
            item.get("lon")
            if item.get("lon") is not None
            else (item.get("lng") if item.get("lng") is not None else item.get("longitude"))
        )
        try:
            lat_num = float(raw_lat) if raw_lat is not None else None
            lon_num = float(raw_lon) if raw_lon is not None else None
        except (TypeError, ValueError):
            lat_num, lon_num = None, None

        valid_coords = _is_valid_coordinate(lat_num, lon_num)
        if valid_coords:
            valid_coord_count += 1

        observed_epoch = _parse_epoch(
            item.get("timestamp") or item.get("observed_at") or item.get("observedAt") or item.get("ts")
        )
        if observed_epoch is None and isinstance(item.get("fix_age_s"), (int, float)):
            fix_age = max(0.0, float(item["fix_age_s"]))
            observed_epoch = max(1.0, reference_epoch - max(fix_age, feed_age_s))
        freshness = classify_freshness(observed_epoch, reference_epoch, valid_coords)
        if freshness == "fresh":
            fresh_count += 1
        elif freshness == "stale":
            stale_count += 1
        else:
            unavailable_count += 1

        if observed_epoch is not None and (newest_fix_epoch is None or observed_epoch > newest_fix_epoch):
            newest_fix_epoch = observed_epoch

        bearing_raw = item.get("bearing") if item.get("bearing") is not None else item.get("heading")
        bearing_val = (
            float(bearing_raw)
            if isinstance(bearing_raw, (int, float)) and not isinstance(bearing_raw, bool) and math.isfinite(bearing_raw)
            else None
        )

        speed_kmh: float | None = None
        if isinstance(item.get("speed_kmh"), (int, float)) and math.isfinite(item["speed_kmh"]):
            if item["speed_kmh"] >= 0:
                speed_kmh = round(float(item["speed_kmh"]), 1)
        elif isinstance(item.get("speed"), (int, float)) and math.isfinite(item["speed"]):
            if item["speed"] >= 0:
                # GTFS-RT / reclaim REST speed is reported in m/s when <= 45, or km/h if explicitly scaled.
                speed_kmh = round(float(item["speed"]) * 3.6, 1)

        info_row = info_index.get(vehicle_id)
        trip_id = str(item.get("trip_id") or item.get("tripId") or "").strip() or None
        route_id = str(item.get("route_id") or item.get("routeId") or "").strip() or None
        service_number_raw = (
            item.get("route")
            or item.get("service_number")
            or (info_row.get("route") if isinstance(info_row, dict) else None)
        )
        service_number = str(service_number_raw).strip() if service_number_raw else None

        merged_info = {**(info_row or {}), **item}
        tu_match = (trip_index.get(f"trip:{trip_id}") if trip_id else None) or trip_index.get(f"veh:{vehicle_id}")
        eta_iso = _epoch_to_iso(tu_match["etaEpoch"]) if tu_match and tu_match["etaEpoch"] else None

        reg_raw = (
            item.get("license_plate")
            or item.get("licensePlate")
            or item.get("vehicle_number")
            or item.get("label")
            or item.get("bus")
        )
        registration = str(reg_raw).strip() if reg_raw else None

        vehicles.append(
            VehicleObservation(
                vehicleId=vehicle_id,
                registrationNumber=registration,
                tripId=trip_id,
                routeId=route_id,
                serviceNumber=service_number,
                busCategory=map_bus_category(merged_info),
                ac=info_row.get("ac") if isinstance(info_row, dict) and isinstance(info_row.get("ac"), bool) else None,
                lowFloor=info_row.get("low_floor") if isinstance(info_row, dict) and isinstance(info_row.get("low_floor"), bool) else None,
                operator=str(info_row["operator"]).strip() if isinstance(info_row, dict) and info_row.get("operator") else None,
                vehicleStatus=str(info_row["status"]).strip() if isinstance(info_row, dict) and info_row.get("status") else None,
                depot=str(info_row["depot"]).strip() if isinstance(info_row, dict) and info_row.get("depot") else None,
                latitude=lat_num if valid_coords else None,
                longitude=lon_num if valid_coords else None,
                bearing=bearing_val,
                speedKmh=speed_kmh,
                observedAt=_epoch_to_iso(observed_epoch) if observed_epoch is not None else None,
                receivedAt=received_iso,
                freshness=freshness,
                currentStatus=str(item["status"]).strip() if item.get("status") else None,
                currentStopSequence=None,
                upcomingStopId=tu_match["stopId"] if tu_match else None,
                upcomingStopName=None,
                upcomingStopDelaySec=tu_match["delay"] if tu_match else None,
                upcomingEtaAt=eta_iso,
                etaSource="provider_estimate" if (eta_iso or (tu_match and tu_match["delay"] is not None)) else None,
            )
        )

    if valid_coord_count == 0 or newest_fix_epoch is None:
        raise PayloadValidationError("Failover response lacked valid GPS coordinates or timestamps")

    newest_age = max(0, int(reference_epoch - newest_fix_epoch))
    state = "online" if fresh_count > 0 else ("degraded" if vehicles else "unavailable")
    status = FeedStatusResponse(
        state=state,
        sourceUrl=source_url,
        activeSource="failover",
        usingCachedSnapshot=False,
        consecutiveFailures=0,
        circuitState="closed",
        retryInSeconds=None,
        lastErrorCode=None,
        lastCheckedAt=received_iso,
        lastSuccessAt=received_iso,
        reportedVehicleCount=len(vehicles),
        freshVehicleCount=fresh_count,
        staleVehicleCount=stale_count,
        unavailableVehicleCount=unavailable_count,
        newestFixAgeSeconds=newest_age,
        message="Primary feed unavailable; serving verified authorized alternative GPS feed.",
    )
    return VehiclesResponse(status=status, vehicles=vehicles)


def normalize_feeds(
    positions_payload: dict[str, Any],
    trip_updates_payload: dict[str, Any] | None = None,
    vehicles_info_payload: dict[str, Any] | None = None,
    status_payload: dict[str, Any] | None = None,
    now_epoch: float | None = None,
    source_url: str = "",
) -> VehiclesResponse:
    """Normalize raw Stage 2 GTFS-RT payloads into BusVerse's strict telemetry contract."""
    entities = _validate_positions_structure(positions_payload)
    reference_epoch = now_epoch if now_epoch is not None else time.time()
    received_iso = _epoch_to_iso(reference_epoch)

    trip_index = _index_trip_updates(trip_updates_payload)
    info_index = _index_vehicles_info(vehicles_info_payload)

    vehicles: list[VehicleObservation] = []
    fresh_count = 0
    stale_count = 0
    unavailable_count = 0
    newest_fix_epoch: float | None = None

    for entity in entities:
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
        bearing_val = (
            float(bearing)
            if isinstance(bearing, (int, float)) and not isinstance(bearing, bool) and math.isfinite(bearing)
            else None
        )

        speed_ms = pos.get("speed")
        speed_kmh = (
            round(float(speed_ms) * 3.6, 1)
            if isinstance(speed_ms, (int, float)) and not isinstance(speed_ms, bool) and math.isfinite(speed_ms) and speed_ms >= 0
            else None
        )

        trip_meta = veh_wrap.get("trip") if isinstance(veh_wrap.get("trip"), dict) else {}
        trip_id = str(trip_meta["tripId"]).strip() if trip_meta.get("tripId") else None
        route_id = str(trip_meta["routeId"]).strip() if trip_meta.get("routeId") else None
        start_date = str(trip_meta["startDate"]).strip() if trip_meta.get("startDate") else None
        trip_sched_rel = (
            str(trip_meta["scheduleRelationship"]).strip().upper()
            if trip_meta.get("scheduleRelationship")
            else None
        )
        occupancy_raw = veh_wrap.get("occupancyStatus")
        occupancy_status = str(occupancy_raw).strip() if occupancy_raw else None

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
        seats_free_val = (
            info_row.get("seats_free")
            if isinstance(info_row, dict) and isinstance(info_row.get("seats_free"), int)
            else None
        )
        seats_total_val = (
            info_row.get("seats")
            if isinstance(info_row, dict) and isinstance(info_row.get("seats"), int)
            else None
        )

        tu_match = (
            (trip_index.get(f"tripdate:{trip_id}:{start_date}") if trip_id and start_date else None)
            or (trip_index.get(f"trip:{trip_id}") if trip_id else None)
            or trip_index.get(f"veh:{vehicle_id}")
        )
        effective_sched_rel = (
            (tu_match.get("scheduleRelationship") if tu_match else None) or trip_sched_rel
        )
        is_passenger_service = (
            veh_status_val not in {"in_depot", "no_trip"}
            and effective_sched_rel != "CANCELED"
            and not (
                trip_id is None
                and isinstance(info_row, dict)
                and info_row.get("trip") == "none"
            )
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
                startDate=start_date,
                scheduleRelationship=effective_sched_rel,
                occupancyStatus=occupancy_status,
                seatsFree=seats_free_val,
                seatsTotal=seats_total_val,
                isPassengerService=is_passenger_service,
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
        activeSource="primary",
        usingCachedSnapshot=False,
        consecutiveFailures=0,
        circuitState="closed",
        retryInSeconds=None,
        lastErrorCode=None,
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


def build_preserved_snapshot(
    snapshot: VehiclesResponse,
    *,
    now_epoch: float,
    consecutive_failures: int,
    circuit_state: CircuitState,
    retry_in_seconds: int | None,
    last_error_code: str | None,
    last_error_message: str | None,
) -> VehiclesResponse:
    """Re-evaluate freshness using original observedAt timestamps without discarding valid coordinates."""
    checked_iso = _epoch_to_iso(now_epoch)
    fresh_count = 0
    stale_count = 0
    unavailable_count = 0
    newest_fix_epoch: float | None = None
    updated_vehicles: list[VehicleObservation] = []

    for veh in snapshot.vehicles:
        obs_epoch = _parse_iso_to_epoch(veh.observedAt)
        has_coords = veh.latitude is not None and veh.longitude is not None
        freshness = classify_freshness(obs_epoch, now_epoch, has_coords)
        if freshness == "fresh":
            fresh_count += 1
        elif freshness == "stale":
            stale_count += 1
        else:
            unavailable_count += 1
        if obs_epoch is not None and (newest_fix_epoch is None or obs_epoch > newest_fix_epoch):
            newest_fix_epoch = obs_epoch

        if freshness != veh.freshness:
            updated_vehicles.append(veh.model_copy(update={"freshness": freshness}))
        else:
            updated_vehicles.append(veh)

    newest_age = (
        max(0, int(now_epoch - newest_fix_epoch)) if newest_fix_epoch is not None else None
    )
    last_success_epoch = _parse_iso_to_epoch(snapshot.status.lastSuccessAt)
    cache_age_sec = (
        max(0.0, now_epoch - last_success_epoch) if last_success_epoch is not None else 0.0
    )
    within_max_preservation = (
        len(updated_vehicles) > 0
        and cache_age_sec <= settings.preserved_snapshot_max_age_seconds
    )

    state = "degraded" if within_max_preservation else "unavailable"
    status = FeedStatusResponse(
        state=state,
        sourceUrl=snapshot.status.sourceUrl,
        activeSource="cache",
        usingCachedSnapshot=True,
        consecutiveFailures=consecutive_failures,
        circuitState=circuit_state,
        retryInSeconds=retry_in_seconds,
        lastErrorCode=last_error_code,
        lastCheckedAt=checked_iso,
        lastSuccessAt=snapshot.status.lastSuccessAt,
        reportedVehicleCount=len(updated_vehicles),
        freshVehicleCount=fresh_count,
        staleVehicleCount=stale_count,
        unavailableVehicleCount=unavailable_count,
        newestFixAgeSeconds=newest_age,
        message=last_error_message
        or "Upstream GPS feed temporarily interrupted. Showing last known bus locations.",
    )
    return VehiclesResponse(status=status, vehicles=updated_vehicles)


class EphemeralFeedCache:
    """Shared single-flight APSRTC feed manager with retries, backoff, validation, and failover."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._inflight_task: asyncio.Task[VehiclesResponse] | None = None
        self._bg_task: asyncio.Task[None] | None = None
        self._http_client: httpx.AsyncClient | None = None
        self._client_loop_id: int | None = None

        self._last_valid_snapshot: VehiclesResponse | None = None
        self._cached_at_monotonic: float = 0.0
        self._next_retry_at_monotonic: float = 0.0
        self._last_success_iso: str | None = None
        self._last_recovery_iso: str | None = None
        self._last_error_code: str | None = None
        self._last_error_message: str | None = None

        # Auxiliary caches keep category/ETA enrichment intact during brief companion glitches.
        self._last_trip_updates: tuple[dict[str, Any], float] | None = None
        self._last_vehicles_info: tuple[dict[str, Any], float] | None = None
        self._last_status_payload: tuple[dict[str, Any], float] | None = None

        # Feed health counters
        self._consecutive_failures: int = 0
        self._total_polls: int = 0
        self._successful_polls: int = 0
        self._failed_polls: int = 0
        self._failover_activations: int = 0
        self._validation_rejections: int = 0
        self._preserved_cache_hits: int = 0
        self._last_latency_ms: int | None = None

    def clear(self) -> None:
        """Reset cached snapshot and health counters (used for deterministic testing)."""
        self._last_valid_snapshot = None
        self._cached_at_monotonic = 0.0
        self._next_retry_at_monotonic = 0.0
        self._last_success_iso = None
        self._last_recovery_iso = None
        self._last_error_code = None
        self._last_error_message = None
        self._last_trip_updates = None
        self._last_vehicles_info = None
        self._last_status_payload = None
        self._consecutive_failures = 0
        self._total_polls = 0
        self._successful_polls = 0
        self._failed_polls = 0
        self._failover_activations = 0
        self._validation_rejections = 0
        self._preserved_cache_hits = 0
        self._last_latency_ms = None
        self._inflight_task = None

    def _save_persisted_snapshot(self, snapshot: VehiclesResponse) -> None:
        """Persist the latest validated snapshot atomically so restarts retain last-known buses."""
        if not snapshot.vehicles:
            return
        cache_path: Path = settings.snapshot_cache_path
        tmp_path = cache_path.with_suffix(".tmp")
        try:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_path.write_text(snapshot.model_dump_json(), encoding="utf-8")
            os.replace(tmp_path, cache_path)
        except Exception as exc:
            _log_feed_event(
                logging.WARNING,
                "snapshot_persist_failed",
                path=str(cache_path),
                detail=str(exc),
            )

    def load_persisted_snapshot(self, cache_path: Path | None = None) -> bool:
        """Load the last persisted snapshot on backend startup if still within max age."""
        target = cache_path or settings.snapshot_cache_path
        if not target.exists():
            return False
        try:
            raw = target.read_text(encoding="utf-8")
            loaded = VehiclesResponse.model_validate_json(raw)
        except Exception as exc:
            _log_feed_event(
                logging.WARNING,
                "snapshot_load_failed",
                path=str(target),
                detail=str(exc),
            )
            return False

        if not loaded.vehicles:
            return False

        now_epoch = time.time()
        last_success_epoch = _parse_iso_to_epoch(loaded.status.lastSuccessAt)
        if last_success_epoch is None or (now_epoch - last_success_epoch) > settings.preserved_snapshot_max_age_seconds:
            return False

        preserved = build_preserved_snapshot(
            loaded,
            now_epoch=now_epoch,
            consecutive_failures=0,
            circuit_state="closed",
            retry_in_seconds=None,
            last_error_code=None,
            last_error_message="Loaded preserved snapshot after backend restart; refreshing live feed.",
        )
        self._last_valid_snapshot = preserved
        self._last_success_iso = loaded.status.lastSuccessAt
        # Leave _cached_at_monotonic = 0.0 so the next poll immediately fetches fresh upstream data
        # while initial callers still get preserved vehicles without blocking!
        self._cached_at_monotonic = 0.0
        _log_feed_event(
            logging.INFO,
            "snapshot_restored_on_startup",
            vehicles=len(preserved.vehicles),
            last_success_at=self._last_success_iso,
        )
        return True

    async def _background_loop(self) -> None:
        while True:
            try:
                await self.get_live_vehicles(force_refresh=False)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                _log_feed_event(logging.WARNING, "background_poll_error", detail=str(exc))

            sleep_sec = float(settings.upstream_poll_interval_seconds)
            if self._consecutive_failures > 0:
                sleep_sec = max(5.0, self._next_retry_at_monotonic - time.monotonic())
            await asyncio.sleep(min(sleep_sec, float(settings.upstream_max_backoff_seconds)))

    def start_background_poller(self) -> None:
        if self._bg_task is None or self._bg_task.done():
            self._bg_task = asyncio.create_task(self._background_loop())

    async def stop_background_poller(self) -> None:
        task = self._bg_task
        self._bg_task = None
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    async def close(self) -> None:
        """Close the shared HTTP connection pool gracefully."""
        client = self._http_client
        self._http_client = None
        self._client_loop_id = None
        if client is not None:
            close_fn = getattr(client, "aclose", None)
            if callable(close_fn):
                await close_fn()
            else:
                exit_fn = getattr(client, "__aexit__", None)
                if callable(exit_fn):
                    await exit_fn(None, None, None)

    async def _reset_http_client(self, expected_client: Any = None) -> None:
        if expected_client is not None and self._http_client is not expected_client:
            return
        await self.close()

    def _build_timeout(self) -> httpx.Timeout:
        base = max(2.0, settings.upstream_timeout_seconds)
        return httpx.Timeout(
            connect=min(5.0, base),
            read=base,
            write=min(5.0, base),
            pool=min(5.0, base),
        )

    async def _ensure_client(self) -> httpx.AsyncClient:
        loop_id = id(asyncio.get_running_loop())
        if self._http_client is not None and self._client_loop_id == loop_id:
            if not getattr(self._http_client, "is_closed", False):
                return self._http_client
        # Support monkeypatching app.services.feed_poller.httpx.AsyncClient in tests.
        client_cls = httpx.AsyncClient
        try:
            client = client_cls(
                timeout=self._build_timeout(),
                limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
                follow_redirects=True,
            )
        except TypeError:
            client = client_cls(timeout=settings.upstream_timeout_seconds)
        if not isinstance(client, httpx.AsyncClient):
            enter_fn = getattr(client, "__aenter__", None)
            if callable(enter_fn):
                await enter_fn()
        self._http_client = client
        self._client_loop_id = loop_id
        return client

    async def _fetch_json_with_retries(
        self,
        url: str,
        *,
        required: bool = True,
    ) -> Any:
        """Fetch and parse JSON with exponential backoff, jitter, and connection recovery."""
        max_attempts = 1 + (settings.upstream_max_retries if required else 1)
        last_err: UpstreamFetchError | None = None

        for attempt in range(max_attempts):
            client = await self._ensure_client()
            try:
                response = await client.get(url)
                status_code = getattr(response, "status_code", 500)
                if status_code == 200:
                    try:
                        return response.json()
                    except (ValueError, TypeError) as exc:
                        raise PayloadValidationError(f"Malformed JSON from {url}: {exc}") from exc

                err_code = f"http_{status_code}"
                err_detail = f"HTTP {status_code} from {url}"
                if status_code in RETRYABLE_STATUS_CODES:
                    last_err = UpstreamFetchError(err_code, err_detail)
                else:
                    raise UpstreamFetchError(err_code, err_detail)
            except PayloadValidationError:
                raise
            except httpx.TimeoutException as exc:
                last_err = UpstreamFetchError("timeout", f"Timeout reaching {url}: {exc}")
                await self._reset_http_client(client)
            except httpx.TransportError as exc:
                last_err = UpstreamFetchError("transport_error", f"Transport error reaching {url}: {exc}")
                await self._reset_http_client(client)
            except UpstreamFetchError as exc:
                if not exc.code.startswith("http_") or int(exc.code.split("_")[1]) not in RETRYABLE_STATUS_CODES:
                    raise
                last_err = exc
            except Exception as exc:
                last_err = UpstreamFetchError(exc.__class__.__name__.lower(), str(exc) or "Upstream error")
                await self._reset_http_client(client)

            if attempt < max_attempts - 1 and settings.upstream_retry_base_delay_seconds > 0:
                delay = settings.upstream_retry_base_delay_seconds * (2 ** attempt)
                jitter = random.uniform(0.0, settings.upstream_retry_base_delay_seconds * 0.6)
                await asyncio.sleep(delay + jitter)

        if required and last_err is not None:
            raise last_err
        return None

    def _fresh_aux(
        self,
        entry: tuple[dict[str, Any], float] | None,
        now_mono: float,
    ) -> dict[str, Any] | None:
        if entry is None:
            return None
        payload, stored_mono = entry
        if (now_mono - stored_mono) <= AUX_CACHE_MAX_AGE_SECONDS:
            return payload
        return None

    def _compute_reconnect_delay_seconds(self) -> float:
        base = float(settings.upstream_poll_interval_seconds)
        exp = min(max(0, self._consecutive_failures - 1), 3)
        raw = min(float(settings.upstream_max_backoff_seconds), base * (2 ** exp))
        jitter = random.uniform(0.0, min(3.0, base * 0.15))
        return raw + jitter

    def _current_circuit_state(self, now_mono: float) -> CircuitState:
        if self._consecutive_failures == 0:
            return "closed"
        if now_mono < self._next_retry_at_monotonic:
            return "open"
        return "half_open"

    def _build_current_cached_view(self, now_mono: float) -> VehiclesResponse:
        now_wall = time.time()
        assert self._last_valid_snapshot is not None
        if self._consecutive_failures == 0:
            # Within active TTL, return cached snapshot untouched when still fresh,
            # or re-evaluate age cleanly without falsely flipping to error state.
            return self._last_valid_snapshot

        retry_in = max(0, int(round(self._next_retry_at_monotonic - now_mono)))
        self._preserved_cache_hits += 1
        return build_preserved_snapshot(
            self._last_valid_snapshot,
            now_epoch=now_wall,
            consecutive_failures=self._consecutive_failures,
            circuit_state=self._current_circuit_state(now_mono),
            retry_in_seconds=retry_in,
            last_error_code=self._last_error_code,
            last_error_message=self._last_error_message,
        )

    def _record_success(
        self,
        normalized: VehiclesResponse,
        started_mono: float,
    ) -> VehiclesResponse:
        latency_ms = int(round((time.monotonic() - started_mono) * 1000))
        was_recovering = self._consecutive_failures > 0
        self._consecutive_failures = 0
        self._next_retry_at_monotonic = 0.0
        self._last_error_code = None
        self._last_error_message = None
        self._successful_polls += 1
        self._last_latency_ms = latency_ms
        self._last_valid_snapshot = normalized
        self._cached_at_monotonic = time.monotonic()
        self._last_success_iso = normalized.status.lastSuccessAt
        self._save_persisted_snapshot(normalized)
        if was_recovering:
            self._last_recovery_iso = normalized.status.lastCheckedAt
            _log_feed_event(
                logging.INFO,
                "feed_recovered",
                source=normalized.status.activeSource,
                url=normalized.status.sourceUrl,
                vehicles=len(normalized.vehicles),
                fresh=normalized.status.freshVehicleCount,
                latency_ms=latency_ms,
            )
        else:
            _log_feed_event(
                logging.INFO,
                "feed_poll_ok",
                source=normalized.status.activeSource,
                vehicles=len(normalized.vehicles),
                fresh=normalized.status.freshVehicleCount,
                latency_ms=latency_ms,
            )
        return normalized

    def _validate_normalized_snapshot(self, normalized: VehiclesResponse) -> None:
        valid_coords = sum(
            1 for v in normalized.vehicles if v.latitude is not None and v.longitude is not None
        )
        if valid_coords == 0 and self._last_valid_snapshot is not None:
            prev_valid = sum(
                1
                for v in self._last_valid_snapshot.vehicles
                if v.latitude is not None and v.longitude is not None
            )
            if prev_valid > 0:
                raise PayloadValidationError(
                    "Upstream payload reported 0 valid coordinates while previous fleet existed"
                )

    async def _poll_upstream_once(self) -> VehiclesResponse:
        started_mono = time.monotonic()
        self._total_polls += 1
        now_mono = started_mono

        # Fetch optional companion endpoints safely without failing vehicle tracking.
        tu_json: dict[str, Any] | None = None
        info_json: dict[str, Any] | None = None
        status_json: dict[str, Any] | None = None
        primary_error: Exception | None = None

        try:
            pos_raw, tu_raw, info_raw, status_raw = await asyncio.gather(
                self._fetch_json_with_retries(settings.apsrtc_vehicles_url, required=True),
                self._fetch_json_with_retries(settings.apsrtc_trip_updates_url, required=False),
                self._fetch_json_with_retries(settings.apsrtc_vehicles_info_url, required=False),
                self._fetch_json_with_retries(settings.apsrtc_status_url, required=False),
                return_exceptions=True,
            )

            if isinstance(pos_raw, Exception):
                raise pos_raw

            if isinstance(tu_raw, dict):
                tu_json = tu_raw
                self._last_trip_updates = (tu_raw, time.monotonic())
            else:
                tu_json = self._fresh_aux(self._last_trip_updates, now_mono)

            if isinstance(info_raw, dict):
                info_json = info_raw
                self._last_vehicles_info = (info_raw, time.monotonic())
            else:
                info_json = self._fresh_aux(self._last_vehicles_info, now_mono)

            if isinstance(status_raw, dict):
                status_json = status_raw
                self._last_status_payload = (status_raw, time.monotonic())
            else:
                status_json = self._fresh_aux(self._last_status_payload, now_mono)

            normalized = normalize_feeds(
                positions_payload=pos_raw,
                trip_updates_payload=tu_json,
                vehicles_info_payload=info_json,
                status_payload=status_json,
                source_url=settings.apsrtc_vehicles_url,
            )
            self._validate_normalized_snapshot(normalized)
            return self._record_success(normalized, started_mono)
        except Exception as exc:
            primary_error = exc
            if isinstance(exc, PayloadValidationError):
                self._validation_rejections += 1
            _log_feed_event(
                logging.WARNING,
                "primary_feed_failed",
                error_type=getattr(exc, "code", exc.__class__.__name__),
                detail=str(exc),
                consecutive_failures=self._consecutive_failures + 1,
            )

        # Authorized Failover: attempt documented secondary URL only after primary fails.
        fallback_url = settings.apsrtc_fallback_vehicles_url
        if fallback_url and fallback_url != settings.apsrtc_vehicles_url:
            try:
                fb_raw = await self._fetch_json_with_retries(fallback_url, required=True)
                tu_cached = tu_json or self._fresh_aux(self._last_trip_updates, now_mono)
                info_cached = info_json or self._fresh_aux(self._last_vehicles_info, now_mono)
                status_cached = status_json or self._fresh_aux(self._last_status_payload, now_mono)

                fb_normalized = normalize_failover_feeds(
                    raw_payload=fb_raw,
                    trip_updates_payload=tu_cached,
                    vehicles_info_payload=info_cached,
                    status_payload=status_cached,
                    source_url=fallback_url,
                )
                self._validate_normalized_snapshot(fb_normalized)
                self._failover_activations += 1
                _log_feed_event(
                    logging.INFO,
                    "failover_activated",
                    fallback_url=fallback_url,
                    vehicles=len(fb_normalized.vehicles),
                    fresh=fb_normalized.status.freshVehicleCount,
                )
                return self._record_success(fb_normalized, started_mono)
            except Exception as fb_exc:
                if isinstance(fb_exc, PayloadValidationError):
                    self._validation_rejections += 1
                _log_feed_event(
                    logging.WARNING,
                    "failover_feed_failed",
                    fallback_url=fallback_url,
                    error_type=getattr(fb_exc, "code", fb_exc.__class__.__name__),
                    detail=str(fb_exc),
                )

        # Both primary and failover failed: update circuit breaker & preserve valid snapshot!
        self._failed_polls += 1
        self._consecutive_failures += 1
        self._last_latency_ms = int(round((time.monotonic() - started_mono) * 1000))
        self._last_error_code = getattr(
            primary_error, "code", primary_error.__class__.__name__ if primary_error else "unknown"
        )
        cooldown_sec = self._compute_reconnect_delay_seconds()
        self._next_retry_at_monotonic = time.monotonic() + cooldown_sec
        retry_in = max(1, int(round(cooldown_sec)))

        if self._last_valid_snapshot is not None:
            self._last_error_message = (
                f"Live GPS feed temporarily interrupted ({self._last_error_code}). "
                f"Showing last known locations; reconnecting automatically."
            )
            self._preserved_cache_hits += 1
            preserved = build_preserved_snapshot(
                self._last_valid_snapshot,
                now_epoch=time.time(),
                consecutive_failures=self._consecutive_failures,
                circuit_state="open",
                retry_in_seconds=retry_in,
                last_error_code=self._last_error_code,
                last_error_message=self._last_error_message,
            )
            _log_feed_event(
                logging.ERROR,
                "serving_preserved_snapshot",
                error_code=self._last_error_code,
                consecutive_failures=self._consecutive_failures,
                retry_in_seconds=retry_in,
                preserved_vehicles=len(preserved.vehicles),
                fresh=preserved.status.freshVehicleCount,
                stale=preserved.status.staleVehicleCount,
            )
            return preserved

        checked_iso = _epoch_to_iso(time.time())
        self._last_error_message = f"Live GPS feed unavailable ({self._last_error_code})."
        _log_feed_event(
            logging.ERROR,
            "feed_unavailable_no_cache",
            error_code=self._last_error_code,
            consecutive_failures=self._consecutive_failures,
            retry_in_seconds=retry_in,
        )
        unavailable_status = FeedStatusResponse(
            state="unavailable",
            sourceUrl=settings.apsrtc_vehicles_url,
            activeSource="none",
            usingCachedSnapshot=False,
            consecutiveFailures=self._consecutive_failures,
            circuitState="open",
            retryInSeconds=retry_in,
            lastErrorCode=self._last_error_code,
            lastCheckedAt=checked_iso,
            lastSuccessAt=self._last_success_iso,
            reportedVehicleCount=0,
            freshVehicleCount=0,
            staleVehicleCount=0,
            unavailableVehicleCount=0,
            newestFixAgeSeconds=None,
            message=self._last_error_message,
        )
        return VehiclesResponse(status=unavailable_status, vehicles=[])

    async def get_live_vehicles(self, force_refresh: bool = False) -> VehiclesResponse:
        """Return cached vehicles, or run one single-flight upstream poll with failover."""
        now_mono = time.monotonic()
        ttl = settings.upstream_poll_interval_seconds

        # 1. Fast cache hit when healthy and within TTL
        if (
            not force_refresh
            and self._last_valid_snapshot is not None
            and self._consecutive_failures == 0
            and (now_mono - self._cached_at_monotonic) < ttl
        ):
            return self._last_valid_snapshot

        # 2. Fast circuit-breaker cooldown hit when recovering from outage
        if (
            not force_refresh
            and self._consecutive_failures > 0
            and now_mono < self._next_retry_at_monotonic
        ):
            if self._last_valid_snapshot is not None:
                return self._build_current_cached_view(now_mono)
            checked_iso = _epoch_to_iso(time.time())
            retry_in = max(1, int(round(self._next_retry_at_monotonic - now_mono)))
            return VehiclesResponse(
                status=FeedStatusResponse(
                    state="unavailable",
                    sourceUrl=settings.apsrtc_vehicles_url,
                    activeSource="none",
                    usingCachedSnapshot=False,
                    consecutiveFailures=self._consecutive_failures,
                    circuitState="open",
                    retryInSeconds=retry_in,
                    lastErrorCode=self._last_error_code,
                    lastCheckedAt=checked_iso,
                    lastSuccessAt=self._last_success_iso,
                    reportedVehicleCount=0,
                    freshVehicleCount=0,
                    staleVehicleCount=0,
                    unavailableVehicleCount=0,
                    newestFixAgeSeconds=None,
                    message=self._last_error_message,
                ),
                vehicles=[],
            )

        # 3. Single-flight coalescing so N concurrent callers trigger at most 1 upstream poll
        async with self._lock:
            now_mono = time.monotonic()
            if (
                not force_refresh
                and self._last_valid_snapshot is not None
                and self._consecutive_failures == 0
                and (now_mono - self._cached_at_monotonic) < ttl
            ):
                return self._last_valid_snapshot

            if (
                not force_refresh
                and self._consecutive_failures > 0
                and now_mono < self._next_retry_at_monotonic
                and self._last_valid_snapshot is not None
            ):
                return self._build_current_cached_view(now_mono)

            if self._inflight_task is None or self._inflight_task.done():
                self._inflight_task = asyncio.create_task(self._poll_upstream_once())
            task = self._inflight_task

        try:
            return await asyncio.shield(task)
        finally:
            if task.done() and self._inflight_task is task:
                self._inflight_task = None

    async def get_trip_updates_summary(self, limit: int = 500) -> TripUpdatesResponse:
        """Return normalized cached trip updates without hammering upstream."""
        snapshot = await self.get_live_vehicles(force_refresh=False)
        tu_payload = self._fresh_aux(self._last_trip_updates, time.monotonic())
        indexed = _index_trip_updates(tu_payload) if tu_payload else {}
        seen_keys: set[str] = set()
        items: list[TripUpdateItem] = []

        if isinstance(tu_payload, dict):
            for entity in tu_payload.get("entity", []):
                if not isinstance(entity, dict):
                    continue
                tu = entity.get("tripUpdate")
                if not isinstance(tu, dict):
                    continue
                trip = tu.get("trip") if isinstance(tu.get("trip"), dict) else {}
                veh = tu.get("vehicle") if isinstance(tu.get("vehicle"), dict) else {}
                trip_id = str(trip["tripId"]).strip() if trip.get("tripId") else None
                start_date = str(trip["startDate"]).strip() if trip.get("startDate") else None
                veh_id = str(veh["id"]).strip() if veh.get("id") else None
                match = (
                    (indexed.get(f"tripdate:{trip_id}:{start_date}") if trip_id and start_date else None)
                    or (indexed.get(f"trip:{trip_id}") if trip_id else None)
                    or (indexed.get(f"veh:{veh_id}") if veh_id else None)
                )
                key = f"{trip_id or ''}:{start_date or ''}:{veh_id or ''}"
                if key in seen_keys or not match:
                    continue
                seen_keys.add(key)
                eta_epoch = match.get("etaEpoch")
                items.append(
                    TripUpdateItem(
                        tripId=trip_id,
                        startDate=start_date,
                        scheduleRelationship=match.get("scheduleRelationship"),
                        vehicleId=veh_id,
                        upcomingStopId=match.get("stopId"),
                        delaySeconds=match.get("delay"),
                        etaAt=_epoch_to_iso(eta_epoch) if eta_epoch else None,
                        skippedStopIds=list(match.get("skippedStops") or []),
                        skippedStopSequences=list(match.get("skippedSequences") or []),
                    )
                )
                if len(items) >= limit:
                    break

        return TripUpdatesResponse(status=snapshot.status, count=len(items), updates=items)

    def get_cached_trip_updates_index(self) -> dict[str, dict[str, Any]]:
        """Return indexed GTFS-RT trip updates (delays, cancellations, skipped stops) without network calls."""
        tu_payload = self._fresh_aux(self._last_trip_updates, time.monotonic())
        return _index_trip_updates(tu_payload) if tu_payload else {}

    async def get_health_report(self) -> FeedHealthReport:
        """Return operational health telemetry alongside current feed status."""
        snapshot = await self.get_live_vehicles(force_refresh=False)
        return FeedHealthReport(
            status=snapshot.status,
            primaryUrl=settings.apsrtc_vehicles_url,
            fallbackUrl=settings.apsrtc_fallback_vehicles_url,
            pollIntervalSeconds=settings.upstream_poll_interval_seconds,
            totalPolls=self._total_polls,
            successfulPolls=self._successful_polls,
            failedPolls=self._failed_polls,
            failoverActivations=self._failover_activations,
            validationRejections=self._validation_rejections,
            preservedCacheHits=self._preserved_cache_hits,
            lastLatencyMs=self._last_latency_ms,
            lastRecoveryAt=self._last_recovery_iso,
            hasPreservedSnapshot=self._last_valid_snapshot is not None,
        )


feed_cache = EphemeralFeedCache()
