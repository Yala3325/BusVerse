"""Security headers, input validation, and CORS contract tests."""

from fastapi.testclient import TestClient

from app.main import app


def test_security_headers_present_on_health() -> None:
    """Verify baseline security headers are returned on API responses."""
    client = TestClient(app)
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"


def test_invalid_coordinates_and_negative_speed_rejected() -> None:
    """Verify Pydantic/FastAPI rejects invalid geospatial and ML query inputs."""
    client = TestClient(app)

    bad_nearby = client.get("/api/v1/stops/nearby?lat=99.0&lon=80.6")
    assert bad_nearby.status_code == 422

    bad_predict = client.get("/api/v1/predict-delay?current_speed_kmh=-10")
    assert bad_predict.status_code == 422


def test_cors_respects_configured_origins() -> None:
    """Verify allowed origin receives ACAO without unsafe credential wildcards."""
    client = TestClient(app)
    resp = client.get("/health", headers={"Origin": "http://localhost:5173"})
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert resp.headers.get("access-control-allow-credentials") != "true"
