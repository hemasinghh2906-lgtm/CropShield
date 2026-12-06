from collections import Counter, defaultdict
from statistics import mean

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import db, audit, find, now_iso, one, require
from engine import ai_summary, satellite_status, weather_for
from notify import SendIn, send
from registry import register_farmer
from scope import text_query

router = APIRouter(prefix="/api/gov", tags=["government"])
GOV = require("government")


async def _village_risk(v, rain, farms):
    dev = rain.get("deviation_pct", 0) if rain else 0
    cats = Counter(f.get("health", {}).get("category") for f in farms)
    drought = "High" if dev <= -30 else "Moderate" if dev <= -20 else "Low"
    flood = "High" if dev >= 40 else "Moderate" if dev >= 25 else "Low"
    return {"drought": drought, "flood": flood, "deviation_pct": dev, "stressed": cats["Moderate Stress"] + cats["Severe Stress"]}


@router.get("/overview")
async def overview(user=Depends(GOV)):
    villages = await find("villages", {}, ("name", 1))
    farmers = await find("farmers", {})
    farms = await find("farms", {})
    rains = {r["village_id"]: r for r in await find("rainfall_records", {})}
    vrows, env_alerts = [], []
    for v in villages:
        vf = [f for f in farms if f.get("village_id") == v["id"]]
        risk = await _village_risk(v, rains.get(v["id"]), vf)
        nd = [f["health"]["ndvi"] for f in vf if f.get("health", {}).get("ndvi")]
        vrows.append({"village_id": v["id"], "village": v["name"], "taluka": v["taluka"], "farms": len(vf),
                      "farmers": sum(1 for x in farmers if x.get("village_id") == v["id"]), "area_ha": round(sum(f["area_ha"] for f in vf), 2),
                      "avg_ndvi": round(mean(nd), 3) if nd else None, **risk, "lat": v["lat"], "lon": v["lon"]})
        if risk["drought"] != "Low":
            env_alerts.append({"village": v["name"], "type": "Drought risk", "level": risk["drought"],
                               "detail": f"Rainfall {risk['deviation_pct']:+d}% vs normal (demo record)", "basis": "Historical rainfall + NDVI"})
        if risk["flood"] != "Low":
            env_alerts.append({"village": v["name"], "type": "Flood risk", "level": risk["flood"],
                               "detail": f"Rainfall {risk['deviation_pct']:+d}% vs normal (demo record)", "basis": "Historical rainfall + Sentinel-1"})
        if risk["stressed"] >= 2:
            env_alerts.append({"village": v["name"], "type": "Vegetation decline", "level": "Moderate",
                               "detail": f"{risk['stressed']} farms show crop stress", "basis": "Sentinel-2 NDVI (AI indicator)"})
    pipeline = [{"$match": {"usable": True, "ndvi": {"$ne": None}}},
                {"$lookup": {"from": "farms", "localField": "farm_id", "foreignField": "id", "as": "farm"}}, {"$unwind": "$farm"},
                {"$group": {"_id": {"m": {"$substr": ["$acquired", 0, 7]}, "v": "$farm.village"}, "ndvi": {"$avg": "$ndvi"}}}]
    trend = defaultdict(dict)
    async for r in db.satellite_observations.aggregate(pipeline):
        trend[r["_id"]["m"]][r["_id"]["v"]] = round(r["ndvi"], 3)
    cond = Counter(f.get("health", {}).get("category") for f in farms)
    talukas = defaultdict(list)
    for f in farms:
        if f.get("health", {}).get("ndvi"):
            talukas[f["taluka"]].append(f["health"]["ndvi"])
    fmap = {x["id"]: x for x in farmers}

    def frow(f):
        return {"farm_id": f["id"], "farmer": fmap.get(f["farmer_id"], {}).get("name"), "farmer_id": f["farmer_id"],
                "village": f["village"], "crop": f["crop"], "area_ha": f["area_ha"], "health": f.get("health", {}).get("category")}
    lists = {
        "farmers": [{"farmer_id": x["id"], "farmer": x["name"], "village": x["village"], "taluka": x.get("taluka"), "language": x["language"]} for x in farmers],
        "villages": vrows, "area": [frow(f) for f in farms if f.get("monitored")],
        "attention": [frow(f) for f in farms if f.get("health", {}).get("category") not in ("Healthy", "Normal")],
        "conditions": [{"category": k, "farms": v} for k, v in cond.items()],
        "drought": [v for v in vrows if v["drought"] != "Low"], "flood": [v for v in vrows if v["flood"] != "Low"], "env_alerts": env_alerts,
    }
    stats = {k: len(v) for k, v in lists.items()}
    stats["area"] = round(sum(f["area_ha"] for f in farms if f.get("monitored")), 1)
    return {"stats": stats, "lists": lists,
            "trend": [{"month": m, **vals} for m, vals in sorted(trend.items())],
            "conditions": [{"name": k, "value": v} for k, v in cond.items()],
            "talukas": [{"taluka": t, "avg_ndvi": round(mean(v), 3), "farms": len(v)} for t, v in sorted(talukas.items())],
            "map": [{**frow(f), "geometry": f["geometry"], "centroid": f["centroid"]} for f in farms], "village_rows": vrows}


