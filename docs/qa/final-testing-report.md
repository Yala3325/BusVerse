# Sanchari Yatra — Final QA & Regression Verification Report

**Report Date:** 2027-01-02 (IST)  
**Workspace:** `D:\BusVerse`  
**Status Classification:** Strictly `PASS | FAIL | BLOCKED | NOT TESTED` based on observed evidence only.

---

## 1. Summary Matrix (BUG-01 to BUG-07 & Branding)

| Item | Status | Summary of Fix & Verification |
|---|---|---|
| **Logo 02 Branding Upgrade** | **PASS (vector/raster authored from spec)** | Implemented `SanchariYatraLogo` (`full`, `compact`, `icon`, `dark`, `loading` variants) & generated SVG/PNG/ICO assets (`sanchari-yatra-logo.svg`, `sanchari-yatra-logo-dark.svg`, `sanchari-yatra-icon.svg`, `sanchari-yatra-logo.png`, `192/512` icons, `favicon.svg`, `favicon.ico`, `apple-touch-icon.png`, `og-image.png`); removed obsolete `manamitra-*` & `icons/busverse-*` public files. *Note: no 5-logo PNG attachment existed in workspace; vectors & rasters were built strictly from the written Logo 02 color/shape spec.* |
| **BUG-01: Blank Live Map** | **PASS** (non-WebGL fallback + container/context guards) / **BLOCKED** (remote tile CDN inside offline sandbox) | Added container non-zero dimension gating, per-style timeout chaining, `webglcontextlost`/`restored` recovery in `RadarViewport.tsx`, plus interactive non-WebGL `FallbackRasterMap.tsx` (tested via Vitest SSR & Playwright `/live` + `/live?route=CDP2`). Remote style/tile fetching requires external network access outside the sandbox. |
| **BUG-02: Unstable Live Bus Counts (`4641 -> 384 -> 4706`)** | **PASS** (unit & integration logic) / **BLOCKED** (live edge runtime replay outside offline sandbox) | Updated `frontend/api/_lib/apsrtc.ts` to preserve warm >1,000-bus snapshots before accepting the ~384-bus REST failover sample (`s-maxage=20`), and updated `useLiveVehicles.ts` (`preserveUnmentioned: true` for failover/partial batches) — verified by Vitest regression suite (`busverse.test.ts`). |
| **BUG-03: Incorrect Route-Specific Tracking (`/live?route=CDP2`)** | **PASS** | Added strict Mode 1 (`All Buses`), Mode 2 (`Selected Route` via `filterVehiclesForSelectedRoute`), and Mode 3 (`Individual Bus` via `/live?bus=<id>`), with `"Live tracking is currently unavailable for this service."`, Refresh, View Route, and Show All Buses controls — verified via Vitest and headless Chrome (`cdp2RouteBannerShown: true`). |
| **BUG-04: General Website Performance** | **PASS** | Route-split lazy loading (`RadarViewport`, `Bus3DExplorer`, `MobileLiveMapPage`), compressed static stops index (`508,732` bytes), zero console React warnings, zero horizontal overflow across all tested viewports. |
| **BUG-05: Incorrect GPS Timestamps & IST Formatting** | **PASS** | Centralized `frontend/src/utils/formatTime.ts` (`timeZone: 'Asia/Kolkata'`, Unix s/ms, ISO offsets, GTFS `>=24:00:00`). Verified under both local IST and forced `TZ=America/New_York` (`24 passed (24)`). |
| **BUG-06: Slow Bus Availability Search** | **PASS** | Replaced 4-way SQLite cartesian join with 2-pass indexed Python hub join, added `include_transfers` query param, 5-min `sessionStorage` cache, and progressive frontend loading (`Kadapa -> Kalyandurgam`: `380.1 ms` backend, `2,220.6 ms` full E2E UI flow). |
| **BUG-07: Location Autocomplete from First Character** | **PASS** | Exported all `11,156` GTFS stops to `public/data/apsrtc-stops.v1.json`, built `stopAutocomplete.ts` + ARIA combobox `StopAutocomplete.tsx`, added `kambadur`/`kamabadur` aliases & Telugu labels — `K` returned 10 UI options & `Kamabadur` resolved to `Kambadur కంబదూరు · Anantapur Bus Stop` in Playwright. |

