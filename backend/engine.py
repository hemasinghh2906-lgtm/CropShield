"""Satellite connector, weather integration and explainable crop-health engine."""
import hashlib
import json
import os
import time
from statistics import mean

import httpx

from core import db, now_iso, new_id

S2_DATASET = "COPERNICUS/S2_SR_HARMONIZED"
S1_DATASET = "COPERNICUS/S1_GRD"
L8_DATASET = "LANDSAT/LC08/C02/T1_L2"
L9_DATASET = "LANDSAT/LC09/C02/T1_L2"
CATEGORIES = ["Healthy", "Normal", "Moderate Stress", "Severe Stress", "Insufficient Data"]
CROP_PEAK_NDVI = {"Sugarcane": 0.85, "Rice": 0.82, "Maize": 0.8, "Wheat": 0.78, "Soybean": 0.8, "Cotton": 0.75,
                  "Onion": 0.7, "Tomato": 0.72, "Grapes": 0.68, "Gram (Chana)": 0.7}


class EarthEngineConnector:
    """Real Google Earth Engine connector. Activates when GEE_PROJECT_ID, GEE_SERVICE_ACCOUNT and GEE_PRIVATE_KEY are set."""

    def __init__(self):
        self.project = os.environ.get("GEE_PROJECT_ID")
        self.account = os.environ.get("GEE_SERVICE_ACCOUNT")
        self.key_json = os.environ.get("GEE_PRIVATE_KEY")
        self._ready = False

    @property
    def configured(self) -> bool:
        return bool(self.project and self.account and self.key_json)

    def _init(self):
        if self._ready:
            return
        import ee  # installed when credentials are supplied: pip install earthengine-api
        ee.Initialize(ee.ServiceAccountCredentials(self.account, key_data=self.key_json), project=self.project)
        self._ready = True

    def fetch_observations(self, geojson: dict, start: str, end: str) -> list:
        self._init()
        import ee
        geom = ee.Geometry(geojson)

        def mask_s2(img):
            scl = img.select("SCL")
            return img.updateMask(scl.neq(3).And(scl.neq(8)).And(scl.neq(9)).And(scl.neq(10)))

        def s2_stats(img):
            m = mask_s2(img)
            ndvi = m.normalizedDifference(["B8", "B4"]).rename("ndvi")
            ndwi = m.normalizedDifference(["B3", "B8"]).rename("ndwi")
            v = ndvi.addBands(ndwi).reduceRegion(ee.Reducer.mean(), geom, 10)
            return ee.Feature(None, {"date": img.date().format("YYYY-MM-dd"), "ndvi": v.get("ndvi"),
                                     "ndwi": v.get("ndwi"), "cloud": img.get("CLOUDY_PIXEL_PERCENTAGE")})

        s2 = ee.ImageCollection(S2_DATASET).filterBounds(geom).filterDate(start, end)
        s1 = (ee.ImageCollection(S1_DATASET).filterBounds(geom).filterDate(start, end)
              .filter(ee.Filter.eq("instrumentMode", "IW")).select(["VV", "VH"]))
        s1f = s1.map(lambda img: ee.Feature(None, img.reduceRegion(ee.Reducer.mean(), geom, 10)
                                             .set("date", img.date().format("YYYY-MM-dd"))))
        out = []
        for f in s2.map(s2_stats).getInfo()["features"]:
            p = f["properties"]
            out.append({"source": "Sentinel-2", "dataset": S2_DATASET, "acquired": p["date"], "cloud_pct": p.get("cloud"),
                        "ndvi": p.get("ndvi"), "ndwi": p.get("ndwi"), "usable": p.get("ndvi") is not None, "demo": False})
        for f in s1f.getInfo()["features"]:
            p = f["properties"]
            out.append({"source": "Sentinel-1", "dataset": S1_DATASET, "acquired": p["date"], "vv_db": p.get("VV"),
                        "vh_db": p.get("VH"), "usable": p.get("VV") is not None, "demo": False})
        return out

    def ndvi_tile_url(self, geojson: dict, start: str, end: str) -> str:
        self._init()
        import ee
        img = (ee.ImageCollection(S2_DATASET).filterBounds(ee.Geometry(geojson)).filterDate(start, end)
               .sort("CLOUDY_PIXEL_PERCENTAGE").first().normalizedDifference(["B8", "B4"]))
        return img.getMapId({"min": 0, "max": 0.9, "palette": ["#a50026", "#fee08b", "#1a9850"]})["tile_fetcher"].url_format


gee = EarthEngineConnector()


def satellite_status() -> dict:
    return {
        "mode": "live" if gee.configured else "demonstration",
        "message": "Connected to Google Earth Engine" if gee.configured else
        "Google Earth Engine credentials not yet connected. Observations are labelled synthetic demonstration values.",
        "datasets": [S2_DATASET, S1_DATASET, L8_DATASET, L9_DATASET],
        "optical_reference": "EOX Sentinel-2 cloudless 2020 mosaic (real Sentinel-2 composite, not date-specific)",
    }


