# CropShield — PRD

## Original problem statement
"Build a landing page: CROPSHIELD — COMPLETE HACKATHON DEVELOPMENT MASTER PROMPT — AI-Powered Agricultural Insurance, Satellite Monitoring & Farm Intelligence Platform" (full brief in conversation): exactly four portals (Insurance, Bank, Government, Farmer) on a centred 2×2 "Choose Your Portal" landing (emoji + name only), four separate logins, fixed sidebar/header dashboards with exact sidebar orders, Nashik geographical maps, farm boundary mapping, Sentinel-1/Sentinel-2 satellite monitoring with explainable AI analysis, damage alerts, combined Claims & Payments (simulated payments), bank loans/verification/active loans, government registration/land verification/village monitoring & disaster risk with vegetation trends, view-only multilingual (Hindi/Marathi/English) farmer portal, SMS + prerecorded voice + IVR consent (simulated), GEE-ready architecture, PostGIS-ready DB, seeded synthetic data, every visible control functional.

User choices: MongoDB with GeoJSON farm shapes + PostGIS schema file; rule-based AI engine + Claude-written summaries; live Open-Meteo forecast.

## Architecture
- Frontend: React 19 (CRA), Tailwind, shadcn, react-leaflet (OSM / Esri imagery / EOX Sentinel-2 cloudless layers), Recharts, framer-motion, Lenis.
- Backend: FastAPI modules — core.py (auth/JWT/bcrypt/audit), engine.py (GEE connector, Open-Meteo, AI engine, Claude summary), seed.py, registry.py, scope.py (institution scoping), routes_insurance/bank/gov/farmer.py, notify.py, templates_i18n.py.
- DB: MongoDB (2dsphere on farms.geometry); backend/db/postgis_schema.sql migration target; docker-compose.yml, Dockerfiles, .env.example, README.
- Voice: 34 prerecorded Hindi/Marathi MP3s in frontend/public/voice.

## Personas
Insurance field/claims officer · Bank agri-loan officer · Taluka agriculture officer · Farmer (low digital literacy, Hindi/Marathi).

## Implemented (2026-12-06)
- Landing (kinetic hero, marquee, 2×2 portal grid incl. phones), 4 login pages (invalid-credential messages, lockout, forgot/reset with demo token, farmer OTP demo), protected routes, logout, session expiry.
- Insurance: clickable 10-card overview + interactive charts + map + claims needing attention; Farmers directory (6 cols) + profile + registration; Farm Mapping (search village/Gat/locality, satellite layer, draw/edit/delete polygon, manual coords, GeoJSON import, area, save → Farm ID + policy); Satellite Monitoring (search, gallery S2/S1/NDVI/Landsat, metadata, AI panel, decision support, comparison, Claude summary, monitoring schedules + run); Damage Alerts (filters, evidence, actions, remarks); Claims & Payments (create, review, verification, approve, reject w/ reason, simulated payment, history); Notifications (templates, language preview, prerecorded audio, SMS/voice, delivery log, retry, IVR responses update alerts).
- Bank: overview cards/charts/map, loan applications review/approve/reject/activate, Farmer & Farm Verification (view-only map + satellite workspace), Active Loans (only Active), notifications.
- Government: overview with vegetation trend + clickable charts + map, farmer registration (dup prevention, Farmer ID), Land Verification & Regional Map, Village Monitoring & Disaster Risk (live Open-Meteo, labelled data types, AI narrative), notifications + village advisory.
- Farmer: overview, My Farm map, Insurance & Claim Status, Loan Status, Crop Health, view-only Notifications, hi/mr/en.
- Backend permission checks + institution isolation verified by curl.

## Implemented — iteration 2 (2026-12-06)
- Offline-first field registration: PWA manifest + service worker, local sync queue for farmer registration and farm boundaries, online/offline badge, auto-sync, client_ref de-duplication, visible conflicts.
- In-page reports: PDF (print-ready) farm damage/risk, claim evidence & decision, loan assessment, village crop-health, regional drought; CSV claims, payments, loans, active portfolio, district risk.
- Token refresh endpoint + 30-min client rotation; spec-named API aliases; crop-relative NDVI thresholds; crops incl. Rice/Cotton/Soybean; claims-attention shows crop + risk level; CSV coordinate import in Farm Mapping.
- Automated tests backend/tests/test_api.py (7 passing); backend/DATASETS.md.

