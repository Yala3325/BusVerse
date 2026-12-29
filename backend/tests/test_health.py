"""Tests for the BusVerse Stage 3 base FastAPI application."""

from fastapi.testclient import TestClient

from app.main import app


def test_health_endpoint_returns_ok() -> None:
    """Verify /health returns 200 and enforces minimum safe polling interval."""
    client = TestClient(app)
    response = client.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "busverse-api"
    assert payload["upstream_poll_interval_seconds"] >= 15
