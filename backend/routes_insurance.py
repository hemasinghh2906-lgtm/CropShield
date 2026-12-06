import random
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import db, NOPID, audit, find, new_id, now_iso, one, require
from engine import analyze, gee, S1_DATASET, S2_DATASET
from routes_gee import genuine_observation, valid_polygon
from registry import register_farmer, save_farm
from scope import insurance_farmer_ids, search_farms, text_query
from seed import damage_category

router = APIRouter(prefix="/api/insurance", tags=["insurance"])
INS = require("insurance")
PENDING = ["Draft", "Submitted", "Under Review", "Additional Verification Required"]
APPROVED = ["Approved", "Payment Initiated", "Payment Completed"]


async def _names(ids):
    return {f["id"]: f for f in await find("farmers", {"id": {"$in": list(ids)}})}


@router.get("/overview")
async def overview(user=Depends(INS)):
    inst = user["institution_id"]
    pols = await find("insurance_policies", {"institution_id": inst})
    farm_ids = [p["farm_id"] for p in pols]
    farms = await find("farms", {"id": {"$in": farm_ids}})
    claims = await find("insurance_claims", {"institution_id": inst}, ("submitted_at", -1))
    pays = await find("payment_records", {"institution_id": inst})
    names = await _names({p["farmer_id"] for p in pols})
    farm_map = {f["id"]: f for f in farms}

    def frow(f):
        return {"farm_id": f["id"], "farmer": names.get(f["farmer_id"], {}).get("name"), "farmer_id": f["farmer_id"],
                "village": f["village"], "crop": f["crop"], "area_ha": f["area_ha"], "health": f.get("health", {}).get("category")}

    def crow(c):
        return {"claim_id": c["id"], "farmer": names.get(c["farmer_id"], {}).get("name"), "farm_id": c["farm_id"],
                "village": farm_map.get(c["farm_id"], {}).get("village"), "crop": farm_map.get(c["farm_id"], {}).get("crop"), "damage_category": c["damage_category"],
                "status": c["status"], "priority": c.get("priority"), "amount": c.get("approved_amount") or c["amount"]}
    healthy = [f for f in farms if f.get("health", {}).get("category") in ("Healthy", "Normal")]
    attention = [f for f in farms if f not in healthy]
    awaiting = [c for c in claims if c["status"] in ("Approved", "Payment Initiated")]
    lists = {
        "insured_farmers": [{"farmer_id": i, "farmer": n["name"], "village": n["village"], "language": n["language"],
                             "farms": sum(1 for p in pols if p["farmer_id"] == i)} for i, n in names.items()],
        "insured_farms": [{**frow(farm_map[p["farm_id"]]), "policy_no": p["policy_no"], "sum_insured": p["sum_insured"]} for p in pols if p["farm_id"] in farm_map],
        "monitored_plots": [frow(f) for f in farms if f.get("monitored")],
        "healthy_farms": [frow(f) for f in healthy], "attention_farms": [frow(f) for f in attention],
        "pending_claims": [crow(c) for c in claims if c["status"] in PENDING],
        "approved_claims": [crow(c) for c in claims if c["status"] in APPROVED],
        "rejected_claims": [crow(c) for c in claims if c["status"] == "Rejected"],
        "payments_pending": [crow(c) for c in awaiting],
        "compensation_processed": [crow(c) for c in claims if c["status"] == "Payment Completed"],
    }
    stats = {k: len(v) for k, v in lists.items()}
    stats["compensation_processed_amount"] = sum(p["amount"] for p in pays if p["status"] == "Completed")
    months = Counter(c["submitted_at"][:7] for c in claims)
    by_month = [{"month": m, "submitted": months[m],
                 "approved": sum(1 for c in claims if c["submitted_at"][:7] == m and c["status"] in APPROVED),
                 "pending": sum(1 for c in claims if c["submitted_at"][:7] == m and c["status"] in PENDING)} for m in sorted(months)]
    comp = Counter()
    for c in claims:
        if c["status"] in APPROVED:
            comp[farm_map.get(c["farm_id"], {}).get("village", "Other")] += c.get("approved_amount") or 0
    return {
        "stats": stats, "lists": lists,
        "charts": {"status": [{"name": k, "value": v} for k, v in Counter(c["status"] for c in claims).items()],
                   "category": [{"name": k, "value": v} for k, v in Counter(c["damage_category"] for c in claims).items()],
                   "monthly": by_month, "compensation": [{"village": k, "amount": v} for k, v in comp.items()]},
        "attention_claims": sorted(lists["pending_claims"], key=lambda c: (c["priority"] != "High", c["status"])),
        "map": [{**frow(f), "geometry": f["geometry"], "centroid": f["centroid"]} for f in farms],
    }


