import asyncio
import base64
import hashlib
import json
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from core import NOPID, audit, db, new_id, now_iso, require
from engine import S2_DATASET, gee

router = APIRouter(prefix="/api", tags=["earth-engine"])
from routes_pilot import pilot_access

INST = require("insurance", "bank", "government", "farmer")
MASK_CLASSES = [3, 8, 9, 10, 11]  # SCL: cloud shadow, cloud medium/high, thin cirrus, snow/ice
MIN_VALID_FRACTION = 0.5
PALETTE = ["a50026", "f46d43", "fee08b", "a6d96a", "1a9850"]


def _mask(img):
    scl = img.select("SCL")
    bad = scl.eq(MASK_CLASSES[0])
    for c in MASK_CLASSES[1:]:
        bad = bad.Or(scl.eq(c))
    return img.updateMask(bad.Not())


def _ndvi(img):
    return _mask(img).normalizedDifference(["B8", "B4"]).rename("NDVI")


def _stats(img, geom):
    import ee
    red = ee.Reducer
    reducer = red.mean().combine(red.min(), sharedInputs=True).combine(red.max(), sharedInputs=True) \
        .combine(red.stdDev(), sharedInputs=True)
    v = _ndvi(img).reduceRegion(reducer, geom, 10, maxPixels=1e8)
    valid = _ndvi(img).reduceRegion(red.count(), geom, 10, maxPixels=1e8).get("NDVI")
    total = img.normalizedDifference(["B8", "B4"]).rename("t").reduceRegion(red.count(), geom, 10, maxPixels=1e8).get("t")
    return ee.Feature(None, {
        "id": img.id(), "t": img.get("system:time_start"), "cloud": img.get("CLOUDY_PIXEL_PERCENTAGE"),
        "mean": v.get("NDVI_mean"), "min": v.get("NDVI_min"), "max": v.get("NDVI_max"), "std": v.get("NDVI_stdDev"),
        "valid": valid, "total": total,
    })


def _render(arrs: dict) -> tuple:
    import io
    import numpy as np
    from PIL import Image
    g = {k: np.array(v, dtype=float) for k, v in arrs.items() if k in ("B4", "B3", "B2", "NDVI", "inpoly")}
    poly = g["inpoly"] > 0.5
    edge = poly & ~(np.roll(poly, 1, 0) & np.roll(poly, -1, 0) & np.roll(poly, 1, 1) & np.roll(poly, -1, 1))
    rgb = np.clip(np.stack([g["B4"], g["B3"], g["B2"]], -1) / 3000, 0, 1) * 255
    stops = np.array([[165, 0, 38], [244, 109, 67], [254, 224, 139], [166, 217, 106], [26, 152, 80]], dtype=float)
    nd = g["NDVI"]
    ok = nd > -9000
    t = np.clip(nd / 0.9, 0, 1) * 4
    lo = np.clip(np.floor(t).astype(int), 0, 3)
    col = stops[lo] + (stops[lo + 1] - stops[lo]) * (t - lo)[..., None]
    nd_img = np.where((ok & poly)[..., None], col, 235)
    out = []
    for arr in (rgb, nd_img):
        arr = arr.copy()
        arr[edge] = [255, 235, 59]
        im = Image.fromarray(arr.astype("uint8")).resize((arr.shape[1] * 8, arr.shape[0] * 8), Image.NEAREST)
        buf = io.BytesIO()
        im.save(buf, "PNG")
        out.append("data:image/png;base64," + base64.b64encode(buf.getvalue()).decode())
    return tuple(out)


