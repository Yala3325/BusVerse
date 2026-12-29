"""Tests for Nearby Stops Haversine ranking, direct journeys, and 1-transfer planning."""

import zipfile
from dataclasses import replace
from pathlib import Path

from fastapi.testclient import TestClient

from app.database import gtfs_db
from app.main import app
from app.services.gtfs_importer import import_gtfs_from_zip
from app.services.journey_service import haversine_km


def _build_journey_gtfs_zip(zip_path: Path) -> None:
    with zipfile.ZipFile(zip_path, "w") as archive:
        archive.writestr(
            "routes.txt",
            "route_id,route_short_name,route_long_name,route_type,route_desc\n"
            "r1,100,Vijayawada - Mangalagiri,3,Express\n"
            "r2,200,Mangalagiri - Tenali,3,Pallevelugu\n",
        )
        archive.writestr(
            "stops.txt",
            "stop_id,stop_name,stop_lat,stop_lon\n"
            "s_vja,Vijayawada PNBS,16.5062,80.6480\n"
            "s_mgl,Mangalagiri,16.4307,80.5682\n"
            "s_ten,Tenali,16.2428,80.6400\n",
        )
        archive.writestr(
            "trips.txt",
            "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n"
            "r1,daily,T_VJA_MGL,Mangalagiri,0,\n"
            "r2,daily,T_MGL_TEN,Tenali,0,\n",
        )
        archive.writestr(
            "stop_times.txt",
            "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
            "T_VJA_MGL,08:00:00,08:00:00,s_vja,1\n"
            "T_VJA_MGL,08:30:00,08:30:00,s_mgl,2\n"
            "T_MGL_TEN,08:50:00,08:50:00,s_mgl,1\n"
            "T_MGL_TEN,09:30:00,09:30:00,s_ten,2\n",
        )


def test_haversine_distance_and_journey_planning(tmp_path: Path, monkeypatch) -> None:
    """Verify stop distance ordering, direct journeys, and 1-transfer hub connections."""
    assert haversine_km(16.5062, 80.6480, 16.5062, 80.6480) == 0.0

    zip_path = tmp_path / "journey-gtfs.zip"
    db_path = tmp_path / "journey_test.db"
    _build_journey_gtfs_zip(zip_path)
    import_gtfs_from_zip(zip_path, db_path)

    monkeypatch.setattr(gtfs_db, "settings", replace(gtfs_db.settings, database_url=f"sqlite:///{db_path}"))
    monkeypatch.setattr("app.api.journey.feed_cache.get_live_vehicles", _empty_live_snapshot)
    client = TestClient(app)

    nearby_resp = client.get("/api/v1/stops/nearby?lat=16.5062&lon=80.6480&radius_km=15")
    assert nearby_resp.status_code == 200
    nearby = nearby_resp.json()
    assert len(nearby) == 2
    assert nearby[0]["stop"]["stopId"] == "s_vja"
    assert nearby[0]["stop"]["distanceKm"] == 0.0

    direct_resp = client.get("/api/v1/journey?from_stop=s_vja&to_stop=s_mgl")
    assert direct_resp.status_code == 200
    direct = direct_resp.json()
    assert len(direct) == 1
    assert direct[0]["kind"] == "direct"
    assert direct[0]["totalDurationMinutes"] == 30

    transfer_resp = client.get("/api/v1/journey?from_stop=s_vja&to_stop=s_ten")
    assert transfer_resp.status_code == 200
    transfer = transfer_resp.json()
    assert len(transfer) == 1
    assert transfer[0]["kind"] == "transfer"
    assert transfer[0]["transferWaitMinutes"] == 20
    assert transfer[0]["totalDurationMinutes"] == 90
    assert len(transfer[0]["legs"]) == 2


async def _empty_live_snapshot():
    from app.models.live import FeedStatusResponse, VehiclesResponse

    return VehiclesResponse(
        status=FeedStatusResponse(
            state="unavailable",
            sourceUrl="",
            lastCheckedAt="2026-12-28T10:00:00Z",
            lastSuccessAt=None,
            reportedVehicleCount=0,
            freshVehicleCount=0,
            staleVehicleCount=0,
            unavailableVehicleCount=0,
            newestFixAgeSeconds=None,
            message=None,
        ),
        vehicles=[],
    )
