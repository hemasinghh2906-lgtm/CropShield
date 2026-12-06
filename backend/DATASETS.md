# CropShield datasets

| Dataset | Source | Format | Coverage | Date range | Update | Licence | Real / demo | Replace with |
|---|---|---|---|---|---|---|---|---|
| Farmers, farms, policies, claims, payments, loans, notifications | `backend/seed.py` (synthetic, seed 42) | MongoDB documents (`demo: true`) | 10 villages, Nashik district | last ~100 days from seeding | on empty DB | project | **DEMO / synthetic** | Authorised registry / insurer / bank exports |
| Farm boundaries | synthetic polygons near real village centres | GeoJSON Polygon, EPSG:4326 | Nashik | — | — | project | **DEMO, not cadastral** | Mahabhulekh / BhuNaksha / GeoJSON, CSV import in Farm Mapping |
| Satellite observations (S2 / S1 / Landsat-9 values) | synthetic, generated per farm scenario | documents with acquisition date, cloud %, NDVI/NDWI/VV/VH | per farm | 100 days | monitoring runs add demo acquisitions | project | **DEMO** | Google Earth Engine (`engine.EarthEngineConnector`) |
| Optical backdrop | EOX Sentinel-2 cloudless 2020 | XYZ JPEG tiles | global | 2020 composite | static | CC BY-NC-SA 4.0 (EOX) | **Real imagery, not date-specific** | GEE NDVI tiles |
| Weather (30-day observed, 4-day forecast, soil moisture) | Open-Meteo | JSON API | village centres | live | hourly cache | CC BY 4.0 | **LIVE** | IMD (authorised) / ERA5-Land |
| Seasonal rainfall normals & deviation | synthetic record | documents | 10 villages | Rabi 2026-27 | — | project | **DEMO** | CHIRPS / IMD gridded |
| Voice prompts | gTTS text-to-speech | MP3 (`frontend/public/voice`) | hi, mr | — | — | — | Prerecorded TTS | Studio-recorded prompts |
