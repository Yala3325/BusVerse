"""Tests for APSRTC GTFS-RT feed normalization, freshness rules, and fallback behavior."""

from fastapi.testclient import TestClient

from app.main import app
from app.services.feed_poller import feed_cache, normalize_feeds

SAMPLE_POSITIONS = {
    "header": {"gtfsRealtimeVersion": "2.0", "timestamp": "1798453340"},
    "entity": [
        {
            "id": "28122026_ICP2_1_RAMACHANDRAPURAM",
            "vehicle": {
                "trip": {
                    "tripId": "ICP2_1_RAMACHANDRAPURAM",
                    "startDate": "20261228",
                    "scheduleRelationship": "SCHEDULED",
                    "routeId": "icp2-ichapuram-ramachandrapuram",
                },
                "position": {
                    "latitude": 19.0493,
                    "longitude": 84.63491,
                    "bearing": 44.7,
                    "speed": 15.555555,
                },
                "currentStopSequence": 29,
                "currentStatus": "IN_TRANSIT_TO",
                "timestamp": "1798453300",
                "stopId": "5331",
                "vehicle": {
                    "id": "28122026_ICP2_1_RAMACHANDRAPURAM",
                    "label": "AP39Z0824",
                    "licensePlate": "AP39Z0824",
                },
            },
        },
        {
            "id": "28122026_E023_1_BHIMAVARAM",
            "vehicle": {
                "position": {
                    "latitude": 16.55611,
                    "longitude": 81.50529,
                    "bearing": 124.2,
                    "speed": 4.9722223,
                },
                "timestamp": "1798453100",
                "vehicle": {
                    "id": "28122026_E023_1_BHIMAVARAM",
                    "label": "AP35Z0136",
                    "licensePlate": "AP35Z0136",
                },
            },
        },
        {
            "id": "INVALID_OLD_BUS",
            "vehicle": {
                "position": {"latitude": 0.0, "longitude": 0.0},
                "timestamp": "1798450000",
                "vehicle": {"id": "INVALID_OLD_BUS"},
            },
        },
    ],
}

SAMPLE_TRIP_UPDATES = {
    "entity": [
        {
            "id": "tu-28122026_ICP2_1_RAMACHANDRAPURAM",
            "tripUpdate": {
                "trip": {"tripId": "ICP2_1_RAMACHANDRAPURAM"},
                "stopTimeUpdate": [
                    {
                        "stopSequence": 29,
                        "arrival": {"delay": 120, "time": "1798454100"},
                        "stopId": "5331",
                    }
                ],
                "vehicle": {"id": "28122026_ICP2_1_RAMACHANDRAPURAM"},
            },
        }
    ]
}

SAMPLE_VEHICLES_INFO = {
    "t": 1798453340,
    "network": "apsrtc",
    "v": {
        "28122026_ICP2_1_RAMACHANDRAPURAM": {
            "service": "SUPER LUXURY",
            "route": "ICP2",
            "ac": False,
            "depot": "ICHAPURAM",
        }
    },
}


def test_normalize_feeds_classifies_freshness_speed_and_categories() -> None:
    """Verify exact Stage 2 field mapping, speed m/s->km/h, and freshness thresholds."""
    result = normalize_feeds(
        positions_payload=SAMPLE_POSITIONS,
        trip_updates_payload=SAMPLE_TRIP_UPDATES,
        vehicles_info_payload=SAMPLE_VEHICLES_INFO,
        status_payload={"vehicles": 3},
        now_epoch=1798453340.0,
        source_url="https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json",
    )

    assert result.status.state == "online"
    assert result.status.freshVehicleCount == 1
    assert result.status.staleVehicleCount == 1
    assert result.status.unavailableVehicleCount == 1

    matched, unmatched, invalid = result.vehicles
    assert matched.freshness == "fresh"
    assert matched.speedKmh == 56.0
    assert matched.busCategory == "super_luxury"
    assert matched.serviceNumber == "ICP2"
    assert matched.etaSource == "provider_estimate"
    assert matched.upcomingStopDelaySec == 120

    assert unmatched.freshness == "stale"
    assert unmatched.busCategory == "unclassified"
    assert unmatched.tripId is None

    assert invalid.freshness == "unavailable"
    assert invalid.latitude is None
    assert invalid.longitude is None


def test_live_endpoint_returns_unavailable_without_fake_buses(monkeypatch) -> None:
    """Verify upstream network failures return honest unavailable status and empty list."""
    feed_cache.clear()

    class FailingClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url: str):
            raise ConnectionError("Simulated upstream outage")

    monkeypatch.setattr("app.services.feed_poller.httpx.AsyncClient", FailingClient)

    client = TestClient(app)
    response = client.get("/api/v1/vehicles")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"]["state"] == "unavailable"
    assert payload["vehicles"] == []
