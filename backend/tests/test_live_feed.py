"""Tests for APSRTC GTFS-RT normalization, fault tolerance, failover, and recovery."""

import asyncio
from dataclasses import replace

import httpx
from fastapi.testclient import TestClient

from app.main import app
from app.services import feed_poller
from app.services.feed_poller import feed_cache, normalize_failover_feeds, normalize_feeds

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


class _DummyResponse:
    def __init__(self, status_code: int, payload=None, json_exc: Exception | None = None) -> None:
        self.status_code = status_code
        self._payload = payload
        self._json_exc = json_exc

    def json(self):
        if self._json_exc:
            raise self._json_exc
        return self._payload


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
    assert result.status.activeSource == "primary"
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
    """Verify cold-start upstream failures return honest unavailable status and empty list."""
    feed_cache.clear()
    monkeypatch.setattr(
        feed_poller,
        "settings",
        replace(
            feed_poller.settings,
            upstream_max_retries=0,
            upstream_retry_base_delay_seconds=0.0,
        ),
    )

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
    assert payload["status"]["usingCachedSnapshot"] is False
    assert payload["vehicles"] == []


def test_retries_preserve_snapshot_and_recover(monkeypatch) -> None:
    """Verify fast retries, snapshot preservation on outage, validation rejection, and recovery."""
    feed_cache.clear()
    now_epoch = int(feed_poller.time.time())
    live_positions = {
        "header": {"timestamp": str(now_epoch)},
        "entity": [
            {
                "id": "V_OK_1",
                "vehicle": {
                    "position": {"latitude": 16.5062, "longitude": 80.648, "bearing": 90.0, "speed": 12.0},
                    "timestamp": str(now_epoch - 15),
                    "vehicle": {"id": "V_OK_1", "label": "AP16Z0001"},
                },
            }
        ],
    }

    monkeypatch.setattr(
        feed_poller,
        "settings",
        replace(
            feed_poller.settings,
            upstream_max_retries=2,
            upstream_retry_base_delay_seconds=0.0,
            apsrtc_fallback_vehicles_url=None,
        ),
    )

    mode = {"phase": "retry_then_ok", "attempts": 0}

    class FakeClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def get(self, url: str):
            if "vehicle_positions" in url:
                mode["attempts"] += 1
                if mode["phase"] == "retry_then_ok":
                    if mode["attempts"] < 3:
                        return _DummyResponse(503, {"error": "busy"})
                    return _DummyResponse(200, live_positions)
                if mode["phase"] == "timeout":
                    raise httpx.ReadTimeout("Simulated timeout")
                if mode["phase"] == "corrupt":
                    return _DummyResponse(200, {"error": "bad gateway", "entity": "invalid"})
                if mode["phase"] == "recover":
                    return _DummyResponse(200, live_positions)
            if "trip_updates" in url:
                return _DummyResponse(200, {"entity": []})
            if "vehicles_info" in url:
                return _DummyResponse(200, {"v": {}})
            if "status.json" in url:
                return _DummyResponse(200, {"vehicles": 1})
            return _DummyResponse(404)

    monkeypatch.setattr("app.services.feed_poller.httpx.AsyncClient", FakeClient)
    client = TestClient(app)

    # 1. Transient 503 twice -> recovers on 3rd retry within single request!
    res1 = client.get("/api/v1/vehicles")
    assert res1.status_code == 200
    body1 = res1.json()
    assert body1["status"]["state"] == "online"
    assert len(body1["vehicles"]) == 1
    original_obs = body1["vehicles"][0]["observedAt"]

    # 2. Timeout outage -> preserves last known snapshot & original timestamp!
    mode["phase"] = "timeout"
    res2 = client.get("/api/v1/vehicles?force_refresh=true")
    body2 = res2.json()
    assert body2["status"]["state"] == "degraded"
    assert body2["status"]["usingCachedSnapshot"] is True
    assert body2["status"]["activeSource"] == "cache"
    assert body2["status"]["circuitState"] == "open"
    assert len(body2["vehicles"]) == 1
    assert body2["vehicles"][0]["observedAt"] == original_obs

    # 3. Corrupt JSON schema -> rejected without wiping preserved snapshot!
    mode["phase"] = "corrupt"
    res3 = client.get("/api/v1/vehicles?force_refresh=true")
    body3 = res3.json()
    assert body3["status"]["state"] == "degraded"
    assert body3["status"]["usingCachedSnapshot"] is True
    assert len(body3["vehicles"]) == 1

    # 4. Health metrics reflect rejections & failures accurately
    health = client.get("/api/v1/feed/health").json()
    assert health["validationRejections"] >= 1
    assert health["preservedCacheHits"] >= 2

    # 5. Upstream recovers -> circuit closes and recovery timestamp recorded!
    mode["phase"] = "recover"
    res4 = client.get("/api/v1/vehicles?force_refresh=true")
    body4 = res4.json()
    assert body4["status"]["state"] == "online"
    assert body4["status"]["usingCachedSnapshot"] is False
    assert body4["status"]["consecutiveFailures"] == 0
    assert body4["status"]["circuitState"] == "closed"

    health_after = client.get("/api/v1/feed/health").json()
    assert health_after["lastRecoveryAt"] is not None


