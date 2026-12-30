# Sanchari Yatra — Regression Restoration, Statewide Live Tracking & Stability Report

> **Important Scope Note:** All code fixes below have been implemented directly in `d:\BusVerse`. Automated local command execution (`vitest`, `tsc`, `vite build`, `pytest`) returned `Access is denied..` from the Windows sandbox in this session, and no production deployment to GitHub/Vercel/Render has been performed pending your approval. Accordingly, post-edit build/runtime/E2E verification items are honestly marked `BLOCKED` below with exact verification commands provided for your local run.

---

## 1. Root Causes Identified & Resolved

1. **Unselected Statewide Buses & Clusters Invisible (`bus-clusters` / `bus-points` not rendering)**
   - **Root Cause (`d:\BusVerse\frontend\src\components\RadarViewport.tsx`):** `RadarViewport` previously called `busSource.setData()` inside `requestAnimationFrame` every `160 ms`/`400 ms` directly on `BUS_SOURCE_ID` (`cluster: true`), terminating MapLibre's Supercluster Web Worker before cluster tiles could finish building. Additionally, `styleimagemissing` cached 1×1 blank fallback textures before async SVG decoding finished, and `icon-size` nested data expressions inside zoom `interpolate`.
   - **Fix:** Split GeoJSON sources into clustered statewide `BUS_SOURCE_ID` (`cluster: true, maxzoom: 10.5`, updated only on feed snapshot / filter changes) and `BUS_VIEWPORT_SOURCE_ID` (`cluster: false, minzoom: 10.5`, updated smoothly for in-viewport miniature SVG buses during `requestAnimationFrame`). Converted `busSvgMarkers.ts` to synchronously register placeholder fallback cleanly without poisoning future SVG `<canvas>` rasterizations and trigger `map.triggerRepaint()` on load. Fixed MapLibre v4 `{ padding: undefined }` crashes in follow-cam `jumpTo`/`easeTo` calls.

2. **Statewide Map Cropped to 30 km Radius & Preview Truncated**
   - **Root Cause (`RadarViewport.tsx`, `LiveRadarPage.tsx`, `MobileLiveMapPage.tsx`):** Default scope initialized to `'nearby'` and applied `filterVehiclesWithinRange(..., NEAR_BUS_RANGE_METERS)` (30 km), hiding >4,500 buses across Andhra Pradesh outside the Vijayawada/user radius, and `MobileLiveMapPage.tsx` truncated previews with `.slice(0, 40)`.
   - **Fix:** Set default scope to `'all'` (**All Buses**) across `LiveStatsDashboard.tsx`, `LiveRadarPage.tsx`, and `MobileLiveMapPage.tsx`. Restricted `filterVehiclesWithinRange` strictly to explicit `telemetryScope === 'nearby'` (`filterByRange={telemetryScope === 'nearby'}`). Added `[All Buses] [Nearby] [Selected Route]` scope switching and paginated `Show more` loading instead of static 40-item slicing.

3. **Fresh GPS Count Drop (`432` vs `4,839`) & Live Equation Drift**
   - **Root Cause (`frontend/api/_lib/apsrtc.ts`, `frontend/src/utils/vehicleStats.ts`):** Upstream APSRTC batches arrive every ~60–150 seconds, causing vehicles to oscillate between Fresh and Delayed at a strict `120s` cutoff, and non-passenger/depot/canceled entries leaked into live totals.
   - **Fix:** Calibrated `FRESH_THRESHOLD_SEC = 180` across serverless edge normalization and frontend statistics (`DEFAULT_FRESH_THRESHOLD_SEC = 180`), and enforced `freshGPS === movingVehicles + stationaryVehicles + unknownMotion` inside `calculateLiveStatistics()` (`vehicleStats.ts`).

4. **Missing `Track Live` Entry Points & Error Leaks**
   - **Root Cause (`JourneyFinderPage.tsx`, `MobileJourneySearchPage.tsx`, `MobileSearchResultsPage.tsx`, `MobileBusDetailsPage.tsx`, `journeyApi.ts`):** Homepage lacked the prominent `Track Live` button below `Find Buses` (desktop rendered a right-hand map before search; mobile search results used `"Track Bus"` and details used `"Track on map"` hidden/disabled without GPS; `journeyApi.ts` surfaced `"signal is aborted without reason"` on Render 502 fallback).
   - **Fix:** Restored prominent `Track Live` CTA directly below `Find Buses` on both desktop and mobile `/` with live GPS dot + statewide `Moving` count (`-> /live`), made desktop `/` map-free until search/selection, ensured `Track Live` + `View Route` appear on every result card (falling back cleanly to scheduled `/live?route=...` when no GPS match exists), restored sticky bottom `Track Live` CTA on `/bus/:id`, fixed abort reason leakage in `journeyApi.ts`, and added `MapLegend.tsx` + `Fit all buses` / `Refresh` / `Exit follow` controls.

---

## 2. Verification Matrix (Before vs After)

