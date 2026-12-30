"""Indexed SQLite queries for GTFS routes, stops, shapes, and live trip enrichment."""

from pathlib import Path

from sqlalchemy import and_, func, inspect, or_, select

from app.database.gtfs_db import (
    create_gtfs_engine,
    gtfs_meta,
    gtfs_routes,
    gtfs_shapes,
    gtfs_stop_times,
    gtfs_stops,
    gtfs_trips,
)
from app.models.gtfs import (
    GtfsAvailabilityResponse,
    OrderedStop,
    RouteDetailResponse,
    RouteSummary,
)

# In-process caches for static GTFS lookups (keyed per db_path string)
_STOP_NAME_CACHE: dict[str, dict[str, str]] = {}
_ROUTE_INFO_CACHE: dict[str, dict[str, tuple[str, str, str | None, str | None]]] = {}
_TRIP_ENDPOINT_CACHE: dict[str, dict[str, tuple[str | None, str | None]]] = {}


def split_origin_destination(long_name: str | None) -> tuple[str | None, str | None]:
    """Split a verified GTFS route_long_name into (origin, destination) using standard separators."""
    if not long_name:
        return None, None
    for sep in (" – ", " — ", " - ", " to ", " -> ", "–", "—"):
        if sep in long_name:
            parts = [part.strip() for part in long_name.split(sep, 1)]
            if len(parts) == 2 and parts[0] and parts[1]:
                return parts[0], parts[1]
    return None, None


def is_gtfs_ready(db_path: Path | None = None) -> bool:
    """Return True if the local SQLite database has imported GTFS tables."""
    engine = create_gtfs_engine(db_path)
    inspector = inspect(engine)
    return inspector.has_table("gtfs_routes") and inspector.has_table("gtfs_stops")


def get_gtfs_status(db_path: Path | None = None) -> GtfsAvailabilityResponse:
    """Report GTFS dataset row counts or honest unavailable status."""
    if not is_gtfs_ready(db_path):
        return GtfsAvailabilityResponse(
            available=False,
            routeCount=0,
            stopCount=0,
            tripCount=0,
            feedVersion=None,
            message="Static GTFS dataset not imported yet. Run python -m app.services.gtfs_importer.",
        )

    engine = create_gtfs_engine(db_path)
    with engine.connect() as conn:
        route_count = conn.execute(select(func.count()).select_from(gtfs_routes)).scalar_one()
        stop_count = conn.execute(select(func.count()).select_from(gtfs_stops)).scalar_one()
        trip_count = conn.execute(select(func.count()).select_from(gtfs_trips)).scalar_one()
        version_row = conn.execute(
            select(gtfs_meta.c.value).where(gtfs_meta.c.key == "feed_version")
        ).scalar_one_or_none()
        cal_rel_row = conn.execute(
            select(gtfs_meta.c.value).where(gtfs_meta.c.key == "calendar_reliability")
        ).scalar_one_or_none()

    return GtfsAvailabilityResponse(
        available=route_count > 0,
        routeCount=int(route_count),
        stopCount=int(stop_count),
        tripCount=int(trip_count),
        feedVersion=version_row,
        calendarReliability=cal_rel_row,
        message=None if route_count > 0 else "GTFS tables exist but contain zero routes.",
    )


