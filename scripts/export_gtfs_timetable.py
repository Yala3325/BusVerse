"""Export preprocessed, partitioned APSRTC GTFS direct-bus timetable shards for <150ms client lookup."""

from __future__ import annotations

import json
import shutil
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "backend" / "busverse.db"
OUT_DIR = ROOT / "frontend" / "public" / "data" / "timetable"

STOP_BUCKET_COUNT = 128
TRIP_CHUNK_SIZE = 4096


def fnv1a_32(value: str) -> int:
    """Deterministic 32-bit FNV-1a hash matching frontend JS/TS implementation identically."""
    h = 2166136261
    for b in value.encode("utf-8"):
        h ^= b
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def to_minutes(raw_time: str | None) -> int:
    """Parse HH:MM[:SS] (including >=24:00:00 post-midnight) into integer minutes since service-day midnight."""
    if not raw_time:
        return -1
    parts = raw_time.strip().split(":")
    if len(parts) < 2:
        return -1
    try:
        hrs, mins = int(parts[0]), int(parts[1])
        if hrs < 0 or not (0 <= mins < 60):
            return -1
        return hrs * 60 + mins
    except ValueError:
        return -1


def normalize_category_token(raw_desc: str | None, route_long_name: str | None, short_name: str | None) -> str:
    combined = " ".join(p for p in (raw_desc, route_long_name, short_name) if p).upper()
    if "GARUDA PLUS" in combined or "GARUDA-PLUS" in combined:
        return "garuda_plus"
    if "GARUDA" in combined:
        return "garuda"
    if "AMARAVATHI" in combined or "AMARAVATI" in combined:
        return "amaravathi"
    if "VENNELA" in combined:
        return "vennela"
    if "DOLPHIN" in combined:
        return "dolphin_cruise"
    if "INDRA" in combined:
        return "indra"
    if "METRO LUXURY" in combined or "GREEN METRO" in combined:
        return "metro_luxury"
    if "METRO EXPRESS" in combined or "METRO DELUXE" in combined:
        return "metro_express"
    if "CITY ORDINARY" in combined:
        return "city_ordinary"
    if "NIGHT RIDER" in combined:
        return "night_rider"
    if "SUPER LUXURY" in combined or "SUPERLUXURY" in combined:
        return "super_luxury"
    if "ULTRA DELUXE" in combined or "DELUXE" in combined:
        return "ultra_deluxe"
    if "PALLE VELUGU" in combined or "PALLEVELUGU" in combined or "TELUGU VELUGU" in combined:
        return "pallevelugu"
    if "ELECTRIC" in combined:
        return "electric"
    if "EXPRESS" in combined:
        return "express"
    return "unclassified"


