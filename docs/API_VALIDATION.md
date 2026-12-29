# BusVerse — Stage 2 API & Data Source Validation Report

**Inspection Timestamp:** 2026-12-28 ~10:21–10:24 GMT (15:51–15:54 IST)  
**Inspection Method:** Direct live HTTP/DOM/Network inspection via Chrome DevTools  
**Status:** Verified (6 of 7 sources accessible; official APSRTC portal failed TLS validation)

---

## 1. Executive Summary

| Candidate Source | HTTP Status | Access / CORS | Freshness / Update Cadence | Usable in BusVerse? |
| --- | --- | --- | --- | --- |
| `https://maps.reclaim.city/apsrtc/` | `200` | Web UI (same-origin `live/` has no ACAO) | Uses OpenFreeMap + internal `live/*` endpoints | Reference & attribution verified |
| `https://maps.reclaim.city/apsrtc/rt/status.json` | `200` | `Access-Control-Allow-Origin: *` | `feed_time` 23s old; `newest_fix_age_s: 0`; `max-age=10` | **Yes** — Feed health monitor |
| `https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json` | `200` | `Access-Control-Allow-Origin: *` | `header.timestamp` 17s old; ~2.84 MB payload; `max-age=10` | **Yes** — Live GPS positions (via server cache recommended) |
| `https://maps.reclaim.city/apsrtc/rt/trip_updates.json` | `200` | `Access-Control-Allow-Origin: *` | `header.timestamp` 18s old; `max-age=10` | **Yes** — Arrival predictions & delays |
| `https://github.com/reclaimchennai/apsrtc` | `200` | Public GitHub (`ODbL v1.0` + `DbCL v1.0`) | Static GTFS `202611111411` + historical CSVs | **Yes** — Static GTFS & ML delay datasets |
| `https://api.reclaim.city/docs/` | `200` | REST/MCP (`120 req/min/IP`, ACAO `*`) | Cached 15–30s; also documents `rt/vehicles_info.json` | **Yes** — REST API, `vehicles_info.json` & terms |
| `https://www.apsrtc.ap.gov.in/` | **Failed** | `net::ERR_CERT_DATE_INVALID` (HTTP blocked by client) | Unreachable without bypassing TLS error | **No** — Unavailable / TLS error |

---

## 2. Detailed Endpoint & Source Findings

### 2.1 `https://maps.reclaim.city/apsrtc/`
- **HTTP Status & Server:** `200` (`server: cloudflare`, `last-modified: Mon, 28 Dec 2026 08:57:14 GMT`, no `access-control-allow-origin`).
- **Map Engine & Tiles Observed:**
  - MapLibre GL `4.7.1`
  - **OpenFreeMap** style `https://tiles.openfreemap.org/styles/positron` (`200`, `access-control-allow-origin: *`) and TileJSON `https://tiles.openfreemap.org/planet`.
- **Internal Endpoints Used by Reference App:**
  - `live/vehicles.json`, `live/fleet.json`, `live/etas.json`, `live/lastseen.json`, `data/*.json` — these do **not** send `Access-Control-Allow-Origin` and are restricted to same-origin use. BusVerse must **not** call `live/*` or `data/*` directly from a third-party origin; use the documented `rt/*`, `api.reclaim.city/transit/v1/*`, and GitHub GTFS endpoints instead.
- **Observed Attribution String:**
  > `Buses: APSRTC Live Track (apsrtclivetrack.com), collected by reclaim.city · Visakhapatnam city data cleaned up with @VizagBlogger (findmybus.live) · roads: OpenStreetMap via OSRM`

---

### 2.2 `https://maps.reclaim.city/apsrtc/rt/status.json`
- **HTTP Status & Headers:** `200`, `content-type: application/json`, `access-control-allow-origin: *`, `cache-control: public, max-age=10`, `etag: "dnwahp6lyrgdtn"`, `last-modified: Mon, 28 Dec 2026 10:21:50 GMT`.
- **Observed Payload (verbatim):**
```json
{"network":"apsrtc","generated":1798453309,"generated_iso":"2026-12-28T15:51:49+05:30","generator":"gtfs_rt.py 2026-12-05","proto":"google/transit 9e5344c2","ok":true,"error":null,"feed_written":true,"feed_time":1798453309,"written":1798453309,"vehicles":6308,"on_trip":5054,"on_new_trip":0,"on_route":5054,"trip_updates":5054,"stop_time_updates":32892,"input_buses":6309,"input_time":1798453262,"newest_fix":1798453309,"input_age_s":47,"newest_fix_age_s":0,"static_feed_version":"202611111411","counters":{"bad_position":0,"bad_timestamp":0,"future_fix_clamped":3,"future_fix_dropped":1,"stale_vehicle_dropped":0,"duplicate_vehicle_id_dropped":0,"stale_no_trip":27,"trip_not_running_now":62,"trip_wrong_direction":0,"trip_far_from_line":0,"trip_lost_to_another_bus":0,"trip_second_choice":0,"stop_repeats_dropped":25,"updates_with_times_repaired":0,"stop_times_repaired":0,"updates_cut_at_broken_time":0,"on_trip_off_its_line":0,"guard_duplicate_trip_dropped":0,"guard_backward_dropped":0,"new_trips":0},"last_ok":1798453309,"consecutive_failures":0,"cycle_ms":1449}
```
- **Verification Notes:**
  - `ok: true`, `consecutive_failures: 0`, `6,308` active vehicles (`5,054` matched to trips/routes, `32,892` stop time updates).
  - Observed at `10:22:12 GMT`; `feed_time` was **23s old** with `newest_fix_age_s: 0` at generation time.