def _query(geojson: dict, start: str, end: str, with_image: bool = True) -> dict:
    import ee
    gee._init()
    geom = ee.Geometry(geojson)
    col = (ee.ImageCollection(S2_DATASET).filterBounds(geom).filterDate(start, end)
           .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 80)).sort("CLOUDY_PIXEL_PERCENTAGE").limit(12))
    rows = [f["properties"] for f in col.map(lambda i: _stats(i, geom)).getInfo()["features"]]
    usable = [r for r in rows if r.get("total") and r.get("valid") and r["valid"] / r["total"] >= MIN_VALID_FRACTION and r.get("mean") is not None]
    out = {"candidates": len(rows), "usable": len(usable)}
    if not usable:
        return out
    pool = [r for r in usable if r["cloud"] < 20] or usable
    best = max(pool, key=lambda r: r["t"])
    best["id"] = best["id"] if best["id"].startswith(S2_DATASET) else f"{S2_DATASET}/{best['id']}"
    if not with_image:
        out["best"] = best
        return out
    img = ee.Image(best["id"])
    region = geom.buffer(60).bounds()
    inpoly = ee.Image.constant(1).clip(geom).unmask(0).rename("inpoly")
    stack = img.select(["B4", "B3", "B2"]).toFloat().addBands(_ndvi(img).toFloat()).addBands(inpoly.toFloat()).reproject(img.select("B4").projection())
    arrs = stack.sampleRectangle(region=region, defaultValue=-9999).getInfo()["properties"]
    out.update(best=best, arrays=arrs,
               props=img.toDictionary(["MGRS_TILE", "SPACECRAFT_NAME", "PROCESSING_BASELINE", "CLOUD_SHADOW_PERCENTAGE", "SNOW_ICE_PERCENTAGE"]).getInfo())
    return out


def _base(farm: dict, start: str, end: str) -> dict:
    return {"farm_id": farm["id"], "polygon_used": farm["geometry"], "dataset_id": S2_DATASET, "requested_range": {"start": start, "end": end},
            "bands_used": "B8 (NIR), B4 (red) for NDVI; SCL for cloud/shadow mask", "mask": f"SCL classes {MASK_CLASSES} masked"}


@router.get("/farms/{farm_id}/gee-observation")
async def gee_observation(farm_id: str, start: str | None = None, end: str | None = None, refresh: bool = False, user=Depends(INST)):
    farm = await db.farms.find_one({"id": farm_id}, NOPID)
    if not farm or not farm.get("geometry"):
        raise HTTPException(404, "Farm or its saved polygon not found")
    await pilot_access(user, farm)
    end = end or date.today().isoformat()
    start = start or (date.today() - timedelta(days=90)).isoformat()
    try:
        s, e = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        raise HTTPException(400, "Dates must be YYYY-MM-DD")
    if s >= e or (e - s).days > 366:
        raise HTTPException(400, "Date range must be 1-366 days with start before end")
    base = _base(farm, start, end)
    if not gee.configured:
        return {**base, "provenance": "no_data", "ee_status": "not_configured", "message": "NO RECENT DATA AVAILABLE", "detail": "Earth Engine credentials are not configured."}
    key = hashlib.sha1(json.dumps([farm_id, start, end, farm["geometry"]], sort_keys=True).encode()).hexdigest()
    if not refresh:
        hit = await db.gee_observations.find_one({"key": key}, NOPID)
        if hit:
            return {**hit["result"], "provenance": "cached", "cached_at": hit["saved_at"]}
    try:
        q = await asyncio.wait_for(asyncio.to_thread(_query, farm["geometry"], start, end), timeout=120)
    except Exception as ex:
        msg = str(ex).replace(gee.key_json or "\0", "[redacted]").replace(gee.account or "\0", "[service-account]")[:300]
        return {**base, "provenance": "error", "ee_status": "failed", "message": "NO RECENT DATA AVAILABLE", "detail": f"Earth Engine request failed: {ex.__class__.__name__}: {msg}"}
    if "best" not in q:
        return {**base, "provenance": "no_data", "ee_status": "completed", "message": "NO RECENT DATA AVAILABLE",
                "detail": ("No Sentinel-2 acquisitions overlap this polygon in the requested date range." if not q["candidates"] else
                           f"{q['candidates']} Sentinel-2 acquisitions overlap this polygon in the range; none has >= {int(MIN_VALID_FRACTION * 100)}% cloud/shadow-free pixels over the farm.")}
    b, p = q["best"], q["props"]
    try:
        rgb, nd = _render(q["arrays"])
    except Exception as ex:
        return {**base, "provenance": "error", "ee_status": "render_failed", "message": "NO RECENT DATA AVAILABLE", "detail": f"Imagery rendering failed: {ex.__class__.__name__}"}
    result = {**base, "provenance": "genuine", "ee_status": "completed", "message": None, "image_id": b["id"],
              "acquisition_timestamp": datetime.fromtimestamp(b["t"] / 1000, timezone.utc).isoformat(), "processed_at": now_iso(),
              "cloud": {"cloudy_pixel_percentage_scene": b["cloud"], "cloud_shadow_percentage_scene": p.get("CLOUD_SHADOW_PERCENTAGE"),
                        "snow_ice_percentage_scene": p.get("SNOW_ICE_PERCENTAGE"), "valid_pixel_percentage_in_polygon": round(100 * b["valid"] / b["total"], 1)},
              "quality_status": "Good" if b["cloud"] < 20 and b["valid"] / b["total"] >= 0.9 else "Usable (partial cloud/shadow masking)",
              "ndvi": {"mean": round(b["mean"], 4), "min": round(b["min"], 4), "max": round(b["max"], 4), "std": round(b["std"] or 0, 4),
                       "valid_pixels": b["valid"], "total_pixels": b["total"], "scale_m": 10},
              "scene": {"mgrs_tile": p.get("MGRS_TILE"), "spacecraft": p.get("SPACECRAFT_NAME"), "processing_baseline": p.get("PROCESSING_BASELINE")},
              "images": {"true_color": rgb, "ndvi": nd}, "candidates_considered": q["candidates"]}
    await db.gee_observations.update_one({"key": key}, {"$set": {"key": key, "farm_id": farm_id, "result": result, "saved_at": now_iso()}}, upsert=True)
    return result


