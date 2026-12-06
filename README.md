# CropShield — Satellite Crop Insurance, Lending & Farm Intelligence (Hackathon Prototype)

Four portals (Insurance, Bank, Government, Farmer) on one shared farm registry for **Nashik, Maharashtra**.

## Stack (as built)
- **Frontend:** React 19 (CRA + craco), Tailwind, shadcn/ui, React Router 7, Recharts, Leaflet / react-leaflet, framer-motion, Lenis, @turf/area.
- **Backend:** FastAPI + Pydantic, JWT (PyJWT) + bcrypt, MongoDB (motor) with GeoJSON farm polygons + `2dsphere` index.
- **PostGIS migration target:** `backend/db/postgis_schema.sql` (all entities incl. spatial indexes + row-level security). Run with `docker compose --profile postgis up`.
- **AI:** explainable rule-based crop-health engine (`backend/engine.py`) + optional Claude Sonnet 5.5 narrative summaries (Emergent LLM key).
- **Weather:** live Open-Meteo (30-day observed + 4-day forecast, soil moisture). Seasonal normals are labelled demo records (CHIRPS-ready).
- **Satellite:** `EarthEngineConnector` (Sentinel-2 `COPERNICUS/S2_SR_HARMONIZED` with SCL cloud mask + NDVI/NDWI, Sentinel-1 `COPERNICUS/S1_GRD` VV/VH, Landsat 8/9). Activates when `GEE_PROJECT_ID`, `GEE_SERVICE_ACCOUNT` and `GEE_PRIVATE_KEY` are set (`pip install earthengine-api`). Until then **demonstration mode**: observation values are synthetic and labelled; image backdrops are the real EOX Sentinel-2 cloudless 2020 mosaic (not date-specific).

> The requested Vite/TypeScript/PostgreSQL stack is not available on this hosting platform; the app runs on React (JS) + FastAPI + MongoDB with the PostGIS schema supplied for migration.

## Run
- Hosted preview: already running (supervisor). API docs: `<backend-url>/docs`.
- Local: `cp backend/.env.example backend/.env` (fill values) then `docker compose up --build`.
- The demo dataset (32 farmers, 34 farm polygons, ~850 observations, policies, alerts, claims, payments, loans, notifications) seeds automatically on first start if the database is empty.

## Demo logins
| Portal | Institution / Dept ID | Employee ID | Password |
|---|---|---|---|
| Insurance | AIC-MAHA-089 | INS-4402 | Insure@123 |
| Insurance (2nd insurer, data isolation) | KSG-MAHA-021 | INS-7710 | Insure@123 |
| Bank | GKB-NSK-01 | BNK-8812 | Bank@123 |
| Bank (2nd bank) | DRB-NSK-02 | BNK-3301 | Bank@123 |
| Government | MAHA-AGRI-DEPT-07 | GOV-204 | Gov@123 |
| Farmer | Farmer ID `FRM-NSK-0001` (or mobile) | — | Farmer@123 or OTP (shown on screen in demo mode) |

## Demo walkthrough (Rajesh Patil scenario)
0. Government → Farmer Registration: register **Rajesh Patil**, Pimpalgaon Baswant, Onion, 1.01 ha (2.5 acres). Works offline too: the record is queued on the device and synced automatically when the connection returns (see the online/offline badge in the header and the Field sync queue).
1. Government → Farmer Registration (or Insurance → Farmers → Register farmer).
2. Insurance → Farm Mapping: pick farmer, search village/Gat no., draw polygon (or paste coordinates/GeoJSON), save → Farm ID + policy.
3. Insurance → Satellite Monitoring: search farmer, view Sentinel-2/Sentinel-1/NDVI/Landsat history, AI analysis, comparison; assign a monitoring schedule and "Run check now".
4. Insurance → Damage Alerts: open `ALR-0001` (Ramesh Pawar, severe drought stress) → review evidence → actions.
5. Insurance → Notifications: send "Potential crop damage" voice call in Hindi, record the IVR keypad response (1 = start claim) → alert updates.
6. Claims & Payments: create claim from the alert → review → approve → initiate & complete **simulated** payment.
7. Farmer portal (FRM-NSK-0001): see claim/payment status and messages in Hindi/Marathi/English.
8. Bank → Loan Applications / Farmer & Farm Verification / Active Loans. Government → Village Monitoring (e.g. Sinnar).

## Offline field registration
Installable PWA (`public/manifest.json`, `public/sw.js` caches the app shell). Farmer registrations and farm boundaries submitted without connectivity are saved to a local sync queue (`src/lib/offline.js`), shown with status (Pending / Synced / Conflict), auto-synced on reconnect or via **Sync now**. Each record carries a `client_ref`, so re-sent submissions are merged instead of duplicated; server-side conflicts (e.g. duplicate farmer) are kept visible, never silently discarded.

## Reports (inside pages, no Reports section)
Farm damage / farm risk assessment PDF (Satellite workspace, Insurance & Bank), claim evidence & decision PDF + claims/payments CSV (Claims & Payments), loan assessment PDF + applications / active-portfolio CSV (Bank), village crop-health PDF (Village Monitoring), district risk CSV + regional drought PDF (Government overview). PDFs open a print-ready report (Save as PDF) with Report ID, date, reference, data source, observation date, assessment and live/demo label.

## API
Swagger: `/api/docs`. Portal routes (`/api/insurance/*`, `/api/bank/*`, `/api/gov/*`, `/api/farmer/*`, `/api/notify/*`) plus spec-named aliases (`/api/farmers`, `/api/farms/boundaries`, `/api/satellite/observations|ndvi|analyze/{farm_id}`, `/api/weather/{farm_id}`, `/api/insurance/claims/{id}/approve|reject|assess`, `/api/insurance/payments`, `/api/bank/loans/{id}/decision`, `/api/government/regions|monitoring|alerts`, `/api/notifications[/send|/{id}/retry]`, `/api/auth/refresh`).

## Automated tests
`REACT_APP_BACKEND_URL=<url> pytest backend/tests -q` — login/invalid login, token refresh, bank/government/insurance role restrictions, insurer isolation, farmer-only data, polygon validation, offline-sync de-duplication, mandatory rejection reason (7 passing).

## Not yet integrated (needs credentials / authorised access)
Google Earth Engine (connector ready), CHIRPS / ERA5-Land / IMD (demo rainfall normals used), Mahabhulekh / BhuNaksha / ULPIN land records (no open APIs; use GeoJSON/CSV import or manual mapping), real SMS/IVR telephony. GeoPackage / Shapefile import is not implemented. Datasets: see `backend/DATASETS.md`.

## Simulated / demo pieces (clearly labelled in the UI)
- SMS, voice calls, IVR responses and delivery results — **simulated** (prerecorded Hindi/Marathi MP3s in `frontend/public/voice/`, generated by TTS).
- Payments and loan disbursements — **simulated**, no money moves.
- Satellite observation values, rainfall normals, farm boundaries, persons and finances — **synthetic** (`demo: true`, `data_label`).

## Testing performed
Curl: auth (valid/invalid/role isolation), farmer registration + duplicate block, farm boundary save + area, monitoring run, notification send + IVR, claim lifecycle (mandatory rejection reason, approve, payment), loan approve/activate, Active Loans filtering, farmer-only data. UI screenshots: landing (1440/390), logins, insurance overview, satellite workspace, mapping draw, alerts (390), notifications, government overview/village, farmer portal (Marathi, 390).
