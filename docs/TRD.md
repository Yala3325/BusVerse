# BusVerse — Technical Requirements Document (TRD)

**Version:** 1.0 (Stage 1 — Planning & Architecture)  
**Target Stack Cost:** ₹0 (OSS & Free Tiers)

---

## 1. Technology Stack Specification

### 1.1 Frontend
- **Framework:** React 18+ with TypeScript (strict mode enabled)
- **Build Tool:** Vite (fast HMR, tree-shaking, `vite-plugin-pwa` for service worker & manifest)
- **Styling:** Tailwind CSS with CSS custom properties for Dark (`#08131E` / `#101D2B`) and Light themes
- **Icons & Motion:** `lucide-react` for crisp UI icons; `framer-motion` for purposeful sheet/drawer transitions (respecting `prefers-reduced-motion`)
- **Internationalization:** Lightweight typed translation dictionary (`en` / `te`) covering UI chrome, status badges, error messages, and bus category labels

### 1.2 Mapping & 3D Visualization
- **2D Map Engine:** `maplibre-gl` (open-source, WebGL-accelerated, no proprietary billing key required for MapLibre itself)
- **Tile Sources:** Permitted OpenStreetMap-based raster/vector tiles (e.g., OSM standard/Carto/OpenFreeMap — exact tile endpoint, rate-limit policy, and attribution string to be verified before Stage 5 integration)
- **Spatial Format:** GeoJSON `FeatureCollection` for live buses, route geometries, and bus stops
- **3D Engine:** `three`, `@react-three/fiber`, `@react-three/drei` (loaded via dynamic `React.lazy` code-splitting so 2D-only sessions do not pay the 3D bundle cost)

### 1.3 Backend (Conditional Introduction)
- **Runtime & Framework:** Python 3.11+, FastAPI, Uvicorn, Pydantic v2
- **ORM & Storage:** SQLAlchemy 2.x + SQLite for local development (and persisted/cached artifacts)
- **Activation Rule:** Backend components are introduced **only when necessary** for:
  1. Solving browser CORS restrictions on verified APSRTC endpoints.
  2. Shared server-side caching to protect upstream free community feeds from redundant client polling.
  3. Indexing large GTFS static datasets (`stop_times.txt`, `trips.txt`, `shapes.txt`) that exceed comfortable browser memory/bundle limits.
  4. Collecting genuine historical telemetry snapshots and serving AI/ML delay predictions + SHAP explanations.

### 1.4 Artificial Intelligence & ML
- **Libraries:** `pandas`, `numpy`, `scikit-learn`, `xgboost`, `shap`
- **Training Rule:** No synthetic training data to simulate real APSRTC delays. Models will only be trained if Stage 2/6/8 confirm real timestamped telemetry + schedule ground truth can be collected cleanly.

---

## 2. Preliminary Data Contracts (Pending Stage 2 API Verification)

All internal models use strict nullable typing so missing upstream fields map explicitly to `null` (rendered as `Unknown` / `Unavailable` in the UI).

### 2.1 Normalized Vehicle Position (`VehicleObservation`)
```ts
export type GpsFreshness = 'fresh' | 'stale' | 'unavailable';

export interface VehicleObservation {
  vehicleId: string;                 // Raw provider vehicle/entity ID
  registrationNumber: string | null; // Null unless explicitly present in feed
  tripId: string | null;
  routeId: string | null;
  serviceNumber: string | null;
  busCategory: BusCategory | null;   // Mapped only from verified metadata
  latitude: number | null;
  longitude: number | null;
  bearing: number | null;            // Degrees 0-360, null if omitted
  speedKmh: number | null;           // Converted only if unit verified
  observedAt: string | null;         // ISO-8601 UTC from genuine GPS timestamp
  receivedAt: string;                // ISO-8601 UTC when BusVerse fetched feed
  freshness: GpsFreshness;
}
```

### 2.2 Feed Health (`FeedStatus`)
```ts
export interface FeedStatus {
  state: 'online' | 'degraded' | 'unavailable';
  sourceUrl: string;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  reportedVehicleCount: number | null;
  freshVehicleCount: number;
  staleVehicleCount: number;
  message: string | null;
}
```