---

### 2.3 `https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json`
- **HTTP Status & Headers:** `200`, `content-type: application/json`, `access-control-allow-origin: *`, `cache-control: public, max-age=10`, `etag: "dnwai3jrffu71ow6q-gzip"`, `last-modified: Mon, 28 Dec 2026 10:22:22 GMT`.
- **Payload Size & Freshness:** `2,842,594` bytes (~2.84 MB uncompressed JSON). `header.timestamp: "1798453340"` (`10:22:20 GMT`), observed **17s old** at `10:22:37 GMT`.
- **Top-Level Structure:** `{"header": {"gtfsRealtimeVersion": "2.0", "incrementality": "FULL_DATASET", "timestamp": "1798453340", "feedVersion": "202611111411"}, "entity": [...]}`
- **Representative Sample Items (verbatim):**
  - *Matched vehicle:*
```json
{"id": "28122026_ICP2_1_RAMACHANDRAPURAM", "vehicle": {"trip": {"tripId": "ICP2_1_RAMACHANDRAPURAM", "startDate": "20261228", "scheduleRelationship": "SCHEDULED", "routeId": "icp2-ichapuram-ramachandrapuram"}, "position": {"latitude": 19.0493, "longitude": 84.63491, "bearing": 44.7, "speed": 15.555555}, "currentStopSequence": 29, "currentStatus": "IN_TRANSIT_TO", "timestamp": "1798453222", "stopId": "5331", "vehicle": {"id": "28122026_ICP2_1_RAMACHANDRAPURAM", "label": "AP39Z0824", "licensePlate": "AP39Z0824"}}}
```
  - *Unmatched vehicle (no `trip`, `stopId`, or `currentStopSequence`):*
```json
{"id": "28122026_E023_1_BHIMAVARAM", "vehicle": {"position": {"latitude": 16.55611, "longitude": 81.50529, "bearing": 124.2, "speed": 4.9722223}, "timestamp": "1798453211", "vehicle": {"id": "28122026_E023_1_BHIMAVARAM", "label": "AP35Z0136", "licensePlate": "AP35Z0136"}}}
```
- **Field Mapping Findings:**
  - **Vehicle ID:** `entity[].id` & `entity[].vehicle.vehicle.id` (present)
  - **Registration / License Plate:** `vehicle.vehicle.label` & `vehicle.vehicle.licensePlate` (present, though truncated plates such as `"07Z0625"` can occur)
  - **Coordinates:** `position.latitude`, `position.longitude` (present)
  - **GPS Timestamp:** `vehicle.timestamp` (string Unix epoch seconds)
  - **Bearing:** `position.bearing` (degrees)
  - **Speed:** `position.speed` (**meters/second** — `15.555555 m/s * 3.6 = 56.0 km/h`)
  - **Route / Trip IDs:** `trip.routeId` (slug), `trip.tripId` (present only on matched trips; ~1,254 of 6,308 vehicles in the observed cycle were unmatched)
  - **Bus Category / Type:** **Absent** from `vehicle_positions.json`. Available separately in `https://maps.reclaim.city/apsrtc/rt/vehicles_info.json` (`200`, `access-control-allow-origin: *`, keyed by `vehicle.id`, providing categories like `"SUPER LUXURY"`, `"ULTRA DELUXE"`, `"PALLEVELUGU"`, `"EXPRESS"`, `"INDRA AC"`, `ac: true`, and `depot`).

---

