# ManaMitra (`మన మిత్ర`) — Complete Redesign & Live Tracking Report

**Tagline:** `మీ ప్రయాణానికి మా తోడు` (*Your Travel Companion*)  
**Platform Type:** Independent APSRTC live bus tracking & journey planning website for Andhra Pradesh  
**Infrastructure Budget:** ₹0 additional expenditure (Vercel Static + Serverless Functions, Render FastAPI backend, OpenFreeMap/OSM, Reclaim.city GTFS/GTFS-RT)

> **Independence Disclosure:** ManaMitra is an independent passenger platform and is **not** an official government or APSRTC application. All live GPS observations, timetables, and vehicle details are derived strictly from verified open datasets (`reclaim.city` / OpenStreetMap contributors / Wikimedia Commons CC-licensed photography) with zero fabricated vehicles, plates, ETAs, or schedules.

---

## 1. Visual Design System & Branding Assets

### Colour System
- **Primary Brand Blue:** `#0045EE` (Hover `#0039CC`)
- **Deep Ink / Brand Wordmark:** `#081733` (`Mana` ink) + `#0045EE` (`Mitra` accent)
- **Header Surface:** `#FFFFFF` with `1px solid #DCE3ED` bottom divider
- **Page Background:** `#F8FAFC` (Card Surface `#FFFFFF`, Soft Highlight Surface `#EAF3FF`)
- **Body Text:** `#253858` (Secondary `#64748B`)
- **Live Status Green:** `#16A34A`
- **Selected Cyan Map Halo:** `#00DCC8`
- **Map Styling Palette:** Land `#F5F6EE`, Green Parks/Agriculture `#DDEFCB`, Water `#A7DCE7`, Route Line `#075BFF` with white directional chevrons

### Brand Assets Created (`frontend/public/`)
- `frontend/public/branding/manamitra-logo.svg` — Horizontal Royal Blue location pin + white front-facing bus symbol + `ManaMitra` bold wordmark (`#081733` / `#0045EE`)
- `frontend/public/branding/manamitra-icon.svg` — Standalone Royal Blue location-pin bus icon (transparent background)
- `frontend/public/branding/manamitra-dark.svg` — White & light-blue (`#60A5FA`) variant for dark mode headers
- `frontend/public/branding/manamitra-telugu.svg` — Telugu horizontal lockup (`మన మిత్ర`)
- `frontend/public/favicon.svg` — Vector browser favicon
- `scripts/generate_manamitra_branding.py` — Generates `favicon.ico`, `apple-touch-icon.png`, `icon-192x192.png`, `icon-512x512.png`, and `og-image.png` into `frontend/public/`
- `frontend/public/manifest.webmanifest` & `frontend/index.html` — Updated title `"ManaMitra | APSRTC Live Bus Tracking"`, SEO descriptions, OpenGraph tags, and PWA icons

---

## 2. Four-Screen Mobile Website & Preserved Desktop Experience

### Navigation Structure (`frontend/src/hooks/useMobileRouter.ts`, `MobileHeader.tsx`, `TopNavbar.tsx`)
- **White Responsive Header:** Clean white bar (`62px` mobile / `64px` desktop) with `38px` (`44px` desktop) `ManaMitraPinIcon` + bold `ManaMitra` / `మన మిత్ర` wordmark, bilingual **EN / తెలుగు** switch, and right-aligned hamburger menu (`Home`, `Find Buses`, `Live Tracking`, `Nearby Stops`, `Saved Buses`, `Recent Searches`, `Settings`, `About ManaMitra`).

### Screen 1 — Home / Find Your Bus (`/`) (`MobileJourneySearchPage.tsx`, `CountrysideHero.tsx`)
- Map-free, clean white landing page with zero bottom navigation bar.
- Full-bleed **Andhra Pradesh Countryside Illustration** (`CountrysideHero.tsx`) featuring Eastern Ghats hills, agricultural fields, coconut palms, highway curve, and an APSRTC green-and-white coach behind `"Find your bus"` / `"మీ ప్రయాణానికి మా తోడు"`.
- Overlapping white rounded search card (`rounded-[16px]`):
  - **From** input with green dot indicator -> vertical dashed route connector -> **To** input with blue dot indicator + floating circular swap button.
  - Autocomplete against real APSRTC GTFS stops, plus Quick Recent Stop chips.
  - IST **Today** / **Tomorrow** quick pills + native calendar date selector.
  - Full-width `#0045EE` **Find buses** button (`rounded-[12px]`, `min-h-[52px]`).
  - Quick actions (`Live map`, `Nearby stops`) and **Recent Searches** with one-tap repeat & delete (`removeJourney` in `useRecentSearches.ts`).

