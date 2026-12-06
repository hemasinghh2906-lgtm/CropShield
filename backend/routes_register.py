import os
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import NOPID, audit, db, hash_password, new_id, now_iso, require

router = APIRouter(prefix="/api")
# account type -> (role, designation, needs admin approval)
ACCOUNT_TYPES = {
    "farmer": ("farmer", "Farmer", False),
    "insurance": ("insurance", "Insurance Company Staff", True),
    "bank": ("bank", "Bank Staff", True),
    "government": ("government", "Government Officer", True),
    "field_officer": ("insurance", "Field Officer", True),
}
EMAIL_RX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class RegisterIn(BaseModel):
    full_name: str
    email: str
    mobile: str
    password: str
    confirm_password: str
    account_type: str
    organization: str | None = None


class ApproveIn(BaseModel):
    institution_code: str
    department: str | None = None


PREFIX = {"insurance": "INS", "bank": "BNK", "government": "GOV"}


async def _unique(coll: str, field: str, prefix: str, n: int = 8) -> str:
    while True:
        c = f"{prefix}-{new_id().replace('-', '')[:n].upper()}"
        if not await db[coll].find_one({field: c}):
            return c


@router.post("/auth/register", status_code=201)
async def register(body: RegisterIn):
    name, email = body.full_name.strip(), body.email.strip().lower()
    mobile = re.sub(r"[\s-]", "", body.mobile)
    mobile = re.sub(r"^(\+91|91|0)(?=\d{10}$)", "", mobile)
    org = re.sub(r"\s+", " ", (body.organization or "").strip())
    if body.account_type not in ACCOUNT_TYPES:
        raise HTTPException(400, "Please choose a valid account type.")
    if len(name) < 2:
        raise HTTPException(400, "Please enter your full name.")
    if not EMAIL_RX.match(email):
        raise HTTPException(400, "Please enter a valid email address.")
    if not re.fullmatch(r"[6-9]\d{9}", mobile):
        raise HTTPException(400, "Please enter a valid 10-digit mobile number.")
    if len(body.password) < 8 or not re.search(r"[A-Za-z]", body.password) or not re.search(r"\d", body.password):
        raise HTTPException(400, "Password must be at least 8 characters and include a letter and a number.")
    if body.password != body.confirm_password:
        raise HTTPException(400, "Passwords do not match.")
    role, designation, institutional = ACCOUNT_TYPES[body.account_type]
    if institutional and len(org) < 3:
        raise HTTPException(400, "Please enter your institution / organisation name.")
    if await db.users.find_one({"email": email}):
        raise HTTPException(409, "An account with this email already exists. Please log in.")
    if await db.users.find_one({"mobile": mobile}):
        raise HTTPException(409, "An account with this mobile number already exists. Please log in.")
    user = {"id": new_id(), "user_code": await _unique("users", "user_code", "USR"), "name": name, "email": email, "mobile": mobile, "role": role,
            "designation": designation, "account_type": body.account_type, "institution_id": None, "password_hash": hash_password(body.password),
            "status": "active", "membership_status": "pending" if institutional else "not_applicable", "created_at": now_iso()}
    result = {"created": True, "user_code": user["user_code"], "role": role}
    if institutional:
        inst = await db.institutions.find_one({"type": role, "name": {"$regex": f"^{re.escape(org)}$", "$options": "i"}}, NOPID)
        new_inst = False
        if not inst:
            key = org.lower()
            inst = {"id": new_id(), "code": await _unique("institutions", "code", PREFIX[role], 6), "name": org, "type": role, "name_key": key, "verified": False, "created_at": now_iso()}
            try:
                await db.institutions.insert_one(dict(inst))
                new_inst = True
            except Exception:
                inst = await db.institutions.find_one({"type": role, "name_key": key}, NOPID)
        user.update(organization=inst["name"], pending_institution_id=inst["id"], employee_id=await _unique("users", "employee_id", "EMP"))
        result.update(employee_id=user["employee_id"], institution={"code": inst["code"], "name": inst["name"], "verified": inst.get("verified", True), "newly_registered": new_inst},
                      membership_status="pending",
                      message="Account created. Your institution membership must be verified by an administrator before you can access institutional data.")
    else:
        pilot = await db.farmers.find_one({"mobile": mobile, "data_class": "pilot"}, NOPID)
        if pilot and await db.users.find_one({"farmer_id": pilot["id"]}):
            pilot = None
        user["farmer_id"] = pilot["id"] if pilot else await _unique("farmers", "id", "FRM-REG", 6)
        if not pilot:
            await db.farmers.insert_one({"id": user["farmer_id"], "name": name, "mobile": mobile, "village": "—", "language": "en",
                                         "registered_by": None, "registered_at": now_iso(), "self_registered": True})
        result.update(farmer_id=user["farmer_id"], message="Account created successfully. You can now log in.")
    try:
        await db.users.insert_one(user)
    except Exception:
        raise HTTPException(409, "An account with this email already exists. Please log in.")
    return result