### 2.4 `https://maps.reclaim.city/apsrtc/rt/trip_updates.json`
- **HTTP Status & Headers:** `200`, `content-type: application/json`, `access-control-allow-origin: *`, `cache-control: public, max-age=10`, `etag: "dnwai3rzbxtw3ffjx-gzip"`, `last-modified: Mon, 28 Dec 2026 10:22:22 GMT`.
- **Freshness:** `header.timestamp: "1798453340"` (`10:22:20 GMT`), **18s old** at `10:22:38 GMT`.
- **Representative Sample Items (verbatim):**
```json
{"id": "tu-28122026_ICP2_1_RAMACHANDRAPURAM", "tripUpdate": {"trip": {"tripId": "ICP2_1_RAMACHANDRAPURAM", "startDate": "20261228", "scheduleRelationship": "SCHEDULED", "routeId": "icp2-ichapuram-ramachandrapuram"}, "stopTimeUpdate": [{"stopSequence": 29, "arrival": {"delay": 0, "time": "1798454100"}, "stopId": "5331", "scheduleRelationship": "SCHEDULED"}], "vehicle": {"id": "28122026_ICP2_1_RAMACHANDRAPURAM", "label": "AP39Z0824"}, "timestamp": "1798453222"}}
```
```json
{"id": "tu-28122026_G050_1_VIJAYAWADA", "tripUpdate": {"trip": {"tripId": "G050_1_VIJAYAWADA", "startDate": "20261228", "scheduleRelationship": "SCHEDULED", "routeId": "9083-tirupathi-vijayawada"}, "stopTimeUpdate": [{"stopSequence": 17, "arrival": {"delay": 2840, "time": "1798453340"}, "stopId": "14911", "scheduleRelationship": "SCHEDULED"}], "vehicle": {"id": "28122026_G050_1_VIJAYAWADA", "label": "AP39Z0370"}, "timestamp": "1798452526"}}
```
- **Field Mapping Findings:** Provides `tripId`, `routeId`, `vehicle.id`/`label`, `timestamp`, and `stopTimeUpdate[]` with `stopSequence`, `stopId`, `arrival.delay` (integer seconds), and `arrival.time` (epoch seconds string).

---

### 2.5 `https://github.com/reclaimchennai/apsrtc`
- **HTTP Status:** `200` (`github.com`).
- **License:** **ODbL v1.0** (`https://opendatacommons.org/licenses/odbl/1-0/`) + **DbCL v1.0** (`https://opendatacommons.org/licenses/dbcl/1-0/`).
- **Required Attribution:** `"reclaim.city — github.com/reclaimchennai/apsrtc"` plus upstream sources (`APSRTC Live Track`, `OpenStreetMap via OSRM`, `Neo2308`).
- **Static GTFS Coverage (`data/apsrtc-gtfs.zip` & `data/gtfs/`):**
  - **5,095 routes · 54,812 trips · 11,156 stops · 615,001 stop times · 11,631 shapes** (`feed_info` version `202611111411`).
  - **Known Limitation:** Single `"daily"` calendar in static GTFS (day-of-week service exceptions are not yet distinguished in `calendar.txt`). Unofficial compilation (*"APSRTC publishes no GTFS of its own"*).
- **Validated Historical Datasets (for Stage 11 ML):**
  - `data/stop_delays.csv.gz` (469,848 rows)
  - `data/punctuality/YYYY-MM-DD.csv.gz` (4,202,776 rows across 8 days)
  - `data/service_days.csv.gz` (407,547 rows, `2026-11-03` to `2026-11-11`)

---

### 2.6 `https://api.reclaim.city/docs/`
- **HTTP Status:** `200` (`cloudflare`, `last-modified: Sun, 27 Dec 2026 13:20:58 GMT`).
- **Documented APSRTC Endpoints & Auth:**
  - **No API key or signup required** (read-only).
  - **GTFS-RT Static Files:** `vehicle_positions.pb/.json`, `trip_updates.pb/.json`, `status.json`, `vehicles_info.json` (`Access-Control-Allow-Origin: *`, `max-age=10`).
  - **Transit REST API (`system=apsrtc`):** `/transit/v1/{systems,stops,departures,plan,route,buses,alerts}` (`OpenAPI`: `https://api.reclaim.city/transit/v1/openapi.json`; `120 req/min/IP`; cached 15s; `Access-Control-Allow-Origin: *`).
  - **Traffic API (`city=andhra-pradesh`):** `/traffic/v1/*` observed APSRTC bus speeds (`CC BY 4.0`, `120 req/min/IP`, cached 30s).
