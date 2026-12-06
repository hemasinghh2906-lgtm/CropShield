from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import NOPID, audit, db, get_user, new_id, now_iso
from seed import STAFF

router = APIRouter(prefix="/api")
ROLES = ("insurance", "bank", "government")


class DecisionIn(BaseModel):
    reason: str | None = None
    department: str | None = None


async def head_only(user: dict = Depends(get_user)) -> dict:
    if user["role"] not in ROLES or not user.get("institution_id") or not user.get("is_institution_head"):
        raise HTTPException(403, "Only the designated Institution Head can manage membership")
    return user


async def mark_heads():
    for inst_id, emp, *_ in STAFF:
        u = await db.users.find_one({"institution_id": inst_id, "employee_id": emp}, {"_id": 0, "id": 1})
        if u:
            await db.users.update_one({"id": u["id"]}, {"$set": {"is_institution_head": True}})
            await db.institutions.update_one({"id": inst_id, "head_user_id": {"$exists": False}}, {"$set": {"head_user_id": u["id"]}})
    for u in await db.users.find({"membership_status": "pending", "pending_institution_id": {"$ne": None}}, {"_id": 0}).to_list(500):
        if not await db.membership_requests.find_one({"user_id": u["id"], "status": "pending"}):
            await create_request(u, u["pending_institution_id"])


async def create_request(user: dict, institution_id: str):
    await db.membership_requests.insert_one({"id": new_id(), "user_id": user["id"], "institution_id": institution_id, "requested_role": user["role"],
                                             "requested_designation": user.get("designation"), "status": "pending", "submitted_at": user.get("created_at") or now_iso(),
                                             "decided_by": None, "decided_at": None, "reason": None, "history": [{"action": "submitted", "at": now_iso(), "by": user["id"]}]})


async def _enrich(r: dict) -> dict:
    u = await db.users.find_one({"id": r["user_id"]}, {"_id": 0, "password_hash": 0, "photo": 0}) or {}
    inst = await db.institutions.find_one({"id": r["institution_id"]}, NOPID) or {}
    by = await db.users.find_one({"id": r["decided_by"]}, {"_id": 0, "name": 1, "employee_id": 1}) if r.get("decided_by") else None
    return {**r, "applicant": {"id": u.get("id"), "name": u.get("name"), "email": u.get("email"), "mobile": u.get("mobile"), "user_code": u.get("user_code"),
                               "employee_id": u.get("employee_id"), "membership_status": u.get("membership_status"), "department": u.get("department")},
            "institution": {"code": inst.get("code"), "name": inst.get("name"), "type": inst.get("type")},
            "decided_by_name": f"{by['name']} ({by.get('employee_id') or 'admin'})" if by else None}


@router.get("/institutions/public")
async def public_institutions(type: str = ""):
    q = {"head_user_id": {"$exists": True}, "verified": {"$ne": False}}
    if type:
        q["type"] = "insurance" if type == "field_officer" else type
    return await db.institutions.find(q, {"_id": 0, "code": 1, "name": 1, "type": 1}).sort("name", 1).to_list(100)


@router.get("/membership/requests")
async def list_requests(status: str = "", head=Depends(head_only)):
    q = {"institution_id": head["institution_id"]}
    if status in ("pending", "approved", "rejected", "suspended"):
        q["status"] = status
    rows = await db.membership_requests.find(q, NOPID).sort("submitted_at", -1).to_list(300)
    return [await _enrich(r) for r in rows]


async def _req(rid: str, head: dict, status: str = "pending") -> dict:
    r = await db.membership_requests.find_one({"id": rid, "institution_id": head["institution_id"]}, NOPID)
    if not r:
        raise HTTPException(404, "Membership request not found for your institution")
    if r["status"] != status:
        raise HTTPException(409, f"Request is already {r['status']}")
    return r


@router.post("/membership/requests/{rid}/approve")
async def approve(rid: str, body: DecisionIn, head=Depends(head_only)):
    r = await _req(rid, head)
    ev = {"action": "approved", "by": head["id"], "at": now_iso(), "reason": None}
    await db.membership_requests.update_one({"id": rid}, {"$set": {"status": "approved", "decided_by": head["id"], "decided_at": ev["at"]}, "$push": {"history": ev}})
    await db.users.update_one({"id": r["user_id"]}, {"$set": {"institution_id": head["institution_id"], "membership_status": "verified", "department": (body.department or "").strip() or None,
                                                              "approved_by": head["id"], "approved_at": ev["at"]}})
    await audit(head, "membership_approve", "user", r["user_id"], rid)
    return {"approved": True}


