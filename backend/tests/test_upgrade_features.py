"""Tests for upgraded real-time telemetry metadata, nearby buses, and unified search."""

from fastapi.testclient import TestClient

from app.main import app
from app.services.feed_poller import normalize_feeds


def test_vehicles_info_extended_fields() -> None:
    """Verify low_floor, operator, status, and next_stop fields map from vehicles_info."""
    pos_payload = {
        "entity": [
            {
                "id": "28122026_GK06_5_ALIPIRI",
                "vehicle": {
                    "position": {"latitude": 13.6288, "longitude": 79.4192, "bearing": 90.0, "speed": 10.0},
                    "timestamp": "1798457200",
                    "vehicle": {"id": "28122026_GK06_5_ALIPIRI", "label": "AP03Z9999"},
                },
            }
        ]
    }
    info_payload = {
        "v": {
            "28122026_GK06_5_ALIPIRI": {
                "service": "GREEN SAPTAGIRI(2+2 AC EV)",
                "ac": True,
                "electric": True,
                "low_floor": True,
                "operator": "APSRTC",
                "depot": "ALIPIRI",
                "route": "7334",
                "status": "waiting_for_next_trip",
                "next_stop": "Tirumala",
            }
        }
    }

    res = normalize_feeds(
        positions_payload=pos_payload,
        vehicles_info_payload=info_payload,
        now_epoch=1798457220.0,
    )
    bus = res.vehicles[0]
    assert bus.busCategory == "electric"
    assert bus.ac is True
    assert bus.lowFloor is True
    assert bus.operator == "APSRTC"
    assert bus.vehicleStatus == "waiting_for_next_trip"
    assert bus.upcomingStopName == "Tirumala"
    assert bus.serviceNumber == "7334"


def test_nearby_buses_and_unified_search(monkeypatch) -> None:
    """Verify /api/v1/buses/nearby distance sort and /api/v1/search categorized results."""
    async def mock_snapshot():
        return normalize_feeds(
            positions_payload={
                "entity": [
                    {
                        "id": "BUS_NEAR",
                        "vehicle": {
                            "position": {"latitude": 16.5062, "longitude": 80.6480, "speed": 12.0},
                            "timestamp": "1798457200",
                            "vehicle": {"id": "BUS_NEAR", "label": "AP39Z1111"},
                        },
                    },
                    {
                        "id": "BUS_FAR",
                        "vehicle": {
                            "position": {"latitude": 17.6868, "longitude": 83.2185, "speed": 15.0},
                            "timestamp": "1798457200",
                            "vehicle": {"id": "BUS_FAR", "label": "AP31Z2222"},
                        },
                    },
                ]
            },
            now_epoch=1798457220.0,
        )

    monkeypatch.setattr("app.api.journey.feed_cache.get_live_vehicles", mock_snapshot)
    monkeypatch.setattr("app.api.search.feed_cache.get_live_vehicles", mock_snapshot)

    client = TestClient(app)

    nearby_resp = client.get("/api/v1/buses/nearby?lat=16.5062&lon=80.6480&radius_km=25")
    assert nearby_resp.status_code == 200
    nearby = nearby_resp.json()
    assert len(nearby) == 1
    assert nearby[0]["registrationNumber"] == "AP39Z1111"
    assert nearby[0]["distanceKm"] == 0.0

    search_resp = client.get("/api/v1/search?q=AP31Z2222")
    assert search_resp.status_code == 200
    data = search_resp.json()
    assert len(data["buses"]) == 1
    assert data["buses"][0]["vehicleId"] == "BUS_FAR"
