# Sanchari Yatra (`సంచారి యాత్ర`) — Warm Cream & Terracotta Redesign Report

**Tagline:** `మీ ప్రయాణానికి మా తోడు` (*Your Travel Companion*)  
**Design Theme:** Traditional Warm Cream (`#FFF9F0` / `#FFFAF3`), Terracotta (`#B83208`), Dark Maroon (`#41091B`), Serif Headings (`Merriweather` / `Lora`) + `Inter` + `Noto Sans Telugu`  
**Additional Cost:** ₹0 (Vercel frontend + Serverless Functions, Render FastAPI backend, OpenFreeMap/OSM, Reclaim.city GTFS/GTFS-RT)

> **Independence Disclosure:** Sanchari Yatra is an independent passenger platform and is **not** an official APSRTC or government application. No vehicles, registration plates, route schedules, ETAs, fares, or GPS positions are ever fabricated.

---

## 1. Visual Design System, Logo & Responsive Foundation

- **Exact Color Tokens (`tailwind.config.ts`, `frontend/src/styles/index.css`):**
  - Primary Terracotta: `#B83208` (Hover `#962706`)
  - Dark Maroon Headings: `#41091B`
  - Logo Palette: Navy `#062654`, Orange `#B7350B`, Green `#16853B`
  - Main Cream Background: `#FFF9F0` · Card Surface: `#FFFAF3` · Warm Border: `#E9DAC8`
  - Primary Text: `#360B19` · Secondary Text: `#65564F` · Live Green: `#15803D`
  - Selected Tint: `#FCE1D6` · Map Highlighted Route: `#C44317` · Selected Halo: `rgba(255, 100, 60, 0.2)`
- **Typography & Mobile Viewport (`frontend/index.html`, `frontend/src/styles/index.css`):**
  - Loaded `Merriweather` (700/900 serif), `Inter`, and `Noto Sans Telugu`; responsive `clamp()` sizing across hero headings (`clamp(30px, 8.5vw, 46px)`), page headings, category titles, and departure timings.
  - Enforced `viewport-fit=cover`, `min-height: 100dvh`, `16px` input font size (preventing mobile Safari auto-zoom), flexible CSS Grid (`minmax(0, 1fr)`), `min-width: 0`, and zero `overflow-x: hidden` workarounds.
- **Sanchari Yatra Logo & Cream Header (`BrandLogo.tsx`, `MobileHeader.tsx`, `TopNavbar.tsx`, `public/branding/*.svg`, `scripts/generate_sanchari_yatra_branding.py`):**
  - Deep navy (`#062654`) location pin with crisp white front-facing bus + green (`#16853B`) curved journey line, paired with bold serif **`Sanchari` (`#062654`) `Yatra` (`#B7350B`)** / **`సంచారి యాత్ర`** wordmark.
  - Cream `60px` sticky header (`#FFF9F0`, `border-[#E9DAC8]`) with `max-w-[65%]` logo box and `44×44px` dark maroon hamburger menu.

---

## 2. Four Redesigned Mobile Screens & Desktop Alignment

1. **Screen 1 — Homepage (`MobileJourneySearchPage.tsx`, `CountrysideHero.tsx`):**
   - Map-free layout with daylight Andhra Pradesh landscape hero (`clamp(240px, 38svh, 360px)`), HTML maroon serif `"Find your bus"` + curved terracotta underline SVG + Telugu tagline.
   - Overlapping cream `#FFFAF3` search card (`rounded-[18px]`): `#B83208` `From` & `To` location inputs with thin separator and reserved right gutter for the circular swap button, IST `Today`/`Tomorrow` terracotta/cream pills + custom date picker, `52px` `#B83208` **Find buses** button, responsive `Live map` / `Nearby stops` Quick Actions (`1-col` fallback `<340px`), and `localStorage` Recent Journeys with `Today` / `Yesterday` badges.
2. **Screen 2 — Bus Search Results (`MobileSearchResultsPage.tsx`):**
   - Top bar with orange bus icon, maroon serif corridor heading, actual `X buses found` count, horizontally scrollable filter chips (`All`, `Palle Velugu`, `Express`, `Super Luxury`, `Ultra Deluxe`, `AC`, `Non-AC`, `Live`) displaying actual counts, and 4 sort options.
   - Horizontal responsive CSS Grid cards (`46%` coach `.webp` photo left + category badge (`Light green`/`Light blue`/`Light red`/`Light purple`), large bold departure time, corridor, duration right + full-width bottom **`Track`** outlined terracotta and **`View route`** filled terracotta buttons).
3. **Screen 3 — Live Tracking Map (`RadarViewport.tsx`, `MobileLiveMapPage.tsx`, `MapControls.tsx`):**
   - Warm map styling (`#F5EEDC` land, `#DCE8C8` green areas, `#A8DBE8` water, `#C44317` route with white arrows, `rgba(255, 100, 60, 0.2)` orange halo around selected coach).
   - Realistic top-view 2.5D SVG miniature coaches (`public/vehicles/*.svg`) driven by `requestAnimationFrame` timestamp interpolation + shortest-angle road curvature rotation + `ResizeObserver` & `orientationchange` resizing.
   - Draggable cream bottom sheet (`~24dvh` collapsed / `55dvh` half / `85dvh` expanded) with category `.webp` photo, speed, GPS freshness, full-width `#B83208` **Follow bus** button, and safe-area padding.
