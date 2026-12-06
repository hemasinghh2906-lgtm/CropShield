from fastapi import APIRouter, Depends

from core import find, one, require
from engine import analyze

router = APIRouter(prefix="/api/farmer", tags=["farmer"])
FARMER = require("farmer")


async def _farms(fid: str):
    out = []
    for f in await find("farms", {"farmer_id": fid}):
        obs = await find("satellite_observations", {"farm_id": f["id"]})
        rain = await one("rainfall_records", {"village_id": f["village_id"]})
        a = analyze(f, obs, rain)
        dev = (rain or {}).get("deviation_pct") or 0
        warnings = []
        cat = a["category"]
        if cat in ("Healthy", "Normal"):
            warnings.append("healthy")
        elif cat == "Insufficient Data":
            warnings.append("no_data")
        else:
            warnings.append("attention")
        if a.get("drought_stress") in ("Likely", "Possible"):
            warnings.append("drought_up" if a["drought_stress"] == "Likely" else "drought_possible")
        if dev <= -20:
            warnings.append("low_rain")
        if a.get("flood_damage") == "Possible" or dev >= 40:
            warnings.append("flood_possible")
        if cat in ("Moderate Stress", "Severe Stress"):
            warnings.append("contact_officer")
        condition = {"Healthy": "good", "Normal": "good", "Moderate Stress": "watch", "Severe Stress": "bad"}.get(cat, "unknown")
        out.append({"id": f["id"], "village": f["village"], "crop": f["crop"], "area_ha": f["area_ha"], "survey_no": f["survey_no"],
                    "geometry": f["geometry"], "centroid": f["centroid"], "condition": condition, "warnings": warnings,
                    "drought": a.get("drought_stress"), "rain_dev": dev, "data_class": f.get("data_class", "demo")})
    return out


async def _me(user):
    return await one("farmers", {"id": user["farmer_id"]})


@router.get("/overview")
async def overview(user=Depends(FARMER)):
    me = await _me(user)
    farms = await _farms(me["id"])
    pols = await find("insurance_policies", {"farmer_id": me["id"]})
    claims = await find("insurance_claims", {"farmer_id": me["id"]}, ("submitted_at", -1))
    loans = await find("loan_applications", {"farmer_id": me["id"]}, ("applied_at", -1))
    notes = await find("notifications", {"farmer_id": me["id"]}, ("created_at", -1), 3)
    worst = next((c for c in ("bad", "watch", "unknown", "good") if any(f["condition"] == c for f in farms)), "unknown")
    return {"farmer": {k: me.get(k) for k in ("id", "name", "village", "language")}, "farm_count": len(farms),
            "insurance": "active" if any(p["status"] == "Active" for p in pols) else "none",
            "claim": claims[0]["status"] if claims else None, "loan": loans[0]["status"] if loans else None,
            "crop": worst, "notifications": [{"text": n["text"], "at": n["created_at"], "sender": n["sender_role"]} for n in notes]}


@router.get("/farms")
async def farms(user=Depends(FARMER)):
    return await _farms(user["farmer_id"])


@router.get("/insurance")
async def insurance(user=Depends(FARMER)):
    pols = await find("insurance_policies", {"farmer_id": user["farmer_id"]})
    claims = await find("insurance_claims", {"farmer_id": user["farmer_id"]}, ("submitted_at", -1))
    pays = {p["claim_id"]: p for p in await find("payment_records", {"farmer_id": user["farmer_id"]})}
    return {"policies": [{k: p[k] for k in ("policy_no", "status", "valid_from", "valid_to", "crop", "insured_area_ha", "sum_insured", "farm_id", "season")} for p in pols],
            "claims": [{"id": c["id"], "farm_id": c["farm_id"], "status": c["status"], "submitted_at": c["submitted_at"],
                        "approved_amount": c.get("approved_amount"), "history": [{"status": h["status"], "at": h["at"]} for h in c.get("history", [])],
                        "payment": {k: pays[c["id"]].get(k) for k in ("status", "amount", "initiated_at", "completed_at", "transaction_ref")} if c["id"] in pays else None}
                       for c in claims]}


@router.get("/loans")
async def loans(user=Depends(FARMER)):
    rows = await find("loan_applications", {"farmer_id": user["farmer_id"]}, ("applied_at", -1))
    return [{"id": r["id"], "product": r["product"], "requested_amount": r["requested_amount"], "approved_amount": r.get("approved_amount"),
             "status": r["status"], "applied_at": r["applied_at"], "active": r.get("active")} for r in rows]


@router.get("/notifications")
async def notifications(user=Depends(FARMER)):
    rows = await find("notifications", {"farmer_id": user["farmer_id"]}, ("created_at", -1), 100)
    return [{"id": n["id"], "text": n["text"], "sender": n["sender_role"], "template": n.get("template"), "at": n["created_at"],
             "channels": n["channels"], "sms_status": n.get("sms_status"), "voice_status": n.get("voice_status"),
             "voice_file": n.get("voice_file")} for n in rows]
