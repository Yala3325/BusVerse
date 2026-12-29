# BusVerse — Detailed 12-Stage Implementation Plan (Post-Stage 2)

**Tagline:** Every Bus. One Universe.  
**Updated:** 2026-12-28 (Incorporating verified Stage 2 API, GTFS, Tile, and Licensing findings)  
**Target Budget:** ₹0

---

## Verified Upstream Inputs (Locked from Stage 2)

- **Live Telemetry (Server-Polled every 20–30s, Cached):**
  - `https://maps.reclaim.city/apsrtc/rt/status.json` (`vehicles`, `on_trip`, `newest_fix_age_s`, `static_feed_version`)
  - `https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json` (GTFS-RT v2.0, `~2.84 MB`, `speed` in m/s -> `* 3.6` for km/h, `bearing`, `timestamp`, optional `trip`)
  - `https://maps.reclaim.city/apsrtc/rt/trip_updates.json` (`stopTimeUpdate[]` with `arrival.delay` in seconds and `arrival.time`)
  - `https://maps.reclaim.city/apsrtc/rt/vehicles_info.json` (Bus category `"PALLEVELUGU"`, `"EXPRESS"`, `"SUPER LUXURY"`, `"ULTRA DELUXE"`, `"INDRA AC"`, `ac`, `depot` keyed by `vehicle.id`)
- **Static GTFS & Historical ML Data (`ODbL v1.0` + `DbCL v1.0`):**
  - `https://github.com/reclaimchennai/apsrtc` (`apsrtc-gtfs.zip`: 5,095 routes, 54,812 trips, 11,156 stops, 615,001 stop times, 11,631 shapes; single `"daily"` calendar)
  - `data/stop_delays.csv.gz` (469,848 rows) and `data/punctuality/YYYY-MM-DD.csv.gz` (4,202,776 rows across 8 days)
- **Map Tiles (`Access-Control-Allow-Origin: *`, ₹0):**
  - OpenFreeMap (`https://tiles.openfreemap.org/styles/positron` / OSM vector tiles) with attribution to OpenStreetMap, OpenFreeMap, APSRTC Live Track, `reclaim.city`, and `@VizagBlogger`.
- **Compliance Constraints:**
  - Ephemeral in-memory caching for live operator GPS positions (do not republish/store raw live operator positions long-term).
  - Never call `maps.reclaim.city/apsrtc/live/*` or `data/*` cross-origin (no CORS headers).

---

## Stage-by-Stage Execution Blueprint

### Stage 1 — Planning and Architecture *(Completed)*
- **Artifacts:** `docs/PRD.md`, `docs/TRD.md`, `docs/ARCHITECTURE.md`
- **Status:** Complete.

### Stage 2 — API Verification *(Completed)*
- **Artifacts:** `docs/API_VALIDATION.md`
- **Status:** Complete (6/7 sources verified live; `apsrtc.ap.gov.in` failed TLS `ERR_CERT_DATE_INVALID`).

---

### Stage 3 — Project Initialization
- **Goal:** Scaffold clean `frontend/` and `backend/` workspaces without premature feature code.
- **Files to Create:**
  - Root: `.gitignore`, `.env.example`, `README.md`
  - `frontend/`: `package.json`, `tsconfig.json`, `vite.config.ts`, `tailwind.config.ts`, `index.html` (Google Fonts: `Inter` / `Manrope` + `Noto Sans Telugu`), `src/main.tsx`, `src/App.tsx`, `src/styles/index.css`
  - `backend/`: `requirements.txt` (`fastapi`, `uvicorn[standard]`, `httpx`, `pydantic`, `sqlalchemy`), `app/main.py` (`/health`), `app/core/config.py`, `tests/test_health.py`
- **Verification:** `npm run build` / `tsc --noEmit` in `frontend/`; `pytest` + `/health` check in `backend/`.

---

