"""Cached client for https://api.reclaim.city/transit/v1/* (respecting 15s TTL & 120 req/min)."""

import time
from typing import Any

import httpx

RECLAIM_TRANSIT_BASE = "https://api.reclaim.city/transit/v1"
CACHE_TTL_SECONDS = 20.0


class ReclaimTransitClient:
    """Short-TTL async cache for documented Reclaim.city transit REST endpoints."""

    def __init__(self) -> None:
        self._cache: dict[str, tuple[float, Any]] = {}

    def clear(self) -> None:
        self._cache.clear()

    async def get_json(self, path: str, params: dict[str, Any]) -> dict[str, Any] | None:
        sorted_items = tuple(sorted((k, str(v)) for k, v in params.items() if v is not None))
        cache_key = f"{path}?{sorted_items}"
        now = time.monotonic()

        cached = self._cache.get(cache_key)
        if cached and (now - cached[0]) < CACHE_TTL_SECONDS:
            return cached[1]

        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.get(f"{RECLAIM_TRANSIT_BASE}{path}", params=params)
                if resp.status_code != 200:
                    return None
                payload = resp.json()
                if isinstance(payload, dict):
                    self._cache[cache_key] = (now, payload)
                    return payload
        except Exception:
            return None
        return None


reclaim_transit_client = ReclaimTransitClient()
