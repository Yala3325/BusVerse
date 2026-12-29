"""Historical transit delay validator, chronological trainer, and SHAP artifact builder.

Trains ONLY on validated historical datasets (such as ODbL-licensed punctuality or
service_days CSVs from github.com/reclaimchennai/apsrtc). Never trains on synthetic delays.
"""

import io
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import joblib
import numpy as np
import pandas as pd
import shap
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, root_mean_squared_error
from xgboost import XGBRegressor

from app.ml.constants import DEFAULT_ARTIFACT_DIR, FEATURE_COLUMNS

REQUIRED_COLUMNS = {"observed_at", "delay_seconds"}

PUNCTUALITY_URLS = [
    f"https://raw.githubusercontent.com/reclaimchennai/apsrtc/main/data/punctuality/2026-11-{day:02d}.csv.gz"
    for day in range(3, 11)
]



def adapt_reclaim_dataframe(df: pd.DataFrame, source_date: str | None = None) -> pd.DataFrame:
    """Normalize reclaimchennai/apsrtc punctuality or service_days CSVs to canonical columns."""
    if REQUIRED_COLUMNS.issubset(df.columns):
        return df

    if {"arr", "place_id", "seq", "delay_min", "skipped"}.issubset(df.columns):
        valid = df.loc[(df["skipped"] == 0) & df["arr"].notna() & df["delay_min"].notna()]
        return pd.DataFrame({
            "observed_at": pd.to_datetime(valid["arr"], format="ISO8601", utc=True, errors="coerce"),
            "stop_id": valid["place_id"].astype("string"),
            "stop_sequence": valid["seq"],
            "delay_seconds": pd.to_numeric(valid["delay_min"], errors="coerce") * 60,
        })

    adapted = df.copy()

    # Map delay column (units in minutes for reclaimchennai/apsrtc historical exports).
    if "delay_seconds" not in adapted.columns:
        for col in ("delay_min", "end_delay_min", "start_delay_min", "median_delay_min", "delay"):
            if col in adapted.columns:
                vals = pd.to_numeric(adapted[col], errors="coerce")
                # If column is named *_min or values look like minutes, convert to seconds.
                adapted["delay_seconds"] = vals if col == "delay" and vals.abs().median() > 180 else vals * 60.0
                break

    if "prev_delay_seconds" not in adapted.columns and "start_delay_min" in adapted.columns:
        adapted["prev_delay_seconds"] = pd.to_numeric(adapted["start_delay_min"], errors="coerce").fillna(0.0) * 60.0

    # Construct observed_at UTC timestamp from date + time columns when absent.
    if "observed_at" not in adapted.columns:
        date_series = (
            adapted["date"].astype(str)
            if "date" in adapted.columns
            else pd.Series([source_date or ""] * len(adapted), index=adapted.index)
        )
        time_col = next(
            (c for c in ("gps_end", "gps_arrival", "scheduled", "sched_start", "time") if c in adapted.columns),
            None,
        )
        if time_col:
            combined = date_series.str.strip() + " " + adapted[time_col].astype(str).str.strip()
        else:
            combined = date_series.str.strip() + " 12:00:00"
        parsed = pd.to_datetime(combined, errors="coerce")
        if parsed.dt.tz is None:
            parsed = parsed.dt.tz_localize("Asia/Kolkata", nonexistent="NaT", ambiguous="NaT").dt.tz_convert("UTC")
        adapted["observed_at"] = parsed

    return adapted


def validate_historical_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    """Validate required columns, timestamps, and delay bounds; reject insufficient spans."""
    adapted = adapt_reclaim_dataframe(df)
    missing = REQUIRED_COLUMNS - set(adapted.columns)
    if missing:
        raise ValueError(f"Historical dataset missing required columns: {sorted(missing)}")

    cleaned = adapted.copy()
    cleaned["observed_dt"] = pd.to_datetime(cleaned["observed_at"], utc=True, errors="coerce")
    cleaned = cleaned.dropna(subset=["observed_dt", "delay_seconds"])
    cleaned["delay_min"] = pd.to_numeric(cleaned["delay_seconds"], errors="coerce") / 60.0
    cleaned = cleaned.dropna(subset=["delay_min"])

    # Remove physically implausible GPS/clock corruption (> 6 hours early/late).
    cleaned = cleaned[(cleaned["delay_min"] >= -60.0) & (cleaned["delay_min"] <= 360.0)]

    if len(cleaned) < 50:
        raise ValueError(f"Insufficient validated observations ({len(cleaned)} < 50 minimum).")

    distinct_days = cleaned["observed_dt"].dt.date.nunique()
    if distinct_days < 2:
        raise ValueError("Chronological split requires at least 2 distinct observation dates.")

    return cleaned.sort_values("observed_dt").reset_index(drop=True)


