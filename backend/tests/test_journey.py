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


def test_strict_availability_filtering_only_returns_two_eligible_confirmed_services(
    tmp_path: Path, monkeypatch
) -> None:
    """
    Stage 20 required regression fixture:
    Contains 10 candidate records across wrong direction, invalid calendar date,
    CANCELED trip_update, SKIPPED stop_time_update, passed boarding stop,
    already departed IST trip, pickup/drop_off restriction, overnight >24:00:00 wrap,
    duplicate corridor record, and depot-only vehicle — proving ONLY TWO eligible
    confirmed services are returned alongside exact diagnostics.
    """
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from app.models.live import VehicleObservation
    from app.services.journey_service import plan_journey_detailed

    zip_path = tmp_path / "strict-gtfs.zip"
    db_path = tmp_path / "strict_gtfs.db"

    with zipfile.ZipFile(zip_path, "w") as archive:
        archive.writestr(
            "agency.txt",
            "agency_id,agency_name,agency_url,agency_timezone,agency_lang\n"
            "APSRTC,Andhra Pradesh State Road Transport Corporation,https://apsrtc.ap.gov.in,Asia/Kolkata,en\n",
        )
        archive.writestr(
            "routes.txt",
            "route_id,agency_id,route_short_name,route_long_name,route_type,route_desc\n"
            "r-cdp-kld,APSRTC,CDP2,Kadapa - Kalyandurgam,3,Express\n"
            "r-cdp-kld-dup,APSRTC,CDP2,Kadapa - Kalyandurgam,3,Express\n",
        )
        archive.writestr(
            "stops.txt",
            "stop_id,stop_name,stop_lat,stop_lon\n"
            "6021,Kadapa,14.4651,78.8311\n"
            "6099,Anantapur,14.6819,77.6006\n"
            "6361,Kalyandurgam,14.5452,77.1120\n"
            "9999,Kadapa-Unrelated-Colony,14.9000,78.9000\n",
        )
        # Differentiated calendar so Wednesday 2026-12-30 runs weekday_svc + wed_only, NOT sun_only
        archive.writestr(
            "calendar.txt",
            "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
            "weekday_svc,1,1,1,1,1,0,0,20261201,20270131\n"
            "sun_only,0,0,0,0,0,0,1,20261201,20270131\n",
        )
        archive.writestr(
            "calendar_dates.txt",
            "service_id,date,exception_type\n"
            "holiday_removed,20261230,2\n",
        )
        archive.writestr(
            "trips.txt",
            "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id,trip_short_name,trip_type\n"
            "r-cdp-kld,weekday_svc,T_ELIGIBLE_1_LIVE,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_ELIGIBLE_2_SCHED,Kalyandurgam,0,,CDP5,SUPER LUXURY\n"
            "r-cdp-kld-dup,weekday_svc,T_DUP_AT_1600,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_WRONG_DIR,Kadapa,1,,CDP2,EXPRESS\n"
            "r-cdp-kld,sun_only,T_WRONG_DATE_SUN,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,holiday_removed,T_REMOVED_EXC,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_CANCELLED_RT,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_SKIPPED_RT,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_PASSED_STOP,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_ALREADY_DEPARTED,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_NO_PICKUP,Kalyandurgam,0,,CDP2,EXPRESS\n"
            "r-cdp-kld,weekday_svc,T_OVERNIGHT_NEXT,Kalyandurgam,0,,CDP9,EXPRESS\n",
        )
        archive.writestr(
            "stop_times.txt",
            "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\n"
            # 1) Eligible #1 (LIVE_APPROACHING at 16:00, currently at earlier stop or approaching seq 1)
            "T_ELIGIBLE_1_LIVE,16:00:00,16:00:00,6021,1,0,0\n"
            "T_ELIGIBLE_1_LIVE,19:00:00,19:05:00,6099,2,0,0\n"
            "T_ELIGIBLE_1_LIVE,21:20:00,21:20:00,6361,3,0,0\n"
            # 2) Eligible #2 (SCHEDULED confirmed later departure at 20:00)
            "T_ELIGIBLE_2_SCHED,20:00:00,20:00:00,6021,1,0,0\n"
            "T_ELIGIBLE_2_SCHED,25:15:00,25:15:00,6361,2,0,0\n"
            # 3) Duplicate record on same corridor/time on alt route id -> excluded as DUPLICATE_TRIP
            "T_DUP_AT_1600,16:00:00,16:00:00,6021,1,0,0\n"
            "T_DUP_AT_1600,21:20:00,21:20:00,6361,2,0,0\n"
            # 4) Reverse direction (Kalyandurgam -> Kadapa) -> WRONG_DIRECTION
            "T_WRONG_DIR,16:10:00,16:10:00,6361,1,0,0\n"
            "T_WRONG_DIR,21:30:00,21:30:00,6021,2,0,0\n"
            # 5) Sunday-only on Wednesday -> INVALID_SERVICE_DATE
            "T_WRONG_DATE_SUN,17:00:00,17:00:00,6021,1,0,0\n"
            "T_WRONG_DATE_SUN,22:00:00,22:00:00,6361,2,0,0\n"
            # 6) calendar_dates exception_type=2 -> INVALID_SERVICE_DATE
            "T_REMOVED_EXC,17:30:00,17:30:00,6021,1,0,0\n"
            "T_REMOVED_EXC,22:30:00,22:30:00,6361,2,0,0\n"
            # 7) Cancelled by GTFS-RT TripUpdate -> TRIP_CANCELLED
            "T_CANCELLED_RT,18:00:00,18:00:00,6021,1,0,0\n"
            "T_CANCELLED_RT,23:00:00,23:00:00,6361,2,0,0\n"
            # 8) Skipped stop via GTFS-RT TripUpdate -> BOARDING_NOT_ALLOWED
            "T_SKIPPED_RT,18:30:00,18:30:00,6021,1,0,0\n"
            "T_SKIPPED_RT,23:30:00,23:30:00,6361,2,0,0\n"
            # 9) Live vehicle already at seq 2 > boarding seq 1 -> PASSED_BOARDING_STOP
            "T_PASSED_STOP,15:15:00,15:15:00,6021,1,0,0\n"
            "T_PASSED_STOP,18:00:00,18:05:00,6099,2,0,0\n"
            "T_PASSED_STOP,20:30:00,20:30:00,6361,3,0,0\n"
            # 10) Already departed at 10:00 vs 15:05 IST -> ALREADY_DEPARTED
            "T_ALREADY_DEPARTED,10:00:00,10:00:00,6021,1,0,0\n"
            "T_ALREADY_DEPARTED,15:30:00,15:30:00,6361,2,0,0\n"
            # 11) Boarding prohibited pickup_type=1 -> BOARDING_NOT_ALLOWED
            "T_NO_PICKUP,19:00:00,19:00:00,6021,1,1,0\n"
            "T_NO_PICKUP,23:55:00,23:55:00,6361,2,0,0\n"
            # 12) >=24:00:00 overnight trip on Dec 29 weekday_svc? Wait: Dec 29 (Tue) -> Dec 30 01:30 AM!
            #    Wait: 25:30:00 minus 24h = 01:30:00 on Dec 30, already past 15:05 IST!
            "T_OVERNIGHT_NEXT,25:30:00,25:30:00,6021,1,0,0\n"
            "T_OVERNIGHT_NEXT,30:00:00,30:00:00,6361,2,0,0\n",
        )

    import_gtfs_from_zip(zip_path, db_path)

    live_vehicles = [
        VehicleObservation(
            vehicleId="30122026_T_ELIGIBLE_1_LIVE",
            registrationNumber="AP03Z0355",
            tripId="T_ELIGIBLE_1_LIVE",
            routeId="r-cdp-kld",
            serviceNumber="CDP2",
            busCategory="express",
            ac=False,
            depot="KADAPA",
            startDate="20261230",
            isPassengerService=True,
            latitude=14.46,
            longitude=78.83,
            bearing=270.0,
            speedKmh=48.0,
            observedAt="2026-12-30T09:34:00+00:00",
            receivedAt="2026-12-30T09:35:00+00:00",
            freshness="fresh",
            currentStatus="IN_TRANSIT_TO",
            currentStopSequence=1,
            upcomingStopId="6021",
            upcomingStopDelaySec=0,
            upcomingEtaAt=None,
            etaSource=None,
        ),
        VehicleObservation(
            vehicleId="30122026_T_PASSED_STOP",
            registrationNumber="AP02Z0496",
            tripId="T_PASSED_STOP",
            routeId="r-cdp-kld",
            serviceNumber="CDP2",
            busCategory="express",
            ac=False,
            depot="KADAPA",
            startDate="20261230",
            isPassengerService=True,
            latitude=14.68,
            longitude=77.60,
            bearing=270.0,
            speedKmh=55.0,
            observedAt="2026-12-30T09:34:00+00:00",
            receivedAt="2026-12-30T09:35:00+00:00",
            freshness="fresh",
            currentStatus="IN_TRANSIT_TO",
            currentStopSequence=2,
            upcomingStopId="6099",
            upcomingStopDelaySec=0,
            upcomingEtaAt=None,
            etaSource=None,
        ),
        # Depot vehicle mapped to T_ELIGIBLE_2_SCHED must NOT mark it live approaching
        VehicleObservation(
            vehicleId="30122026_T_ELIGIBLE_2_SCHED_DEPOT",
            registrationNumber="AP03Z9999",
            tripId="T_ELIGIBLE_2_SCHED",
            routeId="r-cdp-kld",
            serviceNumber="CDP5",
            busCategory="super_luxury",
            ac=False,
            vehicleStatus="in_depot",
            depot="KADAPA",
            startDate="20261230",
            isPassengerService=False,
            latitude=14.46,
            longitude=78.83,
            bearing=0.0,
            speedKmh=0.0,
            observedAt="2026-12-30T09:34:00+00:00",
            receivedAt="2026-12-30T09:35:00+00:00",
            freshness="fresh",
            currentStatus="STOPPED_AT",
            currentStopSequence=1,
            upcomingStopId="6021",
            upcomingStopDelaySec=None,
            upcomingEtaAt=None,
            etaSource=None,
        ),
    ]

    tu_index = {
        "tripdate:T_CANCELLED_RT:20261230": {
            "tripId": "T_CANCELLED_RT",
            "startDate": "20261230",
            "scheduleRelationship": "CANCELED",
            "skippedStops": [],
            "skippedSequences": [],
            "bySeq": {},
            "byStop": {},
        },
        "tripdate:T_SKIPPED_RT:20261230": {
            "tripId": "T_SKIPPED_RT",
            "startDate": "20261230",
            "scheduleRelationship": "SCHEDULED",
            "skippedStops": ["6021"],
            "skippedSequences": [1],
            "bySeq": {},
            "byStop": {},
        },
    }

    now_1505_ist = datetime(2026, 12, 30, 15, 5, 0, tzinfo=ZoneInfo("Asia/Kolkata"))
    res = plan_journey_detailed(
        from_stop_id="6021",
        to_stop_id="6361",
        from_name="Kadapa",
        to_name="Kalyandurgam",
        journey_date="2026-12-30",
        live_vehicles=live_vehicles,
        trip_updates_index=tu_index,
        include_diagnostics=True,
        reference_now_ist=now_1505_ist,
        db_path=db_path,
    )

    assert res.calendarReliability == "verified_calendar"
    assert res.counts.directTotalCount == 2
    assert res.counts.liveApproachingCount == 1
    assert res.counts.upcomingScheduledCount == 1
    assert res.counts.unconfirmedTimetableCount == 0
    assert [opt.legs[0].tripId for opt in res.directOptions] == [
        "T_ELIGIBLE_1_LIVE",
        "T_ELIGIBLE_2_SCHED",
    ]
    assert res.directOptions[0].availabilityStatus == "LIVE_APPROACHING"
    assert res.directOptions[1].availabilityStatus == "SCHEDULED"
    assert res.directOptions[1].legs[0].liveVehicleId is None  # depot vehicle excluded

    assert res.diagnostics is not None
    assert res.diagnostics.wrongDirectionExcluded == 1
    assert res.diagnostics.invalidDateExcluded == 2
    assert res.diagnostics.cancelledExcluded == 1
    assert res.diagnostics.boardingRestrictedExcluded == 2
    assert res.diagnostics.passedBoardingStopExcluded == 1
    assert res.diagnostics.alreadyDepartedExcluded == 2