class GovFarmerIn(BaseModel):
    name: str
    reference_id: str | None = None
    village_id: str
    gram_panchayat: str | None = None
    survey_no: str | None = None
    land_area_ha: float | None = None
    crop: str | None = None
    language: str = "mr"
    mobile: str | None = None
    client_ref: str | None = None


@router.post("/farmers")
async def register(body: GovFarmerIn, user=Depends(GOV)):
    if body.land_area_ha is not None and not 0.01 <= body.land_area_ha <= 200:
        raise HTTPException(400, "Land area must be between 0.01 and 200 hectares")
    f = await register_farmer(body.model_dump(), user)
    await audit(user, "register_farmer", "farmer", f["id"])
    return f


@router.get("/farmers")
async def recent_farmers(user=Depends(GOV)):
    return await find("farmers", {"registered_by": user["institution_id"]}, ("registered_at", -1), 15)


@router.get("/land/search")
async def land_search(taluka: str = "", village: str = "", gram_panchayat: str = "", survey: str = "", farmer_id: str = "", q: str = "",
                      user=Depends(GOV)):
    fq = {}
    if taluka:
        fq["taluka"] = taluka
    if village:
        fq["village"] = village
    if gram_panchayat:
        fq["gram_panchayat"] = {"$regex": gram_panchayat, "$options": "i"}
    if survey:
        fq["survey_no"] = {"$regex": survey, "$options": "i"}
    if farmer_id:
        fq["farmer_id"] = farmer_id.strip().upper()
    if q:
        fq.update(text_query(q, ["id", "village", "survey_no", "farmer_id"]))
    farms = await find("farms", fq)
    ver = {r["farm_id"]: r for r in await find("land_verification_records", {"farm_id": {"$in": [f["id"] for f in farms]}})}
    names = {x["id"]: x["name"] for x in await find("farmers", {"id": {"$in": [f["farmer_id"] for f in farms]}})}
    return [{**f, "farmer_name": names.get(f["farmer_id"]), "verification": ver.get(f["id"])} for f in farms]


class VerifyIn(BaseModel):
    status: str
    remark: str | None = None