def main() -> None:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"GTFS database not found at {DB_PATH}")

    conn = sqlite3.connect(DB_PATH)
    meta = dict(conn.execute("SELECT key, value FROM gtfs_meta").fetchall())
    feed_version = str(meta.get("feed_version") or "202611111411")

    routes = conn.execute(
        "SELECT route_id, route_short_name, route_long_name, route_desc FROM gtfs_routes ORDER BY route_id"
    ).fetchall()
    route_idx_map = {str(r[0]): idx for idx, r in enumerate(routes)}
    routes_payload = [
        [
            str(r[0]),
            str(r[1] or ""),
            str(r[2] or ""),
            normalize_category_token(r[3], r[2], r[1]),
        ]
        for r in routes
    ]

    trip_cols = {
        str(r[1])
        for r in conn.execute("PRAGMA table_info(gtfs_trips)").fetchall()
        if len(r) > 1
    }
    service_col = "service_id" if "service_id" in trip_cols else "''"
    short_col = "trip_short_name" if "trip_short_name" in trip_cols else "''"
    dir_col = "direction_id" if "direction_id" in trip_cols else "''"

    trips = conn.execute(
        f"SELECT trip_id, route_id, {service_col}, {short_col}, trip_headsign, {dir_col} FROM gtfs_trips ORDER BY trip_id"
    ).fetchall()
    trip_idx_map = {str(t[0]): idx for idx, t in enumerate(trips)}
    trips_payload = [
        [
            str(t[0]),
            route_idx_map.get(str(t[1]), -1),
            str(t[2] or "daily"),
            str(t[3] or ""),
            str(t[4] or ""),
            str(t[5]) if t[5] is not None else "",
        ]
        for t in trips
    ]

    buckets: list[dict[str, list[list[int]]]] = [{} for _ in range(STOP_BUCKET_COUNT)]
    stop_times_count = 0
    for tid, sid, seq, arr_t, dep_t in conn.execute(
        "SELECT trip_id, stop_id, stop_sequence, arrival_time, departure_time FROM gtfs_stop_times ORDER BY trip_id, stop_sequence"
    ):
        t_idx = trip_idx_map.get(str(tid))
        if t_idx is None:
            continue
        dep_min = to_minutes(dep_t or arr_t)
        arr_min = to_minutes(arr_t or dep_t)
        if dep_min < 0 and arr_min < 0:
            continue
        if dep_min < 0:
            dep_min = arr_min
        if arr_min < 0:
            arr_min = dep_min
        stop_id_str = str(sid)
        b_idx = fnv1a_32(stop_id_str) % STOP_BUCKET_COUNT
        buckets[b_idx].setdefault(stop_id_str, []).append([t_idx, int(seq), dep_min, arr_min])
        stop_times_count += 1

    conn.close()

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    trips_dir = OUT_DIR / "trips"
    stops_dir = OUT_DIR / "stops"
    trips_dir.mkdir(parents=True, exist_ok=True)
    stops_dir.mkdir(parents=True, exist_ok=True)

    # Write routes lookup
    (OUT_DIR / "routes.v1.json").write_text(
        json.dumps(routes_payload, separators=(",", ":"), ensure_ascii=False),
        encoding="utf-8",
    )

    # Partition trips into small chunks (~17 KB gzip each) so single searches fetch <= 2 tiny files
    trip_chunk_count = (len(trips_payload) + TRIP_CHUNK_SIZE - 1) // TRIP_CHUNK_SIZE
    for chunk_i in range(trip_chunk_count):
        start = chunk_i * TRIP_CHUNK_SIZE
        chunk_rows = trips_payload[start : start + TRIP_CHUNK_SIZE]
        (trips_dir / f"t{chunk_i:02d}.json").write_text(
            json.dumps(chunk_rows, separators=(",", ":"), ensure_ascii=False),
            encoding="utf-8",
        )

    # Write 128 stop posting shards (~20-50 KB gzip each)
    for b_idx, shard in enumerate(buckets):
        (stops_dir / f"b{b_idx:03d}.json").write_text(
            json.dumps(shard, separators=(",", ":"), ensure_ascii=False),
            encoding="utf-8",
        )

    manifest = {
        "version": feed_version,
        "routeCount": len(routes_payload),
        "tripCount": len(trips_payload),
        "stopTimeCount": stop_times_count,
        "stopBucketCount": STOP_BUCKET_COUNT,
        "tripChunkSize": TRIP_CHUNK_SIZE,
        "tripChunkCount": trip_chunk_count,
        "calendarReliability": "single_daily_unconfirmed",
    }
    (OUT_DIR / "manifest.v1.json").write_text(
        json.dumps(manifest, separators=(",", ":")),
        encoding="utf-8",
    )

    total_bytes = sum(p.stat().st_size for p in OUT_DIR.rglob("*.json"))
    print(
        f"Exported GTFS timetable v{feed_version}: {len(routes_payload)} routes, {len(trips_payload)} trips "
        f"({trip_chunk_count} chunks), {stop_times_count} stop_times ({STOP_BUCKET_COUNT} buckets), "
        f"total raw {total_bytes / (1024 * 1024):.2f} MB"
    )


if __name__ == "__main__":
    main()