---

## 2. Live GPS Verification vs. Reference Site (`https://maps.reclaim.city/apsrtc/`)

- **Live Reference Observation (Browser Subagent):**
  - `GET /apsrtc/rt/status.json`: `HTTP 200`, `vehicles: 6367`, `input_buses: 6368`, `with_occupancy: 4230`, `on_trip: 6058`, `trip_updates: 6058`, `stop_time_updates: 40300`, `generated_iso: "2027-01-02T14:18:55+05:30"`, `ok: true`.
  - `GET /apsrtc/rt/vehicle_positions.json`: `HTTP 200`, `access-control-allow-origin: *`, `cache-control: public, max-age=30, s-maxage=30, stale-while-revalidate=30`, `feedVersion: "202612282249"`.
  - Upstream feed updated naturally after `92s` (`t=1798879572` -> `t=1798879664`), confirming **5 moving buses** (`AP04Z0375`, `AP40Z0103`, `AP40Z0885`, `AP39Z0515`, `AP40Z0858`) and **2 stationary buses** (`AP40Z0324`, `AP27Z0203`).
- **Local Sanchari Yatra Dev Server Live Feed Check (`http://127.0.0.1:5173/api/live/vehicles`):** **BLOCKED** inside the offline command sandbox (`HTTP Error 502: Bad Gateway` / `net::ERR_NAME_NOT_RESOLVED` when sandbox blocks outbound network connections). Must be verified live on an online host / staging preview after user-approved push.

---

## 3. Automated Test & Build Results (Final Post-Edit Runs)

| Suite / Command | Result | Exact Counts & Timing |
|---|---|---|
| `cd d:\BusVerse\backend; python -m pytest -v` | **PASS** | `22 passed in 16.33s` (`test_gtfs`, `test_health`, `test_journey`, `test_live_feed`, `test_ml_pipeline`, `test_security_and_contracts`, `test_upgrade_features`) |
| `cd d:\BusVerse\frontend; npm run typecheck` | **PASS** | `0` errors (`tsc --noEmit`) |
| `cd d:\BusVerse\frontend; npm test` | **PASS** | `24 passed (24)` in `543ms` (`src/utils/__tests__/busverse.test.ts`) |
| `TZ='America/New_York' npx vitest run src/utils/__tests__/busverse.test.ts` | **PASS** | `24 passed (24)` in `462ms` (IST invariants verified across host timezones) |
| `cd d:\BusVerse\frontend; npm run build` | **PASS** | Built in `17.05s`; PWA SW `38 entries (2,483.68 KiB)` |

---

## 4. Headless Chrome Responsive & E2E Sweep

Executed via Playwright against `http://127.0.0.1:5173` + `http://127.0.0.1:8000`:

| Check / Viewport | Result | Measured Output |
|---|---|---|
| `320x568` (Mobile compact) | **PASS** | `overflowHome: false`, `overflowLive: false`, screenshot `docs/qa/screenshots/mobile/home_320x568.png` |
| `360x800` (Mobile standard) | **PASS** | `overflowHome: false`, `overflowLive: false`, screenshot `docs/qa/screenshots/mobile/home_360x800.png` |
| `390x844` (Mobile primary flow) | **PASS** | `overflowHome: false`, `overflowLive: false`, screenshots `01_home_390.png` .. `06_home_dark_telugu_390.png` |
| `1280x800` (Desktop) | **PASS** | `overflowHome: false`, `overflowLive: false`, screenshots `home_1280x800.png`, `live_1280x800.png` |
| `1920x1080` (Desktop wide) | **PASS** | `overflowHome: false`, `overflowLive: false`, screenshots `home_1920x1080.png`, `live_1920x1080.png` |
| Character-1 autocomplete + typo fix | **PASS** | `kFirstCharOptions: 10`, `typoKamabadurTop: "Kambadur కంబదూరు · Anantapur Bus Stop"` |
| `Kadapa -> Kalyandurgam` E2E search | **PASS** | `kadapaKalyandurgamNavMs: 2220.6`, `resultsHasVerifiedOption: true` |
| `/live?route=CDP2` route isolation | **PASS** | `cdp2RouteBannerShown: true`, honest `"Live tracking is currently unavailable for this service."` banner |
| Dark Mode + Telugu rendering | **PASS** | Visually verified in `docs/qa/screenshots/mobile/06_home_dark_telugu_390.png` |