_weather_cache: dict = {}


async def weather_for(lat: float, lon: float) -> dict:
    key = f"{round(lat, 3)},{round(lon, 3)}"
    hit = _weather_cache.get(key)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    params = {
        "latitude": lat, "longitude": lon, "timezone": "Asia/Kolkata", "past_days": 30, "forecast_days": 4,
        "daily": "precipitation_sum,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        "hourly": "soil_moisture_0_to_1cm",
    }
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get("https://api.open-meteo.com/v1/forecast", params=params)
            r.raise_for_status()
            d = r.json()
    except Exception as e:
        return {"available": False, "source": "Open-Meteo", "error": f"Live weather unavailable: {e.__class__.__name__}"}
    daily = d.get("daily", {})
    days = [{"date": t, "rain_mm": daily["precipitation_sum"][i], "tmax": daily["temperature_2m_max"][i],
             "tmin": daily["temperature_2m_min"][i], "rain_prob": daily.get("precipitation_probability_max", [None] * 99)[i]}
            for i, t in enumerate(daily.get("time", []))]
    past, forecast = days[:-4], days[-4:]
    sm = [v for v in d.get("hourly", {}).get("soil_moisture_0_to_1cm", []) if v is not None]
    risks = []
    for f in forecast:
        if (f["rain_mm"] or 0) >= 64.5:
            risks.append(f"{f['date']}: heavy rainfall forecast ({f['rain_mm']} mm) - possible waterlogging")
        if (f["tmax"] or 0) >= 38:
            risks.append(f"{f['date']}: high temperature forecast ({f['tmax']} °C) - heat stress possible")
    res = {
        "available": True, "source": "Open-Meteo (live)", "fetched_at": now_iso(),
        "past_30d": past, "past_30d_rain_mm": round(sum((p["rain_mm"] or 0) for p in past), 1),
        "forecast": forecast, "forecast_risks": risks or ["No significant rainfall or heat risk in the next 4 days (forecast)"],
        "soil_moisture_latest": round(sm[-97], 3) if len(sm) > 97 else (round(sm[-1], 3) if sm else None),
        "avg_tmax_30d": round(mean([p["tmax"] for p in past if p["tmax"] is not None]), 1) if past else None,
    }
    _weather_cache[key] = (time.time(), res)
    return res