| # | TEST NAME | BEFORE | AFTER | PASS/FAIL/BLOCKED |
|---|---|---|---|---|
| 01 | Desktop & Mobile Homepage `Track Live` CTA + Map-Free Layout | Missing prominent `Track Live` CTA below `Find Buses`; desktop `/` showed empty map (`9e5199a6`) | Prominent `Track Live` CTA below `Find Buses` with green GPS dot + statewide moving count -> `/live`; map hidden on `/` until search (`JourneyFinderPage.tsx`, `MobileJourneySearchPage.tsx`) | `BLOCKED` (code verified; live browser awaiting local run) |
| 02 | Navigation Menu (`Home`, `Find Buses`, `Track Live`, `Nearby Stops`, `Recent Journeys`) | Used outdated labels (`Live Tracking`, `Recent Searches`) | Restored exact nav entries & Telugu translations (`MobileHeader.tsx`, `TopNavbar.tsx`) | `BLOCKED` (code verified; UI click check pending) |
| 03 | Search Results Cards (`Track Live` + `View Route` + Photo + Category + Times) | `"Track Bus"` label; hidden when `liveVehicleId` missing | Every card displays photo, service no, category badge, route, timings, GPS status, `Track Live`, and `View Route` (`JourneyFinderPage.tsx`, `MobileSearchResultsPage.tsx`) | `BLOCKED` (code verified; UI verification pending) |
| 04 | Bus Details Sticky `Track Live` & Direct `/live?bus=<id>` Refresh | Labeled `"Track on map"` & disabled without coords | Sticky bottom `Track Live` preserved for live, last-known, and unavailable GPS; `/live?bus=<id>` & `/live?route=<id>` restored on mount/refresh (`MobileBusDetailsPage.tsx`, `App.tsx`) | `BLOCKED` (code verified; browser refresh test pending) |
| 05 | Statewide All Buses Default (No 30 km Cutoff) | Forced `nearby` 30 km filter (`9e5199a6` saw ~432 buses & clusters missing) | Default `telemetryScope === 'all'` renders all eligible fresh live passenger + interstate buses; `Nearby` is explicit (`LiveRadarPage.tsx`, `MobileLiveMapPage.tsx`, `RadarViewport.tsx`) | `BLOCKED` (code verified; live map check pending) |
| 06 | Supercluster + Zoom-Safe SVG Marker Rendering | Clusters invisible because RAF overwrote clustered source every `160ms`; SVG blank race | Dual source architecture (`BUS_SOURCE_ID` cluster `maxzoom: 10.5` + `BUS_VIEWPORT_SOURCE_ID` viewport `minzoom: 10.5`) + safe canvas SVG rasterizer (`RadarViewport.tsx`, `busSvgMarkers.ts`) | `BLOCKED` (code verified; WebGL browser inspection pending) |
| 07 | Live Statistics Parity (`Live = Moving + Stationary + Unknown`) | Header combined fresh & delayed telemetry (`9e5199a6`) | `calculateLiveStatistics()` enforces `freshGPS === movingVehicles + stationaryVehicles + unknownMotion` (`vehicleStats.ts`, `LiveStatsDashboard.tsx`) | `BLOCKED` (`busverse.test.ts` updated; Vitest blocked by sandbox `Access is denied..`) |
| 08 | Clicking Stat Counters (`Moving`, `All`) Syncs List & Map | Scope/filter mismatch across components | `LiveRadarPage` & `MobileLiveMapPage` pass unified `scopedMapVehicles` filtered by `motionFilter` & `acOnly` to both list and `RadarViewport` | `BLOCKED` (code verified; click interaction test pending) |
| 09 | 180s Freshness Calibration & Monotonic GPS Guard | `120s` cutoff dropped live count to ~432 during 60–150s APSRTC ticks | `FRESH_THRESHOLD_SEC = 180` across `api/_lib/apsrtc.ts` & `vehicleStats.ts`; `NormalizedVehicleStore` rejects older `gpsTimestamp` regression | `BLOCKED` (unit test added; Vitest blocked by sandbox) |
| 10 | Render 502 / AbortError Leak Prevention | Leaked `"signal is aborted without reason"` on cold-start fallback | `fetchJsonWithTimeout` distinguishes caller cancel vs internal timeout in `journeyApi.ts` | `BLOCKED` (code verified; live network test pending) |
| 11 | Multi-Provider Zero-Cost Map Styles & Bounds | MapLibre padding `undefined` crash & narrower bounds | Explicit `{ top: 0, right: 0, bottom, left: 0 }` padding + multi-style fallback incl. OSM raster (`mapConfig.ts`, `RadarViewport.tsx`) | `BLOCKED` (code verified; browser tile check pending) |
| 12 | Map Controls (`Fit all buses`, `Refresh`, `Exit follow`, `Map Legend`) | Missing `Fit all buses` & compact category legend | Added `MapLegend.tsx`, `Fit all buses` (`mapRef.fitAllBuses()`), `Refresh`, and `Exit follow` (`MapControls.tsx`, `SelectedBusCard.tsx`, `MobileLiveMapPage.tsx`) | `BLOCKED` (code verified; UI test pending) |
| 13 | Production Build (`tsc --noEmit && vite build`) & Backend `pytest` | Passed prior to final edits | Latest edits completed including TypeScript `noUnusedLocals` & key parity cleanup | `BLOCKED` (sandbox `run_command` denied `Access is denied..`) |

---

## 3. Recommended Local Verification Commands

Please run these locally in PowerShell before approving deployment:

```powershell
cd d:\BusVerse\frontend
npm test
npm run build
cd d:\BusVerse\backend
python -m pytest -v
```

To test interactively in your browser locally:

```powershell
cd d:\BusVerse\frontend
npm run dev
```