def _resolve_trip_endpoints(
    conn: object,
    trip_ids: list[str],
) -> dict[str, tuple[str | None, str | None]]:
    """Join stop_times and stops to resolve (first_stop_name, last_stop_name) per trip_id."""
    if not trip_ids:
        return {}

    endpoints: dict[str, tuple[str | None, str | None]] = {}
    chunk_size = 250
    for i in range(0, len(trip_ids), chunk_size):
        chunk = trip_ids[i : i + chunk_size]
        seq_bounds = (
            select(
                gtfs_stop_times.c.trip_id,
                func.min(gtfs_stop_times.c.stop_sequence).label("min_seq"),
                func.max(gtfs_stop_times.c.stop_sequence).label("max_seq"),
            )
            .where(gtfs_stop_times.c.trip_id.in_(chunk))
            .group_by(gtfs_stop_times.c.trip_id)
            .subquery()
        )

        first_rows = conn.execute(
            select(seq_bounds.c.trip_id, gtfs_stops.c.stop_name)
            .join(
                gtfs_stop_times,
                and_(
                    gtfs_stop_times.c.trip_id == seq_bounds.c.trip_id,
                    gtfs_stop_times.c.stop_sequence == seq_bounds.c.min_seq,
                ),
            )
            .join(gtfs_stops, gtfs_stop_times.c.stop_id == gtfs_stops.c.stop_id)
        ).all()
        first_map = {r.trip_id: r.stop_name for r in first_rows if r.stop_name}

        last_rows = conn.execute(
            select(seq_bounds.c.trip_id, seq_bounds.c.min_seq, seq_bounds.c.max_seq, gtfs_stops.c.stop_name)
            .join(
                gtfs_stop_times,
                and_(
                    gtfs_stop_times.c.trip_id == seq_bounds.c.trip_id,
                    gtfs_stop_times.c.stop_sequence == seq_bounds.c.max_seq,
                ),
            )
            .join(gtfs_stops, gtfs_stop_times.c.stop_id == gtfs_stops.c.stop_id)
        ).all()
        last_map = {
            r.trip_id: (r.stop_name if r.max_seq != r.min_seq else None)
            for r in last_rows
            if r.stop_name
        }

        for tid in chunk:
            origin = first_map.get(tid)
            dest = last_map.get(tid)
            if origin or dest:
                endpoints[tid] = (origin, dest)

    return endpoints


def _resolve_route_endpoints(
    conn: object,
    route_ids: list[str],
) -> dict[str, tuple[str | None, str | None]]:
    """Join trips -> stop_times -> stops to resolve (origin, destination) per route_id."""
    if not route_ids:
        return {}

    rep_trips: dict[str, str] = {}
    chunk_size = 250
    for i in range(0, len(route_ids), chunk_size):
        chunk = route_ids[i : i + chunk_size]
        rows = conn.execute(
            select(gtfs_trips.c.route_id, func.min(gtfs_trips.c.trip_id).label("trip_id"))
            .where(gtfs_trips.c.route_id.in_(chunk))
            .group_by(gtfs_trips.c.route_id)
        ).all()
        for r in rows:
            if r.trip_id:
                rep_trips[r.route_id] = r.trip_id

    trip_eps = _resolve_trip_endpoints(conn, list(rep_trips.values()))
    return {
        route_id: trip_eps[trip_id]
        for route_id, trip_id in rep_trips.items()
        if trip_id in trip_eps
    }