def test_single_daily_calendar_flags_unconfirmed_and_repeated_stop_pair(
    tmp_path: Path, monkeypatch
) -> None:
    """
    Verify single daily catch-all calendar emits SCHEDULED_UNCONFIRMED (not false confirmed),
    and repeated/circular stop trips pick the later upcoming boarding pair cleanly.
    """
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from app.services.journey_service import plan_journey_detailed

    zip_path = tmp_path / "daily-loop-gtfs.zip"
    db_path = tmp_path / "daily_loop.db"

    with zipfile.ZipFile(zip_path, "w") as archive:
        archive.writestr(
            "routes.txt",
            "route_id,route_short_name,route_long_name,route_type,route_desc\n"
            "r-loop,R1,Kadapa - Tirupati Loop,3,Express\n",
        )
        archive.writestr(
            "stops.txt",
            "stop_id,stop_name,stop_lat,stop_lon\n"
            "6021,Kadapa,14.4651,78.8311\n"
            "9001,Rayachoti,14.0580,78.7510\n"
            "14911,Tirupathi,13.6288,79.4192\n",
        )
        archive.writestr(
            "calendar.txt",
            "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
            "daily,1,1,1,1,1,1,1,20261101,20271031\n",
        )
        archive.writestr(
            "trips.txt",
            "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n"
            "r-loop,daily,T_LOOP,Tirupati,0,\n",
        )
        archive.writestr(
            "stop_times.txt",
            "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
            "T_LOOP,08:00:00,08:00:00,6021,1\n"
            "T_LOOP,09:00:00,09:05:00,9001,2\n"
            "T_LOOP,16:00:00,16:00:00,6021,3\n"
            "T_LOOP,19:30:00,19:30:00,14911,4\n",
        )

    import_gtfs_from_zip(zip_path, db_path)
    now_ist_dt = datetime(2026, 12, 30, 15, 0, 0, tzinfo=ZoneInfo("Asia/Kolkata"))
    res = plan_journey_detailed(
        from_stop_id="6021",
        to_stop_id="14911",
        journey_date="2026-12-30",
        reference_now_ist=now_ist_dt,
        db_path=db_path,
    )
    assert res.calendarReliability == "single_daily_unconfirmed"
    assert res.counts.directTotalCount == 1
    assert res.counts.unconfirmedTimetableCount == 1
    assert res.counts.upcomingScheduledCount == 0
    assert res.counts.liveApproachingCount == 0
    assert res.directOptions[0].availabilityStatus == "SCHEDULED_UNCONFIRMED"
    assert res.directOptions[0].legs[0].fromStopSequence == 3
    assert res.directOptions[0].legs[0].departureTime == "16:00:00"
    assert res.directOptions[0].legs[0].durationMinutes == 210

    monkeypatch.setattr(gtfs_db, "settings", replace(gtfs_db.settings, database_url=f"sqlite:///{db_path}"))
    monkeypatch.setattr("app.api.journey.feed_cache.get_live_vehicles", _empty_live_snapshot)
    monkeypatch.setattr("app.services.journey_service.now_ist", lambda ref=None: ref or now_ist_dt)
    client = TestClient(app)
    api_resp = client.get("/api/v1/journey/search?from_stop=6021&to_stop=14911&journey_date=2026-12-30")
    assert api_resp.status_code == 200
    body = api_resp.json()
    assert body["counts"]["directTotalCount"] == 1
    assert body["counts"]["unconfirmedTimetableCount"] == 1
    assert body["directOptions"][0]["availabilityStatus"] == "SCHEDULED_UNCONFIRMED"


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