4. **Screen 4 — Bus Details (`MobileBusDetailsPage.tsx`):**
   - Large top bus category photo stage overlapped by a rounded cream (`#FFF9F0`) panel featuring bold serif category headline, horizontal Departure/Arrival/Duration row, vertical terracotta stop timeline (green completion checkmarks, **light peach `#FCE1D6`** current stop highlight, upcoming stops), compact route map, generous bottom clearance (`pb-24`), and sticky **`Track on map`** terracotta button.

---

## 3. Live Chrome & Multi-Viewport Verification Results

- **Live Site Inspected (`https://sanchariyatra.vercel.app/` & legacy alias `https://bus-verse.vercel.app/`):** Verified Warm Cream (`rgb(255, 249, 240)` `#FFF9F0`) header (`60px`), Merriweather `900` dark maroon `"Find your bus"` (`#41091B`) with terracotta curved underline and `"మీ ప్రయాణానికి మా తోడు"`, `#B83208` buttons, HTTP `200` on `favicon.ico`, `favicon.svg`, `/images/hero/andhra-landscape.jpg`, `/vehicles/*.svg` (all 10 coach variants), and `/images/buses/super-luxury.webp`.
- **4 Mobile Screens Verified (`390×844`):**
  - **Screen 1 (`/`):** Hero + overlapping `#FFFAF3` card, live Kadapa/Kalyandurgam autocomplete, swap, Today/Tomorrow, `Find buses`, Quick Actions, `Recent Searches`, and **Telugu (`తెలుగు`)** translation verified cleanly.
  - **Screen 2 (`/results`):** `Kadapa -> KALYANDURGAM` rendered 5 buses with `All (5)`, category badges, large departure serif timings, corridor wrapping, and bottom `Track` + `View route` buttons.
  - **Screen 3 (`/live`):** Warm `#F5EEDC` cream land + `#C44317` route + white arrows + orange selected halo around top-view SVG coaches + draggable cream bottom sheet.
  - **Screen 4 (`/bus/29122026_KR01_2_MADHURA%20WADA`):** Large photo stage + overlapping `#FFF9F0` panel (`APSRTC Super Luxury · 3459`, `AP39Z0566`, `13.1 km/h`, `19h 30m · 729 km`), green checkmarks, **`#FCE1D6` light peach** current stop highlight (`Madhurawada Depot`), and sticky **`Track on map`** button.
- **Live `/api/live/vehicles` Multi-Poll GPS Evidence (`06:34:46Z` → `06:35:38Z` → `06:36:29Z`):**
  - `reportedVehicleCount`: `5,977` → `5,979` | `latestFixAt`: `06:34:15Z` → `06:35:19Z` → `06:36:03Z`
  - Verified live coordinate displacement: `AP39WD2553` (`3707`): `(16.08353, 80.15984)` → `(16.08668, 80.16146)`; `AP40Z0931` (`4153`): `(16.26763, 80.35551)` → `(16.27305, 80.37037)`.
- **Responsive Viewports (`320px–1920px`) & Follow-up Fixes:**
  - Verified clean mobile/tablet fit across `320×568`, `360×800`, `375×812`, `390×844`, `412×915`, `430×932`, `768×1024`, `1440×900`, and `1920×1080`.
  - Caught & fixed 3 visual/API issues locally after inspection:
    1. Same-origin `/api/v1/*` routing on `.vercel.app` ([apiConfig.ts](file:///d:/BusVerse/frontend/src/services/apiConfig.ts)) eliminating cross-origin Render CORS failures during cold starts.
    2. Compact `lg` (`1024px`) labels/grid columns in [TopNavbar.tsx](file:///d:/BusVerse/frontend/src/components/TopNavbar.tsx) & [JourneyFinderPage.tsx](file:///d:/BusVerse/frontend/src/components/JourneyFinderPage.tsx) preventing right-edge clipping of `"Find buses"` and theme/language buttons at `1024×768`.
    3. Increased mini-map & live `fitBounds` horizontal padding in [RadarViewport.tsx](file:///d:/BusVerse/frontend/src/components/RadarViewport.tsx) so `From`/`To` pills stay inside the viewport bounds.
    4. Filtered out unavailable GPS vehicles (`isAvailableVehicle` in [vehicleFilters.ts](file:///d:/BusVerse/frontend/src/utils/vehicleFilters.ts), [App.tsx](file:///d:/BusVerse/frontend/src/App.tsx), [LiveRadarPage.tsx](file:///d:/BusVerse/frontend/src/components/LiveRadarPage.tsx), [MobileLiveMapPage.tsx](file:///d:/BusVerse/frontend/src/components/mobile/MobileLiveMapPage.tsx)) so Live Tracking only displays active available buses everyday, removed the `"Tracking unavailable"` filter pill, enriched journey card categories from live same-route buses without guessing, and replaced raw `"Service type unavailable"` card badges with neutral `APSRTC Service` labels ([MobileSearchResultsPage.tsx](file:///d:/BusVerse/frontend/src/components/mobile/MobileSearchResultsPage.tsx), [JourneyFinderPage.tsx](file:///d:/BusVerse/frontend/src/components/JourneyFinderPage.tsx)).
    5. Restricted map bus rendering & default live radar/preview strips strictly to real available buses within a **30 km** (`30,000 m`) radius of the active user GPS location or viewed map center (`filterVehiclesWithinRange` in [vehicleFilters.ts](file:///d:/BusVerse/frontend/src/utils/vehicleFilters.ts), [RadarViewport.tsx](file:///d:/BusVerse/frontend/src/components/RadarViewport.tsx), [App.tsx](file:///d:/BusVerse/frontend/src/App.tsx)), complete with a subtle dashed 30 km range ring and live range badge (`30 km range · X`).
