# Sanchari Yatra (సంచారి యాత్ర)

**మీ ప్రయాణానికి మా తోడు · Your Travel Companion**  
An independent, mobile-first APSRTC live bus tracking and journey planning platform for Andhra Pradesh — engineered at ₹0 development & initial deployment cost.

> **Disclaimer:** Sanchari Yatra is an independent passenger platform and is not an official government or APSRTC application. Live GPS telemetry is sourced via open Reclaim.city APSRTC feeds (ODbL v1.0).

---

## Development Status (All 12 Stages Implemented)

- **Sanchari Yatra Complete Redesign Report:** [Sanchari Yatra Redesign Report](SANCHARI_YATRA_REDESIGN_REPORT.md)
- **Planning & Architecture:** [PRD](docs/PRD.md), [TRD](docs/TRD.md), [Architecture](docs/ARCHITECTURE.md)
- **API Verification:** [API Validation](docs/API_VALIDATION.md)
- **Full Stack & QA:** [Implementation Plan](docs/IMPLEMENTATION_PLAN.md), [QA & Deployment Guide](docs/QA_DEPLOYMENT.md)

---

## Key Capabilities

- **Live Bus Radar (2D MapLibre + OpenFreeMap):** Polls verified APSRTC GTFS-RT feeds via a `>= 25s` server cache, clusters markers at low zoom, rotates markers using real GPS bearing, and clearly distinguishes **Fresh**, **Stale**, and **Unavailable** GPS states.
- **Zero-Fabrication Data Honesty:** Missing plates/categories/speeds render as `Unknown` or `Unclassified`; upstream outages show an honest unavailable banner without simulated buses.
- **Route Explorer & Trip Matching:** Imports ODbL-licensed `reclaimchennai/apsrtc` static GTFS (`routes`, `trips`, `stops`, `stop_times`, `shapes`) into indexed SQLite, overlays route geometry, and matches live `tripId` values.
- **Nearby Stops & Journey Planner:** Haversine distance ranking with browser Geolocation + manual stop search fallback, scheduled arrivals, and direct + 1-transfer journey options.
- **Illustrative 3D Bus Explorer:** Lazy-loaded Three.js / React Three Fiber 3D coaches synchronized to real GPS observations, with WebGL & low-FPS automatic fallback to 2D.
- **Gated AI Delay Prediction:** Chronological train/val/test evaluation (`Ridge` & `XGBRegressor`) with `SHAP` factor explanations — strictly disabled (`available: false`) unless trained on validated historical transit records.
- **Bilingual & Mobile-First PWA:** English (`Inter` / `Manrope`) & Telugu (`Noto Sans Telugu`), Dark & Light themes, `360px`+ responsive layouts, and `localStorage` saved routes/buses.

---

## Local Setup & Verification

### 1. Environment Variables
Copy values from [.env.example](.env.example) into `frontend/.env` and `backend/.env` as needed.

### 2. Backend (`backend/`)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Optional Stage 11 ML training stack (requires prebuilt wheels or Python 3.11-3.13):
# pip install -r requirements-ml.txt
# python -m app.ml.train_delay_model --from-github

# Run unit & security tests
pytest

# Optional: Import static APSRTC GTFS dataset (ODbL v1.0)
python -m app.services.gtfs_importer

# Start FastAPI server
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend (`frontend/`)
```powershell
cd frontend
npm install
npm run test
npm run build
npm run dev
```
Open `http://localhost:5173`.

### 4. Deployment (₹0 Free Tier)
See [QA & Deployment Guide](docs/QA_DEPLOYMENT.md) for Vercel Hobby (`frontend/vercel.json`) and Render Free (`render.yaml`) instructions.

---

## Data Attribution & Licensing

- Live APSRTC GTFS-Realtime & static GTFS datasets: **APSRTC Live Track (`apsrtclivetrack.com`)** collected and compiled by **reclaim.city** ([github.com/reclaimchennai/apsrtc](https://github.com/reclaimchennai/apsrtc)) under **ODbL v1.0** / **DbCL v1.0** (subject to `#live-terms` polling & raw operator-position rules).
- Visakhapatnam city cleanup: `@VizagBlogger` (`findmybus.live`).
- Basemap, road routing & rendering: **OpenStreetMap contributors** (ODbL), **OSRM**, **OpenFreeMap**, and **MapLibre GL JS**.