def analyze(farm: dict, observations: list, rainfall: dict | None = None) -> dict:
    s2 = sorted([o for o in observations if o["source"] in ("Sentinel-2", "Landsat-9", "Landsat-8") and o.get("usable")],
                key=lambda o: o["acquired"])
    s1 = sorted([o for o in observations if o["source"] == "Sentinel-1" and o.get("usable")], key=lambda o: o["acquired"])
    dev = rainfall.get("deviation_pct") if rainfall else None
    base = {"farm_id": farm["id"], "rainfall_deviation_pct": dev, "observations_used": len(s2) + len(s1),
            "demo": any(o.get("demo") for o in observations)}
    if len(s2) < 2:
        return {**base, "category": "Insufficient Data", "health_score": None, "env_risk_score": None,
                "ndvi": s2[-1]["ndvi"] if s2 else None, "confidence": 20, "confidence_label": "Low",
                "vegetation_condition": "Not enough cloud-free observations", "trend": "Unknown",
                "decline_pct": None, "drought_stress": "Unknown", "flood_damage": "Unknown",
                "evidence": ["Fewer than two usable optical acquisitions in the monitoring window"],
                "history": [{"date": o["acquired"], "ndvi": o["ndvi"]} for o in s2],
                "decision": "Insufficient data - wait for next usable acquisition or request field visit",
                "decision_level": "attention", "recommended_action": "Schedule physical verification if data remains unavailable"}
    latest, prev = s2[-1]["ndvi"], s2[-2]["ndvi"]
    baseline = mean([o["ndvi"] for o in s2[:3]])
    decline = max(0.0, (baseline - latest) / baseline) if baseline else 0.0
    ndwi = s2[-1].get("ndwi") or 0
    vv_drop = (mean([o["vv_db"] for o in s1[:-1]]) - s1[-1]["vv_db"]) if len(s1) >= 2 else 0
    flood = vv_drop >= 3 or (s1 and s1[-1]["vv_db"] <= -17) or ndwi > 0.15
    drought_score = decline * 100 + (max(0, -(dev or 0)) * 0.6)
    drought = "Likely" if drought_score >= 45 else "Possible" if drought_score >= 22 else "Low"
    rel = latest * 0.8 / CROP_PEAK_NDVI.get(farm.get("crop"), 0.8)
    if rel >= 0.6 and decline < 0.1:
        cat = "Healthy"
    elif rel >= 0.45 and decline < 0.2:
        cat = "Normal"
    elif rel >= 0.3 and decline < 0.38:
        cat = "Moderate Stress"
    else:
        cat = "Severe Stress"
    if flood and cat in ("Healthy", "Normal"):
        cat = "Moderate Stress"
    health = round(max(0, min(100, latest / 0.82 * 100 - decline * 40)))
    env = round(min(100, drought_score + (35 if flood else 0)))
    clouds = [o.get("cloud_pct") or 0 for o in s2[-3:]]
    conf = round(max(35, min(95, 45 + len(s2) * 5 + len(s1) * 2 - mean(clouds) * 0.4)))
    trend = "Improving" if latest - prev > 0.03 else "Deteriorating" if prev - latest > 0.03 else "Stable"
    evidence = [
        f"Thresholds are relative to the farm's own early-season baseline and the typical peak NDVI for {farm.get('crop', 'this crop')}",
        f"Latest NDVI {latest:.2f} on {s2[-1]['acquired']} ({s2[-1]['source']}) vs early-season baseline {baseline:.2f}",
        f"Vegetation change since baseline: {'-' if decline else ''}{decline * 100:.0f}%",
        f"Trend between last two optical acquisitions: {trend} ({prev:.2f} → {latest:.2f})",
    ]
    if s1:
        evidence.append(f"Sentinel-1 VV backscatter {s1[-1]['vv_db']:.1f} dB on {s1[-1]['acquired']}"
                        + (f" (drop of {vv_drop:.1f} dB - possible surface water)" if vv_drop >= 3 else ""))
    if dev is not None:
        evidence.append(f"Seasonal rainfall deviation {dev:+.0f}% vs normal ({rainfall.get('source')})")
    decisions = {
        "Healthy": ("Farm appears healthy", "healthy", "Continue routine monitoring"),
        "Normal": ("Farm appears normal - no action needed", "healthy", "Continue routine monitoring"),
        "Moderate Stress": ("Farm needs further attention - may require physical verification", "attention",
                            "Request physical field verification and contact farmer"),
        "Severe Stress": ("Potential damage indicator - forward for insurance claim assessment (requires verification)",
                          "damage", "Forward for claim assessment after farmer consent and field verification"),
    }
    d = decisions[cat]
    return {**base, "category": cat, "health_score": health, "env_risk_score": env, "ndvi": round(latest, 3),
            "ndwi": round(ndwi, 3), "baseline_ndvi": round(baseline, 3), "decline_pct": round(decline * 100, 1),
            "trend": trend, "vegetation_condition": {"Healthy": "Dense, vigorous vegetation", "Normal": "Moderate vegetation cover",
                                                     "Moderate Stress": "Reduced vegetation vigour", "Severe Stress": "Sparse or damaged vegetation"}[cat],
            "drought_stress": drought, "flood_damage": "Possible" if flood else "Low",
            "confidence": conf, "confidence_label": "High" if conf >= 75 else "Medium" if conf >= 55 else "Low",
            "evidence": evidence, "history": [{"date": o["acquired"], "ndvi": o["ndvi"], "source": o["source"]} for o in s2],
            "decision": d[0], "decision_level": d[1], "recommended_action": d[2],
            "disclaimer": "AI assessment is decision support only. It is not a verified claim and cannot identify specific crop diseases."}


async def ai_summary(kind: str, key: str, facts: dict, language: str = "English") -> str:
    digest = hashlib.md5(json.dumps(facts, sort_keys=True, default=str).encode()).hexdigest()
    cached = await db.ai_summaries.find_one({"key": f"{kind}:{key}:{language}", "digest": digest}, {"_id": 0})
    if cached:
        return cached["text"]
    from emergentintegrations.llm.chat import LlmChat, UserMessage, TextDelta, StreamDone
    chat = LlmChat(api_key=os.environ["EMERGENT_LLM_KEY"], session_id=f"{kind}-{key}-{digest[:6]}",
                   system_message=("You are an agricultural remote-sensing analyst for CropShield. Write a concise, factual "
                                   "3-4 sentence summary from the given indicators only. Never invent data, never claim a "
                                   "confirmed disaster or disease, and state that field verification is needed when risk is elevated.")
                   ).with_model("anthropic", "claude-sonnet-5-5")
    text = ""
    async for ev in chat.stream_message(UserMessage(text=f"Write in {language}. {kind} indicators: {json.dumps(facts, default=str)}")):
        if isinstance(ev, TextDelta):
            text += ev.content
        elif isinstance(ev, StreamDone):
            break
    await db.ai_summaries.update_one({"key": f"{kind}:{key}:{language}"},
                                     {"$set": {"digest": digest, "text": text, "at": now_iso(), "id": new_id()}}, upsert=True)
    return text
