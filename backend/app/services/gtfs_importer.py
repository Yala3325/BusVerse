"""Importer for permitted reclaimchennai/apsrtc static GTFS archives (ODbL v1.0) with atomic swap."""

import csv
import io
import math
import os
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import insert

from app.database.gtfs_db import (
    create_gtfs_engine,
    get_gtfs_db_path,
    gtfs_agency,
    gtfs_calendar,
    gtfs_calendar_dates,
    gtfs_frequencies,
    gtfs_meta,
    gtfs_metadata,
    gtfs_routes,
    gtfs_shapes,
    gtfs_stop_times,
    gtfs_stops,
    gtfs_trips,
)

APSRTC_GTFS_ZIP_URL = "https://github.com/reclaimchennai/apsrtc/raw/main/data/apsrtc-gtfs.zip"
BATCH_SIZE = 5000


def _read_csv_from_zip(archive: zipfile.ZipFile, filename: str) -> list[dict[str, str]]:
    if filename not in archive.namelist():
        return []
    with archive.open(filename, "r") as raw_file:
        text_stream = io.TextIOWrapper(raw_file, encoding="utf-8-sig", newline="")
        return list(csv.DictReader(text_stream))


def _insert_batches(conn: Any, table: Any, rows: list[dict[str, Any]]) -> None:
    for idx in range(0, len(rows), BATCH_SIZE):
        conn.execute(insert(table), rows[idx : idx + BATCH_SIZE])


def _safe_float(raw: str | None) -> float | None:
    if not raw:
        return None
    try:
        val = float(raw.strip())
        return val if math.isfinite(val) else None
    except ValueError:
        return None


def _safe_int(raw: str | None, default: int = 0) -> int:
    if not raw:
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


