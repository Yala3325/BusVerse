# Sanchari Yatra (`సంచారి యాత్ర`) — Complete Redesign & Live Tracking Report

**Tagline:** `మీ ప్రయాణానికి మా తోడు` (*Your Travel Companion*)  
**Platform Type:** Independent APSRTC live bus searching, journey planning & real-time GPS tracking website for Andhra Pradesh  
**Additional Cost:** ₹0 (Vercel frontend + Serverless Functions, Render FastAPI backend, OpenFreeMap/OSM, Reclaim.city GTFS/GTFS-RT, Wikimedia Commons CC-licensed coach photos)

> **Independence Disclosure:** Sanchari Yatra is an independent passenger platform and is **not** an official APSRTC or government application. No vehicles, registration plates, route schedules, ETAs, or GPS coordinates are ever fabricated.

---

## 1. Updated Project Structure & Modified Files

- **Branding & Vector Logos:**
  - `frontend/public/branding/sanchari-yatra-logo.svg` (Royal Blue `#0045EE` pin, white front-facing bus, clear blue windshield `#7CC4FF`, twin headlights, side mirrors, wheels, `#00D6B2` turquoise curved route & destination point, `Sanchari Yatra` spaced `#081733`/`#0045EE` wordmark)
  - `frontend/public/branding/sanchari-yatra-icon.svg` (Standalone transparent vector icon)
  - `frontend/public/branding/sanchari-yatra-dark.svg` (White & light-blue wordmark variant)
  - `frontend/public/branding/sanchari-yatra-telugu.svg` (`సంచారి యాత్ర` + `మీ ప్రయాణానికి మా తోడు` Telugu wordmark)
  - `frontend/public/favicon.svg`
  - `scripts/generate_sanchari_yatra_branding.py` (Generates `favicon.ico`, `apple-touch-icon.png`, `icon-192x192.png`, `icon-512x512.png`, `og-image.png`, and `public/images/hero/andhra-landscape.webp`)
- **Metadata & Design System:**
  - `frontend/index.html`, `frontend/public/manifest.webmanifest` (`Sanchari Yatra | APSRTC Live Bus Tracking`)
  - `frontend/tailwind.config.ts`, `frontend/src/styles/index.css` (`#0045EE`, `#0039CC`, `#081733`, `#F8FAFC`, `#DCE3ED`, `#EAF3FF`, `#16A34A`, `#DCFCE7`, `#00DCC8`, `#00D6B2`)
- **Reusable Core UI & Motion Components:**
  - `frontend/src/components/BrandLogo.tsx` (`SanchariPinIcon` + `BrandLogo`)
  - `frontend/src/components/CountrysideHero.tsx` (`/images/hero/andhra-landscape.webp` + fallback SVG + upper-left heading & Telugu tagline)
  - `frontend/src/components/BusPhoto.tsx` (`object-contain` APSRTC `.webp` vehicle preview)
  - `frontend/src/components/mobile/MobileHeader.tsx`, `TopNavbar.tsx`, `StateViews.tsx`
  - `frontend/src/components/mobile/MobileJourneySearchPage.tsx` (Screen 1 `/`)
  - `frontend/src/components/mobile/MobileSearchResultsPage.tsx` (Screen 2 `/results`)
  - `frontend/src/components/mobile/MobileLiveMapPage.tsx`, `RadarViewport.tsx` (Screen 3 `/live`)
  - `frontend/src/components/mobile/MobileBusDetailsPage.tsx` (Screen 4 `/bus/:id`)
  - `frontend/src/components/mobile/MobileSecondaryPages.tsx` (Recent Searches, Settings with location check & local storage clear, About Sanchari Yatra)

---

## 2. Genuine APSRTC Photographs & Miniature Vehicle SVGs

- **Actual Service-Category Photos (`frontend/public/images/buses/*.webp`):**
  - 15 CC-licensed Wikimedia Commons APSRTC photographs (`palle-velugu`, `express`, `ultra-deluxe`, `super-luxury`, `indra`, `garuda`, `garuda-plus`, `amaravathi`, `metro-express`, `city-ordinary`, `sapthagiri-express`, `vennela`, `dolphin-cruise`, `green-metro`, `default`), documented in `docs/BUS_IMAGE_SOURCES.md`. `Night Rider` lacks a verified Commons photograph and renders `default.webp`.
- **Automatic Bus Type Identification (`frontend/src/utils/busCategories.ts`):**
  - Centralized helpers (`normalizeBusCategory`, `getBusCategory`, `getBusPhoto`, `getBusMarker`, `getBusBadgeColor`, `getBusLiveStatus`, `getBusDetails`, `getGPSStatus`) normalize provider spelling variants (e.g. `PALLEVELUGU`/`PALLE VELUGU`, `SUPERLUXURY`/`SUPER LUXURY`) from joined `vehicles_info.json` and GTFS records without guessing unknown codes (`"Y"` -> `Service type unavailable`).
- **2.5D Top-View Miniature Vehicle SVGs (`frontend/public/vehicles/*.svg`):**
  - 10 North-facing (`0°`) transparent coaches (`palle-velugu`, `express`, `super-luxury`, `ultra-deluxe`, `indra`, `garuda`, `garuda-plus`, `amaravathi`, `city-ordinary`, `default`) scaled dynamically by zoom, rotated via shortest-angle interpolation (`lerpAngleDeg`), and paired with a pulsing `#00DCC8` cyan halo when selected.

---

## 3. Live Feed Reliability, Road Motion & Localization

- **Live Feed Root Cause & Safeguards (`frontend/api/live/*`, `useLiveVehicles.ts`):**
  - Same-origin Vercel Serverless Functions avoid browser CORS blocks and Render free-tier cold starts for live telemetry (`>= 25s` cache TTL, automatic retry + exponential backoff with jitter, abortable requests, preserved last-successful snapshots, honest `"Last known location"` / `"Tracking unavailable"` pills).
- **Bilingual Support (`frontend/src/locales/en.json`, `te.json`):**
  - Complete English and `Noto Sans Telugu` translations for all four primary pages, filters, status pills, timeline, Settings, and About disclosures without altering registration plates or internal service IDs.

---

## 4. Verification Status & Free-Tier Considerations

- **Verification Status:** Pending post-edit build (`generate_sanchari_yatra_branding.py`, `npm test`, `npm run build`) and live deployment verification across `320px–1440px` viewports and multi-poll GPS updates on Vercel (`https://bus-verse.vercel.app/`). Observed test counts, screenshot inspections, and multi-poll GPS results will be appended directly here after running.
- **Free-Tier Considerations:** Polling interval stays conservative (`>= 25–30s` edge caching) to respect Reclaim.city bandwidth and stay within Vercel Hobby function invocation limits; timetable search falls back gracefully when backend cold starts occur.