def search_routes(query: str = "", limit: int = 30, db_path: Path | None = None) -> list[RouteSummary]:
    """Search APSRTC GTFS routes and enrich each with human-readable endpoints from GTFS stops."""
    if not is_gtfs_ready(db_path):
        return []

    engine = create_gtfs_engine(db_path)
    trip_counts = (
        select(gtfs_trips.c.route_id, func.count(gtfs_trips.c.trip_id).label("trip_count"))
        .group_by(gtfs_trips.c.route_id)
        .subquery()
    )

    stmt = select(
        gtfs_routes.c.route_id,
        gtfs_routes.c.route_short_name,
        gtfs_routes.c.route_long_name,
        gtfs_routes.c.route_desc,
        func.coalesce(trip_counts.c.trip_count, 0).label("trip_count"),
    ).outerjoin(trip_counts, gtfs_routes.c.route_id == trip_counts.c.route_id)

    cleaned = query.strip()
    if cleaned:
        pattern = f"%{cleaned}%"
        routes_by_stop = (
            select(gtfs_trips.c.route_id)
            .join(gtfs_stop_times, gtfs_trips.c.trip_id == gtfs_stop_times.c.trip_id)
            .join(gtfs_stops, gtfs_stop_times.c.stop_id == gtfs_stops.c.stop_id)
            .where(gtfs_stops.c.stop_name.ilike(pattern))
            .distinct()
        )
        stmt = stmt.where(
            or_(
                gtfs_routes.c.route_id.ilike(pattern),
                gtfs_routes.c.route_short_name.ilike(pattern),
                gtfs_routes.c.route_long_name.ilike(pattern),
                gtfs_routes.c.route_id.in_(routes_by_stop),
            )
        )

    stmt = stmt.order_by(
        (gtfs_routes.c.route_long_name == "").asc(),
        gtfs_routes.c.route_short_name,
        gtfs_routes.c.route_id,
    ).limit(limit)

    with engine.connect() as conn:
        rows = conn.execute(stmt).all()
        missing_long = [r.route_id for r in rows if not (r.route_long_name or "").strip()]
        route_eps = _resolve_route_endpoints(conn, missing_long)

    summaries: list[RouteSummary] = []
    for row in rows:
        raw_long = (row.route_long_name or "").strip()
        origin, dest = split_origin_destination(raw_long)
        if not origin or not dest:
            ep_origin, ep_dest = route_eps.get(row.route_id, (None, None))
            origin = origin or ep_origin
            dest = dest or ep_dest

        human_long = raw_long
        if not human_long and origin and dest:
            human_long = f"{origin} – {dest}"
        elif not human_long and origin:
            human_long = origin

        summaries.append(
            RouteSummary(
                routeId=row.route_id,
                shortName=(row.route_short_name or "").strip(),
                longName=human_long,
                routeDesc=(row.route_desc or "").strip(),
                tripCount=int(row.trip_count),
                originStop=origin,
                destinationStop=dest,
            )
        )
    return summaries


def _build_route_detail(
    conn: object,
    route_row: object,
    trip_row: object | None,
    trip_count: int,
) -> RouteDetailResponse:
    geometry: list[list[float]] = []
    ordered_stops: list[OrderedStop] = []

    if trip_row is not None:
        if trip_row.shape_id:
            shape_rows = conn.execute(
                select(gtfs_shapes.c.shape_pt_lon, gtfs_shapes.c.shape_pt_lat)
                .where(gtfs_shapes.c.shape_id == trip_row.shape_id)
                .order_by(gtfs_shapes.c.shape_pt_sequence)
            ).all()
            geometry = [[float(r.shape_pt_lon), float(r.shape_pt_lat)] for r in shape_rows]

        stop_rows = conn.execute(
            select(
                gtfs_stops.c.stop_id,
                gtfs_stops.c.stop_name,
                gtfs_stops.c.stop_lat,
                gtfs_stops.c.stop_lon,
                gtfs_stop_times.c.stop_sequence,
                gtfs_stop_times.c.arrival_time,
                gtfs_stop_times.c.departure_time,
            )
            .join(gtfs_stops, gtfs_stop_times.c.stop_id == gtfs_stops.c.stop_id)
            .where(gtfs_stop_times.c.trip_id == trip_row.trip_id)
            .order_by(gtfs_stop_times.c.stop_sequence)
        ).all()

        ordered_stops = [
            OrderedStop(
                stopId=r.stop_id,
                stopName=r.stop_name,
                stopSequence=int(r.stop_sequence),
                latitude=float(r.stop_lat),
                longitude=float(r.stop_lon),
                arrivalTime=r.arrival_time or None,
                departureTime=r.departure_time or None,
            )
            for r in stop_rows
        ]

    raw_long = (route_row.route_long_name or "").strip()
    origin = ordered_stops[0].stopName if ordered_stops else None
    dest = ordered_stops[-1].stopName if len(ordered_stops) >= 2 else None
    if not origin or not dest:
        s_origin, s_dest = split_origin_destination(raw_long)
        origin = origin or s_origin
        dest = dest or s_dest

    human_long = raw_long
    if not human_long and origin and dest:
        human_long = f"{origin} – {dest}"
    elif not human_long and origin:
        human_long = origin

    return RouteDetailResponse(
        route=RouteSummary(
            routeId=route_row.route_id,
            shortName=(route_row.route_short_name or "").strip(),
            longName=human_long,
            routeDesc=(route_row.route_desc or "").strip(),
            tripCount=trip_count,
            originStop=origin,
            destinationStop=dest,
        ),
        sampleTripId=trip_row.trip_id if trip_row is not None else None,
        headsign=(trip_row.trip_headsign or None) if trip_row is not None else None,
        geometry=geometry,
        stops=ordered_stops,
    )