@router.patch("/land/{farm_id}")
async def verify(farm_id: str, body: VerifyIn, user=Depends(GOV)):
    if body.status not in ("Verified", "Further Verification Required", "Pending"):
        raise HTTPException(400, "Invalid verification status")
    rec = await one("land_verification_records", {"farm_id": farm_id})
    if not rec:
        raise HTTPException(404, "No land record for this farm")
    op = {"$set": {"status": body.status, "verified_by": user["employee_id"], "verified_at": now_iso()}}
    if body.remark:
        op["$push"] = {"remarks": {"text": body.remark, "by": user["employee_id"], "at": now_iso()}}
    await db.land_verification_records.update_one({"farm_id": farm_id}, op)
    await audit(user, "land_verification", "farm", farm_id, body.status)
    return await one("land_verification_records", {"farm_id": farm_id})


@router.get("/village/search")
async def village_search(q: str = "", user=Depends(GOV)):
    return await find("villages", text_query(q, ["name", "gram_panchayat", "taluka", "district"]), ("name", 1))


async def _village_analysis(vid: str):
    v = await one("villages", {"id": vid})
    if not v:
        raise HTTPException(404, "Village not found")
    farms = await find("farms", {"village_id": vid})
    rain = await one("rainfall_records", {"village_id": vid})
    obs = await find("satellite_observations", {"farm_id": {"$in": [f["id"] for f in farms]}}, ("acquired", 1), 5000)
    risk = await _village_risk(v, rain, farms)
    by_src = defaultdict(list)
    for o in obs:
        by_src[o["source"]].append(o)
    acq = {}
    for src, rows in by_src.items():
        dates = sorted({o["acquired"] for o in rows})
        acq[src] = {"acquisitions": len(dates), "latest": dates[-1], "first": dates[0], "dataset": rows[0]["dataset"],
                    "usable": len({o["acquired"] for o in rows if o.get("usable")}),
                    "avg_cloud": round(mean([o["cloud_pct"] for o in rows if o.get("cloud_pct") is not None]), 1) if src != "Sentinel-1" else None}
    s2 = [o for o in obs if o.get("ndvi") is not None]
    monthly = defaultdict(list)
    for o in s2:
        monthly[o["acquired"][:7]].append(o["ndvi"])
    ndvi_series = [{"month": m, "ndvi": round(mean(v_), 3)} for m, v_ in sorted(monthly.items())]
    s1 = [o for o in obs if o["source"] == "Sentinel-1"]
    water_farms = len({o["farm_id"] for o in s1 if o["vv_db"] <= -17})
    early = mean([x["ndvi"] for x in ndvi_series[:1]]) if ndvi_series else None
    late = ndvi_series[-1]["ndvi"] if ndvi_series else None
    weather = await weather_for(v["lat"], v["lon"])
    cats = Counter(f.get("health", {}).get("category") for f in farms)
    anomalies = []
    if water_farms:
        anomalies.append(f"Sentinel-1 shows low radar backscatter (possible surface water) on {water_farms} farm(s)")
    if early and late and (early - late) / early > 0.15:
        anomalies.append(f"Village mean NDVI fell {((early - late) / early * 100):.0f}% since {ndvi_series[0]['month']}")
    if risk["stressed"]:
        anomalies.append(f"{risk['stressed']} farm(s) classified as Moderate/Severe stress")
    predictions = []
    if risk["drought"] != "Low":
        predictions.append({"type": "AI prediction", "text": f"Potential drought conditions ({risk['drought']} risk) - below-normal rainfall and vegetation decline"})
    if risk["flood"] != "Low":
        predictions.append({"type": "AI prediction", "text": f"Potential flood / waterlogging conditions ({risk['flood']} risk)"})
    if risk["stressed"]:
        predictions.append({"type": "AI prediction", "text": f"{risk['stressed']} agricultural area(s) require inspection"})
    for r in (weather.get("forecast_risks") or []) if weather.get("available") else []:
        predictions.append({"type": "Weather forecast", "text": r})
    summary = (f"{v['name']} ({v['taluka']} taluka) has {len(farms)} monitored farms covering {sum(f['area_ha'] for f in farms):.1f} ha. "
               f"Mean NDVI moved from {early or 0:.2f} to {late or 0:.2f}. Seasonal rainfall is {risk['deviation_pct']:+d}% vs normal "
               f"(demonstration record). Drought risk: {risk['drought']}; flood risk: {risk['flood']}. "
               f"{'Field inspection is recommended for stressed parcels.' if risk['stressed'] else 'No parcels currently need inspection.'}")
    return {"village": v, "farms": farms, "rainfall": rain, "weather": weather, "risk": risk, "acquisitions": acq,
            "crop_distribution": [{"crop": c, "farms": n, "area_ha": round(sum(f["area_ha"] for f in farms if f["crop"] == c), 2)}
                                  for c, n in Counter(f["crop"] for f in farms).items()],
            "health_distribution": [{"name": k, "value": n} for k, n in cats.items()], "ndvi_series": ndvi_series,
            "surface_water_farms": water_farms, "anomalies": anomalies or ["No environmental anomalies detected"],
            "historical": {"early_month": ndvi_series[0]["month"] if ndvi_series else None, "early_ndvi": early,
                           "late_month": ndvi_series[-1]["month"] if ndvi_series else None, "late_ndvi": late},
            "predictions": predictions, "rule_summary": summary, "satellite": satellite_status()}