## Backlog
- P0: Connect Google Earth Engine credentials (GEE_SERVICE_ACCOUNT / GEE_PRIVATE_KEY_JSON).
- P1: Real SMS/voice provider (e.g. Twilio/Exotel) replacing simulation; real CHIRPS/ERA5 rainfall normals; platform cron for monitoring schedules.
- P2: PostgreSQL/PostGIS runtime migration; official cadastral boundary import; bank-side loan application intake form.

## Next tasks
GEE connection, telephony provider, scheduled monitoring cron.

## Iteration 3 (2026-12-06) — Create Account
- /register page (name, email, mobile, password+confirm w/ visibility toggle, account type); "Create Account" link on all login pages; Email/Mobile sign-in option on institutional logins (farmer login already accepts email/mobile).
- POST /api/auth/register: validation, duplicate email/mobile rejection, bcrypt hash. Farmer = active immediately (FRM-REG-xxxxxx); Insurance/Bank/Government/Field Officer (→ insurance portal) = pending until approved. super_admin cannot self-register.
- Admin API (no UI yet): GET /api/admin/pending-users, POST /api/admin/users/{id}/approve {institution_code}, /reject. Login via portal "admin" (ADMIN_EMAIL/ADMIN_PASSWORD env bootstrap).

## Iteration 4 (2026-12-06) — Genuine Earth Engine observation
- backend/routes_gee.py: GET /api/farms/{id}/gee-observation (S2_SR_HARMONIZED filtered by saved polygon + date range, SCL cloud/shadow mask, NDVI B8/B4, polygon stats, true-colour/NDVI PNGs rendered from EE pixel arrays; provenance genuine|cached|no_data|error; "NO RECENT DATA AVAILABLE" otherwise) and /gee-observation/verify diagnostic. Cached in Mongo `gee_observations`.
- Frontend: components/GeeObservation.jsx panel at top of Satellite Monitoring; old gallery/AI analysis remain labelled SAMPLE (seeded) over static EOX basemap.
- GET /api/gee/status health check; GEE_* secrets set. Note: service account lacks earthengine.thumbnails.create, so imagery is rendered from sampleRectangle pixels.
- Backlog: replace seeded SAMPLE observations/AI analysis/alerts with genuine EE data; Sentinel-1 genuine.

## Iteration 5 (2026-12-06) — Real pilot onboarding
- backend/routes_pilot.py: consent-gated pilot farmer registration (data_class "pilot"), boundary save (area computed, farmer-confirmed), CSV + GeoJSON import, land-verification (gov only, evidence required), farmer erase (consent withdrawal), audit logs, pilot_access() RBAC (insurance by institution, gov all, bank by loans, farmer own).
- gee-history (S2 NDVI + S1 VV/VH) endpoint; frontend /insurance/pilot, /gov/pilot (PilotFarmers.jsx), pilot-only workspace (genuine EE only), DEMO DATA / REAL PILOT tags + filter on Satellite Monitoring.
- No real farmer data has been loaded yet — awaiting user-provided consented farmer + boundary. Test records were deleted.
- Backlog: update farm.health from genuine NDVI; Latest NDVI column refresh; bank pilot view; real land-record integration.

## Iteration 6 (2026-12-06) — Instant accounts, profiles, admin approvals, helpline
- Registration creates account instantly (USR-/FRM-REG-/EMP- ids; institution INS-/BNK-/GOV- auto-created, deduped by type+name). Institutional access gated by membership_status (pending/verified/rejected) + institution_id in core.require(); admin verifies at /admin (also helpline settings).
- Profile: /profile (GET/PATCH /api/profile, photo, password), admin profile section with activity.
- Helpline vCard (routes_helpline.py), admin login /login/admin.