def get_route_detail(route_id: str, db_path: Path | None = None) -> RouteDetailResponse | None:
    """Return representative trip geometry and ordered stop schedule for a GTFS route."""
    if not is_gtfs_ready(db_path):
        return None

    engine = create_gtfs_engine(db_path)
    with engine.connect() as conn:
        route_row = conn.execute(
            select(gtfs_routes).where(gtfs_routes.c.route_id == route_id)
        ).first()
        if route_row is None:
            return None

        trip_count = conn.execute(
            select(func.count()).select_from(gtfs_trips).where(gtfs_trips.c.route_id == route_id)
        ).scalar_one()
        trip_row = conn.execute(
            select(gtfs_trips).where(gtfs_trips.c.route_id == route_id).limit(1)
        ).first()
        return _build_route_detail(conn, route_row, trip_row, int(trip_count))


def get_trip_detail(trip_id: str, db_path: Path | None = None) -> RouteDetailResponse | None:
    """Match a live vehicle trip_id to its static GTFS route, geometry, and stops."""
    if not is_gtfs_ready(db_path):
        return None

    engine = create_gtfs_engine(db_path)
    with engine.connect() as conn:
        trip_row = conn.execute(
            select(gtfs_trips).where(gtfs_trips.c.trip_id == trip_id)
        ).first()
        if trip_row is None:
            return None
        route_row = conn.execute(
            select(gtfs_routes).where(gtfs_routes.c.route_id == trip_row.route_id)
        ).first()
        if route_row is None:
            return None
        trip_count = conn.execute(
            select(func.count())
            .select_from(gtfs_trips)
            .where(gtfs_trips.c.route_id == trip_row.route_id)
        ).scalar_one()
        return _build_route_detail(conn, route_row, trip_row, int(trip_count))


