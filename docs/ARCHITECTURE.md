# BusVerse — System Architecture, Feasibility, Data Strategy, Cost & 12-Stage Plan

**Version:** 1.0 (Stage 1 — Planning & Architecture)

---

## 1. System Architecture

BusVerse uses a **progressive, low-complexity architecture** designed for ₹0 hosting and resilience when external community feeds fluctuate.

```mermaid
flowchart TD
    User["User Browser (Desktop & 360px+ Mobile PWA)"]
    subgraph Frontend["Frontend SPA (Vercel Free Tier)"]
        UI["React + TypeScript + Tailwind + Framer Motion"]
        Map2D["MapLibre GL JS (2D Radar + GeoJSON Clustering)"]
        View3D["Three.js / R3F (Illustrative 3D Explorer)"]
        LocalStore["localStorage (Saved Routes, Theme, EN/TE)"]
    end

    subgraph Backend["FastAPI Backend (Render Free Tier - Introduced When Needed)"]
        API["FastAPI REST Endpoints + Pydantic Validation"]
        Cache["In-Memory / SQLite TTL Cache"]
        GTFS["GTFS Static Indexer & Journey Engine"]
        ML["XGBoost + SHAP Delay Predictor"]
        DB["SQLite (GTFS Tables & Validated Telemetry Logs)"]
    end

    subgraph External["Verified External Sources (Stage 2 Validated)"]
        RT["APSRTC Live Candidate Feeds (vehicle_positions, trip_updates, status)"]
        Static["Permitted GTFS Static Data (reclaimchennai/apsrtc)"]
        Tiles["Permitted OSM-Based Map Tiles"]
    end

    User --> UI
    UI --> Map2D
    UI --> View3D
    UI --> LocalStore
    Map2D -->|"Tile Requests + Attribution"| Tiles
    UI -->|"HTTPS JSON (Cached & Normalized)"| API
    API --> Cache
    API --> GTFS
    API --> ML
    GTFS --> DB
    ML --> DB
    Cache -->|"Polled at Provider-Safe Cadence"| RT
    GTFS -->|"Periodic Verified Import"| Static
```

### Live GPS Polling & Honest Fallback Flow

```mermaid
sequenceDiagram
    participant Client as BusVerse SPA
    participant BFF as FastAPI Cache / Direct Fetch
    participant Feed as APSRTC Candidate Feed

    Client->>BFF: Request live vehicle positions
    alt Cache fresh (within TTL)
        BFF-->>Client: Return cached normalized vehicles + actual observedAt
    else Cache expired
        BFF->>Feed: GET vehicle_positions.json (with timeout)
        alt HTTP 200 & valid schema
            Feed-->>BFF: Raw JSON payload
            BFF->>BFF: Validate coords, classify Fresh/Stale/Unavailable
            BFF-->>Client: Return normalized vehicles + FeedStatus(online)
        else Network error / 4xx / 5xx / invalid JSON
            Feed-->>BFF: Error or timeout
            BFF-->>Client: Return empty live array + FeedStatus(unavailable)
            Note over Client: UI displays honest Unavailable banner;<br/>static Route Explorer remains usable
        end
    end
```

---

## 2. Feasibility Assessment

| Risk Area | Likelihood | Impact | Assessment & Concrete Mitigation |
| --- | --- | --- | --- |
| **Candidate API Downtime / Schema Drift** | High | High | Community transit feeds (`maps.reclaim.city/apsrtc`) can pause or change fields. **Mitigation:** Stage 2 audits live payloads first; backend/frontend normalizers isolate schema changes and show an honest `Feed Unavailable` state without faking buses. |
| **CORS & Rate-Limiting on Public Endpoints** | Medium–High | Medium | Browser requests directly to third-party JSON URLs may fail CORS or hammer upstream servers. **Mitigation:** FastAPI proxy with shared TTL caching (`>= 15–30s` or per provider headers) keeps upstream requests minimal. |
| **Sparse Bus Category / Registration Metadata** | High | Medium | GTFS-RT feeds often omit bus category (`Pallevelugu`, `Garuda`, etc.) or plate numbers. **Mitigation:** Only display categories proven in static GTFS route/trip descriptions or RT fields; otherwise label `Unclassified` / `Unknown`. |
| **Free-Tier Backend Cold Starts** | High | Low–Medium | Render Free Tier sleeps after 15 min inactivity (`~30–50s` cold start). **Mitigation:** Show non-blocking loading skeletons during backend wake-up; keep core 2D map, saved routes, and static UI immediately responsive. |
| **Mobile WebGL / 3D Performance (`360px` Devices)** | Medium | Medium | Budget Android phones can lag on complex Three.js scenes. **Mitigation:** Lazy-load R3F, keep procedural bus meshes under `5k` triangles, cap pixel ratio (`dpr={[1, 1.5]}`), and auto-fallback to 2D. |
| **Insufficient Historical Data for ML (Stage 11)** | Medium | Medium | ML delay prediction cannot be trained credibly without real logged trips + scheduled ground truth. **Mitigation:** Gate Stage 11 on validated historical collection; if insufficient, document the gap honestly and ship schedule + provider ETA only. |

---

## 3. Data Strategy