def _verify(geojson: dict, image_id: str, requested_date: str | None, stored_mean: float | None) -> dict:
    import ee
    gee._init()
    geom = ee.Geometry(geojson)
    img = ee.Image(image_id)
    info = img.toDictionary(["system:time_start", "system:index"]).getInfo()
    t = datetime.fromtimestamp(info["system:time_start"] / 1000, timezone.utc)
    inter = img.geometry().intersects(geom, 1).getInfo()
    covers = img.geometry().contains(geom, 1).getInfo()
    mean = _ndvi(img).reduceRegion(ee.Reducer.mean(), geom, 10, maxPixels=1e8).get("NDVI").getInfo()
    return {"acquired": t.isoformat(), "intersects": bool(inter), "covers": bool(covers), "mean": mean}


@router.get("/farms/{farm_id}/gee-observation/verify")
async def gee_verify(farm_id: str, image_id: str, acquisition_date: str | None = None, user=Depends(INST)):
    farm = await db.farms.find_one({"id": farm_id}, NOPID)
    if not farm or not farm.get("geometry"):
        raise HTTPException(404, "Farm or its saved polygon not found")
    await pilot_access(user, farm)
    if not image_id.startswith(S2_DATASET + "/"):
        raise HTTPException(400, f"image_id must belong to {S2_DATASET}")
    if not gee.configured:
        raise HTTPException(503, "Earth Engine is not configured")
    try:
        v = await asyncio.wait_for(asyncio.to_thread(_verify, farm["geometry"], image_id, acquisition_date, None), timeout=60)
    except Exception as ex:
        return {"farm_id": farm_id, "image_id": image_id, "verified": False, "error": f"{ex.__class__.__name__}: {str(ex)[:200]}"}
    checks = [{"check": "Image exists in " + S2_DATASET, "passed": True},
              {"check": "Image footprint intersects the farm's saved polygon", "passed": v["intersects"]},
              {"check": "Image footprint fully covers the polygon", "passed": v["covers"]}]
    if acquisition_date:
        checks.append({"check": f"Acquisition date matches {acquisition_date}", "passed": v["acquired"][:10] == acquisition_date[:10], "actual": v["acquired"]})
    cached = await db.gee_observations.find_one({"farm_id": farm_id, "result.image_id": image_id}, NOPID)
    if cached and v["mean"] is not None:
        sm = cached["result"]["ndvi"]["mean"]
        checks.append({"check": "Independently recomputed mean NDVI matches stored value (±0.005)", "passed": abs(sm - v["mean"]) <= 0.005, "stored": sm, "recomputed": round(v["mean"], 4)})
    return {"farm_id": farm_id, "image_id": image_id, "acquisition_timestamp": v["acquired"], "verified": all(c["passed"] for c in checks), "checks": checks}


