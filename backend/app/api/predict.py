"""Gated ML delay prediction endpoint."""

from datetime import datetime

from fastapi import APIRouter, Query

from app.models.predict import DelayPredictionResponse
from app.services.delay_predictor import predict_delay

router = APIRouter(prefix="/api/v1", tags=["ml"])


@router.get("/predict-delay", response_model=DelayPredictionResponse)
def get_delay_prediction(
    observed_at: datetime | None = Query(default=None),
    stop_id: str | None = Query(default=None),
    stop_sequence: int = Query(default=1, ge=1),
    route_distance_km: float = Query(default=0.0, ge=0.0),
    scheduled_duration_min: float = Query(default=0.0, ge=0.0),
    prev_delay_seconds: float = Query(default=0.0),
    current_speed_kmh: float | None = Query(default=None, ge=0.0),
) -> DelayPredictionResponse:
    """Return BusVerse ML delay prediction with SHAP explanations when a validated model exists."""
    return predict_delay(
        observed_at_iso=observed_at.isoformat() if observed_at else None,
        stop_id=stop_id,
        stop_sequence=stop_sequence,
        route_distance_km=route_distance_km,
        scheduled_duration_min=scheduled_duration_min,
        prev_delay_seconds=prev_delay_seconds,
        current_speed_kmh=current_speed_kmh,
    )
