"""Tests for historical dataset validation, chronological splits, SHAP, and ML gating."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.delay_predictor import predict_delay


def _make_chronological_fixture_df(rows: int = 120):
    pd = pytest.importorskip("pandas")
    timestamps = pd.date_range("2026-11-03 06:00:00+00:00", periods=rows, freq="30min")
    records = []
    for idx, ts in enumerate(timestamps):
        prev_delay = (idx % 6) * 90.0
        speed = 20.0 if (idx % 6) >= 4 else 48.0
        delay_sec = prev_delay * 1.15 + (180.0 if speed < 30.0 else 0.0)
        records.append(
            {
                "observed_at": ts.isoformat(),
                "stop_id": f"stop_{idx % 4}",
                "stop_sequence": (idx % 12) + 1,
                "route_distance_km": 42.0,
                "scheduled_duration_min": 60.0,
                "prev_delay_seconds": prev_delay,
                "current_speed_kmh": speed,
                "delay_seconds": delay_sec,
            }
        )
    return pd.DataFrame(records)


def test_chronological_split_prevents_temporal_leakage() -> None:
    """Verify split preserves strict time ordering without shuffling."""
    pytest.importorskip("pandas")
    pytest.importorskip("xgboost")
    pytest.importorskip("shap")
    from app.ml.train_delay_model import chronological_split, validate_historical_dataframe

    df = validate_historical_dataframe(_make_chronological_fixture_df(100))
    train_df, val_df, test_df = chronological_split(df)

    assert len(train_df) == 70
    assert len(val_df) == 15
    assert len(test_df) == 15
    assert train_df["observed_dt"].max() <= val_df["observed_dt"].min()
    assert val_df["observed_dt"].max() <= test_df["observed_dt"].min()


def test_validation_rejects_single_day_dataset() -> None:
    """Verify single-day data fails validation before training."""
    pd = pytest.importorskip("pandas")
    pytest.importorskip("xgboost")
    pytest.importorskip("shap")
    from app.ml.train_delay_model import validate_historical_dataframe

    single_day = _make_chronological_fixture_df(60)
    single_day["observed_at"] = pd.date_range(
        "2026-11-03 00:00:00+00:00", periods=60, freq="15min"
    ).astype(str)
    with pytest.raises(ValueError, match="2 distinct observation dates"):
        validate_historical_dataframe(single_day)


def test_train_evaluate_and_shap_prediction(tmp_path: Path) -> None:
    """Verify model training beats baseline and returns SHAP factor attributions."""
    pytest.importorskip("pandas")
    pytest.importorskip("xgboost")
    pytest.importorskip("shap")
    from app.ml.train_delay_model import train_and_evaluate

    df = _make_chronological_fixture_df(140)
    metrics = train_and_evaluate(df, artifact_dir=tmp_path)

    assert metrics["passedGate"] is True
    assert metrics["maeMinutes"] < metrics["baselineMaeMinutes"]
    assert (tmp_path / "delay_model.pkl").exists()

    prediction = predict_delay(
        observed_at_iso="2026-11-06T09:30:00+00:00",
        stop_id="stop_2",
        stop_sequence=5,
        prev_delay_seconds=360.0,
        current_speed_kmh=22.0,
        artifact_dir=tmp_path,
    )
    assert prediction.available is True
    assert prediction.source == "ml_prediction"
    assert prediction.predictedDelayMinutes is not None
    assert len(prediction.topFactors) > 0


def test_predict_endpoint_returns_unavailable_when_untrained(tmp_path: Path, monkeypatch) -> None:
    """Verify /api/v1/predict-delay never fabricates ML estimates without a trained artifact."""
    monkeypatch.setattr("app.services.delay_predictor.DEFAULT_ARTIFACT_DIR", tmp_path)
    client = TestClient(app)
    resp = client.get("/api/v1/predict-delay?current_speed_kmh=40")

    assert resp.status_code == 200
    body = resp.json()
    assert body["available"] is False
    assert body["reasonCode"] == "untrained"
    assert body["predictedDelayMinutes"] is None


def test_reclaim_service_days_adapter() -> None:
    """Verify reclaimchennai/apsrtc historical columns adapt cleanly for chronological training."""
    pd = pytest.importorskip("pandas")
    pytest.importorskip("xgboost")
    pytest.importorskip("shap")
    from app.ml.train_delay_model import adapt_reclaim_dataframe, validate_historical_dataframe

    raw = pd.DataFrame(
        [
            {
                "date": f"2026-11-0{3 + (i % 4)}",
                "sched_start": f"{7 + (i % 10):02d}:15:00",
                "start_delay_min": float(i % 5),
                "end_delay_min": float((i % 5) * 1.5),
                "depot": "AUTONAGAR VJA",
                "n_stops": 14,
            }
            for i in range(60)
        ]
    )
    adapted = adapt_reclaim_dataframe(raw)
    validated = validate_historical_dataframe(adapted)
    assert len(validated) == 60
    assert "delay_min" in validated.columns

def test_daily_arrivals_use_real_times_and_skip_missing_stops():
    pd = pytest.importorskip("pandas")
    pytest.importorskip("shap")
    pytest.importorskip("xgboost")
    from app.ml.train_delay_model import adapt_reclaim_dataframe

    rows = pd.DataFrame({
        "arr": ["2026-11-03T06:49:19+05:30", None, "2026-11-03T07:00:00+05:30"],
        "place_id": ["001", "002", "003"],
        "seq": [2, 3, 4],
        "skipped": [0, 0, 1],
        "delay_min": [-5.7, 10, 3],
    })
    actual = adapt_reclaim_dataframe(rows)
    assert actual["stop_id"].tolist() == ["001"]
    assert actual.iloc[0]["observed_at"] == pd.Timestamp("2026-11-03T01:19:19Z")
    assert actual.iloc[0]["delay_seconds"] == pytest.approx(-342)


def test_invalid_prediction_timestamp_is_rejected():
    assert TestClient(app).get("/api/v1/predict-delay?observed_at=invalid").status_code == 422