def valid_polygon(geom) -> bool:
    try:
        ring = geom["coordinates"][0]
        return geom["type"] == "Polygon" and len(ring) >= 4 and all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in ring)
    except Exception:
        return False


async def genuine_observation(farm: dict, start: str, end: str):
    """Returns (observation_dict | None, info). Raises RuntimeError with a safe message if Earth Engine fails."""
    try:
        q = await asyncio.wait_for(asyncio.to_thread(_query, farm["geometry"], start, end, False), timeout=90)
    except Exception as ex:
        msg = str(ex).replace(gee.key_json or "\0", "[redacted]").replace(gee.account or "\0", "[service-account]")[:200]
        raise RuntimeError(f"Earth Engine request failed ({ex.__class__.__name__}): {msg}")
    if "best" not in q:
        return None, {"candidates": q["candidates"]}
    b = q["best"]
    obs = {"source": "Sentinel-2", "dataset": S2_DATASET, "image_id": b["id"], "acquired": datetime.fromtimestamp(b["t"] / 1000, timezone.utc).date().isoformat(),
           "acquired_at": datetime.fromtimestamp(b["t"] / 1000, timezone.utc).isoformat(), "cloud_pct": round(b["cloud"], 2), "usable": True,
           "ndvi": round(b["mean"], 4), "ndvi_min": round(b["min"], 4), "ndvi_max": round(b["max"], 4), "valid_pixels": b["valid"], "total_pixels": b["total"],
           "bands": "B8, B4 (NDVI); SCL mask", "demo": False, "data_label": "Genuine Sentinel-2 via Earth Engine"}
    return obs, {"candidates": q["candidates"]}


def _history(geojson: dict, start: str, end: str) -> dict:
    import ee
    gee._init()
    geom = ee.Geometry(geojson)
    s2 = ee.ImageCollection(S2_DATASET).filterBounds(geom).filterDate(start, end).filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 60)).sort("system:time_start", False).limit(120)
    s2rows = [f["properties"] for f in s2.map(lambda i: _stats(i, geom)).getInfo()["features"]]
    s1 = (ee.ImageCollection("COPERNICUS/S1_GRD").filterBounds(geom).filterDate(start, end).filter(ee.Filter.eq("instrumentMode", "IW"))
          .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV")).filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VH"))
          .sort("system:time_start", False).limit(40))

    def s1stat(i):
        v = i.select(["VV", "VH"]).reduceRegion(ee.Reducer.mean(), geom, 10, maxPixels=1e8)
        return ee.Feature(None, {"id": i.id(), "t": i.get("system:time_start"), "vv": v.get("VV"), "vh": v.get("VH"), "orbit": i.get("orbitProperties_pass")})
    s1rows = [f["properties"] for f in s1.map(s1stat).getInfo()["features"]]
    return {"s2": s2rows, "s1": s1rows}


