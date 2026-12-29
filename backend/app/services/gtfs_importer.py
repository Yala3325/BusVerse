"""Importer for permitted reclaimchennai/apsrtc static GTFS archives (ODbL v1.0)."""

import csv
import io
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import insert

from app.database.gtfs_db import (
    create_gtfs_engine,
    get_gtfs_db_path,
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


def import_gtfs_from_zip(zip_path: Path, db_path: Path | None = None) -> dict[str, int | str]:
    """Parse GTFS CSV tables from a local zip archive and load into SQLite."""
    engine = create_gtfs_engine(db_path)
    gtfs_metadata.drop_all(engine)
    gtfs_metadata.create_all(engine)

    with zipfile.ZipFile(zip_path, "r") as archive:
        routes_rows = [
            {
                "route_id": r["route_id"].strip(),
                "route_short_name": (r.get("route_short_name") or "").strip(),
                "route_long_name": (r.get("route_long_name") or "").strip(),
                "route_type": (r.get("route_type") or "3").strip(),
                "route_desc": (r.get("route_desc") or "").strip(),
            }
            for r in _read_csv_from_zip(archive, "routes.txt")
            if r.get("route_id")
        ]

        stops_rows = [
            {
                "stop_id": r["stop_id"].strip(),
                "stop_name": (r.get("stop_name") or r["stop_id"]).strip(),
                "stop_lat": float(r["stop_lat"]),
                "stop_lon": float(r["stop_lon"]),
            }
            for r in _read_csv_from_zip(archive, "stops.txt")
            if r.get("stop_id") and r.get("stop_lat") and r.get("stop_lon")
        ]

        trips_rows = [
            {
                "trip_id": r["trip_id"].strip(),
                "route_id": r["route_id"].strip(),
                "shape_id": (r.get("shape_id") or "").strip(),
                "trip_headsign": (r.get("trip_headsign") or "").strip(),
                "direction_id": (r.get("direction_id") or "").strip(),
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
            }
            for r in _read_csv_from_zip(archive, "stop_times.txt")
            if r.get("trip_id") and r.get("stop_id") and r.get("stop_sequence")
        ]

        shapes_rows = [
            {
                "shape_id": r["shape_id"].strip(),
                "shape_pt_lat": float(r["shape_pt_lat"]),
                "shape_pt_lon": float(r["shape_pt_lon"]),
                "shape_pt_sequence": int(r["shape_pt_sequence"]),
            }
            for r in _read_csv_from_zip(archive, "shapes.txt")
            if r.get("shape_id")
            and r.get("shape_pt_lat")
            and r.get("shape_pt_lon")
            and r.get("shape_pt_sequence")
        ]

        feed_info = _read_csv_from_zip(archive, "feed_info.txt")
        feed_version = (feed_info[0].get("feed_version") or "") if feed_info else ""

    with engine.begin() as conn:
        if routes_rows:
            _insert_batches(conn, gtfs_routes, routes_rows)
        if stops_rows:
            _insert_batches(conn, gtfs_stops, stops_rows)
        if trips_rows:
            _insert_batches(conn, gtfs_trips, trips_rows)
        if stop_times_rows:
            _insert_batches(conn, gtfs_stop_times, stop_times_rows)
        if shapes_rows:
            _insert_batches(conn, gtfs_shapes, shapes_rows)

        meta_rows = [
            {"key": "feed_version", "value": feed_version or "unknown"},
            {"key": "imported_at", "value": datetime.now(timezone.utc).isoformat()},
        ]
        conn.execute(insert(gtfs_meta), meta_rows)

    return {
        "routes": len(routes_rows),
        "stops": len(stops_rows),
        "trips": len(trips_rows),
        "stop_times": len(stop_times_rows),
        "shapes": len(shapes_rows),
        "feed_version": feed_version or "unknown",
    }


def download_and_import_gtfs(target_zip: Path = Path("../data/apsrtc-gtfs.zip")) -> dict[str, int | str]:
    """Download the ODbL APSRTC GTFS package from GitHub and import into SQLite."""
    target_zip.parent.mkdir(parents=True, exist_ok=True)
    with httpx.Client(follow_redirects=True, timeout=120.0) as client:
        response = client.get(APSRTC_GTFS_ZIP_URL)
        response.raise_for_status()
        target_zip.write_bytes(response.content)
    return import_gtfs_from_zip(target_zip, get_gtfs_db_path())


if __name__ == "__main__":
    summary = download_and_import_gtfs()
    print(f"Imported APSRTC GTFS: {summary}")
