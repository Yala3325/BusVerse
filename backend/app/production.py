"""Serve the compiled UI and API together, with a dependency readiness check."""
from pathlib import Path

from fastapi import HTTPException
from fastapi.staticfiles import StaticFiles

from app.main import create_app
from app.services.delay_predictor import predict_delay
from app.services.gtfs_queries import get_gtfs_status

app = create_app()


@app.get("/ready")
def ready():
    if not get_gtfs_status().available:
        raise HTTPException(503, "GTFS unavailable")
    if not predict_delay().available:
        raise HTTPException(503, "Delay model unavailable")
    return {"status": "ready"}


dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