### Stage 4 — UI/UX Development
- **Goal:** Build original BusVerse visual identity, responsive desktop (`>=1024px`) & mobile (`360px`+) layouts, bilingual i18n (`en` / `te`), Dark (`#08131E` / `#101D2B`) & Light themes, and PWA manifest.
- **Modules:**
  - `src/utils/i18n.ts` (English & Telugu translations)
  - `src/hooks/useTheme.ts`, `src/hooks/useLanguage.ts`, `src/hooks/useSavedItems.ts` (`localStorage`)
  - `src/components/BrandLogo.tsx`, `HeaderBar.tsx`, `Sidebar.tsx`, `MobileBottomNav.tsx` (`Home`, `Routes`, `Nearby`, `Saved`), `BusBottomSheet.tsx`, `StateViews.tsx` (skeletons, empty, error/unavailable banners)
  - `public/manifest.webmanifest` + BusVerse SVG/PNG icons (`vite-plugin-pwa`)
- **Verification:** Responsive layout audit at `360x800` and `1440x900`, theme & EN/TE switching, keyboard tab order, zero console errors.

---

### Stage 5 — Interactive Map
- **Goal:** Integrate MapLibre GL JS centered on Andhra Pradesh (`[80.6480, 16.5062]`, zoom `7.2`) using OpenFreeMap tiles.
- **Modules:**
  - `src/components/RadarMap.tsx`
  - `src/components/MapControls.tsx` (zoom in/out, reset AP view, locate user, 2D/3D toggle)
  - `src/components/AttributionModal.tsx` (crediting OpenStreetMap, OpenFreeMap, MapLibre, `reclaim.city`, APSRTC Live Track)
- **Verification:** Map render check in dark/light styles, zoom/pan controls, geolocation button behavior, attribution visibility.

---

### Stage 6 — Live GPS Tracking
- **Goal:** Build FastAPI caching/normalizing feed service + frontend live GeoJSON radar layer.
- **Backend (`backend/app/`):**
  - `services/feed_poller.py`: Fetches `status.json`, `vehicle_positions.json`, `trip_updates.json`, and `vehicles_info.json` at a `>= 20s` TTL interval into ephemeral in-memory cache.
  - Converts `speed` m/s -> km/h, joins `vehicles_info.json` category/AC/depot by `vehicle.id`, classifies `fresh` (`<=120s`), `stale` (`121–600s`), `unavailable` (`>600s` or invalid coords).
  - `api/live.py`: `GET /api/v1/status`, `GET /api/v1/vehicles` (compact normalized payload + `observedAt` ISO timestamp).
- **Frontend (`frontend/src/`):**
  - `services/liveApi.ts`, `hooks/useLiveVehicles.ts`
  - MapLibre GeoJSON source with `cluster: true`, `icon-rotate: ['get', 'bearing']`, freshness color badges (`#14B8A6`, `#F59E0B`, `#EF4444`), honest `Feed Unavailable` banner on errors, and smooth visual easing (without altering `observedAt`).
- **Verification:** Unit tests for normalizer/freshness thresholds/unavailable fallback; live marker clustering & timestamp checks.

---

### Stage 7 — Search and Filters
- **Goal:** Implement global search, selected bus details drawer/bottom sheet, Follow Bus mode, and verified bus category filters.
- **Modules:**
  - `src/components/GlobalSearch.tsx` (vehicle ID, plate/label, route slug, stop/city)
  - `src/components/CategoryFilterBar.tsx` (`All`, `Pallevelugu`, `Express`, `Super Luxury`, `Ultra Deluxe`, `Indra`, `Garuda`, `Amaravathi`, `Electric`, `Unclassified` — strictly from `vehicles_info.json`)
  - `src/components/BusDetailsPanel.tsx` (vehicle ID, plate, service/route, verified category, coords, speed km/h, next stop/ETA from `trip_updates`, exact GPS timestamp, `Unknown` for missing fields, Follow Bus toggle, Save toggle)
- **Verification:** Search/filter accuracy tests, Follow Bus camera tracking on fresh updates, `Unknown` rendering for unmatched buses.

---

### Stage 8 — Routes and Stops
- **Goal:** Ingest `reclaimchennai/apsrtc` static GTFS (`5,095` routes, `11,156` stops, `11,631` shapes) into indexed SQLite tables and build Route Explorer.
- **Backend:**
  - `services/gtfs_importer.py`: Parses `routes.txt`, `trips.txt`, `stops.txt`, `stop_times.txt`, `shapes.txt` into SQLite (`data/busverse_gtfs.db`) with indexes on `stop_id`, `route_id`, `trip_id`.
  - `api/routes.py`: `GET /api/v1/routes?q=...`, `GET /api/v1/routes/{route_id}` (shape GeoJSON + ordered stops + schedule), `GET /api/v1/trips/{trip_id}`.
