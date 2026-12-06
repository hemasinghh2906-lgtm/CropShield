import os
import re

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from core import NOPID, audit, db, now_iso, require

router = APIRouter(prefix="/api")
NAMES = {"farmer": "CropShield Farmer Support", "insurance": "CropShield Insurance Support"}


class HelplineIn(BaseModel):
    number: str
    email: str | None = None
    website: str | None = None


async def _config() -> dict:
    d = await db.app_settings.find_one({"key": "helpline"}, NOPID) or {}
    return {"number": d.get("number") or os.environ.get("HELPLINE_NUMBER") or None, "email": d.get("email") or os.environ.get("HELPLINE_EMAIL") or None,
            "website": d.get("website") or os.environ.get("HELPLINE_WEBSITE") or None, "org": "CropShield"}


@router.get("/helpline/public")
async def helpline_public():
    c = await _config()
    return {**c, "configured": bool(c["number"])}


@router.get("/helpline/vcard")
async def helpline_vcard(type: str = "farmer", site: str | None = None):
    if type not in NAMES:
        raise HTTPException(400, "type must be farmer or insurance")
    c = await _config()
    if not c["number"]:
        raise HTTPException(404, "The CropShield helpline number has not been configured by an administrator yet")
    esc = lambda s: s.replace("\\", "\\\\").replace(",", "\\,").replace(";", "\\;").replace("\n", "\\n")
    url = c["website"] or (site if site and re.fullmatch(r"https?://[^\s]+", site) else None)
    lines = ["BEGIN:VCARD", "VERSION:3.0", f"FN:{NAMES[type]}", f"N:{esc(NAMES[type])};;;;", "ORG:CropShield", f"TEL;TYPE=WORK,VOICE:{c['number']}"]
    if c["email"]:
        lines.append(f"EMAIL;TYPE=WORK:{c['email']}")
    if url:
        lines.append(f"URL:{url}")
    lines += [f"NOTE:Official CropShield {type} helpline", "END:VCARD"]
    return Response("\r\n".join(lines) + "\r\n", media_type="text/vcard; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{NAMES[type].replace(" ", "-")}.vcf"'})


@router.put("/admin/helpline")
async def set_helpline(body: HelplineIn, admin=Depends(require("super_admin"))):
    num = re.sub(r"[\s-]", "", body.number)
    if not re.fullmatch(r"\+?\d{7,15}", num):
        raise HTTPException(400, "Enter a valid phone number (7-15 digits, optional leading +)")
    if body.email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", body.email.strip()):
        raise HTTPException(400, "Enter a valid support email")
    if body.website and not re.match(r"^https?://\S+$", body.website.strip()):
        raise HTTPException(400, "Website must start with http:// or https://")
    doc = {"key": "helpline", "number": num, "email": (body.email or "").strip() or None, "website": (body.website or "").strip() or None,
           "updated_by": admin["id"], "updated_at": now_iso()}
    await db.app_settings.update_one({"key": "helpline"}, {"$set": doc}, upsert=True)
    await audit(admin, "update_helpline", "settings", "helpline", num[-4:].rjust(len(num), "*"))
    return await helpline_public()
