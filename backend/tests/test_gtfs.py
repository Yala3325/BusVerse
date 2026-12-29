"""Tests for static GTFS import, route/city/stop search, geometry, and trip matching."""

import zipfile
from dataclasses import replace
from pathlib import Path

from fastapi.testclient import TestClient

from app.database import gtfs_db
from app.main import app
from app.services.gtfs_importer import import_gtfs_from_zip


def _create_sample_gtfs_zip(zip_path: Path) -> None:
    with zipfile.ZipFile(zip_path, "w") as archive:
        archive.writestr(
            "routes.txt",
            "route_id,route_short_name,route_long_name,route_type,route_desc\n"
            "r-vja-gnt,100,Vijayawada - Guntur,3,Express\n",
        )
        archive.writestr(
            "stops.txt",
            "stop_id,stop_name,stop_lat,stop_lon\n"
            "s1,Vijayawada PNBS,16.5062,80.6480\n"
            "s2,Mangalagiri,16.4307,80.5682\n"
            "s3,Guntur Bus Station,16.3067,80.4365\n",
        )
        archive.writestr(
            "trips.txt",
            "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n"
            "r-vja-gnt,daily,T100_1,Guntur,0,sh_100\n",
        )
        archive.writestr(
            "stop_times.txt",
            "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
            "T100_1,08:00:00,08:05:00,s1,1\n"
            "T100_1,08:30:00,08:32:00,s2,2\n"
            "T100_1,09:05:00,09:05:00,s3,3\n",
        )
        archive.writestr(
            "shapes.txt",
            "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n"
            "sh_100,16.5062,80.6480,1\n"
            "sh_100,16.4307,80.5682,2\n"
            "sh_100,16.3067,80.4365,3\n",
        )
        archive.writestr("feed_info.txt", "feed_version\n202611111411\n")


def test_gtfs_import_and_route_trip_queries(tmp_path: Path, monkeypatch) -> None:
    """Verify GTFS zip import, stop/city route search, shape geometry, and trip lookup."""
    zip_path = tmp_path / "sample-gtfs.zip"
    db_path = tmp_path / "test_gtfs.db"
    _create_sample_gtfs_zip(zip_path)

    summary = import_gtfs_from_zip(zip_path, db_path)
    assert summary["routes"] == 1
    assert summary["stops"] == 3
    assert summary["feed_version"] == "202611111411"

    monkeypatch.setattr(gtfs_db, "settings", replace(gtfs_db.settings, database_url=f"sqlite:///{db_path}"))
    client = TestClient(app)

    status_resp = client.get("/api/v1/gtfs/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["available"] is True

    # Search by stop name ("Mangalagiri") returns the route serving that stop.
    search_resp = client.get("/api/v1/routes?q=Mangalagiri")
    assert search_resp.status_code == 200
    routes = search_resp.json()
    assert len(routes) == 1
    assert routes[0]["routeId"] == "r-vja-gnt"

    detail_resp = client.get("/api/v1/routes/r-vja-gnt")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert len(detail["geometry"]) == 3
    assert [s["stopName"] for s in detail["stops"]] == [
        "Vijayawada PNBS",
        "Mangalagiri",
        "Guntur Bus Station",
    ]

    trip_resp = client.get("/api/v1/trips/T100_1")
    assert trip_resp.status_code == 200
    assert trip_resp.json()["route"]["shortName"] == "100"
