# BusVerse — Product Requirements Document (PRD)

**Tagline:** Every Bus. One Universe.  
**Version:** 1.0 (Stage 1 — Planning & Architecture)  
**Target Region:** Andhra Pradesh, India (APSRTC Network)  
**Target Budget:** ₹0 (Open-source stack & permitted free tiers)  

---

## 1. Executive Summary & Vision

**BusVerse** is a mobile-first, bilingual (English and Telugu) public transit radar and route intelligence web application built for commuters across Andhra Pradesh using Andhra Pradesh State Road Transport Corporation (APSRTC) data.

Taking conceptual inspiration from modern real-time transport radar platforms, BusVerse establishes an original oceanic-teal visual identity, a map-first user experience, an optional lightweight 3D bus explorer, and transparent arrival intelligence—all while strictly enforcing **data honesty**: never fabricating live GPS positions, registration numbers, schedules, passenger loads, or arrival predictions.

### Target Users
- **Daily Commuters & Students:** Checking whether a bus on their route is actively transmitting GPS, finding nearby stops, and estimating arrival times.
- **Intercity & Rural Travelers:** Exploring APSRTC services (from Pallevelugu to Garuda/Amaravathi/Electric, where verified in data) across districts and planning journeys.
- **Occasional & Non-English Riders:** Navigating comfortably in Telugu (`Noto Sans Telugu`) or English (`Inter` / `Manrope`) on entry-level smartphones (`360px`+ width).

---

## 2. Non-Negotiable Product Rules

1. **Zero Fabricated Telemetry:** Never generate, simulate, or extrapolate fake GPS coordinates and display them as live vehicle positions.
2. **Zero Invented Metadata:** Never invent bus registration numbers, route numbers, schedules, passenger occupancy, or bus categories. Any missing or unverified attribute must display `Unknown` or `Unavailable`.
3. **Honest Degraded States:** When live feeds are unreachable, rate-limited, or empty, display a clear, non-alarming unavailable-data banner while keeping static route/stop exploration usable (if static GTFS data is available).
4. **GPS Freshness Clarity:** Explicitly separate **Fresh GPS**, **Stale GPS**, and **Unavailable GPS**, always showing the real observation timestamp reported by the feed. Smooth UI animation between consecutive genuine fixes is permitted, provided interpolated motion is never labeled as a new GPS observation.
5. **Prediction Provenance:** Clearly distinguish **Official Schedule**, **Provider Estimate**, and **BusVerse ML Prediction**.
6. **Evidence-Based Bus Categories:** Only label a vehicle as Pallevelugu, Express, Super Luxury, Ultra Deluxe, Indra, Garuda, Amaravathi, or Electric when reliably supported by verified feed or GTFS attributes.
7. **Attribution & Licensing Compliance:** Credit upstream open transit contributors and map tile providers visibly in the app and documentation.

---

## 3. Candidate Data Sources (Subject to Stage 2 Validation)

The following candidate sources are identified for Stage 2 investigation and are **not assumed operational** until verified:

| Source | Role | Stage 2 Verification Goal |
| --- | --- | --- |
| `https://maps.reclaim.city/apsrtc/` | Web map reference | Inspect network calls, attribution, UI behavior, and data disclaimers |
| `https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json` | Candidate real-time GPS feed | Validate schema, coordinates, timestamps, bearing, speed, CORS, refresh cadence |
| `https://maps.reclaim.city/apsrtc/rt/trip_updates.json` | Candidate arrival/delay feed | Validate trip IDs, stop times, delay fields, coverage |
| `https://maps.reclaim.city/apsrtc/rt/status.json` | Candidate feed health endpoint | Validate feed uptime metrics, counts, last-updated timestamps |
| `https://github.com/reclaimchennai/apsrtc` | Open repository & static/GTFS artifacts | Inspect license, documentation, GTFS static availability, update frequency |
| `https://api.reclaim.city/docs/` | API documentation | Check endpoints, rate limits, usage terms, authentication/CORS rules |
| `https://www.apsrtc.ap.gov.in/` | Official APSRTC portal | Confirm official service naming, public advisories, and attribution details |

---

## 4. Functional Requirements

### 4.1 Live Bus Radar (`FR-01`)
- Display verified GPS-reporting APSRTC buses across Andhra Pradesh on an interactive MapLibre map.
- Poll vehicle feeds at an interval respectful of upstream provider headers/rate limits.
- Cluster dense vehicle markers at low zoom levels and uncluster smoothly on zoom-in.
- Rotate directional bus markers when valid `bearing` data is present; use neutral non-directional styling when bearing is unavailable.
- Display the exact GPS observation timestamp (`last updated` relative + exact time).
- Provide a **Follow Bus** mode that smoothly centers the map on the selected vehicle as new genuine observations arrive.
- Visually differentiate **Fresh**, **Stale**, and **Unavailable** GPS states using color-coded badges (`#14B8A6` / `#F59E0B` / `#EF4444`) and accessible text labels.

### 4.2 Selected Bus Details (`FR-02`)
Display available attributes in a desktop side panel or mobile expandable bottom sheet:
- Vehicle ID / registration (when present; otherwise `Unknown`)
- Service / route number
- Bus category (only if verified in source data)
- Origin and destination
- Current latitude/longitude & last GPS timestamp
- Reported speed (km/h, or `Unknown` if omitted)
- Route progress & upcoming stop (when matched to GTFS trip/stops)
- Estimated arrival (tagged with Official Schedule / Provider Estimate / ML Prediction)

### 4.3 Bus Categories (`FR-03`)
Support filtering and badging for APSRTC service classes **only when reliably identifiable**:
- Pallevelugu
- Express
- Super Luxury
- Ultra Deluxe
- Indra
- Garuda
- Amaravathi
- Electric buses
- Unclassified / Unknown fallback category when source data lacks reliable type metadata.