@router.get("/village/{vid}")
async def village(vid: str, user=Depends(GOV)):
    return await _village_analysis(vid)


@router.post("/village/{vid}/ai-summary")
async def village_ai(vid: str, user=Depends(GOV)):
    a = await _village_analysis(vid)
    facts = {"village": a["village"]["name"], "farms": len(a["farms"]), "risk": a["risk"], "historical": a["historical"],
             "anomalies": a["anomalies"], "crops": a["crop_distribution"], "forecast_risks": a["weather"].get("forecast_risks"),
             "data_mode": "synthetic demonstration satellite values; live Open-Meteo weather"}
    try:
        return {"summary": await ai_summary("village", vid, facts), "model": "Claude Sonnet 5.5"}
    except Exception as e:
        raise HTTPException(503, f"AI summary unavailable right now ({e.__class__.__name__})")


@router.get("/alerts")
async def gov_alerts(user=Depends(GOV)):
    ov = await overview(user)
    ver = await find("land_verification_records", {"verified_at": {"$exists": True}}, ("verified_at", -1), 10)
    regs = await find("farmers", {"registered_at": {"$gte": "2026"}}, ("registered_at", -1), 10)
    system = ([{"type": "Land verification", "text": f"{r['farm_id']} marked {r['status']} by {r.get('verified_by')}", "at": r["verified_at"]} for r in ver]
              + [{"type": "Farmer registration", "text": f"{r['name']} registered ({r['id']}, {r['village']})", "at": r["registered_at"]} for r in regs])
    return {"regional": ov["lists"]["env_alerts"], "village_updates": ov["village_rows"],
            "system": sorted(system, key=lambda x: x["at"], reverse=True)[:15]}


class AdvisoryIn(BaseModel):
    village_id: str
    template: str
    language: str
    channels: list[str]
    message: str = ""


@router.post("/advisory")
async def advisory(body: AdvisoryIn, user=Depends(GOV)):
    v = await one("villages", {"id": body.village_id})
    if not v:
        raise HTTPException(404, "Village not found")
    farmers = await find("farmers", {"village_id": v["id"]})
    if not farmers:
        raise HTTPException(400, "No registered farmers in this village")
    out = []
    for f in farmers:
        lang = body.language if body.language != "preferred" else f["language"]
        out.append(await send(SendIn(farmer_id=f["id"], template=body.template, language=lang, channels=body.channels,
                                     context={"village": v["name"], "message": body.message or "Please follow the advisory."}), user))
    delivered = sum(1 for n in out if any(n.get(f"{c}_status") in ("Delivered", "Completed") for c in n["channels"]))
    return {"sent": len(out), "delivered": delivered, "failed": len(out) - delivered, "village": v["name"]}