@router.get("/farmers")
async def farmers(q: str = "", village: str = "", user=Depends(INS)):
    allowed = await insurance_farmer_ids(user["institution_id"])
    rows = await search_farms(q, allowed)
    with_farm = set(await db.farms.distinct("farmer_id", {"farmer_id": {"$in": list(allowed)}}))
    bare = await find("farmers", {"id": {"$in": list(allowed - with_farm)}, **text_query(q, ["name", "id", "village"])})
    out = [{"farmer_id": r["farmer_id"], "farmer_name": r["farmer_name"], "farm_id": r["id"], "village": r["village"],
            "crop": r["crop"], "area_ha": r["area_ha"]} for r in rows]
    out += [{"farmer_id": f["id"], "farmer_name": f["name"], "farm_id": None, "village": f["village"], "crop": "Farm not yet mapped",
             "area_ha": None} for f in bare]
    return [r for r in out if not village or r["village"] == village]


@router.get("/farmer-list")
async def farmer_list(q: str = "", user=Depends(INS)):
    allowed = await insurance_farmer_ids(user["institution_id"])
    rows = await find("farmers", {"id": {"$in": list(allowed)}, "data_class": {"$ne": "pilot"}, **text_query(q, ["name", "id", "village"])}, ("name", 1), 40)
    vil = {v["id"]: v for v in await find("villages", {})}
    return [{"id": f["id"], "name": f["name"], "village": f["village"], "language": f["language"],
             "lat": vil[f["village_id"]]["lat"], "lon": vil[f["village_id"]]["lon"]} for f in rows]


@router.get("/farmers/{fid}")
async def farmer_profile(fid: str, user=Depends(INS)):
    if fid not in await insurance_farmer_ids(user["institution_id"]):
        raise HTTPException(403, "This farmer is not linked to your institution")
    return {"farmer": await one("farmers", {"id": fid}), "farms": await find("farms", {"farmer_id": fid}),
            "policies": await find("insurance_policies", {"farmer_id": fid, "institution_id": user["institution_id"]}),
            "claims": await find("insurance_claims", {"farmer_id": fid, "institution_id": user["institution_id"]})}


class FarmerIn(BaseModel):
    name: str
    reference_id: str | None = None
    village_id: str
    mobile: str | None = None
    language: str = "mr"
    client_ref: str | None = None


@router.post("/farmers")
async def create_farmer(body: FarmerIn, user=Depends(INS)):
    f = await register_farmer(body.model_dump(), user)
    await audit(user, "register_farmer", "farmer", f["id"])
    return f


class FarmIn(BaseModel):
    farmer_id: str
    geometry: dict
    survey_no: str | None = None
    crop: str | None = None
    village_id: str | None = None
    farm_id: str | None = None
    create_policy: bool = True
    client_ref: str | None = None


@router.post("/farms")
async def create_farm(body: FarmIn, user=Depends(INS)):
    if body.farmer_id not in await insurance_farmer_ids(user["institution_id"]):
        raise HTTPException(403, "Register or select a farmer linked to your institution")
    res = await save_farm(body.model_dump(), user)
    await audit(user, "save_boundary", "farm", res["farm_id"], f"{res['area_ha']} ha")
    return res


