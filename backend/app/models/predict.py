"""Pydantic schemas for gated BusVerse ML delay predictions and SHAP explanations."""

from typing import Literal

from pydantic import BaseModel

GatedReasonCode = Literal["untrained", "failed_gate", "missing_ml_deps"]


class ShapFactor(BaseModel):
    """Single SHAP feature contribution explaining an ML delay prediction."""

    feature: str
    impactMinutes: float


class ModelEvaluationSummary(BaseModel):
    """Chronological test-set validation metrics for the active ML model."""

    modelName: str
    maeMinutes: float
    rmseMinutes: float
    baselineMaeMinutes: float
    trainSamples: int
    testSamples: int
    trainedAt: str


class DelayPredictionResponse(BaseModel):
    """Gated ML delay prediction payload clearly distinguished from schedule/provider ETA."""

    available: bool
    source: Literal["ml_prediction"] = "ml_prediction"
    reasonCode: GatedReasonCode | None = None
    predictedDelayMinutes: float | None = None
    topFactors: list[ShapFactor] = []
    evaluation: ModelEvaluationSummary | None = None
    message: str | None = None
