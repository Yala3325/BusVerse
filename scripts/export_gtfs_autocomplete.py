"""Export verified APSRTC GTFS stops from SQLite into a compact versioned static JSON index."""

import json
import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).resolve().parents[1] / "backend" / "busverse.db"
OUT_PATH = Path(__file__).resolve().parents[1] / "frontend" / "public" / "data" / "apsrtc-stops.v1.json"


def main() -> None:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"GTFS database not found at {DB_PATH}")

    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute(
        "SELECT stop_id, stop_name, stop_lat, stop_lon FROM gtfs_stops ORDER BY stop_name, stop_id"
    ).fetchall()
    conn.close()

    # Compact tuple representation: [stopId, stopName, lat, lon]
    compact_stops = [
        [str(sid), str(name), round(float(lat), 5), round(float(lon), 5)]
        for sid, name, lat, lon in rows
        if sid and name
    ]

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(
        json.dumps({"version": 1, "count": len(compact_stops), "stops": compact_stops}, separators=(",", ":")),
        encoding="utf-8",
    )
    size_kb = OUT_PATH.stat().st_size / 1024
    print(f"Exported {len(compact_stops)} verified GTFS stops to {OUT_PATH} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