1. **Stage 2 Discovery Before Code:** Inspect all 7 candidate URLs for HTTP status, CORS headers, JSON/GTFS-RT format, coordinate precision, timestamp freshness, update cadence, and license/terms. Document findings in `docs/API_VALIDATION.md`.
2. **Respectful Polling & Shared Caching:** Never poll faster than the upstream update frequency. Cache normalized responses on the backend so 100 concurrent users generate only 1 upstream fetch per TTL window.
3. **Static GTFS Alignment:** Match live `trip_id` / `route_id` values against permitted GTFS static files (`routes`, `trips`, `stops`, `stop_times`, `shapes`) stored in indexed SQLite tables (or pre-chunked static JSON if lightweight enough).
4. **Genuine Telemetry Archiving (for AI):** When the feed is live, optionally archive deduplicated `(vehicle_id, trip_id, observed_at, lat, lon, speed)` rows locally/in SQLite to build a clean chronological dataset for Stage 11 evaluation—never mixing interpolated points into training logs.
5. **Attribution:** Prominently credit APSRTC, Reclaim City / `reclaimchennai/apsrtc` contributors (subject to Stage 2 license verification), OpenStreetMap contributors, and MapLibre.

---

## 4. Cost Breakdown (₹0 Target)

| Component | Selected Service / Tool | Free-Tier Limits & Notes | Monthly Cost |
| --- | --- | --- | --- |
| Source Control & CI | GitHub Free | Public/private repos, 2,000 Actions min/month | ₹0 |
| Frontend Hosting | Vercel Hobby (Free) | Global CDN, automatic Git deploys, HTTPS, preview URLs (non-commercial) | ₹0 |
| Backend Hosting | Render Free Web Service (or Hugging Face Spaces / Railway alternative) | 512 MB RAM, sleeps on idle; zero cost for MVP | ₹0 |
| Database | SQLite (file-backed local & bundled read-only GTFS) | Zero external DB subscription required | ₹0 |
| Mapping & Tiles | MapLibre GL JS + Permitted OSM-based public tiles | Subject to tile provider usage & attribution rules | ₹0 |
| Fonts & Icons | Google Fonts (`Inter`, `Manrope`, `Noto Sans Telugu`) + `lucide-react` | Open-source SIL OFL / ISC licenses | ₹0 |
| AI/ML Stack | Python OSS (`pandas`, `scikit-learn`, `xgboost`, `shap`) | Local training & lightweight CPU inference | ₹0 |
| **Total Estimated Cost** | | **Development + Initial Deployment** | **₹0 / month** |

---

## 5. 12-Stage Implementation Plan

Each stage requires testing, a structured Stage Report (Section 13), and **explicit user approval** before advancing.

1. **Stage 1 — Planning & Architecture (Current):** Produce `PRD.md`, `TRD.md`, and `ARCHITECTURE.md` covering feasibility, data strategy, ₹0 cost breakdown, and implementation plan.
2. **Stage 2 — API Verification:** Probe all 7 candidate APSRTC sources, capture real payload structures, verify CORS, freshness, update rate, licensing, and document results in `docs/API_VALIDATION.md`.
3. **Stage 3 — Project Initialization:** Initialize `frontend/` (Vite + React + TS + Tailwind + Lucide + Framer Motion), `backend/` (if Stage 2 confirms need for proxy/GTFS/caching), `.gitignore`, `.env.example`, and `README.md`.
4. **Stage 4 — UI/UX Development:** Build BusVerse branding, dark/light themes, EN/TE language toggle, desktop radar shell, `360px`+ mobile navigation, bottom sheet, and skeleton/empty/error states.
5. **Stage 5 — Interactive Map:** Integrate MapLibre GL JS centered on Andhra Pradesh with verified OSM-based tiles, attribution, zoom/geolocation controls, and responsive resize handling.
6. **Stage 6 — Live GPS Tracking:** Connect verified live vehicle feed, render GeoJSON markers, zoom clustering, bearing rotation, Fresh/Stale/Unavailable validation, and auto-refresh without fabricated fallbacks.
7. **Stage 7 — Search & Filters:** Implement global bus/route/stop search, bus details panel/bottom sheet, Follow Bus camera lock, and evidence-based bus category filters.
8. **Stage 8 — Routes & Stops:** Ingest permitted static GTFS dataset, render route geometries and ordered stop timelines, match live trips, and enable route/stop browsing.
9. **Stage 9 — Journey Planning:** Build Nearby Stops (with geolocation + manual fallback), stop arrival boards, origin-destination journey search, and supported transfer options.
10. **Stage 10 — 3D Visualization:** Implement lazy-loaded Three.js / React Three Fiber illustrative 3D Bus Explorer synchronized with real GPS positions, orbit/follow controls, and automatic 2D fallback.
11. **Stage 11 — AI/ML Integration:** Validate collected historical data; train and evaluate delay models (MAE/RMSE with chronological splits), integrate SHAP explanations, and label predictions distinctly from official schedules.
12. **Stage 12 — Testing & Deployment:** Execute end-to-end, `360px` mobile browser, WCAG accessibility, security, and performance audits; deploy frontend to Vercel Free and backend (if active) to Render Free; finalize documentation.