async def migrate_pending():
    await db.users.update_many({"status": "pending"}, {"$set": {"status": "active", "membership_status": "pending"}})
    await db.institutions.create_index([("type", 1), ("name_key", 1)], unique=True, partialFilterExpression={"name_key": {"$type": "string"}})


@router.get("/admin/pending-users")
async def pending_users(admin=Depends(require("super_admin"))):
    rows = await db.users.find({"membership_status": "pending"}, {"_id": 0, "password_hash": 0, "photo": 0}).sort("created_at", 1).to_list(500)
    return rows


@router.get("/admin/institutions")
async def admin_institutions(admin=Depends(require("super_admin"))):
    return await db.institutions.find({}, {"_id": 0, "id": 1, "code": 1, "name": 1, "type": 1, "verified": 1}).sort("code", 1).to_list(200)


@router.post("/admin/users/{uid}/approve")
async def approve_user(uid: str, body: ApproveIn, admin=Depends(require("super_admin"))):
    user = await db.users.find_one({"id": uid, "membership_status": "pending"}, NOPID)
    if not user:
        raise HTTPException(404, "No pending account found")
    inst = await db.institutions.find_one({"code": body.institution_code.strip().upper(), "type": user["role"]}, NOPID)
    if not inst:
        raise HTTPException(400, f"No {user['role']} institution with that code")
    await db.institutions.update_one({"id": inst["id"]}, {"$set": {"verified": True}})
    await db.users.update_one({"id": uid}, {"$set": {"membership_status": "verified", "institution_id": inst["id"], "department": (body.department or "").strip() or None,
                                                     "employee_id": user.get("employee_id") or await _unique("users", "employee_id", "EMP"), "approved_by": admin["id"], "approved_at": now_iso()}})
    await audit(admin, "approve_user", "user", uid, inst["code"])
    return {"approved": True}


@router.post("/admin/users/{uid}/reject")
async def reject_user(uid: str, admin=Depends(require("super_admin"))):
    res = await db.users.update_one({"id": uid, "membership_status": "pending"}, {"$set": {"membership_status": "rejected", "rejected_by": admin["id"]}})
    if not res.matched_count:
        raise HTTPException(404, "No pending account found")
    await audit(admin, "reject_user", "user", uid)
    return {"rejected": True}


async def ensure_admin():
    email, pw = os.environ.get("ADMIN_EMAIL"), os.environ.get("ADMIN_PASSWORD")
    if email and pw and not await db.users.find_one({"email": email.lower()}):
        await db.users.insert_one({"id": new_id(), "name": "Super Admin", "email": email.lower(), "role": "super_admin", "designation": "Super Admin",
                                   "institution_id": None, "password_hash": hash_password(pw), "status": "active", "created_at": now_iso()})