def enrich_live_vehicle_metadata(
    stop_ids: set[str],
    route_ids: set[str],
    trip_ids: set[str],
    db_path: Path | None = None,
) -> tuple[
    dict[str, str],
    dict[str, tuple[str, str, str | None, str | None]],
    dict[str, tuple[str | None, str | None]],
]:
    """
    Cached lookup enriching live buses with:
    - stop names from gtfs_stops
    - verified (short_name, long_name, origin, dest) per route_id
    - verified (origin, dest) per trip_id via gtfs_stop_times + gtfs_stops
    """
    if not is_gtfs_ready(db_path) or (not stop_ids and not route_ids and not trip_ids):
        return {}, {}, {}

    cache_key = str(db_path or "default")
    stop_cache = _STOP_NAME_CACHE.setdefault(cache_key, {})
    route_cache = _ROUTE_INFO_CACHE.setdefault(cache_key, {})
    trip_cache = _TRIP_ENDPOINT_CACHE.setdefault(cache_key, {})

    missing_stops = [sid for sid in stop_ids if sid and sid not in stop_cache]
    missing_routes = [rid for rid in route_ids if rid and rid not in route_cache]
    missing_trips = [tid for tid in trip_ids if tid and tid not in trip_cache]

    if missing_stops or missing_routes or missing_trips:
        engine = create_gtfs_engine(db_path)
        with engine.connect() as conn:
            if missing_stops:
                for i in range(0, len(missing_stops), 400):
                    chunk = missing_stops[i : i + 400]
                    rows = conn.execute(
                        select(gtfs_stops.c.stop_id, gtfs_stops.c.stop_name).where(
                            gtfs_stops.c.stop_id.in_(chunk)
                        )
                    ).all()
                    for r in rows:
                        if r.stop_name:
                            stop_cache[r.stop_id] = r.stop_name
                    for sid in chunk:
                        stop_cache.setdefault(sid, "")

            if missing_trips:
                resolved_trips = _resolve_trip_endpoints(conn, missing_trips)
                for tid in missing_trips:
                    trip_cache[tid] = resolved_trips.get(tid, (None, None))

            if missing_routes:
                route_rows = []
                for i in range(0, len(missing_routes), 400):
                    chunk = missing_routes[i : i + 400]
                    route_rows.extend(
                        conn.execute(
                            select(
                                gtfs_routes.c.route_id,
                                gtfs_routes.c.route_short_name,
                                gtfs_routes.c.route_long_name,
                            ).where(gtfs_routes.c.route_id.in_(chunk))
                        ).all()
                    )

                by_route_raw: dict[str, tuple[str, str]] = {
                    r.route_id: ((r.route_short_name or "").strip(), (r.route_long_name or "").strip())
                    for r in route_rows
                }
                need_endpoints = [
                    rid for rid in missing_routes
                    if not split_origin_destination(by_route_raw.get(rid, ("", ""))[1])[0]
                ]
                route_eps = _resolve_route_endpoints(conn, need_endpoints)

                for rid in missing_routes:
                    short_name, long_name = by_route_raw.get(rid, ("", ""))
                    origin, dest = split_origin_destination(long_name)
                    if not origin or not dest:
                        ep_origin, ep_dest = route_eps.get(rid, (None, None))
                        origin = origin or ep_origin
                        dest = dest or ep_dest
                    if not long_name and origin and dest:
                        long_name = f"{origin} – {dest}"
                    route_cache[rid] = (short_name, long_name, origin, dest)

    stop_map = {sid: stop_cache[sid] for sid in stop_ids if stop_cache.get(sid)}
    route_map = {rid: route_cache[rid] for rid in route_ids if rid in route_cache}
    trip_map = {tid: trip_cache[tid] for tid in trip_ids if tid in trip_cache}
    return stop_map, route_map, trip_map


def enrich_stop_and_route_names(
    stop_ids: set[str],
    route_ids: set[str],
    db_path: Path | None = None,
) -> tuple[dict[str, str], dict[str, str]]:
    """Backward-compatible wrapper returning stop_name and route_long_name maps."""
    stop_map, route_meta, _ = enrich_live_vehicle_metadata(stop_ids, route_ids, set(), db_path)
    route_map = {rid: meta[1] for rid, meta in route_meta.items() if meta[1]}
    return stop_map, route_map


def lookup_scheduled_arrivals(
    trip_stop_pairs: list[tuple[str, str]],
    db_path: Path | None = None,
) -> dict[tuple[str, str], str]:
    """Lookup official scheduled arrival_time (HH:MM:SS) for (trip_id, stop_id) pairs."""
    if not is_gtfs_ready(db_path) or not trip_stop_pairs:
        return {}

    trip_ids = {t_id for t_id, _ in trip_stop_pairs if t_id}
    stop_ids = {s_id for _, s_id in trip_stop_pairs if s_id}
    if not trip_ids or not stop_ids:
        return {}

    engine = create_gtfs_engine(db_path)
    scheduled_map: dict[tuple[str, str], str] = {}
    unique_trips = sorted(trip_ids)
    with engine.connect() as conn:
        for i in range(0, len(unique_trips), 300):
            trip_chunk = unique_trips[i : i + 300]
            rows = conn.execute(
                select(
                    gtfs_stop_times.c.trip_id,
                    gtfs_stop_times.c.stop_id,
                    gtfs_stop_times.c.arrival_time,
                    gtfs_stop_times.c.departure_time,
                ).where(
                    gtfs_stop_times.c.trip_id.in_(trip_chunk)
                    & gtfs_stop_times.c.stop_id.in_(stop_ids)
                )
            ).all()
            for r in rows:
                val = r.arrival_time or r.departure_time
                if val:
                    scheduled_map[(r.trip_id, r.stop_id)] = val
    return scheduled_map