---

## 5. Modified, Added & Removed Files

- **Modified Backend:** `backend/app/api/journey.py`, `backend/app/services/journey_service.py`
- **Modified Frontend / API:** `frontend/api/_lib/apsrtc.ts`, `frontend/public/apple-touch-icon.png`, `frontend/public/branding/sanchari-yatra-icon.svg`, `frontend/public/branding/sanchari-yatra-logo.svg`, `frontend/public/favicon.ico`, `frontend/public/favicon.svg`, `frontend/public/manifest.webmanifest`, `frontend/public/og-image.png`, `frontend/src/App.tsx`, `frontend/src/components/BrandLogo.tsx`, `frontend/src/components/CountrysideHero.tsx`, `frontend/src/components/JourneyFinderPage.tsx`, `frontend/src/components/LiveRadarPage.tsx`, `frontend/src/components/LiveStatsDashboard.tsx`, `frontend/src/components/RadarViewport.tsx`, `frontend/src/components/SelectedBusCard.tsx`, `frontend/src/components/StateViews.tsx`, `frontend/src/components/mobile/MobileBusDetailsPage.tsx`, `frontend/src/components/mobile/MobileJourneySearchPage.tsx`, `frontend/src/components/mobile/MobileLiveMapPage.tsx`, `frontend/src/components/mobile/MobileSearchResultsPage.tsx`, `frontend/src/hooks/useLiveVehicles.ts`, `frontend/src/services/journeyApi.ts`, `frontend/src/utils/__tests__/busverse.test.ts`, `frontend/src/utils/vehicleFilters.ts`
- **Added Assets, Code & Docs:** `frontend/public/branding/sanchari-yatra-icon-192.png`, `frontend/public/branding/sanchari-yatra-icon-512.png`, `frontend/public/branding/sanchari-yatra-logo-dark.svg`, `frontend/public/branding/sanchari-yatra-logo.png`, `frontend/public/data/apsrtc-stops.v1.json`, `frontend/src/components/FallbackRasterMap.tsx`, `frontend/src/components/SanchariYatraLogo.tsx`, `frontend/src/components/StopAutocomplete.tsx`, `frontend/src/utils/formatTime.ts`, `frontend/src/utils/stopAutocomplete.ts`, `scripts/export_gtfs_autocomplete.py`, `scripts/generate_logo02_assets.py`, `docs/qa/baseline-audit.md`, `docs/qa/performance-report.md`, `docs/qa/final-testing-report.md`, `docs/qa/screenshots/`
- **Removed Obsolete Assets:** `frontend/public/branding/manamitra-dark.svg`, `frontend/public/branding/manamitra-icon.svg`, `frontend/public/branding/manamitra-logo.svg`, `frontend/public/branding/manamitra-telugu.svg`, `frontend/public/branding/sanchari-yatra-dark.svg`, `frontend/public/branding/sanchari-yatra-telugu.svg`, `frontend/public/icon-192x192.png`, `frontend/public/icon-512x512.png`, `frontend/public/icons/busverse-icon-light.svg`, `frontend/public/icons/busverse-icon.svg`

---

## 6. Remaining Limitations & Deployment Note

1. **Five-logo PNG reference:** Because no 5-logo reference sheet was attached in `.user_uploaded/`, Logo 02 SVGs & PNGs were crafted directly from the prompt's exact Logo 02 design/color specification. If you share the PNG sheet later, `SanchariYatraLogo.tsx` and `generate_logo02_assets.py` can be fine-tuned 1:1.
2. **Offline Sandbox External Network Boundary:** Local Playwright verified UI/GTFS/autocomplete/route-isolation/screenshots cleanly, while live moving buses & remote vector/OSM tiles inside our local app were **BLOCKED** by sandbox network isolation. Live Reclaim.city behavior was independently verified on `https://maps.reclaim.city/apsrtc/` via the browser subagent.
3. **Git Push / Production Deploy:** Changes remain uncommitted/unpushed on local `main` awaiting your explicit approval to commit, push to GitHub, and deploy to Vercel & Render.
