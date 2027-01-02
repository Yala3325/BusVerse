# Sanchari Yatra — Phase 1 Complete Baseline Audit Report

**Audit Date:** 2027-01-02 (IST)  
**Workspace:** `D:\BusVerse`  
**Latest Git Commit:** `04a0d60` (*Run blocking GTFS journey planner in threadpool to keep Render /health responsive*)

---

## 1. Baseline Automated Tests & Production Build

| Check | Status | Details |
|---|---|---|
| Backend unit & integration tests (`python -m pytest -v`) | **PASS** | `22 passed in 52.80s` (`test_gtfs.py`, `test_health.py`, `test_journey.py`, `test_live_feed.py`, `test_ml_pipeline.py`, `test_security_and_contracts.py`, `test_upgrade_features.py`) |
| Frontend unit tests (`npm test`) | **PASS** | `20 passed (20)` in `src/utils/__tests__/busverse.test.ts` |
| Frontend TypeScript (`tsc --noEmit`) | **PASS** | `0` errors |
| Frontend Production Build (`vite build`) | **PASS** | Built in `17.99s`; `dist/assets/index-B-K600zA.js` (245.96 kB / 68.85 kB gzip), `RadarViewport` (38.10 kB / 11.98 kB gzip), `maplibre` (801.64 kB), `three` (970.83 kB); PWA SW precache 44 entries (2387.00 KiB) |
| GTFS SQLite Database | **Present** | Verified `d:\BusVerse\busverse.db` & `d:\BusVerse\backend\busverse.db` on disk |
| Playwright CLI (`npx playwright --version`) | **BLOCKED (offline sandbox)** | Not installed in local `node_modules` and sandbox blocks external registry downloads (`403 Forbidden`) |

---

## 2. Architecture & Root Cause Findings (BUG-01 to BUG-07 & Branding)

### Phase 2 — Logo 02
- Currently `frontend/src/components/BrandLogo.tsx` uses a navy pin + green curve icon, and `public/branding/` still retains legacy `manamitra-*` and `icons/busverse-*` files alongside `sanchari-yatra-*` SVGs.
- Notice the five-logo reference image containing **Logo 02** was not yet attached in `.user_uploaded`; requested from user while proceeding with functional bug fixes.

### BUG-01 — Blank Live Map (`"Map temporarily unavailable"`)
- `RadarViewport.tsx` checks `hasWebGl` once and immediately renders the static `"Map temporarily unavailable"` banner without a **non-WebGL interactive fallback** (e.g. interactive Leaflet/HTML-canvas OSM raster map supporting markers, selection, pan/zoom, route lines, and Follow Bus).
- Multi-style fallback in `RadarViewport.tsx` sets a single 11s `initTimeoutId` only for style index `0`; subsequent fallback styles lack chained timeouts, and container zero-dimension mounts do not defer map instantiation until `clientWidth > 0 && clientHeight > 0`.
- `webglcontextlost` / `webglcontextrestored` events are not explicitly recovered.

### BUG-02 — Unstable Live Bus Counts (`4,641 -> 384 -> 4,706`)
- In `frontend/api/_lib/apsrtc.ts` (`getLiveVehiclesSnapshot`), when primary `vehicle_positions.json` fails transiently, it jumps straight to `restFailover` (`https://api.reclaim.city/transit/v1/buses?system=apsrtc`), returning only the ~384-vehicle partial REST sample with HTTP `200` and `EDGE_CACHE_HEADER` (`s-maxage=30, stale-while-revalidate=60`), overwriting the edge cache!
- In `frontend/src/hooks/useLiveVehicles.ts` (`loadSnapshot`), `storeRef.current.ingest(payload.vehicles)` runs with `preserveUnmentioned: false`, replacing ~6,400 stored vehicles with the 384-vehicle partial response.

### BUG-03 — Incorrect Route-Specific Tracking (`/live?route=CDP2` shows 4,654 statewide buses)
- In `App.tsx`, `LiveRadarPage.tsx`, and `MobileLiveMapPage.tsx`, `telemetryScope` always initializes to `'all'`, ignoring `?route=` and `?bus=` URL tracking modes.
- When `fetchRouteDetail(routeParam)` returns `404`/`502` or a service code like `CDP2` is passed instead of `routeId`, `routeOverlay` remains `null` and both pages silently fall back to displaying all statewide buses instead of filtering to the verified route/service or showing `"Live tracking is currently unavailable for this service."` with timetable, stops, View Route, Refresh, and an explicit Show All Buses action.

### BUG-04 — General Website Performance
- Homepage (`/`), Search Results (`/results`), and Live Radar (`/live`) load cleanly with route-based lazy loading of `RadarViewport` & `Bus3DExplorer`, while PWA precache (`manifest.webmanifest` / Workbox) still lists redundant branding/legacy files and `MobileSearchResultsPage` / `LiveRadarPage` can improve memoization & progressive loading.

### BUG-05 — Incorrect GPS Timestamps & IST Formatting
- No centralized timestamp utility (`frontend/src/utils/formatTime.ts`) exists yet: `SelectedBusCard.tsx`, `MobileLiveMapPage.tsx`, and `MobileBusDetailsPage.tsx` each implement ad-hoc `toLocaleTimeString` formatting using the browser's local timezone rather than guaranteed `Intl.DateTimeFormat(..., { timeZone: 'Asia/Kolkata' })`, and GTFS `>=24:00:00` overnight clocks are handled inconsistently.

### BUG-06 — Slow Bus Availability Search (>30s cold searches)
- `Kadapa -> Kalyandurgam` depends on Render free-tier cold start + single monolithic `/api/v1/journey/search` query joining `gtfs_stop_times` + 1-transfer BFS + live feed snapshot synchronously before returning direct buses.
- No progressive search stages (`"Finding direct buses..."` -> `"Checking live GPS..."` -> `"Finding connecting journeys..."`) or versioned local timetable/corridor caching exist yet, and `/api/v1/journey/search` has a 20s timeout waiting for connecting legs before showing direct results.

### BUG-07 — Missing Location Autocomplete Suggestions
- `MobileJourneySearchPage.tsx` (`q.length < 2`) and `JourneyFinderPage.tsx` (`fromQuery.trim().length < 2`) do not trigger on the **first character** (`K` -> `Kadapa`, `Kambadur`, `Kalyandurgam`, `Kadiri`, etc.).
- `_TOWN_ALIAS_GROUPS` in `backend/app/services/journey_service.py` omits `kambadur` / `kamabadur` and there is no local client-side stops index (<150ms independent of Render cold starts), Telugu display parity in suggestions, character highlighting, or accessible ARIA combobox keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`).