### Screen 2 — Search Results (`/results`) (`MobileSearchResultsPage.tsx`)
- Verified route results sorted across **Earliest departure**, **Earliest arrival**, **Journey time**, and **Live GPS first**, with category filters, **AC only**, and **Live GPS** filter pills.
- Horizontal split result cards with `object-contain` APSRTC `.webp` photo (`120–140px`) on a clean `#F8FAFC` frame, bold category headline, genuine departure/arrival/duration timings, route corridor, filled `#0045EE` **Track bus** CTA, and inline **View route** stop-timeline drawer.

### Screen 3 — Live Tracking Map (`/live`) (`MobileLiveMapPage.tsx`, `RadarViewport.tsx`)
- Bright road-first OpenFreeMap + MapLibre GL JS rendering (`#F5F6EE` land, `#DDEFCB` parks/farmland, `#A7DCE7` water, `#075BFF` route with white directional chevron arrows).
- Top-view realistic transparent 2.5D miniature SVG coaches (`frontend/public/vehicles/*.svg`) scaled smoothly across zoom levels — zero circular bus dots.
- Selected bus rendered with pulsing **`#00DCC8` cyan halo** and crisp horizontal white category pill label; shortest-angle heading interpolation (`lerpAngleDeg`) along matched road polylines via `requestAnimationFrame`.
- Stale or cached snapshots freeze extrapolated movement cleanly and display `"Last known location"`.
- Draggable 3-detent white bottom information sheet (**Collapsed ~265px / Half ~55dvh / Full ~88dvh**) with category photo, bold category name, live green badge, separated `Speed | GPS update` grid divider, expanded stop progress/telemetry, and full-width `#0045EE` **Follow bus** button (plus floating **Recenter Bus** pill if the user pans away).

### Screen 4 — Bus Details (`/bus/:id`) (`MobileBusDetailsPage.tsx`)
- Sky-blue `#EAF3FF` large showcase stage displaying the verified APSRTC `.webp` category photo (`object-contain`), live freshness pill, service number, registration number, depot, seating/AC specifications, vertical timeline (green checkmarks for completed stops, highlighted `#EAF3FF` row with blue bus icon for current stop, outlined grey circles for upcoming stops), embedded compact route map, and sticky **Track on map** CTA.

---

## 3. Genuine APSRTC Fleet Assets & Licensing

- **Real Category Photos (`frontend/public/images/buses/*.webp`):** 15 Wikimedia Commons CC-licensed APSRTC coach photographs (`palle-velugu`, `express`, `ultra-deluxe`, `super-luxury`, `indra`, `garuda`, `garuda-plus`, `amaravathi`, `metro-express`, `city-ordinary`, `sapthagiri-express`, `vennela`, `dolphin-cruise`, `green-metro`, `default`). Full attribution documented in `docs/BUS_IMAGE_SOURCES.md`. `Night Rider` lacks a verified photograph and safely falls back to `default.webp`.
- **Miniature 2.5D Top-View SVGs (`frontend/public/vehicles/*.svg`):** 10 North-facing (`0°`) transparent SVG coaches (`palle-velugu`, `express`, `super-luxury`, `ultra-deluxe`, `indra`, `garuda`, `garuda-plus`, `amaravathi`, `city-ordinary`, `default`) with windshield, side windows, roof AC pods/panels, mirrors, headlights, and subtle shadow.
- **Category Normalizer (`frontend/src/utils/busCategories.ts`):** Normalizes all verified `vehicles_info.json` service labels via `normalizeBusCategory`, `getBusCategory`, `getBusPhoto`, `getBusMarker`, `getVehicleAsset`, `getGPSStatus`, and `getBusDetails`, without guessing unknown short provider codes (`"Y"` -> `'unclassified'`).

---

## 4. Bilingual Support (`en.json` & `te.json`)

- Full JSON localization dictionaries in `frontend/src/locales/en.json` and `frontend/src/locales/te.json`, wired cleanly through `frontend/src/utils/i18n.ts` covering headers, ManaMitra brand (`ManaMitra` / `మన మిత్ర`), tagline (`Your Travel Companion` / `మీ ప్రయాణానికి మా తోడు`), search controls, filter labels, status pills, bottom sheets, details timeline, and disclosure copy.

---

## 5. Build, Verification & Known Constraints

- **Pre-push build/test & browser QA status:** Pending execution of local build/test (`generate_manamitra_branding.py`, `npm test`, `npm run build`) and live deployment check on Vercel (`https://bus-verse.vercel.app/`). Results will be appended directly from observed tool outputs once built and pushed.
- **Genuine Data Limitations:**
  - Live telemetry depends on the Reclaim.city APSRTC GTFS-RT proxy; vehicles without GPS coordinates or trip assignments appear in timetables only without fabricated coordinates.
  - AI delay prediction (`backend/app/ml/`) remains disabled (`available: false`) until real historical delay observations pass validation metrics.