@router.get("/mapping/search")
async def mapping_search(q: str, user=Depends(INS)):
    vills = await find("villages", text_query(q, ["name", "taluka", "gram_panchayat"]))
    farms = await find("farms", {**text_query(q, ["survey_no", "id"]), "data_class": {"$ne": "pilot"}}, limit=20)
    return ([{"type": "village", "label": f"{v['name']} ({v['taluka']}, {v['gram_panchayat']})", "lat": v["lat"], "lon": v["lon"]} for v in vills]
            + [{"type": "parcel", "label": f"{f['survey_no']} - {f['id']} ({f['village']})", "lat": f["centroid"][0],
                "lon": f["centroid"][1], "farm_id": f["id"]} for f in farms])


@router.get("/search")
async def sat_search(q: str = "", data_class: str = "", user=Depends(INS)):
    rows = await search_farms(q, await insurance_farmer_ids(user["institution_id"]))
    if data_class in ("pilot", "demo"):
        rows = [r for r in rows if (r.get("data_class") or "demo") == data_class]
    return [{"data_class": r.get("data_class") or "demo", "farm_id": r["id"], "farmer_id": r["farmer_id"], "farmer_name": r["farmer_name"], "village": r["village"],
             "crop": r["crop"], "area_ha": r["area_ha"], "health": r.get("health", {}).get("category")} for r in rows[:60]]


# ---------- Monitoring schedules ----------
class ScheduleIn(BaseModel):
    farm_id: str
    start_date: str
    duration: str
    frequency_days: int
    assigned_to: str


@router.get("/monitoring")
async def schedules(user=Depends(INS)):
    rows = await find("monitoring_schedules", {"institution_id": user["institution_id"]}, ("next_check", 1))
    names = await _names({r["farmer_id"] for r in rows})
    return [{**r, "farmer_name": names.get(r["farmer_id"], {}).get("name")} for r in rows]


@router.post("/monitoring")
async def create_schedule(body: ScheduleIn, user=Depends(INS)):
    if body.duration not in ("30 days", "60 days", "90 days", "120 days", "Full crop season") or body.frequency_days not in (5, 7, 14, 30):
        raise HTTPException(400, "Invalid duration or frequency")
    farm = await db.farms.find_one({"id": body.farm_id}, NOPID)
    if not farm or farm["farmer_id"] not in await insurance_farmer_ids(user["institution_id"]):
        raise HTTPException(404, "Farm not found in your institution")
    if await db.monitoring_schedules.find_one({"farm_id": farm["id"], "institution_id": user["institution_id"], "status": "Active"}):
        raise HTTPException(409, f"{farm['id']} already has an active monitoring schedule")
    try:
        start = date.fromisoformat(body.start_date)
    except ValueError:
        raise HTTPException(400, "Start date must be YYYY-MM-DD")
    doc = {"id": new_id(), "institution_id": user["institution_id"], "farm_id": farm["id"], "farmer_id": farm["farmer_id"],
           "crop": farm["crop"], "start_date": body.start_date, "duration": body.duration, "frequency_days": body.frequency_days,
           "assigned_to": body.assigned_to, "next_check": max(start, date.today()).isoformat(), "last_check": None,
           "status": "Active", "runs": [], "created_at": now_iso()}
    await db.monitoring_schedules.insert_one(dict(doc))
    return doc


