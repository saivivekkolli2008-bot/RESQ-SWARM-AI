# RESQ Swarm AI

**Tagline:** Intelligence That Delivers Hope.

## Overview

RESQ Swarm AI is an interactive 3D full-stack emergency response and relief logistics coordination platform. It brings together an interactive Three.js 3D globe, a 3D tilt-and-rotate MapLibre geographical map, live Open-Meteo regional weather data, warehouse supply management, vehicle registration with authorized location tracking, human-in-the-loop multi-agent relief dispatch, and authenticated Cloud Firestore private operational storage with a local demonstration fallback.

## Main Features

- **3D Interactive Globe & Overview Dashboard:** Interactive Three.js 3D Earth showing active relief corridors, emergency hubs, warehouses, vehicles, and animated 3D delivery arc paths alongside dynamic operational summary metrics.
- **3D Geographical Map & Route Finder:** Interactive MapLibre GL map (`pitch`, `bearing`, zoom, clickable popups) rendering warehouses, disaster-affected areas, vehicles, road statuses, Dijkstra shortest-path routing, and live road blockage rerouting with an interactive SVG fallback.
- **Public Exploration vs. Private Cloud Records:**
  - **Public Visitors:** Can freely explore the 3D globe, live map, weather updates, route planner, demo simulation, and Ask AI using the clearly labeled **Local Demo Fallback** without accessing any private user operational records.
  - **Signed-In Coordinators:** Authenticate via **Firebase Google Sign-In** to auto-sync their workspace and save, inspect, load, or delete private operational snapshots in **Cloud Firestore** under owner-only UID rules (`/users/{userId}/records/{recordId}`).
- **Live Weather Integration:** Fetches real-time regional weather (temperature, rainfall, wind speed, humidity, WMO weather condition) via Open-Meteo with a 10-minute server-side cache and automatic simulated fallback.
- **Help Requests:** Community request intake with transparent priority scoring (urgency, affected population, vulnerable residents, and waiting time), editing, cancellation, and direct delivery planning.
- **Supplies & Warehouses:** Tracks 4 regional warehouses across 6 essential supply types (food packets, drinking water, medicines, first-aid kits, blankets, emergency kits) with negative-stock and double-reservation protection.
- **Vehicle Registration & Authorized Tracking:** Register rescue vehicles into the fleet, toggle coordinator tracking authorization, share live coordinates via device GPS (`navigator.geolocation`) or checkpoint telemetry, and handle breakdown replacements.
- **Deliveries (Human-in-the-Loop):** Full dispatch lifecycle (`Proposed → Approved → On the Way → Delivered`) with route recalculation and optional AI plan explanations.
- **Try a Disaster:** Interactive scenario runner for Flood Emergency, Cyclone Emergency, Road Blocked, Vehicle Breakdown, Supply Shortage, and Urgent Medical Request.
- **Ask AI:** Operational Q&A grounded in live application state via server-side Gemini (`@google/genai`) with response caching, rate limiting, and automatic rule-based fallback.

## Six Specialized AI Assistants

1. **Weather Watcher** — Monitors live Open-Meteo and storm condition thresholds.
2. **Help Planner** — Ranks emergency requests transparently by urgency, population, vulnerability, and wait time.
3. **Supply Finder** — Matches unreserved stock across warehouses and highlights shortages or alternatives.
4. **Vehicle Manager** — Selects capable vehicles without overloading and handles breakdown replacements.
5. **Route Finder** — Uses Dijkstra's shortest-path algorithm avoiding blocked roads and adjusting for weather delays.
6. **Team Leader** — Combines recommendations from all five assistants, prevents conflicts, and requests human approval.

## Architecture & Security

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Three.js (`Earth3D`), MapLibre GL (`GeoMap`), Firebase Web SDK (`firebase/auth`, `firebase/firestore`), React `ErrorBoundary`, Lucide Icons, English & Telugu language support.
- **Backend:** Node.js 22 + Express (`server.ts`) with coordination store (`src/server/store.ts`), Open-Meteo weather cache (`src/server/weather.ts`), shared logic (`src/shared/logic.ts`), `/api/health` readiness endpoint, static asset cache headers, and graceful `SIGTERM`/`SIGINT` handling.
- **Database & Rules:** Cloud Firestore (`firebase-blueprint.json`, `firestore.rules`) enforcing strict zero-trust ownership (`request.auth.uid == userId`), isolated private email subcollections (`/users/{userId}/private/profile`), bounded field sizes, and default-deny rules (`allow read, write: if false`).
- **Rate Limits & Caching:**
  - General API endpoints (`/api/*`): 120 requests/min per IP with `Cache-Control: no-store`.
  - Gemini AI endpoints (`/api/ai/*`, `/api/deliveries/:id/explain`): 25 requests/min per IP + in-memory response cache + 12s request timeout.
  - Weather endpoint (`/api/weather/refresh`): 20 requests/min per IP + 10-minute coordinate cache.
- **Credential Hygiene:** `.env*` (except `.env.example`) and local `.resq-state.json` snapshots are excluded via `.gitignore` and `.dockerignore`. Never commit server secrets like `GEMINI_API_KEY`.

## Local Setup

1. Install dependencies and create your local `.env` from `.env.example`:

   ```bash
   npm install
   cp .env.example .env
   ```

2. Set `GEMINI_API_KEY` in `.env` (optional; rule-based AI fallback runs automatically if omitted).
3. Ensure `firebase-applet-config.json` is configured for your Firebase Web App & Firestore database, with Google Sign-In enabled in Firebase Auth.
4. Start the development server:

   ```bash
   npm run dev
   ```

   Open `http://localhost:3000`.

## Testing & Verification

Run automated unit tests covering priority scoring, stock reservations, negative-stock prevention, capacity limits, Dijkstra routing, blocked-road rerouting, breakdown recovery, vehicle registration, authorized tracking, weather updates, and file persistence:

```bash
npm test
```

Validate Firestore security rules, TypeScript types, and production Vite bundle:

```bash
npx eslint firestore.rules
npm run lint
npm run build
```

## Google Cloud Run Deployment (Scale-to-Zero)

`Dockerfile` builds the Vite client bundle, prunes dev dependencies, exposes `PORT=8080`, and runs `node server.ts`:

```bash
gcloud run deploy resq-swarm-ai \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 2 \
  --set-env-vars NODE_ENV=production
```

Pass `GEMINI_API_KEY` securely via Cloud Run Secret Manager (`--set-secrets GEMINI_API_KEY=your-secret:latest`). Verify container readiness at `GET /api/health`.

## Attribution & Operational Note

- **Built with:** Google AI Studio, Gemini (`@google/genai`), Firebase Auth & Cloud Firestore, MapLibre GL, OpenStreetMap & CARTO, Open-Meteo, Three.js, React, Express, and TypeScript. Not endorsed by Google.
- **Operational Disclaimer:** Default nodes, warehouses, roads, and initial emergency requests represent regional demonstration scenarios. Route suggestions are intended for coordination planning only and never guarantee real-world road safety during an active disaster.
