import random

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import db, NOPID, audit, find, new_id, now_iso, require
from scope import scoped_farmer_ids, search_farms
from templates_i18n import IVR_OPTIONS, T, render, template_list

router = APIRouter(prefix="/api/notify", tags=["notifications"])
SENDERS = require("insurance", "bank", "government")
IVR_EFFECT = {"1": ("Farmer Consented - Claim Verification", "Yes"), "2": ("Farmer Declined Claim", "No"),
              "3": ("Farmer Requested Assistance", "Assistance"), "4": ("Callback Scheduled", "Call later")}


class SendIn(BaseModel):
    farmer_id: str
    template: str
    language: str
    channels: list[str]
    context: dict = {}
    alert_id: str | None = None


class IvrIn(BaseModel):
    digit: str


def _simulate(farmer: dict) -> tuple[str, str | None]:
    if not farmer.get("mobile"):
        return "Failed", "No registered mobile number"
    return ("Delivered", None) if random.random() > 0.15 else ("Failed", "Network unreachable (simulated)")


async def _check_farmer(user, farmer_id):
    allowed = await scoped_farmer_ids(user)
    if allowed is not None and farmer_id not in allowed:
        raise HTTPException(403, "This farmer is not linked to your institution")
    farmer = await db.farmers.find_one({"id": farmer_id}, NOPID)
    if not farmer:
        raise HTTPException(404, "Farmer not found")
    return farmer


async def _deliver(note: dict, farmer: dict):
    for ch in note["channels"]:
        st, reason = _simulate(farmer)
        if ch == "voice" and st == "Delivered":
            st = "Completed"
        note[f"{ch}_status"], note[f"{ch}_reason"] = st, reason
        log = {"id": new_id(), "notification_id": note["id"], "farmer_id": farmer["id"], "channel": ch, "status": st,
               "reason": reason, "language": note["voice_language"] if ch == "voice" else note["language"],
               "template": note["template"], "at": now_iso(), "simulated": True}
        await db["voice_call_logs" if ch == "voice" else "sms_logs"].insert_one(dict(log))
        await db.notification_delivery_logs.insert_one(dict(log))


@router.get("/templates")
async def templates(user=Depends(SENDERS)):
    return {"templates": template_list(user["role"]), "ivr_options": IVR_OPTIONS}


@router.get("/farmers")
async def farmers(q: str = "", user=Depends(SENDERS)):
    rows = await search_farms(q, await scoped_farmer_ids(user))
    seen, out = set(), []
    for r in rows:
        f = r["farmer"]
        if f["id"] not in seen:
            seen.add(f["id"])
            out.append({"id": f["id"], "name": f["name"], "village": f["village"], "language": f["language"],
                        "has_mobile": bool(f.get("mobile")), "farm_ids": [x["id"] for x in rows if x["farmer_id"] == f["id"]]})
    return out[:50]


@router.post("/send")
async def send(body: SendIn, user=Depends(SENDERS)):
    if body.template not in T or T[body.template][0] != user["role"]:
        raise HTTPException(403, "Template not permitted for your portal")
    if body.language not in ("hi", "mr", "en") or not body.channels or not set(body.channels) <= {"sms", "voice"}:
        raise HTTPException(400, "Choose a language (hi/mr/en) and at least one channel (sms/voice)")
    farmer = await _check_farmer(user, body.farmer_id)
    ctx = {"name": farmer["name"], "farmer_id": farmer["id"], **body.context}
    voice_lang = body.language if body.language in ("hi", "mr") else farmer["language"]
    note = {"id": new_id(), "farmer_id": farmer["id"], "sender_role": user["role"], "institution_id": user["institution_id"],
            "sent_by": user["employee_id"], "template": body.template, "template_label": T[body.template][1],
            "language": body.language, "voice_language": voice_lang, "channels": body.channels,
            "text": {lang: render(body.template, lang, ctx) for lang in ("en", "hi", "mr")},
            "voice_file": f"/voice/{body.template}_{voice_lang}.mp3" if "voice" in body.channels else None,
            "alert_id": body.alert_id, "ivr_enabled": body.template == "potential_damage" and "voice" in body.channels,
            "ivr_response": None, "created_at": now_iso(), "simulated": True}
    await _deliver(note, farmer)
    await db.notifications.insert_one(dict(note))
    await audit(user, "notify", "farmer", farmer["id"], body.template)
    return note


@router.post("/{nid}/retry")
async def retry(nid: str, user=Depends(SENDERS)):
    note = await db.notifications.find_one({"id": nid, "institution_id": user["institution_id"]}, NOPID)
    if not note:
        raise HTTPException(404, "Notification not found")
    farmer = await db.farmers.find_one({"id": note["farmer_id"]}, NOPID)
    failed = [c for c in note["channels"] if note.get(f"{c}_status") == "Failed"]
    if not failed:
        raise HTTPException(400, "Nothing to retry - all channels delivered")
    note["channels"], all_channels = failed, note["channels"]
    await _deliver(note, farmer)
    note["channels"] = list(dict.fromkeys(all_channels + failed))
    note["retries"] = note.get("retries", 0) + 1
    await db.notifications.update_one({"id": nid}, {"$set": note})
    return note


@router.post("/{nid}/ivr")
async def ivr(nid: str, body: IvrIn, user=Depends(require("insurance"))):
    note = await db.notifications.find_one({"id": nid, "institution_id": user["institution_id"]}, NOPID)
    if not note or not note.get("ivr_enabled"):
        raise HTTPException(404, "No IVR call found")
    if note.get("voice_status") != "Completed":
        raise HTTPException(400, "Call was not answered - retry the call first")
    if body.digit not in IVR_OPTIONS:
        raise HTTPException(400, "Invalid keypad response")
    resp = {"digit": body.digit, "meaning": IVR_OPTIONS[body.digit], "at": now_iso()}
    await db.notifications.update_one({"id": nid}, {"$set": {"ivr_response": resp}})
    await db.farmer_consent.insert_one({"id": new_id(), "farmer_id": note["farmer_id"], "alert_id": note.get("alert_id"),
                                        "response": IVR_EFFECT[body.digit][1], "channel": "IVR voice call", "at": now_iso()})
    if note.get("alert_id"):
        await db.damage_alerts.update_one({"id": note["alert_id"], "institution_id": user["institution_id"]},
                                          {"$set": {"status": IVR_EFFECT[body.digit][0], "consent": IVR_EFFECT[body.digit][1]}})
    note["ivr_response"] = resp
    note.pop("_id", None)
    return note


@router.get("/history")
async def history(farmer_id: str = "", user=Depends(SENDERS)):
    q = {"institution_id": user["institution_id"]}
    if farmer_id:
        q["farmer_id"] = farmer_id
    rows = await find("notifications", q, ("created_at", -1), 200)
    names = {f["id"]: f["name"] for f in await find("farmers", {"id": {"$in": [r["farmer_id"] for r in rows]}})}
    return [{**r, "farmer_name": names.get(r["farmer_id"])} for r in rows]