def _downsample_shape(points: list[list[float]], max_points: int = 400) -> list[list[float]]:
    if len(points) <= max_points:
        return points
    step = (len(points) - 1) / (max_points - 1)
    sampled = [points[int(round(i * step))] for i in range(max_points - 1)]
    sampled.append(points[-1])
    return sampled


def get_batch_shapes(
    trip_ids: list[str],
    route_ids: list[str],
    db_path: Path | None = None,
) -> tuple[dict[str, list[list[float]]], dict[str, list[list[float]]]]:
    """Fetch verified GTFS polylines for up to 50 tripIds and 50 routeIds cleanly."""
    if not is_gtfs_ready(db_path):
        return {}, {}

    clean_trips = [t_id.strip() for t_id in trip_ids if t_id and t_id.strip()][:50]
    clean_routes = [r_id.strip() for r_id in route_ids if r_id and r_id.strip()][:50]
    if not clean_trips and not clean_routes:
        return {}, {}

    engine = create_gtfs_engine(db_path)
    by_trip: dict[str, list[list[float]]] = {}
    by_route: dict[str, list[list[float]]] = {}

    with engine.connect() as conn:
        shape_ids_needed: set[str] = set()
        trip_to_shape: dict[str, str] = {}
        route_to_shape: dict[str, str] = {}

        if clean_trips:
            trip_rows = conn.execute(
                select(gtfs_trips.c.trip_id, gtfs_trips.c.shape_id).where(
                    gtfs_trips.c.trip_id.in_(clean_trips) & gtfs_trips.c.shape_id.is_not(None)
                )
            ).all()
            for row in trip_rows:
                if row.shape_id:
                    trip_to_shape[row.trip_id] = row.shape_id
                    shape_ids_needed.add(row.shape_id)

        if clean_routes:
            route_trip_rows = conn.execute(
                select(gtfs_trips.c.route_id, gtfs_trips.c.shape_id)
                .where(gtfs_trips.c.route_id.in_(clean_routes) & gtfs_trips.c.shape_id.is_not(None))
                .distinct(gtfs_trips.c.route_id)
            ).all()
            for row in route_trip_rows:
                if row.route_id not in route_to_shape and row.shape_id:
                    route_to_shape[row.route_id] = row.shape_id
                    shape_ids_needed.add(row.shape_id)

        if not shape_ids_needed:
            return {}, {}

        shape_rows = conn.execute(
            select(
                gtfs_shapes.c.shape_id,
                gtfs_shapes.c.shape_pt_lon,
                gtfs_shapes.c.shape_pt_lat,
            )
            .where(gtfs_shapes.c.shape_id.in_(shape_ids_needed))
            .order_by(gtfs_shapes.c.shape_id, gtfs_shapes.c.shape_pt_sequence)
        ).all()

        shapes_map: dict[str, list[list[float]]] = {}
        for row in shape_rows:
            shapes_map.setdefault(row.shape_id, []).append(
                [float(row.shape_pt_lon), float(row.shape_pt_lat)]
            )

        for shape_id, pts in list(shapes_map.items()):
            if len(pts) >= 2:
                shapes_map[shape_id] = _downsample_shape(pts)
            else:
                shapes_map.pop(shape_id, None)

        for trip_id, shape_id in trip_to_shape.items():
            if shape_id in shapes_map:
                by_trip[trip_id] = shapes_map[shape_id]

        for route_id, shape_id in route_to_shape.items():
            if shape_id in shapes_map:
                by_route[route_id] = shapes_map[shape_id]

    return by_trip, by_route