@router.get("/farms/{farm_id}/gee-history")
async def gee_history(farm_id: str, start: str | None = None, end: str | None = None, user=Depends(INST)):
    farm = await db.farms.find_one({"id": farm_id}, NOPID)
    if not farm or not farm.get("geometry"):
        raise HTTPException(404, "Farm or its saved polygon not found")
    await pilot_access(user, farm)
    end = end or (date.today() + timedelta(days=1)).isoformat()
    start = start or (date.today() - timedelta(days=365)).isoformat()
    try:
        s, e = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        raise HTTPException(400, "Dates must be YYYY-MM-DD")
    if s >= e or (e - s).days > 800:
        raise HTTPException(400, "Date range must be 1-800 days with start before end")
    base = {"farm_id": farm_id, "requested_range": {"start": start, "end": end}, "datasets": {"sentinel2": S2_DATASET, "sentinel1": "COPERNICUS/S1_GRD"}}
    if not gee.configured:
        return {**base, "ee_status": "not_configured", "message": "NO DATA AVAILABLE: Earth Engine is not configured", "sentinel2": [], "sentinel1": []}
    try:
        q = await asyncio.wait_for(asyncio.to_thread(_history, farm["geometry"], start, end), timeout=120)
    except Exception as ex:
        msg = str(ex).replace(gee.key_json or "\0", "[redacted]").replace(gee.account or "\0", "[service-account]")[:200]
        return {**base, "ee_status": "failed", "message": f"Earth Engine request failed: {ex.__class__.__name__}: {msg}", "sentinel2": [], "sentinel1": []}
    iso = lambda t: datetime.fromtimestamp(t / 1000, timezone.utc).isoformat()
    s2 = [{"image_id": f"{S2_DATASET}/{r['id']}", "acquired": iso(r["t"]), "cloud_pct": r["cloud"], "ndvi_mean": round(r["mean"], 4) if r.get("mean") is not None else None,
           "valid_fraction": round(r["valid"] / r["total"], 3) if r.get("total") and r.get("valid") is not None else 0,
           "usable": bool(r.get("total") and r.get("valid") and r["valid"] / r["total"] >= MIN_VALID_FRACTION and r.get("mean") is not None)} for r in q["s2"]]
    s1 = [{"image_id": f"COPERNICUS/S1_GRD/{r['id']}", "acquired": iso(r["t"]), "vv_db": round(r["vv"], 2) if r.get("vv") is not None else None,
           "vh_db": round(r["vh"], 2) if r.get("vh") is not None else None, "orbit": r.get("orbit")} for r in q["s1"]]
    return {**base, "ee_status": "completed", "message": None if (s2 or s1) else "NO DATA AVAILABLE for this farm in the requested range",
            "sentinel2": sorted(s2, key=lambda x: x["acquired"]), "sentinel1": sorted(s1, key=lambda x: x["acquired"])}


# ---------------- weather (CHIRPS + ERA5-Land) ----------------
CHIRPS, ERA5 = "UCSB-CHG/CHIRPS/DAILY", "ECMWF/ERA5_LAND/DAILY_AGGR"