def _demo_acquisitions(farm, last_s2, last_s1, last_ndvi):
    today, out, r = date.today(), [], random.Random()
    drift = {"severe": -0.04, "moderate": -0.02, "flood": -0.03, "healthy": 0.01}.get(farm.get("scenario"), 0.0)
    d, ndvi = date.fromisoformat(last_s2) + timedelta(days=5), last_ndvi or 0.6
    while d <= today and len(out) < 6:
        cloud = r.choice([3, 9, 15, 28, 55, 72])
        ndvi = max(0.08, min(0.88, ndvi + drift + r.uniform(-0.02, 0.02)))
        out.append({"source": "Sentinel-2", "dataset": S2_DATASET, "acquired": d.isoformat(), "cloud_pct": cloud, "usable": cloud < 60,
                    "ndvi": round(ndvi, 3) if cloud < 60 else None, "ndwi": round(r.uniform(-0.3, -0.2), 3) if cloud < 60 else None})
        d += timedelta(days=5)
    d = date.fromisoformat(last_s1) + timedelta(days=12)
    while d <= today:
        out.append({"source": "Sentinel-1", "dataset": S1_DATASET, "acquired": d.isoformat(), "usable": True,
                    "vv_db": round(r.uniform(-11.5, -9.5), 2), "vh_db": round(r.uniform(-18, -16), 2)})
        d += timedelta(days=12)
    for o in out:
        o.update({"id": new_id(), "farm_id": farm["id"], "processed": today.isoformat(), "demo": True, "data_label": "SYNTHETIC DEMONSTRATION DATA"})
    return out


@router.post("/monitoring/{sid}/run")
async def run_schedule(sid: str, user=Depends(INS)):
    cutoff = (datetime.now(timezone.utc) - timedelta(seconds=45)).isoformat()
    claim = await db.monitoring_schedules.find_one_and_update(
        {"id": sid, "institution_id": user["institution_id"], "$or": [{"run_lock": {"$exists": False}}, {"run_lock": {"$lt": cutoff}}]}, {"$set": {"run_lock": now_iso()}})
    if not claim:
        if not await db.monitoring_schedules.find_one({"id": sid, "institution_id": user["institution_id"]}):
            raise HTTPException(404, "Schedule not found")
        raise HTTPException(409, "A check for this schedule is already running. Please wait a moment.")
    try:
        return await _run_schedule(sid, user)
    finally:
        await db.monitoring_schedules.update_one({"id": sid}, {"$unset": {"run_lock": ""}})


