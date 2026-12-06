"""Spec-named REST aliases that delegate to the portal routers (same permission checks)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import get_user, one, require
from engine import weather_for
import notify
import routes_bank as bank
import routes_gov as gov
import routes_insurance as ins
from scope import scoped_farmer_ids, search_farms

router = APIRouter(prefix="/api", tags=["spec aliases"])
INST = require("insurance", "bank", "government")


async def _sat(farm_id, user):
    from server import farm_satellite
    return await farm_satellite(farm_id, user)


@router.get("/farmers")
async def farmers(q: str = "", page: int = 1, size: int = 50, user=Depends(INST)):
    rows = await search_farms(q, await scoped_farmer_ids(user))
    return {"page": page, "total": len(rows), "items": [{k: r[k] for k in ("id", "farmer_id", "farmer_name", "village", "crop", "area_ha")} for r in rows][(page - 1) * size: page * size]}


@router.get("/farms/{farm_id}/boundary")
async def boundary(farm_id: str, user=Depends(INST)):
    f = await one("farms", {"id": farm_id})
    if not f:
        raise HTTPException(404, "Farm not found")
    return {"farm_id": farm_id, "geometry": f["geometry"], "area_ha": f["area_ha"], "source": f["boundary_source"]}


@router.post("/farms/boundaries")
async def save_boundary(body: ins.FarmIn, user=Depends(require("insurance"))):
    return await ins.create_farm(body, user)


@router.get("/satellite/observations/{farm_id}")
async def observations(farm_id: str, user=Depends(INST)):
    return (await _sat(farm_id, user))["observations"]


@router.get("/satellite/ndvi/{farm_id}")
async def ndvi(farm_id: str, user=Depends(INST)):
    return (await _sat(farm_id, user))["analysis"]["history"]


@router.post("/satellite/analyze/{farm_id}")
async def analyze_farm(farm_id: str, user=Depends(INST)):
    return (await _sat(farm_id, user))["analysis"]


@router.get("/weather/{farm_id}")
async def weather(farm_id: str, user=Depends(INST)):
    f = await one("farms", {"id": farm_id})
    if not f:
        raise HTTPException(404, "Farm not found")
    return await weather_for(*f["centroid"])


class Decision(BaseModel):
    remark: str | None = None
    reason: str | None = None
    amount: float | None = None


@router.post("/insurance/claims/{cid}/{verb}")
async def claim_verb(cid: str, verb: str, body: Decision, user=Depends(require("insurance"))):
    action = {"approve": "approve", "reject": "reject", "assess": "review"}.get(verb)
    if not action:
        raise HTTPException(404, "Unknown claim operation")
    return await ins.claim_action(cid, ins.ClaimAction(action=action, **body.model_dump()), user)


class PaymentIn(BaseModel):
    claim_id: str


@router.post("/insurance/payments")
async def payment(body: PaymentIn, user=Depends(require("insurance"))):
    return await ins.claim_action(body.claim_id, ins.ClaimAction(action="initiate_payment"), user)


class LoanDecision(Decision):
    decision: str


@router.post("/bank/loans/{lid}/decision")
async def loan_decision(lid: str, body: LoanDecision, user=Depends(require("bank"))):
    return await bank.loan_action(lid, bank.LoanAction(action=body.decision, remark=body.remark, reason=body.reason, amount=body.amount), user)


@router.get("/government/regions")
async def regions(user=Depends(require("government"))):
    return await gov.village_search("", user)


@router.get("/government/monitoring")
async def monitoring(user=Depends(require("government"))):
    return (await gov.overview(user))["village_rows"]


@router.get("/government/alerts")
async def alerts(user=Depends(require("government"))):
    return await gov.gov_alerts(user)


@router.get("/notifications")
async def notifications(user=Depends(get_user)):
    if user["role"] == "farmer":
        import routes_farmer
        return await routes_farmer.notifications(user)
    if user["role"] not in ("insurance", "bank", "government") or not user.get("institution_id"):
        raise HTTPException(403, "Institution membership has not been verified yet.")
    return await notify.history("", user)


@router.post("/notifications/send")
async def send(body: notify.SendIn, user=Depends(INST)):
    return await notify.send(body, user)


@router.post("/notifications/{nid}/retry")
async def retry(nid: str, user=Depends(INST)):
    return await notify.retry(nid, user)