def _weather(geojson: dict) -> dict:
    import ee
    gee._init()
    pt = ee.Geometry(geojson).centroid(1)

    def latest(ds):
        return ee.Date(ee.ImageCollection(ds).aggregate_max("system:time_start"))
    lc, le = latest(CHIRPS), latest(ERA5)
    out = {"chirps_latest": lc.format("YYYY-MM-dd").getInfo(), "era5_latest": le.format("YYYY-MM-dd").getInfo()}

    def window(ds, band, end, days, yrs_back, scale, red):
        e = end.advance(-yrs_back, "year").advance(1, "day")
        col = ee.ImageCollection(ds).filterDate(e.advance(-days, "day"), e).select(band)
        img = col.sum() if red == "sum" else col.mean()
        return img.reduceRegion(ee.Reducer.mean(), pt, scale).get(band)
    c_cur = window(CHIRPS, "precipitation", lc, 90, 0, 5566, "sum")
    c_base = [window(CHIRPS, "precipitation", lc, 90, y, 5566, "sum") for y in range(1, 6)]
    e_sm = window(ERA5, "volumetric_soil_water_layer_1", le, 30, 0, 11132, "mean")
    e_sm_base = [window(ERA5, "volumetric_soil_water_layer_1", le, 30, y, 11132, "mean") for y in range(1, 6)]
    e_tmax = window(ERA5, "temperature_2m_max", le, 30, 0, 11132, "mean")
    e_pr = window(ERA5, "total_precipitation_sum", le, 30, 0, 11132, "sum")
    v = ee.Dictionary({"c_cur": c_cur, "c_base": c_base, "e_sm": e_sm, "e_sm_base": e_sm_base, "e_tmax": e_tmax, "e_pr": e_pr}).getInfo()
    mean = lambda xs: (sum(x for x in xs if x is not None) / len([x for x in xs if x is not None])) if any(x is not None for x in xs) else None
    cb, sb = mean(v["c_base"]), mean(v["e_sm_base"])
    out.update({
        "chirps": {"dataset": CHIRPS, "kind": "Observed (satellite+gauge estimate, ~5.5 km pixel at farm centroid)", "window_days": 90, "window_end": out["chirps_latest"],
                   "rain_mm": round(v["c_cur"], 1) if v["c_cur"] is not None else None, "baseline_mm_5yr_same_window": round(cb, 1) if cb else None,
                   "deviation_pct": round((v["c_cur"] - cb) / cb * 100, 1) if cb and v["c_cur"] is not None else None},
        "era5_land": {"dataset": ERA5, "kind": "Reanalysis (historical model-based, ~11 km pixel; not a forecast)", "window_days": 30, "window_end": out["era5_latest"],
                      "tmax_mean_c": round(v["e_tmax"] - 273.15, 1) if v["e_tmax"] is not None else None, "precip_mm": round(v["e_pr"] * 1000, 1) if v["e_pr"] is not None else None,
                      "soil_moisture_m3m3": round(v["e_sm"], 3) if v["e_sm"] is not None else None, "soil_moisture_baseline_5yr": round(sb, 3) if sb else None,
                      "soil_moisture_deviation_pct": round((v["e_sm"] - sb) / sb * 100, 1) if sb and v["e_sm"] is not None else None}})
    return out


async def _farm_for(farm_id: str, user: dict) -> dict:
    farm = await db.farms.find_one({"id": farm_id}, NOPID)
    if not farm or not farm.get("geometry"):
        raise HTTPException(404, "Farm or its saved polygon not found")
    await pilot_access(user, farm)
    return farm


async def weather_data(farm: dict, refresh: bool = False) -> dict:
    key = hashlib.sha1(json.dumps([farm["id"], "weather", farm["geometry"]], sort_keys=True).encode()).hexdigest()
    hit = None if refresh else await db.gee_weather.find_one({"key": key}, NOPID)
    if hit and hit["saved_at"][:10] == date.today().isoformat():
        return {**hit["result"], "provenance": "cached", "cached_at": hit["saved_at"]}
    try:
        r = await asyncio.wait_for(asyncio.to_thread(_weather, farm["geometry"]), timeout=90)
    except Exception as ex:
        msg = str(ex).replace(gee.key_json or "\0", "[redacted]").replace(gee.account or "\0", "[service-account]")[:200]
        return {"provenance": "error", "message": f"NO WEATHER DATA: Earth Engine request failed ({ex.__class__.__name__}): {msg}"}
    r = {**r, "retrieved_at": now_iso(), "farm_id": farm["id"]}
    await db.gee_weather.update_one({"key": key}, {"$set": {"key": key, "farm_id": farm["id"], "result": r, "saved_at": now_iso()}}, upsert=True)
    return {**r, "provenance": "genuine"}


@router.get("/farms/{farm_id}/gee-weather")
async def gee_weather(farm_id: str, user=Depends(INST)):
    return await weather_data(await _farm_for(farm_id, user))


