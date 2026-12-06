from collections import Counter
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import db, audit, find, now_iso, one, require
from engine import analyze
from scope import search_farms

router = APIRouter(prefix="/api/bank", tags=["bank"])
BANK = require("bank")
AWAITING = ["Submitted", "Under Review", "Additional Verification Required"]


async def _loans(user, q=None):
    rows = await find("loan_applications", {"bank_id": user["institution_id"], **(q or {})}, ("applied_at", -1))
    farmers = {f["id"]: f for f in await find("farmers", {"id": {"$in": [r["farmer_id"] for r in rows]}})}
    return [{**r, "farmer_name": farmers.get(r["farmer_id"], {}).get("name"), "language": farmers.get(r["farmer_id"], {}).get("language")} for r in rows]


@router.get("/overview")
async def overview(user=Depends(BANK)):
    loans = await _loans(user)
    farms = await find("farms", {"farmer_id": {"$in": list({r["farmer_id"] for r in loans})}})
    names = {r["farmer_id"]: r["farmer_name"] for r in loans}

    def frow(f):
        return {"farm_id": f["id"], "farmer": names.get(f["farmer_id"]), "farmer_id": f["farmer_id"], "village": f["village"],
                "crop": f["crop"], "area_ha": f["area_ha"], "health": f.get("health", {}).get("category")}
    lists = {
        "total": loans, "awaiting": [r for r in loans if r["status"] in AWAITING],
        "approved": [r for r in loans if r["status"] in ("Approved", "Active")], "rejected": [r for r in loans if r["status"] == "Rejected"],
        "active": [r for r in loans if r["status"] == "Active"],
        "farmers_with_farms": [{"farmer_id": i, "farmer": n, "farms": sum(1 for f in farms if f["farmer_id"] == i)} for i, n in names.items()
                               if any(f["farmer_id"] == i for f in farms)],
        "monitored": [frow(f) for f in farms if f.get("monitored")],
        "attention": [frow(f) for f in farms if f.get("health", {}).get("category") not in ("Healthy", "Normal")],
    }
    buckets = Counter("≤1L" if r["requested_amount"] <= 100000 else "1-2L" if r["requested_amount"] <= 200000 else ">2L" for r in loans)
    return {"stats": {k: len(v) for k, v in lists.items()}, "lists": lists,
            "charts": {"status": [{"name": k, "value": v} for k, v in Counter(r["status"] for r in loans).items()],
                       "amount": [{"bucket": b, "count": buckets[b]} for b in ("≤1L", "1-2L", ">2L")],
                       "active_by_village": [{"village": vil, "amount": sum(r.get("approved_amount", 0) for r in lists["active"] if r["village"] == vil)}
                                             for vil in sorted({r["village"] for r in lists["active"]})]},
            "map": [{**frow(f), "geometry": f["geometry"], "centroid": f["centroid"]} for f in farms]}


@router.get("/loans")
async def loans(q: str = "", status: str = "", user=Depends(BANK)):
    rows = await _loans(user, {"status": status} if status else None)
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in f"{r['farmer_name']} {r['farmer_id']} {r['village']} {r['farm_id']} {r['id']}".lower()]
    return rows


@router.get("/loans/{lid}")
async def loan_detail(lid: str, user=Depends(BANK)):
    loan = await one("loan_applications", {"id": lid, "bank_id": user["institution_id"]})
    if not loan:
        raise HTTPException(404, "Loan application not found")
    farm = await one("farms", {"id": loan["farm_id"]})
    obs = await find("satellite_observations", {"farm_id": farm["id"]}, ("acquired", -1))
    rain = await one("rainfall_records", {"village_id": farm["village_id"]})
    a = analyze(farm, obs, rain)
    return {"loan": loan, "farmer": await one("farmers", {"id": loan["farmer_id"]}), "farm": farm,
            "agri_info": {k: a.get(k) for k in ("category", "health_score", "ndvi", "trend", "drought_stress", "flood_damage",
                                                 "env_risk_score", "confidence", "rainfall_deviation_pct", "evidence")},
            "other_loans": await find("loan_applications", {"bank_id": user["institution_id"], "farmer_id": loan["farmer_id"], "id": {"$ne": lid}})}


class LoanAction(BaseModel):
    action: str
    remark: str | None = None
    reason: str | None = None
    amount: float | None = None
    duration_months: int | None = 12


FLOW = {"review": (["Submitted", "Additional Verification Required"], "Under Review"),
        "request_verification": (["Submitted", "Under Review"], "Additional Verification Required"),
        "approve": (AWAITING, "Approved"), "reject": (AWAITING, "Rejected"), "activate": (["Approved"], "Active")}


@router.post("/loans/{lid}/action")
async def loan_action(lid: str, body: LoanAction, user=Depends(BANK)):
    loan = await one("loan_applications", {"id": lid, "bank_id": user["institution_id"]})
    if not loan:
        raise HTTPException(404, "Loan application not found")
    upd, push = {}, {}
    if body.remark:
        push["remarks"] = {"text": body.remark, "by": user["employee_id"], "at": now_iso()}
    if body.action != "remark":
        if body.action not in FLOW:
            raise HTTPException(400, "Unknown action")
        allowed, new = FLOW[body.action]
        if loan["status"] not in allowed:
            raise HTTPException(400, f"Cannot {body.action.replace('_', ' ')} an application that is '{loan['status']}'")
        if body.action == "reject":
            if not (body.reason or "").strip():
                raise HTTPException(400, "A rejection reason is mandatory")
            upd["rejection_reason"] = body.reason.strip()
        if body.action == "approve":
            amt = body.amount or loan["requested_amount"]
            if amt <= 0 or amt > loan["requested_amount"]:
                raise HTTPException(400, "Approved amount must be between 1 and the requested amount")
            upd["approved_amount"] = amt
        if body.action == "activate":
            months = body.duration_months if body.duration_months in (6, 12, 18, 24, 36) else 12
            amt = loan["approved_amount"]
            emi = round(amt * 1.07 / months)
            upd["active"] = {"start_date": date.today().isoformat(), "duration_months": months, "interest_rate": 7.0, "emi": emi,
                             "instalments_paid": 0, "outstanding": round(amt * 1.07),
                             "next_due": (date.today() + timedelta(days=30)).isoformat(), "loan_status": "Regular",
                             "disbursement": "Simulated disbursement - no real money moved"}
        upd["status"] = new
        push["history"] = {"status": new, "at": now_iso(), "by": user["employee_id"]}
    if not upd and not push:
        raise HTTPException(400, "Nothing to update")
    op = {"$set": upd} if upd else {}
    if push:
        op["$push"] = push
    await db.loan_applications.update_one({"id": lid}, op)
    await audit(user, f"loan_{body.action}", "loan", lid, body.reason or body.remark or "")
    return await loan_detail(lid, user)


@router.get("/active-loans")
async def active_loans(user=Depends(BANK)):
    return await _loans(user, {"status": "Active"})


@router.get("/verification/search")
async def verify_search(q: str = "", user=Depends(BANK)):
    rows = await search_farms(q, None)
    return [{"farm_id": r["id"], "farmer_id": r["farmer_id"], "farmer_name": r["farmer_name"], "village": r["village"],
             "crop": r["crop"], "area_ha": r["area_ha"]} for r in rows[:60]]