async def _run_schedule(sid: str, user):
    s = await db.monitoring_schedules.find_one({"id": sid, "institution_id": user["institution_id"]}, NOPID)
    if not s:
        raise HTTPException(404, "Schedule not found")
    last = (s.get("runs") or [None])[-1]
    if last and (datetime.now(timezone.utc) - datetime.fromisoformat(last["at"])).total_seconds() < 60:
        return {**last, "next_check": s["next_check"], "duplicate_suppressed": True, "message": "A check for this farm just ran; showing that result."}
    farm = await db.farms.find_one({"id": s["farm_id"]}, NOPID)
    if not farm:
        raise HTTPException(404, f"Farm {s['farm_id']} no longer exists")
    obs = await find("satellite_observations", {"farm_id": farm["id"]}, ("acquired", 1))
    s2 = [o for o in obs if o["source"] == "Sentinel-2"]
    s1 = [o for o in obs if o["source"] == "Sentinel-1"]
    fallback = (date.today() - timedelta(days=30)).isoformat()
    last_ndvi = next((o["ndvi"] for o in reversed(s2) if o.get("ndvi")), None)
    message = None
    if gee.configured:
        if not valid_polygon(farm.get("geometry")):
            raise HTTPException(422, f"Farm {farm['id']} has no valid saved boundary polygon; map the farm boundary first")
        real = [o["acquired"] for o in s2 if o.get("demo") is False]
        start = max(real[-1], fallback) if real else fallback
        try:
            ob, info = await genuine_observation(farm, start, (date.today() + timedelta(days=1)).isoformat())
        except RuntimeError as e:
            raise HTTPException(503, f"{e}. No observation was recorded.")
        new = []
        if ob and not await db.satellite_observations.find_one({"farm_id": farm["id"], "image_id": ob["image_id"]}):
            new = [{**ob, "id": new_id(), "farm_id": farm["id"], "processed": date.today().isoformat()}]
        elif ob:
            message = f"No newer acquisition than {ob['acquired']} (already recorded)."
        else:
            message = "NO RECENT DATA AVAILABLE: no usable cloud-free Sentinel-2 acquisition over this farm since " + start + "."
    else:
        new = _demo_acquisitions(farm, s2[-1]["acquired"] if s2 else fallback, s1[-1]["acquired"] if s1 else fallback, last_ndvi)
    try:
        if new:
            await db.satellite_observations.insert_many([dict(o) for o in new])
    except Exception:
        raise HTTPException(503, "Could not save the satellite observation. Please retry.")
    rain = await db.rainfall_records.find_one({"village_id": farm["village_id"]}, NOPID)
    a = analyze(farm, obs + new, rain)
    await db.farms.update_one({"id": farm["id"]}, {"$set": {"health": {k: a.get(k) for k in ("category", "health_score", "ndvi", "env_risk_score", "confidence")}}})
    await db.farm_health_history.insert_one({"id": new_id(), "farm_id": farm["id"], "at": now_iso(), **a})
    alert_id = None
    open_alert = await db.damage_alerts.find_one({"farm_id": farm["id"], "institution_id": user["institution_id"],
                                                  "status": {"$nin": ["Closed", "Farmer Declined Claim"]}}, NOPID)
    if a["category"] in ("Moderate Stress", "Severe Stress") and not open_alert:
        pol = await db.insurance_policies.find_one({"farm_id": farm["id"], "institution_id": user["institution_id"]}, NOPID)
        alert_id = f"ALR-{new_id()[:6]}"
        await db.damage_alerts.insert_one({"id": alert_id, "institution_id": user["institution_id"], "farm_id": farm["id"],
                                           "farmer_id": farm["farmer_id"], "policy_id": pol["id"] if pol else None, "village": farm["village"],
                                           "crop": farm["crop"], "area_ha": farm["area_ha"], "damage_category": damage_category(a),
                                           "risk_level": "High" if a["category"] == "Severe Stress" else "Medium",
                                           "observation_date": a["history"][-1]["date"], "ndvi": a["ndvi"], "summary": a["decision"],
                                           "evidence": a["evidence"], "recommendation": a["recommended_action"], "status": "Open",
                                           "remarks": [], "consent": None, "created_at": now_iso(), "generated_by": "Scheduled monitoring run"})
    run = {"at": now_iso(), "new_acquisitions": len(new), "usable": sum(1 for o in new if o.get("usable")),
           "category": a["category"], "alert_created": alert_id, "mode": "live" if gee.configured else "demonstration", "message": message}
    nxt = (date.today() + timedelta(days=s["frequency_days"])).isoformat()
    await db.monitoring_schedules.update_one({"id": sid}, {"$set": {"last_check": now_iso(), "next_check": nxt}, "$push": {"runs": run}})
    return {**run, "next_check": nxt}


# ---------- Damage alerts ----------
@router.get("/alerts")
async def alerts(user=Depends(INS)):
    rows = await find("damage_alerts", {"institution_id": user["institution_id"]}, ("observation_date", -1))
    names = await _names({r["farmer_id"] for r in rows})
    farms = {f["id"]: f for f in await find("farms", {"id": {"$in": [r["farm_id"] for r in rows]}})}
    return [{**r, "farmer_name": names.get(r["farmer_id"], {}).get("name"), "language": names.get(r["farmer_id"], {}).get("language"),
             "geometry": farms.get(r["farm_id"], {}).get("geometry"), "centroid": farms.get(r["farm_id"], {}).get("centroid")} for r in rows]


class AlertAction(BaseModel):
    action: str
    remark: str | None = None
    status: str | None = None


ALERT_STATUS = {"reviewed": "Reviewed", "verification": "Physical Verification Requested", "forward": "Forwarded for Claim", "close": "Closed"}