# ---------------- AI analysis from real measurements ----------------
def _med(xs):
    xs = sorted(xs)
    return xs[len(xs) // 2] if xs else None


async def run_analysis(farm: dict, user: dict) -> dict:
    end, start = (date.today() + timedelta(days=1)).isoformat(), (date.today() - timedelta(days=365)).isoformat()
    key = hashlib.sha1(json.dumps([farm["id"], "hist", start[:7], farm["geometry"]], sort_keys=True).encode()).hexdigest()
    hit = await db.gee_history_cache.find_one({"key": key}, NOPID)
    if hit and hit["saved_at"][:10] == date.today().isoformat():
        q = hit["result"]
    else:
        try:
            q = await asyncio.wait_for(asyncio.to_thread(_history, farm["geometry"], start, end), timeout=120)
        except Exception as ex:
            raise HTTPException(503, f"Earth Engine request failed ({ex.__class__.__name__}). No analysis was produced.")
        await db.gee_history_cache.update_one({"key": key}, {"$set": {"key": key, "farm_id": farm["id"], "result": q, "saved_at": now_iso()}}, upsert=True)
    iso = lambda t: datetime.fromtimestamp(t / 1000, timezone.utc).date().isoformat()
    s2 = sorted([{"d": iso(r["t"]), "ndvi": r["mean"], "cloud": r["cloud"]} for r in q["s2"] if r.get("total") and r.get("valid") and r["valid"] / r["total"] >= MIN_VALID_FRACTION and r.get("mean") is not None], key=lambda x: x["d"])
    s1 = sorted([{"d": iso(r["t"]), "vv": r["vv"], "vh": r["vh"]} for r in q["s1"] if r.get("vv") is not None], key=lambda x: x["d"])
    w = await weather_data(farm)
    wx_ok = w.get("provenance") in ("genuine", "cached")
    lim = ["Sentinel-2 is 10 m resolution; small parcels contain few pixels and field edges mix with neighbouring land.",
           "NDVI changes with crop growth stage and sowing date; a lower NDVI is not by itself proof of damage.",
           "CHIRPS (~5.5 km) and ERA5-Land (~11 km) describe the surrounding area, not rain measured on the parcel.",
           "Sentinel-1 values mix ascending and descending passes; backscatter also responds to soil moisture and crop structure.",
           "This is a risk indicator for field verification only - not a determination of crop loss, disease, land ownership or insurance eligibility."]
    a = {"id": new_id(), "farm_id": farm["id"], "farmer_id": farm["farmer_id"], "survey_no": farm.get("survey_no"), "area_ha": farm.get("area_ha"),
         "boundary_type": farm.get("boundary_type_label"), "generated_at": now_iso(), "sources": [S2_DATASET, "COPERNICUS/S1_GRD", CHIRPS, ERA5], "limitations": lim,
         "counts": {"sentinel2_usable": len(s2), "sentinel1": len(s1)}}
    if wx_ok and s2 and w["chirps"].get("window_end") and w["chirps"]["window_end"] < s2[-1]["d"]:
        lag = (date.fromisoformat(s2[-1]["d"]) - date.fromisoformat(w["chirps"]["window_end"])).days
        if lag > 20:
            lim.insert(0, f"CHIRPS rainfall data ends {w['chirps']['window_end']}, {lag} days before the latest NDVI observation; rainfall comparison covers an earlier period.")
    if len(s2) < 3:
        a.update(risk="Insufficient Data", risk_score=None, confidence=20, anomaly="Fewer than 3 usable Sentinel-2 acquisitions in the last 12 months", evidence=[],
                 recommended="Wait for more cloud-free acquisitions or arrange a field visit.", ndvi=None, weather=w if wx_ok else None)
    else:
        last, prev = s2[-1], s2[:-1][-5:]
        base = sum(p["ndvi"] for p in prev) / len(prev)
        dec = (base - last["ndvi"]) / base * 100 if base > 0 else 0
        ev, score, flags = [f"Latest usable Sentinel-2 NDVI {last['ndvi']:.3f} on {last['d']} vs mean {base:.3f} of previous {len(prev)} usable acquisitions ({-dec:+.1f}% change)."], 0, []
        if base < 0.25:
            ev.append(f"Baseline NDVI {base:.3f} is very low (bare/fallow land or no active crop), so vegetation-decline flags are not applied.")
            dec = 0
        if dec >= 30: score += 2; flags.append("Marked vegetation decline")
        elif dec >= 15: score += 1; flags.append("Moderate vegetation decline")
        radar = None
        if len(s1) >= 3:
            lv, pv = s1[-1], _med([x["vv"] for x in s1[:-1]])
            radar = {"latest_vv_db": round(lv["vv"], 2), "latest_vh_db": round(lv["vh"], 2) if lv["vh"] is not None else None, "date": lv["d"], "median_previous_vv_db": round(pv, 2), "delta_vv_db": round(lv["vv"] - pv, 2)}
            ev.append(f"Sentinel-1 VV {radar['latest_vv_db']} dB on {lv['d']} vs median {radar['median_previous_vv_db']} dB ({radar['delta_vv_db']:+.2f} dB).")
            if lv["vv"] < -18 or lv["vv"] - pv <= -3: score += 1; flags.append("Radar backscatter drop consistent with possible surface water")
        rain = None
        stale = bool(wx_ok and w["chirps"].get("window_end") and (date.fromisoformat(last["d"]) - date.fromisoformat(w["chirps"]["window_end"])).days > 30)
        if wx_ok and w["chirps"].get("deviation_pct") is not None and not stale:
            rain = w["chirps"]["deviation_pct"]
            ev.append(f"CHIRPS observed rainfall {w['chirps']['rain_mm']} mm in 90 days to {w['chirps']['window_end']} vs 5-year same-window mean {w['chirps']['baseline_mm_5yr_same_window']} mm ({rain:+.1f}%).")
            sm = w["era5_land"].get("soil_moisture_deviation_pct")
            if sm is not None:
                ev.append(f"ERA5-Land reanalysis soil moisture {w['era5_land']['soil_moisture_m3m3']} m3/m3 ({sm:+.1f}% vs 5-year mean), mean daily max {w['era5_land']['tmax_mean_c']} C.")
            if rain <= -25 and (dec >= 10 or (sm is not None and sm <= -15)): score += 1; flags.append("Possible drought stress (rainfall deficit with vegetation/soil-moisture decline)")
            if rain >= 40 and dec >= 10: score += 1; flags.append("Possible excess-water stress (rainfall surplus with vegetation decline)")
        if stale:
            ev.append(f"CHIRPS rainfall ends {w['chirps']['window_end']} (more than 30 days before the latest NDVI), so rainfall-based flags were not applied.")
        series = [{"date": x["d"], "ndvi": round(x["ndvi"], 3)} for x in s2]
        conf = min(85, 40 + min(len(s2), 10) * 4 + (8 if len(s1) >= 3 else 0) + (8 if rain is not None else 0))
        risk = "High" if score >= 3 else "Moderate" if score >= 1 else "Low"
        a.update(risk=risk, risk_score=score, confidence=conf, anomaly="; ".join(flags) or "No anomaly detected in the retrieved measurements", evidence=ev,
                 ndvi={"latest": round(last["ndvi"], 3), "latest_date": last["d"], "baseline_mean": round(base, 3), "change_pct": round(-dec, 1), "series": series},
                 radar=radar, weather=w if wx_ok else None,
                 recommended="Field verification recommended within 7 days: inspect crop condition and water status." if risk in ("Moderate", "High") else "No urgent action. Continue routine monitoring.")
    health = {"Low": "Normal", "Moderate": "Moderate Stress", "High": "Severe Stress", "Insufficient Data": "Insufficient Data"}[a["risk"]]
    await db.ai_analyses.insert_one(dict(a))
    await db.farms.update_one({"id": farm["id"]}, {"$set": {"health": {"category": health, "health_score": None, "ndvi": (a.get("ndvi") or {}).get("latest"),
                                                                       "source": "AI analysis from genuine Earth Engine observations", "at": a["generated_at"]}}})
    await audit(user, "run_ai_analysis", "farm", farm["id"], a["risk"])
    return a


@router.post("/farms/{farm_id}/ai-analysis")
async def ai_analysis(farm_id: str, user=Depends(require("insurance", "bank", "government"))):
    return await run_analysis(await _farm_for(farm_id, user), user)


@router.get("/farms/{farm_id}/ai-analysis")
async def ai_analysis_last(farm_id: str, user=Depends(INST)):
    await _farm_for(farm_id, user)
    return await db.ai_analyses.find_one({"farm_id": farm_id}, NOPID, sort=[("generated_at", -1)]) or {"message": "No analysis run yet"}