### 2.3 Prediction & ETA Provenance (`EtaEstimate`)
```ts
export type EstimateSource = 'official_schedule' | 'provider_estimate' | 'ml_prediction';

export interface EtaEstimate {
  stopId: string;
  stopName: string;
  expectedArrivalAt: string | null;
  delaySeconds: number | null;
  source: EstimateSource;
  explanation?: Array<{ feature: string; impactMinutes: number }>; // SHAP factors for ml_prediction
}
```

---

## 3. GPS Freshness & Motion Interpolation Policy

1. **Freshness Classification (Configurable per verified Stage 2 cadence):**
   - `fresh`: `now - observedAt <= FRESH_THRESHOLD_SEC` (default target `120s`, adjusted to provider cadence).
   - `stale`: `FRESH_THRESHOLD_SEC < now - observedAt <= STALE_THRESHOLD_SEC` (default target `600s`).
   - `unavailable`: missing `observedAt`, invalid coordinates (`(0,0)` or outside Andhra Pradesh / reasonable India bounds), or `now - observedAt > STALE_THRESHOLD_SEC`.
2. **Visual Interpolation Guardrail:**
   - Between two verified observations `(P1, t1)` and `(P2, t2)`, MapLibre marker coordinates may animate smoothly over `~800ms` to prevent jarring teleports.
   - The Bus Details panel MUST always display `observedAt` (actual GPS time) and raw coordinates `(P2)` rather than intermediate animation frames.
   - Forward dead-reckoning beyond the last known `observedAt` is **prohibited**.

---

## 4. Mapping, Clustering & 3D Technical Design

### 4.1 MapLibre Configuration
- **Default Viewport:** Center `[80.6480, 16.5062]` (Vijayawada/Amaravati central AP), Zoom `7.2` covering Andhra Pradesh (`lat 12.6–19.2`, `lon 76.7–84.8`).
- **Clustering:** MapLibre GeoJSON source with `cluster: true`, `clusterMaxZoom: 12`, `clusterRadius: 48`. Cluster colors adapt to dark/light theme.
- **Bearing Rotation:** Icon layer sets `icon-rotate: ['get', 'bearing']` when `hasBearing == true`; falls back to a symmetric circular pin when `bearing == null`.

### 4.2 3D Bus Explorer Constraints
- **Asset Budget:** Procedural/modular Three.js geometry (`< 5,000` triangles per bus, zero heavy external textures) to ensure fast load on mobile 4G.
- **Context Labeling:** 3D scene displays a prominent `"Illustrative 3D View — Synced to Real GPS"` badge so stylized road/terrain meshes are never mistaken for live street-level satellite/LiDAR scans.
- **Low-Performance Fallback:**
  - Check WebGL2/WebGL availability before mounting `<Canvas>`.
  - Monitor frame timing; if sustained FPS drops below `20 fps` or `webglcontextlost` fires, automatically offer/revert to 2D MapLibre radar.

---

## 5. AI/ML Delay Prediction Architecture (Stage 11)

- **Minimum Data Gate:** Model training requires validated historical records spanning multiple days/routes with matched actual stop arrival times and scheduled GTFS times.
- **Leakage Prevention:** Strict **chronological split** (e.g., first 70% days train, next 15% validation, final 15% test). No random k-fold across overlapping trips.
- **Feature Engineering:**
  - `route_distance_km`, `segment_index`, `scheduled_duration_min`
  - Cyclical time encoding (`hour_sin`, `hour_cos`), `day_of_week`, `is_weekend`
  - Lagged upstream delay (`prev_stop_delay_sec`), rolling route delay, `current_speed_kmh`
- **Model Benchmarking:** Compare Naive Baseline (zero delay / route historical median) vs. Ridge/RandomForest (`scikit-learn`) vs. `XGBRegressor` (`xgboost`) on **MAE** and **RMSE**.
- **Explainability:** Compute `shap.TreeExplainer` values for top 3 positive/negative delay drivers per prediction and translate them into human-readable English & Telugu labels.

---

## 6. Security, Attribution, & Quality Assurance

- **Credential Hygiene:** `.env` excluded via `.gitignore`; `.env.example` documents non-secret configuration only (`VITE_API_BASE_URL`, polling intervals).
- **CORS & Input Validation:** FastAPI validates all query parameters via Pydantic, enforces strict allowed origins, and strips unexpected upstream HTML/scripts.
- **Mobile & Accessibility QA:** Automated Playwright/viewport tests at `360x800` and `1440x900`, Lighthouse accessibility (`>= 90`), keyboard focus traversal, and zero unhandled console errors.