def test_failover_and_single_flight_coalescing(monkeypatch) -> None:
    """Verify automatic failover to authorized REST endpoint and single-flight coalescing."""
    feed_cache.clear()
    now_epoch = int(feed_poller.time.time())
    rest_failover_payload = {
        "system": "apsrtc",
        "feed_age_s": 24,
        "matched": 6109,
        "buses": [
            {
                "bus": "AP39FB1001",
                "lat": 16.51,
                "lon": 80.65,
                "bearing": 120.0,
                "speed_kmh": 36.0,
                "fix_age_s": 10,
                "route_id": "9547-vja-tpt",
                "trip_id": "9547_1",
                "status": "IN_TRANSIT_TO",
                "route": "9547",
            }
        ],
    }

    # Unit check on live-observed Reclaim REST failover normalization
    fb_parsed = normalize_failover_feeds(
        rest_failover_payload,
        now_epoch=float(now_epoch),
        source_url="https://api.reclaim.city/transit/v1/buses?system=apsrtc",
    )
    assert fb_parsed.status.activeSource == "failover"
    assert fb_parsed.vehicles[0].vehicleId == "AP39FB1001"
    assert fb_parsed.vehicles[0].registrationNumber == "AP39FB1001"
    assert fb_parsed.vehicles[0].speedKmh == 36.0
    assert fb_parsed.vehicles[0].currentStatus == "IN_TRANSIT_TO"
    assert fb_parsed.vehicles[0].freshness == "fresh"

    monkeypatch.setattr(
        feed_poller,
        "settings",
        replace(
            feed_poller.settings,
            upstream_max_retries=0,
            upstream_retry_base_delay_seconds=0.0,
            apsrtc_fallback_vehicles_url="https://api.reclaim.city/transit/v1/buses?system=apsrtc",
        ),
    )

    counts = {"primary": 0, "fallback": 0}

    class FailoverClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def get(self, url: str):
            await asyncio.sleep(0.02)
            if "vehicle_positions" in url:
                counts["primary"] += 1
                return _DummyResponse(503, {"error": "primary down"})
            if "api.reclaim.city" in url:
                counts["fallback"] += 1
                return _DummyResponse(200, rest_failover_payload)
            return _DummyResponse(200, {})

    monkeypatch.setattr("app.services.feed_poller.httpx.AsyncClient", FailoverClient)

    async def _run_concurrent():
        return await asyncio.gather(*(feed_cache.get_live_vehicles() for _ in range(8)))

    results = asyncio.run(_run_concurrent())
    assert len(results) == 8
    assert counts["primary"] == 1
    assert counts["fallback"] == 1
    assert all(r.status.activeSource == "failover" and r.status.state == "online" for r in results)


def test_http_429_500_retries_trip_updates_and_restart_snapshot_recovery(tmp_path, monkeypatch) -> None:
    """Verify HTTP 429/500 retries, /api/v1/trip-updates, /health, and persisted restart recovery."""
    snap_file = tmp_path / "persisted_snapshot.json"
    feed_cache.clear()
    now_epoch = int(feed_poller.time.time())
    live_positions = {
        "header": {"timestamp": str(now_epoch)},
        "entity": [
            {
                "id": "V_PERSIST_1",
                "vehicle": {
                    "trip": {"tripId": "T_P_1", "routeId": "R_P_1"},
                    "position": {"latitude": 16.51, "longitude": 80.65, "bearing": 180.0, "speed": 11.0},
                    "timestamp": str(now_epoch - 20),
                    "vehicle": {"id": "V_PERSIST_1", "label": "AP39P0001"},
                },
            }
        ],
    }

    monkeypatch.setattr(
        feed_poller,
        "settings",
        replace(
            feed_poller.settings,
            upstream_max_retries=2,
            upstream_retry_base_delay_seconds=0.0,
            apsrtc_fallback_vehicles_url=None,
            snapshot_cache_path=snap_file,
        ),
    )

    attempt_state = {"calls": 0}

    class Retry429500Client:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def get(self, url: str):
            if "vehicle_positions" in url:
                attempt_state["calls"] += 1
                if attempt_state["calls"] == 1:
                    return _DummyResponse(429, {"error": "rate_limited"})
                if attempt_state["calls"] == 2:
                    return _DummyResponse(500, {"error": "server_error"})
                return _DummyResponse(200, live_positions)
            if "trip_updates" in url:
                return _DummyResponse(200, SAMPLE_TRIP_UPDATES)
            if "vehicles_info" in url:
                return _DummyResponse(200, {"v": {}})
            if "status.json" in url:
                return _DummyResponse(200, {"vehicles": 1})
            return _DummyResponse(404)

    monkeypatch.setattr("app.services.feed_poller.httpx.AsyncClient", Retry429500Client)
    client = TestClient(app)

    # 1. Recovers across 429 + 500 within the same poll and writes persisted snapshot
    veh_resp = client.get("/api/v1/vehicles")
    assert veh_resp.status_code == 200
    assert len(veh_resp.json()["vehicles"]) == 1
    assert snap_file.exists()

    # 2. /api/v1/trip-updates and /health work cleanly
    tu_resp = client.get("/api/v1/trip-updates")
    assert tu_resp.status_code == 200
    assert tu_resp.json()["count"] == 1

    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    assert health_resp.json()["status"] == "ok"

    # 3. Simulated backend restart clears RAM -> load_persisted_snapshot restores original bus & timestamp!
    feed_cache.clear()
    assert feed_cache.load_persisted_snapshot(snap_file) is True
    assert feed_cache._last_valid_snapshot is not None
    assert feed_cache._last_valid_snapshot.status.usingCachedSnapshot is True
    assert feed_cache._last_valid_snapshot.vehicles[0].vehicleId == "V_PERSIST_1"

