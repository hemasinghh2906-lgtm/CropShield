import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import NOPID, audit, db, get_user, hash_password, new_id, now_iso, verify_password

router = APIRouter(prefix="/api/profile", tags=["profile"])
ADMIN_PERMISSIONS = ["Approve or reject institution membership requests", "Assign users to verified institutions and departments",
                     "Update the official helpline contact", "View pending accounts and institution list", "Cannot be created through public registration"]


class ProfileIn(BaseModel):
    name: str | None = None
    mobile: str | None = None


class PhotoIn(BaseModel):
    image: str | None = None


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


async def _full(uid: str) -> dict:
    return await db.users.find_one({"id": uid}, {"_id": 0})


@router.get("")
async def get_profile(user=Depends(get_user)):
    u = await _full(user["id"])
    if not u.get("user_code"):
        code = "USR-" + new_id().replace("-", "")[:8].upper()
        await db.users.update_one({"id": u["id"]}, {"$set": {"user_code": code}})
        u["user_code"] = code
    inst = await db.institutions.find_one({"id": u.get("institution_id")}, NOPID) if u.get("institution_id") else None
    pend = await db.institutions.find_one({"id": u.get("pending_institution_id")}, NOPID) if u.get("pending_institution_id") and not inst else None
    out = {"user_code": u["user_code"], "name": u.get("name"), "email": u.get("email"), "mobile": u.get("mobile"), "role": u["role"], "designation": u.get("designation"),
           "account_type": u.get("account_type"), "status": u.get("status", "active"), "membership_status": u.get("membership_status") or ("verified" if inst else "not_applicable"),
           "registered_at": u.get("created_at"), "photo": u.get("photo"), "employee_id": u.get("employee_id"), "farmer_id": u.get("farmer_id"),
           "department": u.get("department"), "branch": u.get("branch"), "is_institution_head": bool(u.get("is_institution_head")), "rejection_reason": u.get("rejection_reason"),
           "institution": {"id": inst["id"], "code": inst["code"], "name": inst["name"], "type": inst["type"], "verified": inst.get("verified", True)} if inst else None,
           "requested_institution": {"code": pend["code"], "name": pend["name"], "type": pend["type"]} if pend else None}
    if u["role"] == "farmer" and u.get("farmer_id"):
        f = await db.farmers.find_one({"id": u["farmer_id"]}, NOPID) or {}
        out["farmer"] = {"village": f.get("village"), "taluka": f.get("taluka"), "language": f.get("language")}
    if u["role"] == "super_admin":
        acts = await db.audit_logs.find({"user_id": u["id"]}, NOPID).sort("at", -1).to_list(15)
        out["admin"] = {"permissions": ADMIN_PERMISSIONS, "pending_requests": await db.users.count_documents({"membership_status": "pending"}),
                        "institutions": await db.institutions.count_documents({}), "activity": [{"at": a["at"], "action": a["action"], "detail": a.get("detail", "")} for a in acts],
                        "last_login": u.get("last_login")}
    return out


@router.patch("")
async def update_profile(body: ProfileIn, user=Depends(get_user)):
    changes = {}
    if body.name is not None:
        if len(body.name.strip()) < 2:
            raise HTTPException(400, "Please enter your full name.")
        changes["name"] = body.name.strip()
    if body.mobile is not None:
        m = re.sub(r"[\s-]", "", body.mobile)
        m = re.sub(r"^(\+91|91|0)(?=\d{10}$)", "", m)
        if not re.fullmatch(r"[6-9]\d{9}", m):
            raise HTTPException(400, "Please enter a valid 10-digit mobile number.")
        if await db.users.find_one({"mobile": m, "id": {"$ne": user["id"]}}):
            raise HTTPException(409, "This mobile number is already used by another account.")
        changes["mobile"] = m
    if not changes:
        raise HTTPException(400, "Nothing to update")
    await db.users.update_one({"id": user["id"]}, {"$set": changes})
    if user["role"] == "farmer" and user.get("farmer_id"):
        await db.farmers.update_one({"id": user["farmer_id"]}, {"$set": changes})
    await audit(user, "profile_update", "user", user["id"], ", ".join(changes))
    return await get_profile(user)


@router.put("/photo")
async def set_photo(body: PhotoIn, user=Depends(get_user)):
    if body.image is not None and (not re.match(r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$", body.image) or len(body.image) > 400_000):
        raise HTTPException(400, "Photo must be a PNG, JPEG or WebP image under about 300 KB")
    await db.users.update_one({"id": user["id"]}, {"$set": {"photo": body.image}})
    await audit(user, "profile_photo", "user", user["id"], "removed" if body.image is None else "updated")
    return {"photo": body.image}


@router.post("/password")
async def change_password(body: PasswordIn, user=Depends(get_user)):
    u = await _full(user["id"])
    if not verify_password(body.current_password, u.get("password_hash", "")):
        raise HTTPException(400, "Current password is incorrect.")
    n = body.new_password
    if len(n) < 8 or not re.search(r"[A-Za-z]", n) or not re.search(r"\d", n):
        raise HTTPException(400, "New password must be at least 8 characters and include a letter and a number.")
    if n == body.current_password:
        raise HTTPException(400, "New password must be different from the current password.")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": hash_password(n), "password_changed_at": now_iso()}})
    await audit(user, "password_change", "user", user["id"])
    return {"changed": True}
