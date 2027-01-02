# Sanchari Yatra — Search & Frontend Performance Report

**Date:** 2027-01-02 (IST)  
**Environment:** Local FastAPI + SQLite GTFS (`D:\BusVerse\backend\busverse.db`) and Vite 5.4.21 Production Build (`D:\BusVerse\frontend\dist`)

---

## 1. Frontend Bundle & Asset Optimization

| Artifact / Metric | Measurement | Notes |
|---|---|---|
| TypeScript (`tsc --noEmit`) | `0 errors` | Strict type-check across all frontend sources & tests |
| Production build time (`vite build`) | `17.05s` | 2,587 modules transformed |
| Initial shell JS (`index-DBMGCEY1.js`) | `264.34 kB` (`75.49 kB` gzip) | Route-split; MapLibre (`801.64 kB`), Three.js (`970.83 kB`), and Secondary pages lazy-loaded |
| `RadarViewport` lazy chunk | `48.64 kB` (`15.56 kB` gzip) | Loaded only on `/live` & interactive route map expansion |
| `MobileLiveMapPage` lazy chunk | `20.99 kB` (`6.80 kB` gzip) | Deferred off the landing route |
| Static stop index (`apsrtc-stops.v1.json`) | `508,732` bytes | All `11,156` verified GTFS stops + Telugu names/aliases pre-exported for instant client autocomplete |
| PWA precache (`dist/sw.js`) | `38 entries` (`2,483.68 KiB`) | Legacy `manamitra-*` & `icons/busverse-*` public files removed |

---

## 2. Backend GTFS Stop Autocomplete Latency (`search_stops`)

Measured via `benchmark_gtfs.py` directly against `plan_journey_detailed` / `search_stops` (`11,156` stops in `gtfs_stops`):

| Query | Response Time | Matches Returned | Top Ordered Results |
|---|---:|---:|---|
| `K` | `35.1 ms` | 8 | `Kadapa`, `Kadiri`, `Kadiyam`, `Kadiri X` |
| `Ka` | `14.5 ms` | 8 | `Kadapa`, `Kadiri`, `Kakinada`, `Kaki` |
| `Kad` | `11.1 ms` | 8 | `Kadapa`, `Kadiri`, `Kadumu`, `Kaduru` |
| `Kadapa` | `24.0 ms` | 8 | `Kadapa`, `Kadapalli`, `Kadapanatham`, `Kadapanagaya Palli` |
| `Cuddapah` | `26.3 ms` | 8 | `Kadapa`, `Kadapalli`, `Kadapanatham`, `Kadapanagaya Palli` |
| `Kam` | `16.7 ms` | 8 | `Kambadur`, `Kammuru`, `Kamakuru`, `Kamaluru` |
| `Kambadur` | `24.3 ms` | 2 | `Kambadur`, `State Border-Kambadur` |
| `Kamabadur` | `24.7 ms` | 2 | `Kambadur`, `State Border-Kambadur` |
| `Kal` | `9.5 ms` | 8 | `Kalla`, `Kalava`, `Kaleru`, `Kalipi` |
| `Kalyandurgam` | `46.9 ms` | 2 | `Kalyandurgam`, `Kalyandurg1` |
| `Raj` | `12.9 ms` | 8 | `Rajampet`, `Rajam`, ... |
| `Tir` | `15.0 ms` | 8 | `Tirupathi`, `Tirumala`, `Tirumali`, `Tirumani` |
| `Tirupati` | `28.6 ms` | 5 | `Tirupathi`, `Tirupathi Airport`, `Tirupathi Railway Station`, ... |
| `కడప` | `37.6 ms` | 8 | `Kadapa`, `Kadapalli`, ... |
| `కంబదూరు` | `32.4 ms` | 2 | `Kambadur`, `State Border-Kambadur` |

---

## 3. Route Search Optimization (`BUG-06`)

### Architectural Improvements Implemented
1. Replaced the slow SQLite 4-way cartesian self-join for connecting journeys in `backend/app/services/journey_service.py` with a two-pass indexed Python hub hash join.
2. Added optional `include_transfers: bool` query parameter on `GET /api/v1/journey/search` (`backend/app/api/journey.py`).
3. Implemented progressive frontend search (`fetchJourneySearchProgressive` in `frontend/src/services/journeyApi.ts`) with a 5-minute `sessionStorage` timetable cache: Phase 1 displays direct buses (`include_transfers=false`), Phase 2 attaches live GPS matches, and Phase 3 loads connecting transfers cleanly.

### Measured Backend & Browser Timings (`54,812` trips, `615,001` stop times)

| Origin -> Destination | Backend Time | Direct Results | Transfer Results | Notes |
|---|---:|---:|---:|---|
| `Kadapa -> Kalyandurgam` | `380.1 ms` (`2,220.6 ms` full Playwright E2E navigation) | 2 | 6 | Includes stop selection + route navigation in headless Chrome |
| `Kalyandurgam -> Kadapa` | `1,111.3 ms` | 3 | 6 | Reverse corridor verified |
| `Kadapa -> Kambadur` | `199.9 ms` | 0 | 3 | Verified zero fake direct buses; 3 real connecting options |
| `Kambadur -> Kadapa` | `411.1 ms` | 0 | 4 | Verified connecting transfer options |
| `Kadapa -> Tirupati` | `1,855.9 ms` | 20 | 6 | High-frequency corridor |
| `Kadapa -> Rajampet` | `918.4 ms` | 20 | 6 | Regional corridor |
| `Rajampet -> Tirupati` | `2,675.3 ms` | 20 | 6 | Regional corridor |
| `Anantapur -> Kalyandurgam` | `2,084.8 ms` | 20 | 6 | District corridor |
| `Vijayawada -> Tirupati` | `4,442.9 ms` | 20 | 6 | Long-distance hub-join corridor |
| `Vijayawada -> Visakhapatnam` | `4,461.5 ms` | 20 | 6 | Long-distance hub-join corridor |
| `Kadapa -> Anantapur` | `510.2 ms` | 20 | 5 | Regional corridor |
| `NonExistentOrigin -> NonExistentDest` | `27.7 ms` | 0 | 0 | Fast clean miss |
