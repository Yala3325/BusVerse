# BusVerse — Stage 12 QA, Accessibility, Security & ₹0 Deployment Guide

**Tagline:** Every Bus. One Universe.  
**Stages Completed:** 1 through 12  
**Target Budget:** ₹0

---

## 1. Acceptance Criteria Audit (Section 12)

| Acceptance Criterion | Implementation Verification |
| --- | --- |
| **Display genuine APSRTC GPS data when live** | `feed_poller.py` polls Stage 2-verified `rt/*` feeds (`>= 15s` TTL), preserves genuine `observedAt` timestamps, and projects exact `(latitude, longitude, bearing, speedKmh)` onto MapLibre & R3F. |
| **Remain usable when GPS data is unavailable** | Upstream failures return `state: "unavailable"` and `vehicles: []` with an honest retryable `ErrorBanner`; static Route Explorer, Nearby/Planner (once GTFS is imported), Saved Routes, Theme, and EN/TE stay usable. |
| **Support desktop & mobile browsers (`360px`+)** | Desktop `>=1024px` full-screen radar + collapsible sidebar + details drawer; Mobile `360px`+ compact header, search bar, filter strip, floating `44x44px` controls, Framer Motion bottom sheet, and 4-tab bottom bar. |
| **Working search, filters & route exploration** | `vehicleFilters.ts` + `SearchBarWithResults.tsx` + `DesktopSidebar.tsx` + `MobileFilterStrip.tsx` + `RouteExplorer.tsx` + `NearbyAndPlannerPanel.tsx`. |
| **Correctly identify outdated vehicle positions** | `classify_freshness()` labels `<=120s` as `fresh` (`#14B8A6`), `121–600s` as `stale` (`#F59E0B`), and `>600s` or invalid coords as `unavailable` (`#EF4444`), always displaying the real GPS timestamp. |
| **Avoid fabricated tracking information** | Zero synthetic GPS generation, zero invented registration plates/categories (`unclassified` / `Unknown` fallback), and gated ML inference (`available: false` until trained on validated historical CSVs). |
| **Maintain appropriate data attribution** | `AttributionModal.tsx` and `README.md` credit APSRTC Live Track, `reclaim.city` (`ODbL v1.0 / DbCL v1.0`), `@VizagBlogger`, OpenStreetMap, OSRM, OpenFreeMap, and MapLibre GL JS. |
| **No critical console errors / graceful fallbacks** | Error boundaries around 3D R3F (`Scene3DErrorBoundary`), WebGL & `<16 fps` fallback to 2D MapLibre, dark map style fallback to `positron`, and AbortController cleanup on polling hooks. |
| **Clear setup instructions & documentation** | Complete `docs/` suite (`PRD.md`, `TRD.md`, `ARCHITECTURE.md`, `API_VALIDATION.md`, `IMPLEMENTATION_PLAN.md`, `QA_DEPLOYMENT.md`) and `README.md`. |
| **Within ₹0 development & deployment budget** | Open-source libraries + Vercel Hobby Free + Render Free + OpenFreeMap + GitHub Free = ₹0. |

---

## 2. Accessibility & Mobile Checklist

- **Typography:** `Inter` / `Manrope` (with `font-variant-numeric: tabular-nums`) + `Noto Sans Telugu`.
- **Touch Targets:** Map controls, header toggles, bookmark buttons, and mobile nav tabs use `>= 40–44px` hit areas (`h-10` / `h-11` / `h-16`).
- **Reduced Motion:** `App.tsx` wraps the tree in `<MotionConfig reducedMotion="user">`.
- **ARIA & Semantics:** Dialog roles (`AttributionModal`), `aria-live="polite"` (`FeedStatusBadge`), `aria-pressed` on filter/follow/save toggles, `aria-expanded` on collapsible sidebar & mobile bottom sheet.

---

## 3. Security & Performance Checks

- **No Secrets Committed:** `.gitignore` excludes `.env*`, `*.db`, `*.sqlite*`, and large `data/` downloads.
- **Security Headers:** `frontend/vercel.json` and `backend/app/main.py` enforce `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`.
- **Input Validation:** FastAPI + Pydantic enforce coordinate ranges (`lat in [-90, 90]`, `lon in [-180, 180]`), query bounds, and non-negative speed parameters.
- **Bundle Splitting & PWA:** `vite.config.ts` splits `maplibre-gl`, `three` + R3F, and `framer-motion` into separate chunks, plus `vite-plugin-pwa` caches the static app shell.

---

## 4. Free-Tier Deployment Guide (₹0)

### Step A — Deploy AI / ML & Static GTFS Backend (`render.yaml` on Render Free Tier)
1. Push the repository to **GitHub Free**.
2. In Render, create a new **Blueprint** or **Web Service** pointing to `render.yaml` (`rootDir: backend`, `plan: free`).
3. Set `CORS_ORIGINS` in Render Environment Variables to your Vercel frontend URL (e.g. `https://bus-verse.vercel.app`).
4. Verify `/health` returns `{"status": "ok"}`. *(Note: Render Free sleeps after 15 min idle; Core Live Radar runs independently via Vercel Serverless Functions `/api/live/*` without blocking on Render!)*

### Step B — Deploy Frontend & Serverless Live API (`frontend/vercel.json` + `frontend/api/` on Vercel Hobby Free)
1. Import the GitHub repository into **Vercel** with Root Directory set to `frontend`.
2. Verify [frontend/vercel.json](file:///d:/BusVerse/frontend/vercel.json) rewrites ONLY `/api/v1/:path*`, `/health`, and `/ready` to Render so `/api/live/*` and `/api/health` execute directly on Vercel Functions with CDN caching (`s-maxage=30, stale-while-revalidate=60`).
3. Deploy — Vercel builds `tsc --noEmit && vite build` and deploys both the React PWA and the serverless live APSRTC GPS APIs over HTTPS at ₹0.

---

## 5. Local Verification Commands

```powershell
# 1. Backend tests (live feed, GTFS, journey planner, ML pipeline, security headers)
cd d:\BusVerse\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
pytest

# 2. Optional: Import permitted static GTFS dataset (ODbL v1.0)
python -m app.services.gtfs_importer

# 3. Frontend typecheck, unit tests & production bundle
cd d:\BusVerse\frontend
npm install
npm run test
npm run build
```

> **Environment Note:** During development in this agent session, `run_command` returned `Access is denied..` on the host machine, so live execution of `npm install`, `vitest`, `vite build`, `pip install`, and `pytest` must be run in your local terminal before pushing to Vercel/Render.
