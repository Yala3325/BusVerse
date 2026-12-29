"""Gated ML inference and SHAP explanation service for BusVerse delay predictions."""

import json
import math
from functools import lru_cache
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.ml.constants import DEFAULT_ARTIFACT_DIR, FEATURE_COLUMNS
from app.models.predict import DelayPredictionResponse, ModelEvaluationSummary, ShapFactor

FEATURE_LABELS: dict[str, str] = {
    "hour_sin": "Time of day",
    "hour_cos": "Time of day",
    "day_of_week": "Day of week",
    "is_weekend": "Weekend pattern",
    "stop_sequence": "Stop progression",
    "route_distance_km": "Route distance",
    "scheduled_duration_min": "Scheduled duration",
    "prev_delay_min": "Upstream segment delay",
    "current_speed_kmh": "Current GPS speed",
    "stop_hist_median_delay_min": "Historical stop delay",
}


@lru_cache(maxsize=1)
def _load_bundle(path: Path, modified_ns: int) -> dict[str, Any]:
    """Reuse the locally trained model until the artifact is replaced."""
    import joblib
    return joblib.load(path)


def predict_delay(
    *,
    observed_at_iso: str | None = None,
    stop_id: str | None = None,
    stop_sequence: int = 1,
    route_distance_km: float = 0.0,
    scheduled_duration_min: float = 0.0,
    prev_delay_seconds: float = 0.0,
    current_speed_kmh: float | None = None,
    artifact_dir: Path | None = None,
) -> DelayPredictionResponse:
    """Return an explainable ML delay prediction ONLY if a gated model artifact exists."""
    artifact_dir = artifact_dir or DEFAULT_ARTIFACT_DIR
    model_path = artifact_dir / "delay_model.pkl"
    metrics_path = artifact_dir / "model_metrics.json"

    if not model_path.exists() or not metrics_path.exists():
        return DelayPredictionResponse(
            available=False,
            reasonCode="untrained",
            message="ML delay model not trained yet; requires validated historical transit data.",
        )

    with metrics_path.open("r", encoding="utf-8") as handle:
        metrics_data: dict[str, Any] = json.load(handle)

    if not metrics_data.get("passedGate"):
        return DelayPredictionResponse(
            available=False,
            reasonCode="failed_gate",
            message="ML model did not beat chronological baseline and remains disabled.",
        )

    try:
        import pandas as pd
        bundle = _load_bundle(model_path, model_path.stat().st_mtime_ns)
    except ImportError:
        return DelayPredictionResponse(
            available=False,
            reasonCode="missing_ml_deps",
            message="Optional ML runtime dependencies (requirements-ml.txt) are not installed.",
        )

    dt = (
        datetime.fromisoformat(observed_at_iso.replace("Z", "+00:00"))
        if observed_at_iso
        else datetime.now(timezone.utc)
    )
    dt = dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    hours = dt.hour + dt.minute / 60.0
    dow = float(dt.weekday())
    stop_medians: dict[str, float] = bundle.get("stopMedians", {})
    global_median = float(bundle.get("globalTrainMedian", 0.0))

    row = {
        "hour_sin": math.sin(2.0 * math.pi * hours / 24.0),
        "hour_cos": math.cos(2.0 * math.pi * hours / 24.0),
        "day_of_week": dow,
        "is_weekend": 1.0 if dow >= 5 else 0.0,
        "stop_sequence": float(stop_sequence),
        "route_distance_km": float(route_distance_km),
        "scheduled_duration_min": float(scheduled_duration_min),
        "prev_delay_min": float(prev_delay_seconds) / 60.0,
        "current_speed_kmh": float(current_speed_kmh) if current_speed_kmh is not None else 30.0,
        "stop_hist_median_delay_min": float(stop_medians.get(stop_id or "", global_median)),
    }
    features_df = pd.DataFrame([row])[FEATURE_COLUMNS]

    model = bundle["model"]
    pred_min = round(float(model.predict(features_df)[0]), 1)

    explainer = bundle.get("explainer")
    factors: list[ShapFactor] = []
    if explainer is not None:
        shap_vals = explainer.shap_values(features_df)
        vals = shap_vals[0] if hasattr(shap_vals, "__len__") else []
        paired = sorted(
            zip(FEATURE_COLUMNS, vals),
            key=lambda pair: abs(float(pair[1])),
            reverse=True,
        )
        seen_labels: set[str] = set()
        for col, impact in paired:
            label = FEATURE_LABELS.get(col, col)
            if label in seen_labels:
                continue
            seen_labels.add(label)
            factors.append(ShapFactor(feature=label, impactMinutes=round(float(impact), 2)))
            if len(factors) >= 3:
                break

    evaluation = ModelEvaluationSummary(
        modelName=str(metrics_data["modelName"]),
        maeMinutes=float(metrics_data["maeMinutes"]),
        rmseMinutes=float(metrics_data["rmseMinutes"]),
        baselineMaeMinutes=float(metrics_data["baselineMaeMinutes"]),
        trainSamples=int(metrics_data["trainSamples"]),
        testSamples=int(metrics_data["testSamples"]),
        trainedAt=str(metrics_data["trainedAt"]),
    )

    return DelayPredictionResponse(
        available=True,
        predictedDelayMinutes=pred_min,
        topFactors=factors,
        evaluation=evaluation,
    )