@router.patch("/alerts/{aid}")
async def alert_action(aid: str, body: AlertAction, user=Depends(INS)):
    al = await db.damage_alerts.find_one({"id": aid, "institution_id": user["institution_id"]}, NOPID)
    if not al:
        raise HTTPException(404, "Alert not found")
    upd = {}
    if body.action in ALERT_STATUS:
        upd["status"] = ALERT_STATUS[body.action]
    elif body.action == "status" and body.status:
        upd["status"] = body.status
    elif body.action != "remark":
        raise HTTPException(400, "Unknown action")
    op = {"$set": upd} if upd else {}
    if body.remark:
        op["$push"] = {"remarks": {"text": body.remark, "by": user["employee_id"], "at": now_iso()}}
    if not op:
        raise HTTPException(400, "Nothing to update")
    await db.damage_alerts.update_one({"id": aid}, op)
    await audit(user, f"alert_{body.action}", "damage_alert", aid, body.remark or "")
    return await db.damage_alerts.find_one({"id": aid}, NOPID) or {}


# ---------- Claims & payments ----------
class ClaimIn(BaseModel):
    farmer_id: str
    farm_id: str
    policy_id: str
    alert_id: str | None = None
    damage_category: str
    evidence: list[str] = []
    amount: float
    remarks: str | None = None
    submit: bool = True


@router.get("/claims")
async def claims(user=Depends(INS)):
    rows = await find("insurance_claims", {"institution_id": user["institution_id"]}, ("submitted_at", -1))
    names = await _names({r["farmer_id"] for r in rows})
    pays = {p["claim_id"]: p for p in await find("payment_records", {"institution_id": user["institution_id"]})}
    return [{**r, "farmer_name": names.get(r["farmer_id"], {}).get("name"), "payment": pays.get(r["id"])} for r in rows]


@router.get("/policies")
async def policies(farmer_id: str = "", user=Depends(INS)):
    q = {"institution_id": user["institution_id"]}
    if farmer_id:
        q["farmer_id"] = farmer_id
    return await find("insurance_policies", q)


@router.post("/claims")
async def create_claim(body: ClaimIn, user=Depends(INS)):
    pol = await db.insurance_policies.find_one({"id": body.policy_id, "institution_id": user["institution_id"],
                                                "farmer_id": body.farmer_id, "farm_id": body.farm_id}, NOPID)
    if not pol:
        raise HTTPException(400, "Policy does not match the selected farmer and farm")
    if body.amount <= 0 or body.amount > pol["sum_insured"]:
        raise HTTPException(400, f"Claim amount must be between 1 and the sum insured (Rs {pol['sum_insured']})")
    alert = await db.damage_alerts.find_one({"id": body.alert_id, "institution_id": user["institution_id"]}, NOPID) if body.alert_id else None
    st = "Submitted" if body.submit else "Draft"
    cid = f"CLM-26-{1001 + await db.insurance_claims.count_documents({})}"
    while await db.insurance_claims.find_one({"id": cid}):
        cid = f"CLM-26-{new_id()[:5]}"
    claim = {"id": cid, "institution_id": user["institution_id"], "farmer_id": body.farmer_id, "farm_id": body.farm_id,
             "policy_id": pol["id"], "policy_no": pol["policy_no"], "alert_id": alert["id"] if alert else None,
             "damage_category": body.damage_category, "amount": body.amount, "approved_amount": None, "status": st,
             "submitted_at": now_iso()[:10], "evidence": body.evidence, "priority": alert["risk_level"] if alert else "Medium",
             "remarks": [{"text": body.remarks, "by": user["employee_id"], "at": now_iso()}] if body.remarks else [],
             "rejection_reason": None, "history": [{"status": st, "at": now_iso(), "by": user["employee_id"]}]}
    await db.insurance_claims.insert_one(dict(claim))
    if alert:
        await db.damage_alerts.update_one({"id": alert["id"]}, {"$set": {"status": "Forwarded for Claim", "claim_id": cid}})
    await audit(user, "create_claim", "claim", cid)
    return claim


