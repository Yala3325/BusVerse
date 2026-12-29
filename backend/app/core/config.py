"""Application settings loaded from environment variables with safe defaults."""

import os
import tempfile
from dataclasses import dataclass, field
from pathlib import Path


def _parse_origins(raw_origins: str) -> list[str]:
    """Split comma-separated CORS origins into a clean list."""
    return [origin.strip() for origin in raw_origins.split(",") if origin.strip()]


@dataclass(frozen=True)
class Settings:
    """Immutable runtime settings for the BusVerse FastAPI service."""

    app_name: str = "BusVerse API"
    app_version: str = "0.1.0"
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    cors_origins: list[str] = field(
        default_factory=lambda: _parse_origins(
            os.getenv(
                "CORS_ORIGINS",
                "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174",
            )
        )
    )
    cors_origin_regex: str | None = field(
        default_factory=lambda: os.getenv("CORS_ORIGIN_REGEX") or None
    )
    apsrtc_status_url: str = field(
        default_factory=lambda: os.getenv(
            "APSRTC_STATUS_URL", "https://maps.reclaim.city/apsrtc/rt/status.json"
        )
    )
    apsrtc_vehicles_url: str = field(
        default_factory=lambda: os.getenv(
            "APSRTC_VEHICLES_URL", "https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json"
        )
    )
    apsrtc_fallback_vehicles_url: str | None = field(
        default_factory=lambda: os.getenv(
            "APSRTC_FALLBACK_VEHICLES_URL",
            "https://api.reclaim.city/transit/v1/buses?system=apsrtc",
        )
        or None
    )
    apsrtc_trip_updates_url: str = field(
        default_factory=lambda: os.getenv(
            "APSRTC_TRIP_UPDATES_URL", "https://maps.reclaim.city/apsrtc/rt/trip_updates.json"
        )
    )
    apsrtc_vehicles_info_url: str = field(
        default_factory=lambda: os.getenv(
            "APSRTC_VEHICLES_INFO_URL", "https://maps.reclaim.city/apsrtc/rt/vehicles_info.json"
        )
    )
    upstream_poll_interval_seconds: int = field(
        default_factory=lambda: max(15, int(os.getenv("UPSTREAM_POLL_INTERVAL_SECONDS", "25")))
    )
    upstream_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("UPSTREAM_TIMEOUT_SECONDS", "10"))
    )
    upstream_max_retries: int = field(
        default_factory=lambda: max(0, int(os.getenv("UPSTREAM_MAX_RETRIES", "2")))
    )
    upstream_retry_base_delay_seconds: float = field(
        default_factory=lambda: max(0.0, float(os.getenv("UPSTREAM_RETRY_BASE_DELAY_SECONDS", "0.35")))
    )
    upstream_max_backoff_seconds: int = field(
        default_factory=lambda: max(30, int(os.getenv("UPSTREAM_MAX_BACKOFF_SECONDS", "180")))
    )
    preserved_snapshot_max_age_seconds: int = field(
        default_factory=lambda: max(300, int(os.getenv("PRESERVED_SNAPSHOT_MAX_AGE_SECONDS", "1800")))
    )
    snapshot_cache_path: Path = field(
        default_factory=lambda: Path(
            os.getenv(
                "SNAPSHOT_CACHE_PATH",
                str(Path(tempfile.gettempdir()) / "busverse_last_snapshot.json"),
            )
        )
    )
    enable_background_poller: bool = field(
        default_factory=lambda: os.getenv("ENABLE_BACKGROUND_POLLER", "true").lower()
        in {"1", "true", "yes"}
    )
    database_url: str = field(
        default_factory=lambda: os.getenv("DATABASE_URL", "sqlite:///./busverse.db")
    )


settings = Settings()