@router.post("/membership/requests/{rid}/reject")
async def reject(rid: str, body: DecisionIn, head=Depends(head_only)):
    if len((body.reason or "").strip()) < 3:
        raise HTTPException(400, "A rejection reason is required")
    r = await _req(rid, head)
    ev = {"action": "rejected", "by": head["id"], "at": now_iso(), "reason": body.reason.strip()}
    await db.membership_requests.update_one({"id": rid}, {"$set": {"status": "rejected", "decided_by": head["id"], "decided_at": ev["at"], "reason": ev["reason"]}, "$push": {"history": ev}})
    await db.users.update_one({"id": r["user_id"]}, {"$set": {"membership_status": "rejected", "rejection_reason": ev["reason"]}})
    await audit(head, "membership_reject", "user", r["user_id"], rid)
    return {"rejected": True}


@router.post("/membership/requests/{rid}/suspend")
async def suspend(rid: str, body: DecisionIn, head=Depends(head_only)):
    if len((body.reason or "").strip()) < 3:
        raise HTTPException(400, "A suspension reason is required")
    r = await _req(rid, head, "approved")
    u = await db.users.find_one({"id": r["user_id"]}, NOPID)
    if not u or u.get("is_institution_head") or u["id"] == head["id"]:
        raise HTTPException(403, "An Institution Head cannot be suspended here")
    ev = {"action": "suspended", "by": head["id"], "at": now_iso(), "reason": body.reason.strip()}
    await db.membership_requests.update_one({"id": rid}, {"$set": {"status": "suspended", "reason": ev["reason"]}, "$push": {"history": ev}})
    await db.users.update_one({"id": u["id"]}, {"$set": {"membership_status": "suspended", "suspended_institution_id": head["institution_id"], "institution_id": None, "rejection_reason": ev["reason"]}})
    await audit(head, "membership_suspend", "user", u["id"], rid)
    return {"suspended": True}


@router.post("/membership/requests/{rid}/reactivate")
async def reactivate(rid: str, head=Depends(head_only)):
    r = await _req(rid, head, "suspended")
    ev = {"action": "reactivated", "by": head["id"], "at": now_iso(), "reason": None}
    await db.membership_requests.update_one({"id": rid}, {"$set": {"status": "approved", "reason": None}, "$push": {"history": ev}})
    await db.users.update_one({"id": r["user_id"]}, {"$set": {"institution_id": head["institution_id"], "membership_status": "verified", "rejection_reason": None}})
    await audit(head, "membership_reactivate", "user", r["user_id"], rid)
    return {"reactivated": True}


@router.post("/admin/users/{uid}/suspend")
async def admin_suspend(uid: str, body: DecisionIn, admin=Depends(get_user)):
    if admin["role"] != "super_admin":
        raise HTTPException(403, "Super Admin only")
    u = await db.users.find_one({"id": uid}, NOPID)
    if not u or u["role"] == "super_admin":
        raise HTTPException(404, "User not found")
    if u.get("is_institution_head"):
        raise HTTPException(403, "Institution Heads are permanent and cannot be suspended")
    await db.users.update_one({"id": uid}, {"$set": {"status": "suspended", "suspended_by": admin["id"], "suspension_reason": body.reason}})
    await audit(admin, "admin_suspend_user", "user", uid, body.reason or "")
    return {"suspended": True}


@router.post("/admin/users/{uid}/unsuspend")
async def admin_unsuspend(uid: str, admin=Depends(get_user)):
    if admin["role"] != "super_admin":
        raise HTTPException(403, "Super Admin only")
    res = await db.users.update_one({"id": uid, "status": "suspended"}, {"$set": {"status": "active"}})
    if not res.matched_count:
        raise HTTPException(404, "No suspended user found")
    await audit(admin, "admin_unsuspend_user", "user", uid)
    return {"unsuspended": True}