def _assess_calendar_reliability(
    calendar_rows: list[dict[str, Any]],
    calendar_date_rows: list[dict[str, Any]],
) -> str:
    """
    Distinguish differentiated service calendars from uniform single-daily catch-all GTFS files
    (e.g. reclaimchennai/apsrtc documents one daily calendar where operating days are unconfirmed).
    """
    if calendar_date_rows:
        return "verified_calendar"
    if not calendar_rows:
        return "single_daily_unconfirmed"
    if len(calendar_rows) == 1:
        r = calendar_rows[0]
        if all(r[d] == 1 for d in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")):
            return "single_daily_unconfirmed"
    return "verified_calendar"


def import_gtfs_from_zip(zip_path: Path, db_path: Path | None = None) -> dict[str, int | str]:
    """
    Parse all standard GTFS CSV tables from a local zip archive, validate completeness,
    build an indexed staging SQLite database, and atomically swap it into place so
    failed updates never corrupt the last working dataset.
    """
    target_db = db_path or get_gtfs_db_path()
    target_db.parent.mkdir(parents=True, exist_ok=True)
    tmp_db = target_db.with_name(f".{target_db.name}.staging.db")
    if tmp_db.exists():
        tmp_db.unlink()

    with zipfile.ZipFile(zip_path, "r") as archive:
        agency_rows = [
            {
                "agency_id": (r.get("agency_id") or "apsrtc").strip(),
                "agency_name": (r.get("agency_name") or "").strip(),
                "agency_url": (r.get("agency_url") or "").strip(),
                "agency_timezone": (r.get("agency_timezone") or "Asia/Kolkata").strip(),
                "agency_lang": (r.get("agency_lang") or "").strip(),
            }
            for r in _read_csv_from_zip(archive, "agency.txt")
            if r.get("agency_name") or r.get("agency_id")
        ]

        routes_rows = [
            {
                "route_id": r["route_id"].strip(),
                "agency_id": (r.get("agency_id") or "").strip(),
                "route_short_name": (r.get("route_short_name") or "").strip(),
                "route_long_name": (r.get("route_long_name") or "").strip(),
                "route_type": (r.get("route_type") or "3").strip(),
                "route_desc": (r.get("route_desc") or "").strip(),
            }
            for r in _read_csv_from_zip(archive, "routes.txt")
            if r.get("route_id")
        ]

        stops_rows: list[dict[str, Any]] = []
        for r in _read_csv_from_zip(archive, "stops.txt"):
            sid = (r.get("stop_id") or "").strip()
            lat = _safe_float(r.get("stop_lat"))
            lon = _safe_float(r.get("stop_lon"))
            if sid and lat is not None and lon is not None:
                stops_rows.append(
                    {
                        "stop_id": sid,
                        "stop_name": (r.get("stop_name") or sid).strip(),
                        "stop_lat": lat,
                        "stop_lon": lon,
                    }
                )

        calendar_rows = [
            {
                "service_id": r["service_id"].strip(),
                "monday": _safe_int(r.get("monday"), 0),
                "tuesday": _safe_int(r.get("tuesday"), 0),
                "wednesday": _safe_int(r.get("wednesday"), 0),
                "thursday": _safe_int(r.get("thursday"), 0),
                "friday": _safe_int(r.get("friday"), 0),
                "saturday": _safe_int(r.get("saturday"), 0),
                "sunday": _safe_int(r.get("sunday"), 0),
                "start_date": (r.get("start_date") or "").strip(),
                "end_date": (r.get("end_date") or "").strip(),
            }
            for r in _read_csv_from_zip(archive, "calendar.txt")
            if r.get("service_id")
        ]

        calendar_date_rows = [
            {
                "service_id": r["service_id"].strip(),
                "date": (r.get("date") or "").strip(),
                "exception_type": _safe_int(r.get("exception_type"), 1),
            }
            for r in _read_csv_from_zip(archive, "calendar_dates.txt")
            if r.get("service_id") and r.get("date")
        ]

        trips_rows = [
            {
                "trip_id": r["trip_id"].strip(),
                "route_id": r["route_id"].strip(),
                "service_id": (r.get("service_id") or "").strip(),
                "shape_id": (r.get("shape_id") or "").strip(),
                "trip_headsign": (r.get("trip_headsign") or "").strip(),
                "trip_short_name": (r.get("trip_short_name") or "").strip(),
                "direction_id": (r.get("direction_id") or "").strip(),
                "trip_type": (r.get("trip_type") or "").strip(),
            }
            for r in _read_csv_from_zip(archive, "trips.txt")
            if r.get("trip_id") and r.get("route_id")
        ]

        stop_times_rows = [
            {
                "trip_id": r["trip_id"].strip(),
                "stop_id": r["stop_id"].strip(),
                "stop_sequence": int(r["stop_sequence"]),
                "arrival_time": (r.get("arrival_time") or "").strip(),
                "departure_time": (r.get("departure_time") or "").strip(),
                "pickup_type": (r.get("pickup_type") or "0").strip() or "0",
                "drop_off_type": (r.get("drop_off_type") or "0").strip() or "0",
            }
            for r in _read_csv_from_zip(archive, "stop_times.txt")
            if r.get("trip_id") and r.get("stop_id") and r.get("stop_sequence")
        ]

        frequencies_rows = [
            {
                "trip_id": r["trip_id"].strip(),
                "start_time": (r.get("start_time") or "").strip(),
                "end_time": (r.get("end_time") or "").strip(),
                "headway_secs": _safe_int(r.get("headway_secs"), 0),
                "exact_times": _safe_int(r.get("exact_times"), 0),
            }
            for r in _read_csv_from_zip(archive, "frequencies.txt")
            if r.get("trip_id") and r.get("headway_secs")
        ]

        shapes_rows: list[dict[str, Any]] = []
        for r in _read_csv_from_zip(archive, "shapes.txt"):
            shid = (r.get("shape_id") or "").strip()
            lat = _safe_float(r.get("shape_pt_lat"))
            lon = _safe_float(r.get("shape_pt_lon"))
            seq = (r.get("shape_pt_sequence") or "").strip()
            if shid and lat is not None and lon is not None and seq:
                shapes_rows.append(
                    {
                        "shape_id": shid,
                        "shape_pt_lat": lat,
                        "shape_pt_lon": lon,
                        "shape_pt_sequence": int(seq),
                    }
                )

        feed_info = _read_csv_from_zip(archive, "feed_info.txt")
        feed_version = (feed_info[0].get("feed_version") or "").strip() if feed_info else ""
        feed_start = (feed_info[0].get("feed_start_date") or "").strip() if feed_info else ""
        feed_end = (feed_info[0].get("feed_end_date") or "").strip() if feed_info else ""

    if not routes_rows or not stops_rows or not trips_rows or not stop_times_rows:
        raise ValueError(
            "Invalid GTFS archive: missing required non-empty routes, stops, trips, or stop_times."
        )

    calendar_reliability = _assess_calendar_reliability(calendar_rows, calendar_date_rows)

    engine = create_gtfs_engine(tmp_db)
    try:
        gtfs_metadata.drop_all(engine)
        gtfs_metadata.create_all(engine)

        with engine.begin() as conn:
            if agency_rows:
                _insert_batches(conn, gtfs_agency, agency_rows)
            _insert_batches(conn, gtfs_routes, routes_rows)
            _insert_batches(conn, gtfs_stops, stops_rows)
            if calendar_rows:
                _insert_batches(conn, gtfs_calendar, calendar_rows)
            if calendar_date_rows:
                _insert_batches(conn, gtfs_calendar_dates, calendar_date_rows)
            _insert_batches(conn, gtfs_trips, trips_rows)
            _insert_batches(conn, gtfs_stop_times, stop_times_rows)
            if frequencies_rows:
                _insert_batches(conn, gtfs_frequencies, frequencies_rows)
            if shapes_rows:
                _insert_batches(conn, gtfs_shapes, shapes_rows)

            meta_rows = [
                {"key": "feed_version", "value": feed_version or "unknown"},
                {"key": "feed_start_date", "value": feed_start},
                {"key": "feed_end_date", "value": feed_end},
                {"key": "calendar_reliability", "value": calendar_reliability},
                {"key": "imported_at", "value": datetime.now(timezone.utc).isoformat()},
            ]
            conn.execute(insert(gtfs_meta), meta_rows)
    finally:
        engine.dispose()

    os.replace(tmp_db, target_db)

    return {
        "agency": len(agency_rows),
        "routes": len(routes_rows),
        "stops": len(stops_rows),
        "calendar": len(calendar_rows),
        "calendar_dates": len(calendar_date_rows),
        "trips": len(trips_rows),
        "stop_times": len(stop_times_rows),
        "shapes": len(shapes_rows),
        "frequencies": len(frequencies_rows),
        "feed_version": feed_version or "unknown",
        "calendar_reliability": calendar_reliability,
    }


def download_and_import_gtfs(target_zip: Path = Path("../data/apsrtc-gtfs.zip")) -> dict[str, int | str]:
    """Download the ODbL APSRTC GTFS package atomically and import into SQLite."""
    target_zip.parent.mkdir(parents=True, exist_ok=True)
    tmp_zip = target_zip.with_name(f".{target_zip.name}.tmp")
    with httpx.Client(follow_redirects=True, timeout=120.0) as client:
        response = client.get(APSRTC_GTFS_ZIP_URL)
        response.raise_for_status()
        tmp_zip.write_bytes(response.content)

    try:
        summary = import_gtfs_from_zip(tmp_zip, get_gtfs_db_path())
        os.replace(tmp_zip, target_zip)
        return summary
    finally:
        if tmp_zip.exists():
            tmp_zip.unlink()


if __name__ == "__main__":
    summary = download_and_import_gtfs()
    print(f"Imported APSRTC GTFS: {summary}")