- **Provider Terms & Usage Restrictions (`#live-terms`):**
  1. Free to use (including commercial apps) with attribution & link to operator and `reclaim.city`.
  2. **Polling rule:** *"Poll at most every 15–30 s from your server and cache for your users."*
  3. **Operator raw-data restriction:** *"Raw positions and police alerts belong to the operators and the police, and are not licensed here on their behalf. Ask them whether you need permission, above all before storing, republishing or selling the data."*
  4. **No SLA:** *"No guarantee: a feed can change or stop without notice."*

---

### 2.7 `https://www.apsrtc.ap.gov.in/`
- **HTTP Status:** **Failed to load** (`net::ERR_CERT_DATE_INVALID` over HTTPS on `2026-12-28`; `http://` returned `net::ERR_BLOCKED_BY_CLIENT`).
- **Impact:** Official APSRTC web portal could not be inspected without bypassing browser TLS errors. No official GTFS or public API endpoints are known or verified from this domain.

---

## 3. Architectural Decisions Derived from Stage 2

1. **Introduce FastAPI Caching Backend (Confirmed Necessary):**
   - `vehicle_positions.json` is ~2.84 MB per request, `vehicles_info.json` is a separate lookup, and `api.reclaim.city/docs/#live-terms` explicitly asks apps to **poll at most every 15–30s from a server and cache for users**.
   - Introducing the FastAPI backend in Stage 3+ lets BusVerse poll upstream once every `20–30s`, join `vehicle_positions.json` + `trip_updates.json` + `vehicles_info.json`, convert `speed` from m/s to km/h (`* 3.6`), serve lightweight normalized JSON to mobile clients (`360px`+ devices), and stay well inside rate limits (`120 req/min/IP`).
2. **Respect Raw-Position Storage Restriction:**
   - Because raw live GPS positions belong to the operator and are not licensed under ODbL for long-term redistribution/storage, BusVerse will cache live positions **ephemerally in memory** for real-time radar display and use the **ODbL-licensed historical CSV datasets** in `reclaimchennai/apsrtc` (`stop_delays.csv.gz`, `punctuality/*.csv.gz`) for Stage 11 ML evaluation unless explicit permission is obtained.
3. **Map Tile Selection Confirmed for Stage 5:**
   - **OpenFreeMap** (`https://tiles.openfreemap.org/styles/positron` / dark equivalent or OSM-derived vector style) is verified working with `Access-Control-Allow-Origin: *` and ₹0 cost alongside MapLibre GL JS.
4. **Bus Category Mapping Verified:**
   - Join `vehicle_positions.json` `vehicle.id` with `rt/vehicles_info.json` to obtain genuine APSRTC bus categories (`Pallevelugu`, `Express`, `Super Luxury`, `Ultra Deluxe`, `Indra AC`, etc.) without guessing. Any vehicle missing from `vehicles_info.json` remains `Unclassified` / `Unknown`.

---

## 4. Fault-Tolerant Feed Management & Failover Architecture

Root causes diagnosed in the initial Stage 6 implementation and permanently resolved:
1. **Single-shot HTTP fetch without retries/pooling:** Recreating `httpx.AsyncClient` without retries or backoff/jitter caused transient TLS/502/timeout hiccups to surface immediately as feed outages.
2. **Cache erasure on error:** Returning `vehicles: []` during transient exceptions cleared valid positions from both backend cache and frontend state, accompanied by an intrusive map overlay banner.
3. **Lack of schema/sanity gates & failover:** Transient empty/error JSON payloads were not validated before replacing cached state, and the authorized Reclaim REST fallback (`https://api.reclaim.city/transit/v1/buses?system=apsrtc`) was unused.

**Permanent Production Architecture:**
- **Single-Flight Shared Cache (`backend/app/services/feed_poller.py`):** Persistent pooled `httpx.AsyncClient` with `asyncio.Task` coalescing (`1` upstream poll per TTL regardless of concurrent users), granular timeouts, exponential backoff + jitter retries, automatic client recovery on `TransportError`, and structured JSON health logs (`busverse.feed`).
- **Strict Payload Validation & Authorized Failover:** Rejects malformed/corrupt payloads (`validationRejections`) before touching `_last_valid_snapshot`; activates `https://api.reclaim.city/transit/v1/buses?system=apsrtc` (`activeSource: "failover"`) only after primary fails retries and validates coordinates/timestamps strictly.
- **Last-Known Preservation & Independent Frontend Recovery (`useLiveVehicles.ts`):** Backend and frontend preserve the last successful GPS snapshot and original `observedAt` timestamps, re-evaluate freshness (`fresh` -> `stale` -> `Last known location`), use independent exponential backoff + jitter + `online`/`visibilitychange` auto-reconnect, display compact status inside `FeedStatusBadge`, and automatically resume road-aligned `VehicleMotionEngine` animation once fresh GPS returns.