### 4.4 Search & Filtering (`FR-04`)
- Global instant search across vehicle IDs, route numbers, bus stops, and Andhra Pradesh cities/towns.
- Filter pills by verified bus category and GPS freshness status.
- Clear empty-state messaging when no buses match active filters.

### 4.5 Route Explorer (`FR-05`)
- Import and index permitted GTFS static datasets (`routes.txt`, `trips.txt`, `stops.txt`, `stop_times.txt`, `shapes.txt`).
- Match live `trip_id` / `route_id` fields to static route metadata.
- Render route geometry polyline and ordered stop timeline.
- Show scheduled arrival/departure times at each stop.
- Support search by city, stop, or route number.

### 4.6 Nearby Stops (`FR-06`)
- Request browser Geolocation permission on user action.
- Rank nearby stops by distance with walk/straight-line distance display.
- Show upcoming scheduled or real-time arrivals for each nearby stop.
- Provide a manual city/town/stop selector when permission is denied or unavailable.

### 4.7 Journey Planner (`FR-07`)
- Allow selection of origin and destination stops or cities.
- Query available APSRTC services connecting them from the verified static dataset.
- Display scheduled travel duration, departure/arrival times, and matching live buses if active.
- Support 1-transfer options where stop/trip connectivity in the verified GTFS dataset supports it cleanly.

### 4.8 3D Bus Explorer (`FR-08`)
- Provide a 2D / 3D toggle on desktop and mobile.
- Build original, low-poly 3D bus models tailored to BusVerse's design system.
- Render an **explicitly labeled illustrative 3D environment** (stylized road corridor and terrain context) synchronized with genuine GPS coordinates, bearing, and speed.
- Include orbit, zoom, and follow-camera controls.
- Automatically detect low-FPS / unsupported WebGL environments and offer a seamless fallback to the 2D radar map.

### 4.9 AI Delay Prediction (`FR-09`)
- **Strict Gating:** ML training and UI display are activated **only after** sufficient historical APSRTC observations have been collected, validated, and benchmarked in Stage 11.
- Predict expected arrival delay using validated features (route distance, historical travel duration, time of day, day of week, upstream delay trend, current speed, stop-level patterns).
- Evaluate with chronological train/test splits using MAE and RMSE.
- Surface concise SHAP-based factor explanations (e.g., peak hour congestion, upstream segment delay) alongside every ML estimate.

### 4.10 Saved Routes & Preferences (`FR-10`)
- Persist favorite routes, stops, and buses in browser `localStorage` without requiring user registration or login.
- Persist theme (`dark` / `light`) and language (`en` / `te`) preferences.

---

## 5. Design System & UX Requirements

### 5.1 Brand & Color Tokens
| Token | Dark Theme (Default) | Light Theme Counterpart | Usage |
| --- | --- | --- | --- |
| Primary Background | `#08131E` | `#F8FAFC` | App canvas & map backdrop |
| Secondary Background | `#101D2B` | `#FFFFFF` | Cards, sidebars, bottom sheets |
| Primary Accent | `#14B8A6` | `#0D9488` | Active states, fresh GPS, primary CTAs |
| Secondary Accent | `#38BDF8` | `#0284C7` | Route lines, selected highlights, links |
| Main Text | `#F1F5F9` | `#0F172A` | Primary headings & body copy |
| Muted Text | `#94A3B8` | `#475569` | Timestamps, secondary metadata |
| Warning | `#F59E0B` | `#D97706` | Stale GPS, moderate delays |
| Error | `#EF4444` | `#DC2626` | Unavailable feed, critical delays |

### 5.2 Typography
- **English:** `Inter` or `Manrope` (tabular numerals enabled for timestamps, speeds, and ETAs).
- **Telugu:** `Noto Sans Telugu` for clean rendering of Telugu script across all labels, route titles, and status messages.

### 5.3 Desktop vs. Mobile Layouts
- **Desktop (`>= 1024px`):** Full-viewport interactive radar map, top utility bar (BusVerse logo, global search, GPS feed health pill, language/theme toggles), collapsible left navigation/filter sidebar, right/floating selected-bus details drawer, bottom-right map zoom/locate/2D-3D controls.
- **Mobile (`360px`–`1023px`):** Compact header (`56px`) with logo + feed status + language/theme quick toggle, floating search bar, full-width map, thumb-friendly floating controls (`>= 44x44px` tap targets), draggable/expandable bus details bottom sheet, and persistent 4-tab bottom navigation (**Home**, **Routes**, **Nearby**, **Saved**).
- **PWA Support:** Web App Manifest, custom BusVerse icons, install prompt support, and offline shell caching for static UI assets.

---

## 6. Non-Functional Requirements & Acceptance Criteria

- **Accessibility:** Keyboard-navigable controls, ARIA labels on map controls and drawers, WCAG 2.1 AA color contrast in both dark and light modes, `prefers-reduced-motion` support.
- **Performance:** Initial interactive shell `< 3s` on 4G mobile; smooth map pan/zoom with clustering; low-overhead 3D rendering with 2D fallback.
- **Security & Privacy:** No exposed API secrets; no user PII collected; explicit Geolocation prompt with graceful manual fallback.
- **Acceptance Criteria (Stage 12 Gate):**
  - Displays genuine APSRTC GPS data when verified feeds are live.
  - Operates gracefully and honestly when live feeds are down or stale.
  - Works cleanly across desktop and `360px`+ mobile viewports with zero critical console errors.
  - Maintains proper attribution and ₹0 total project expenditure.
