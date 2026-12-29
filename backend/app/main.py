"""FastAPI entrypoint for BusVerse caching, GTFS, and ML services."""

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.api.journey import router as journey_router
from app.api.live import router as live_router
from app.api.predict import router as predict_router
from app.api.routes import router as routes_router
from app.api.search import router as search_router
from app.core.config import settings
from app.services.feed_poller import feed_cache
from app.services.gtfs_queries import get_gtfs_status


@asynccontextmanager
async def _lifespan(_application: FastAPI):
    is_test_run = bool(os.getenv("PYTEST_CURRENT_TEST")) or settings.app_env == "test"
    if not is_test_run:
        feed_cache.load_persisted_snapshot()
        if settings.enable_background_poller:
            feed_cache.start_background_poller()
    try:
        yield
    finally:
        await feed_cache.stop_background_poller()
        await feed_cache.close()


def create_app() -> FastAPI:
    """Create and configure the BusVerse FastAPI application."""
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Caching, GTFS exploration, and delay intelligence backend for BusVerse.",
        lifespan=_lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=settings.cors_origin_regex,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    @application.middleware("http")
    async def add_security_headers(request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

    application.include_router(live_router)
    application.include_router(routes_router)
    application.include_router(journey_router)
    application.include_router(predict_router)
    application.include_router(search_router)

    @application.get("/health", tags=["system"])
    def health_check() -> dict[str, str | int]:
        """Return service liveness metadata without querying upstream feeds."""
        return {
            "status": "ok",
            "service": "busverse-api",
            "version": settings.app_version,
            "environment": settings.app_env,
            "upstream_poll_interval_seconds": settings.upstream_poll_interval_seconds,
        }

    @application.get("/ready", tags=["system"])
    def readiness_check() -> dict[str, object]:
        """Verify local GTFS database readiness and feed cache status."""
        gtfs = get_gtfs_status()
        if not gtfs.available:
            raise HTTPException(status_code=503, detail="GTFS dataset not ready")
        return {
            "status": "ready",
            "gtfsRoutes": gtfs.routeCount,
            "gtfsStops": gtfs.stopCount,
            "hasPreservedSnapshot": feed_cache._last_valid_snapshot is not None,
        }

    return application


app = create_app()