def build_base_features(df: pd.DataFrame) -> pd.DataFrame:
    """Engineer leakage-free time, speed, and route context features."""
    out = pd.DataFrame(index=df.index)
    hours = df["observed_dt"].dt.hour + df["observed_dt"].dt.minute / 60.0
    out["hour_sin"] = np.sin(2.0 * math.pi * hours / 24.0)
    out["hour_cos"] = np.cos(2.0 * math.pi * hours / 24.0)
    out["day_of_week"] = df["observed_dt"].dt.dayofweek.astype(float)
    out["is_weekend"] = (out["day_of_week"] >= 5).astype(float)

    def numeric(name: str, default: float) -> pd.Series:
        column = df[name] if name in df else pd.Series(default, index=df.index)
        return pd.to_numeric(column, errors="coerce").fillna(default)

    out["stop_sequence"] = numeric("stop_sequence" if "stop_sequence" in df else "n_stops", 1)
    out["route_distance_km"] = numeric("route_distance_km", 0)
    out["scheduled_duration_min"] = numeric("scheduled_duration_min", 0)
    out["prev_delay_min"] = numeric("prev_delay_seconds", 0) / 60
    out["current_speed_kmh"] = numeric("current_speed_kmh", 30)
    return out


def chronological_split(
    df: pd.DataFrame,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split time-sorted observations strictly chronologically without shuffling."""
    n = len(df)
    train_end = int(n * train_ratio)
    val_end = int(n * (train_ratio + val_ratio))
    return df.iloc[:train_end].copy(), df.iloc[train_end:val_end].copy(), df.iloc[val_end:].copy()


def train_and_evaluate(
    df: pd.DataFrame,
    artifact_dir: Path = DEFAULT_ARTIFACT_DIR,
) -> dict[str, Any]:
    """Validate, chronologically split, benchmark, and persist model only if it beats baseline."""
    validated = validate_historical_dataframe(df)
    if "stop_id" in validated:
        validated["stop_id"] = validated["stop_id"].astype("string")
    train_df, val_df, test_df = chronological_split(validated)

    group_col = "stop_id" if "stop_id" in train_df.columns else ("depot" if "depot" in train_df.columns else None)
    stop_medians = train_df.groupby(group_col)["delay_min"].median().to_dict() if group_col else {}
    global_train_median = float(train_df["delay_min"].median())

    def attach_target_encoding(part: pd.DataFrame) -> pd.DataFrame:
        feats = build_base_features(part)
        if group_col and group_col in part.columns:
            feats["stop_hist_median_delay_min"] = (
                part[group_col].map(stop_medians).fillna(global_train_median).astype(float)
            )
        else:
            feats["stop_hist_median_delay_min"] = global_train_median
        return feats[FEATURE_COLUMNS]

    X_train = attach_target_encoding(train_df)
    y_train = train_df["delay_min"].to_numpy()
    X_val = attach_target_encoding(val_df)
    y_val = val_df["delay_min"].to_numpy()
    X_test = attach_target_encoding(test_df)
    y_test = test_df["delay_min"].to_numpy()

    baseline_pred = np.full_like(y_test, fill_value=global_train_median, dtype=float)
    baseline_mae = float(mean_absolute_error(y_test, baseline_pred))
    baseline_rmse = float(root_mean_squared_error(y_test, baseline_pred))

    ridge = Ridge(alpha=1.0)
    ridge.fit(X_train, y_train)
    ridge_val_mae = float(mean_absolute_error(y_val, ridge.predict(X_val)))

    xgb = XGBRegressor(
        n_estimators=120,
        max_depth=4,
        learning_rate=0.08,
        subsample=0.85,
        colsample_bytree=0.85,
        random_state=42,
        n_jobs=2,
    )
    xgb.fit(X_train, y_train)
    xgb_val_mae = float(mean_absolute_error(y_val, xgb.predict(X_val)))

    best_name, best_model = ("xgboost", xgb) if xgb_val_mae <= ridge_val_mae else ("ridge", ridge)
    test_preds = best_model.predict(X_test)
    test_mae = float(mean_absolute_error(y_test, test_preds))
    test_rmse = float(root_mean_squared_error(y_test, test_preds))

    passed_gate = test_mae < baseline_mae and test_rmse <= baseline_rmse * 1.05

    artifact_dir.mkdir(parents=True, exist_ok=True)
    metrics_payload = {
        "modelName": best_name,
        "passedGate": passed_gate,
        "maeMinutes": round(test_mae, 2),
        "rmseMinutes": round(test_rmse, 2),
        "baselineMaeMinutes": round(baseline_mae, 2),
        "baselineRmseMinutes": round(baseline_rmse, 2),
        "trainSamples": int(len(train_df)),
        "valSamples": int(len(val_df)),
        "testSamples": int(len(test_df)),
        "trainedAt": datetime.now(timezone.utc).isoformat(),
    }

    with (artifact_dir / "model_metrics.json").open("w", encoding="utf-8") as handle:
        json.dump(metrics_payload, handle, indent=2)

    if passed_gate:
        explainer = (
            shap.TreeExplainer(best_model)
            if best_name == "xgboost"
            else shap.LinearExplainer(best_model, X_train.iloc[: min(200, len(X_train))])
        )
        bundle = {
            "modelName": best_name,
            "model": best_model,
            "explainer": explainer,
            "stopMedians": stop_medians,
            "globalTrainMedian": global_train_median,
            "featureColumns": FEATURE_COLUMNS,
        }
        joblib.dump(bundle, artifact_dir / "delay_model.pkl")

    return metrics_payload


def sample_daily(source, limit: int = 60_000) -> pd.DataFrame:
    daily = pd.read_csv(source, compression="gzip",
                        usecols=["place_id", "arr", "seq", "delay_min", "skipped"],
                        dtype={"place_id": "string"})
    records = adapt_reclaim_dataframe(daily).dropna()
    return records.sample(n=min(len(records), limit), random_state=42)


def download_and_train_from_github(
    artifact_dir: Path = DEFAULT_ARTIFACT_DIR,
    max_rows_per_day: int = 60_000,
) -> dict[str, Any]:
    """Use the same dated APSRTC punctuality observations as local training."""
    frames = []
    with httpx.Client(follow_redirects=True, timeout=120.0) as client:
        for url in PUNCTUALITY_URLS:
            resp = client.get(url)
            resp.raise_for_status()
            frames.append(sample_daily(io.BytesIO(resp.content), max_rows_per_day))
    return train_and_evaluate(pd.concat(frames, ignore_index=True), artifact_dir)


if __name__ == "__main__":
    import sys

    if len(sys.argv) >= 3 and sys.argv[1] == "--daily":
        frames = [sample_daily(path) for path in sorted(Path(sys.argv[2]).glob("????-??-??.csv.gz"))]
        print(json.dumps(train_and_evaluate(pd.concat(frames, ignore_index=True)), indent=2))
    elif len(sys.argv) >= 2 and sys.argv[1] == "--from-github":
        report = download_and_train_from_github()
        print(json.dumps(report, indent=2))
    elif len(sys.argv) >= 2:
        source_path = Path(sys.argv[1])
        raw_df = pd.read_csv(source_path)
        report = train_and_evaluate(raw_df)
        print(json.dumps(report, indent=2))
    else:
        print(
            "Usage:\n"
            "  python -m app.ml.train_delay_model --from-github\n"
            "  python -m app.ml.train_delay_model <path_to_validated_historical_csv_or_gz>"
        )
        sys.exit(1)
