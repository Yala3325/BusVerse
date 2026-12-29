"""Shared dependency-free constants for ML delay prediction."""

from pathlib import Path

DEFAULT_ARTIFACT_DIR = Path("../data/ml")

FEATURE_COLUMNS = [
    "hour_sin",
    "hour_cos",
    "day_of_week",
    "is_weekend",
    "stop_sequence",
    "route_distance_km",
    "scheduled_duration_min",
    "prev_delay_min",
    "current_speed_kmh",
    "stop_hist_median_delay_min",
]
