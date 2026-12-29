"""Database schema and connection helpers for static APSRTC GTFS data."""

from pathlib import Path

from sqlalchemy import (
    Column,
    Float,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
)
from sqlalchemy.engine import Engine

from app.core.config import settings

gtfs_metadata = MetaData()

gtfs_routes = Table(
    "gtfs_routes",
    gtfs_metadata,
    Column("route_id", String, primary_key=True),
    Column("route_short_name", String, nullable=False, default=""),
    Column("route_long_name", String, nullable=False, default=""),
    Column("route_type", String, nullable=False, default="3"),
    Column("route_desc", String, nullable=False, default=""),
)

gtfs_stops = Table(
    "gtfs_stops",
    gtfs_metadata,
    Column("stop_id", String, primary_key=True),
    Column("stop_name", String, nullable=False),
    Column("stop_lat", Float, nullable=False),
    Column("stop_lon", Float, nullable=False),
)

gtfs_trips = Table(
    "gtfs_trips",
    gtfs_metadata,
    Column("trip_id", String, primary_key=True),
    Column("route_id", String, nullable=False, index=True),
    Column("shape_id", String, nullable=False, default="", index=True),
    Column("trip_headsign", String, nullable=False, default=""),
    Column("direction_id", String, nullable=False, default=""),
)

gtfs_stop_times = Table(
    "gtfs_stop_times",
    gtfs_metadata,
    Column("trip_id", String, nullable=False),
    Column("stop_id", String, nullable=False),
    Column("stop_sequence", Integer, nullable=False),
    Column("arrival_time", String, nullable=False, default=""),
    Column("departure_time", String, nullable=False, default=""),
)

Index("ix_gtfs_stop_times_trip_seq", gtfs_stop_times.c.trip_id, gtfs_stop_times.c.stop_sequence)
Index("ix_gtfs_stop_times_stop", gtfs_stop_times.c.stop_id)

gtfs_shapes = Table(
    "gtfs_shapes",
    gtfs_metadata,
    Column("shape_id", String, nullable=False),
    Column("shape_pt_lat", Float, nullable=False),
    Column("shape_pt_lon", Float, nullable=False),
    Column("shape_pt_sequence", Integer, nullable=False),
)

Index("ix_gtfs_shapes_id_seq", gtfs_shapes.c.shape_id, gtfs_shapes.c.shape_pt_sequence)

gtfs_meta = Table(
    "gtfs_meta",
    gtfs_metadata,
    Column("key", String, primary_key=True),
    Column("value", String, nullable=False),
)


def get_gtfs_db_path() -> Path:
    """Resolve SQLite path from settings.database_url."""
    raw = settings.database_url
    if raw.startswith("sqlite:///"):
        return Path(raw.replace("sqlite:///", "", 1))
    return Path("busverse.db")


def create_gtfs_engine(db_path: Path | None = None) -> Engine:
    """Create SQLAlchemy engine targeting the local GTFS SQLite database."""
    target = db_path or get_gtfs_db_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    return create_engine(f"sqlite:///{target}", future=True)