- **Frontend:**
  - `src/pages/RoutesPage.tsx`, `src/components/RouteTimeline.tsx`, MapLibre route polyline + stop markers layer, active live buses highlighted on the route.
- **Verification:** GTFS import row-count validation, live `tripId` matching tests, route polyline & stop schedule rendering.

---

### Stage 9 — Journey Planning & Nearby Stops
- **Goal:** Implement Nearby Stops (geolocation + manual fallback) and Origin–Destination Journey Planner.
- **Backend:**
  - `api/stops.py`: `GET /api/v1/stops/nearby?lat=...&lon=...&radius_km=...` (Haversine distance + upcoming scheduled/RT departures), `GET /api/v1/stops/search?q=...`.
  - `api/journey.py`: `GET /api/v1/journey?from_stop=...&to_stop=...` returning direct trips (plus 1-transfer hub connections where supported in GTFS) with scheduled duration, departure/arrival times, and active live vehicle match if running.
- **Frontend:**
  - `src/pages/NearbyPage.tsx` (permission prompt + manual AP city/stop selector when denied)
  - `src/pages/JourneyPlannerPanel.tsx` + `src/pages/SavedPage.tsx` (persisted in `localStorage`)
- **Verification:** Distance ranking unit tests, denied-geolocation fallback test, direct & transfer journey query tests.

---

### Stage 10 — 3D Visualization
- **Goal:** Build lazy-loaded illustrative 3D Bus Explorer synchronized with real GPS position, bearing, and speed.
- **Modules:**
  - `src/components/Bus3DExplorer.tsx` (`React.lazy` wrapper around `@react-three/fiber`, `three`, `@react-three/drei`)
  - Low-poly original BusVerse 3D bus meshes (`< 5,000` triangles) with category color accents, stylized road corridor, `"Illustrative 3D View — Synced to Real GPS"` badge, orbit/zoom/follow camera, and automatic 2D fallback on WebGL errors or `< 20 fps`.
- **Verification:** WebGL fallback test, 3D bundle code-splitting check, camera controls & mobile `360px` viewport performance check.

---

### Stage 11 — AI/ML Delay Prediction
- **Goal:** Train, evaluate, and explain delay prediction using **ODbL-licensed** `reclaimchennai/apsrtc` historical datasets (`stop_delays.csv.gz` & `punctuality/*.csv.gz`).
- **ML Pipeline (`backend/app/ml/`):**
  - `validate_data.py`: Audit missing values, outliers, and timestamp consistency in `stop_delays.csv.gz` / `punctuality/*.csv.gz`.
  - `train_delay_model.py`: Chronological train/val/test split (no random shuffle); engineer route distance, stop sequence, hour/day cyclical features, historical segment delay, and current GPS speed; benchmark Naive Baseline vs. `scikit-learn` vs. `XGBRegressor` on **MAE** and **RMSE**.
  - `explainer.py`: Generate top-3 `shap.TreeExplainer` factors per prediction.
  - `api/predict.py`: Serve predictions **only if** model beats baseline on held-out chronological test set; tag every response `source: "ml_prediction"` separately from `official_schedule` and `provider_estimate`.
- **Verification:** Automated leakage check (strict chronological dates), MAE/RMSE comparison report, SHAP sum/consistency test.

---

### Stage 12 — Testing and Deployment
- **Goal:** Final QA, accessibility, security, performance optimization, and ₹0 deployment.
- **Checks:**
  - Backend `pytest` full suite + API contract tests.
  - Frontend unit tests + `360x800` & `1440x900` mobile/desktop browser tests + zero critical console errors.
  - WCAG AA contrast & keyboard navigation audit (EN + TE).
  - Security audit (no committed secrets, strict CORS, input validation).
  - Deployment: Frontend -> **Vercel Hobby Free**, Backend -> **Render Free** (or Hugging Face Spaces / Railway free equivalent), with complete `README.md` setup instructions.