@router.get("/claims/{cid}")
async def claim_detail(cid: str, user=Depends(INS)):
    c = await one("insurance_claims", {"id": cid, "institution_id": user["institution_id"]})
    if not c:
        raise HTTPException(404, "Claim not found")
    farm = await one("farms", {"id": c["farm_id"]})
    obs = await find("satellite_observations", {"farm_id": c["farm_id"]}, ("acquired", -1))
    rain = await db.rainfall_records.find_one({"village_id": farm["village_id"]}, NOPID)
    return {"claim": c, "farm": farm, "farmer": await db.farmers.find_one({"id": c["farmer_id"]}, NOPID),
            "policy": await db.insurance_policies.find_one({"id": c["policy_id"]}, NOPID),
            "alert": await db.damage_alerts.find_one({"id": c["alert_id"]}, NOPID) if c.get("alert_id") else None,
            "analysis": analyze(farm, obs, rain), "observations": obs[:12],
            "payment": await db.payment_records.find_one({"claim_id": cid}, NOPID)}


class ClaimAction(BaseModel):
    action: str
    remark: str | None = None
    reason: str | None = None
    amount: float | None = None


FLOW = {"submit": (["Draft"], "Submitted"), "review": (["Submitted", "Additional Verification Required"], "Under Review"),
        "request_verification": (["Submitted", "Under Review"], "Additional Verification Required"),
        "approve": (["Submitted", "Under Review", "Additional Verification Required"], "Approved"),
        "reject": (["Draft", "Submitted", "Under Review", "Additional Verification Required"], "Rejected"),
        "initiate_payment": (["Approved"], "Payment Initiated"), "complete_payment": (["Payment Initiated"], "Payment Completed")}


@router.post("/claims/{cid}/action")
async def claim_action(cid: str, body: ClaimAction, user=Depends(INS)):
    c = await db.insurance_claims.find_one({"id": cid, "institution_id": user["institution_id"]}, NOPID)
    if not c:
        raise HTTPException(404, "Claim not found")
    upd, push = {}, {}
    if body.remark:
        push["remarks"] = {"text": body.remark, "by": user["employee_id"], "at": now_iso()}
    if body.action != "remark":
        if body.action not in FLOW:
            raise HTTPException(400, "Unknown action")
        allowed, new = FLOW[body.action]
        if c["status"] not in allowed:
            raise HTTPException(400, f"Cannot {body.action.replace('_', ' ')} a claim that is '{c['status']}'")
        if body.action == "reject":
            if not (body.reason or "").strip():
                raise HTTPException(400, "A rejection reason is mandatory")
            upd["rejection_reason"] = body.reason.strip()
        if body.action == "approve":
            upd["approved_amount"] = body.amount or c["amount"]
        if body.action == "initiate_payment":
            farmer = await db.farmers.find_one({"id": c["farmer_id"]}, NOPID)
            await db.payment_records.insert_one({"id": new_id(), "claim_id": cid, "institution_id": user["institution_id"],
                                                 "farmer_id": c["farmer_id"], "amount": c["approved_amount"],
                                                 "beneficiary_ref": f"DBT-{farmer['id'][-4:]}-XX{random.randint(10, 99)}",
                                                 "transaction_ref": f"SIM-TXN-{random.randint(100000, 999999)}", "status": "Initiated",
                                                 "initiated_at": now_iso(), "completed_at": None, "simulated": True,
                                                 "note": "Simulated payment - no real money moved"})
        if body.action == "complete_payment":
            await db.payment_records.update_one({"claim_id": cid}, {"$set": {"status": "Completed", "completed_at": now_iso()}})
        upd["status"] = new
        push["history"] = {"status": new, "at": now_iso(), "by": user["employee_id"], "note": body.reason or body.remark}
    if not upd and not push:
        raise HTTPException(400, "Nothing to update")
    op = {}
    if upd:
        op["$set"] = upd
    if push:
        op["$push"] = push
    await db.insurance_claims.update_one({"id": cid}, op)
    await audit(user, f"claim_{body.action}", "claim", cid, body.reason or body.remark or "")
    return await claim_detail(cid, user)


@router.get("/payments")
async def payments(user=Depends(INS)):
    return await find("payment_records", {"institution_id": user["institution_id"]}, ("initiated_at", -1))
