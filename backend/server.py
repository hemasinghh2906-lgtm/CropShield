import logging
import os
import secrets
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel
from starlette.middleware.cors import CORSMiddleware

from core import db, NOPID, audit, create_token, get_user, hash_password, new_id, now_iso, require, verify_password, find
from engine import analyze, ai_summary, satellite_status, weather_for, gee
from seed import seed
import routes_insurance
import routes_bank
import routes_gov
import routes_farmer
import notify
import routes_compat
import routes_register
import routes_gee
import routes_pilot
import routes_helpline
import routes_profile
import routes_membership

app = FastAPI(title="CropShield API", description="Agricultural insurance, lending and satellite monitoring platform", version="1.0",
              docs_url="/api/docs", redoc_url="/api/redoc", openapi_url="/api/openapi.json")
api = APIRouter(prefix="/api")
logger = logging.getLogger("cropshield")
INSTITUTIONAL = ("insurance", "bank", "government")


class LoginIn(BaseModel):
    portal: str
    institution_code: str | None = None
    employee_id: str | None = None
    identifier: str | None = None
    password: str | None = None
    otp: str | None = None


class OtpIn(BaseModel):
    identifier: str


class ForgotIn(BaseModel):
    portal: str
    institution_code: str | None = None
    employee_id: str | None = None
    identifier: str | None = None


class ResetIn(BaseModel):
    token: str
    new_password: str


async def _find_login_user(portal, institution_code=None, employee_id=None, identifier=None):
    raw = (identifier or "").strip()
    if portal == "farmer":
        q = {"role": "farmer", "$or": [{"farmer_id": raw.upper()}, {"mobile": raw}, {"email": raw.lower()}]}
    elif portal == "admin" or (raw and not institution_code):
        q = {"role": "super_admin" if portal == "admin" else portal, "$or": [{"email": raw.lower()}, {"mobile": raw}]}
    else:
        inst = await db.institutions.find_one({"code": (institution_code or "").strip().upper(), "type": portal}, NOPID)
        if not inst:
            return None
        q = {"role": portal, "institution_id": inst["id"], "employee_id": (employee_id or "").strip().upper()}
    user = await db.users.find_one(q, NOPID)
    return {k: v for k, v in user.items() if k != "_id"} if user else None


def _public_user(u, inst=None):
    out = {k: u.get(k) for k in ("id", "name", "role", "employee_id", "designation", "farmer_id", "institution_id", "user_code", "membership_status", "status", "is_institution_head")}
    out["institution"] = {"code": inst["code"], "name": inst["name"]} if inst else None
    return out


@api.post("/auth/login")
async def login(body: LoginIn, request: Request):
    if body.portal not in ("insurance", "bank", "government", "farmer", "admin"):
        raise HTTPException(400, "Unknown portal")
    ident = f"{request.client.host}:{body.portal}:{body.institution_code}:{body.employee_id or body.identifier}"
    att = await db.login_attempts.find_one({"identifier": ident})
    if att and att.get("count", 0) >= 5 and att.get("until", "") > now_iso():
        raise HTTPException(429, "Too many failed attempts. Try again in 15 minutes.")
    user = await _find_login_user(body.portal, body.institution_code, body.employee_id, body.identifier)
    ok = False
    if user and body.otp:
        rec = await db.otp_codes.find_one({"user_id": user["id"], "code": body.otp, "used": False})
        ok = bool(rec and rec["expires_at"] > now_iso())
        if ok:
            await db.otp_codes.update_one({"user_id": user["id"], "code": body.otp}, {"$set": {"used": True}})
    elif user and body.password:
        ok = verify_password(body.password, user["password_hash"])
    await db.login_logs.insert_one({"id": new_id(), "portal": body.portal, "user_id": user["id"] if user else None,
                                    "success": ok, "ip": request.client.host, "at": now_iso()})
    if not ok:
        until = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
        await db.login_attempts.update_one({"identifier": ident}, {"$inc": {"count": 1}, "$set": {"until": until}}, upsert=True)
        raise HTTPException(401, "Invalid credentials. Please check your details and try again.")
    if user.get("status") == "pending":
        raise HTTPException(403, "Your account is awaiting administrator approval. You can log in once it is approved.")
    if user.get("status") == "suspended":
        raise HTTPException(403, "Your account has been suspended. Please contact the administrator.")
    if user.get("status") == "rejected":
        raise HTTPException(403, "Your account request was not approved. Please contact the administrator.")
    await db.login_attempts.update_one({"identifier": ident}, {"$set": {"count": 0}})
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_login": now_iso()}})
    inst = await db.institutions.find_one({"id": user.get("institution_id")}, NOPID) if user.get("institution_id") else None
    return {"token": create_token(user), "user": _public_user(user, inst)}


@api.post("/auth/otp/request")
async def otp_request(body: OtpIn):
    user = await _find_login_user("farmer", identifier=body.identifier)
    if not user:
        raise HTTPException(404, "No farmer found with this Farmer ID or mobile number")
    code = f"{secrets.randbelow(900000) + 100000}"
    await db.otp_codes.insert_one({"user_id": user["id"], "code": code, "used": False,
                                   "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()})
    await db.sms_logs.insert_one({"id": new_id(), "farmer_id": user["farmer_id"], "type": "otp", "status": "Delivered (simulated)", "at": now_iso()})
    return {"sent": True, "demo_otp": code, "note": "Demo mode: SMS is simulated, so the OTP is shown here."}


@api.post("/auth/forgot-password")
async def forgot(body: ForgotIn):
    user = await _find_login_user(body.portal, body.institution_code, body.employee_id, body.identifier)
    if not user:
        return {"requested": True, "demo_token": None, "message": "If the account exists, a reset request has been recorded."}
    token = secrets.token_urlsafe(24)
    await db.password_reset_tokens.insert_one({"token": token, "user_id": user["id"], "used": False,
                                               "expires_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()})
    logger.info("Password reset token for %s: %s", user["id"], token)
    return {"requested": True, "demo_token": token, "message": "Reset request recorded. Demo mode: use the token below to set a new password."}


@api.post("/auth/reset-password")
async def reset(body: ResetIn):
    if len(body.new_password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    rec = await db.password_reset_tokens.find_one({"token": body.token, "used": False})
    if not rec or rec["expires_at"] < now_iso():
        raise HTTPException(400, "Reset token is invalid or expired")
    await db.users.update_one({"id": rec["user_id"]}, {"$set": {"password_hash": hash_password(body.new_password)}})
    await db.password_reset_tokens.update_one({"token": body.token}, {"$set": {"used": True}})
    return {"reset": True}


@api.get("/auth/me")
async def me(user=Depends(get_user)):
    inst = await db.institutions.find_one({"id": user.get("institution_id")}, NOPID) if user.get("institution_id") else None
    return _public_user(user, inst)


@api.post("/auth/refresh")
async def refresh(user=Depends(get_user)):
    await audit(user, "token_refresh", "user", user["id"])
    return {"token": create_token(user)}


@api.post("/auth/logout")
async def logout(user=Depends(get_user)):
    await audit(user, "logout", "user", user["id"])
    return {"ok": True}


@api.get("/")
async def root():
    return {"app": "CropShield", "docs": "/docs", "satellite": satellite_status()}


@api.get("/gee/status")
async def gee_status():
    import asyncio
    out = {"authenticated": False, "project_configured": bool(gee.project), "connection_status": "not_configured", "error": None}
    if not gee.configured:
        out["error"] = "Earth Engine credentials are not fully configured."
        return out

    def probe():
        import ee
        gee._init()
        return ee.Image("USGS/SRTMGL1_003").reduceRegion(ee.Reducer.first(), ee.Geometry.Point([73.79, 20.0]), 30).getInfo()

    try:
        await asyncio.wait_for(asyncio.to_thread(probe), timeout=40)
        out.update(authenticated=True, connection_status="connected")
    except Exception as e:
        msg = str(e).replace(gee.key_json or "\0", "[redacted]").replace(gee.account or "\0", "[service-account]")
        out.update(connection_status="failed", error=f"{e.__class__.__name__}: {msg[:300]}")
    return out


@api.get("/satellite/status")
async def sat_status(user=Depends(require(*INSTITUTIONAL))):
    return satellite_status()


@api.get("/villages")
async def villages(user=Depends(require(*INSTITUTIONAL))):
    return await find("villages", {}, ("name", 1))


@api.get("/weather")
async def weather(lat: float, lon: float, user=Depends(require(*INSTITUTIONAL))):
    return await weather_for(lat, lon)


async def farm_bundle(farm_id: str):
    farm = await db.farms.find_one({"id": farm_id}, NOPID)
    if not farm:
        raise HTTPException(404, "Farm not found")
    obs = await find("satellite_observations", {"farm_id": farm_id}, ("acquired", -1))
    rain = await db.rainfall_records.find_one({"village_id": farm["village_id"]}, NOPID)
    farmer = await db.farmers.find_one({"id": farm["farmer_id"]}, NOPID)
    return farm, farmer, obs, rain, analyze(farm, obs, rain)


@api.get("/farms/{farm_id}/satellite")
async def farm_satellite(farm_id: str, user=Depends(require(*INSTITUTIONAL))):
    farm, farmer, obs, rain, analysis = await farm_bundle(farm_id)
    await routes_pilot.pilot_access(user, farm)
    if farm.get("data_class") == "pilot" and user["role"] != "government":
        farmer = {k: v for k, v in (farmer or {}).items() if k != "mobile"}
    return {"farm": farm, "farmer": farmer, "observations": obs, "rainfall": rain, "analysis": analysis, "status": satellite_status()}


@api.post("/farms/{farm_id}/ai-summary")
async def farm_ai_summary(farm_id: str, user=Depends(require(*INSTITUTIONAL))):
    farm, farmer, obs, rain, a = await farm_bundle(farm_id)
    facts = {k: a.get(k) for k in ("category", "ndvi", "baseline_ndvi", "decline_pct", "trend", "drought_stress",
                                    "flood_damage", "rainfall_deviation_pct", "confidence", "observations_used")}
    facts.update({"crop": farm["crop"], "village": farm["village"], "data_mode": "synthetic demonstration" if a.get("demo") else "live"})
    try:
        text = await ai_summary("farm", farm_id, facts)
    except Exception as e:
        raise HTTPException(503, f"AI summary unavailable right now ({e.__class__.__name__}). Rule-based analysis is still shown.")
    return {"summary": text, "model": "Claude Sonnet 5.5", "generated_from": facts}


@app.on_event("startup")
async def startup():
    await db.farms.create_index([("geometry", "2dsphere")])
    for coll, field in [("farms", "id"), ("farmers", "id"), ("users", "id"), ("damage_alerts", "id"), ("insurance_claims", "id"),
                        ("loan_applications", "id"), ("villages", "id")]:
        await db[coll].create_index(field, unique=True)
    for coll, field in [("satellite_observations", "farm_id"), ("insurance_policies", "institution_id"), ("notifications", "farmer_id"),
                        ("login_attempts", "identifier"), ("farms", "farmer_id"), ("loan_applications", "bank_id")]:
        await db[coll].create_index(field)
    await db.users.create_index("email", unique=True, partialFilterExpression={"email": {"$type": "string"}})
    await routes_register.ensure_admin()
    await routes_register.migrate_pending()
    await routes_pilot.ensure_data_class()
    if await seed():
        logger.info("Seeded CropShield demonstration dataset")


app.include_router(api)
app.include_router(routes_insurance.router)
app.include_router(routes_bank.router)
app.include_router(routes_gov.router)
app.include_router(routes_farmer.router)
app.include_router(notify.router)
app.include_router(routes_compat.router)
app.include_router(routes_register.router)
app.include_router(routes_gee.router)
app.include_router(routes_pilot.router)
app.include_router(routes_helpline.router)
app.include_router(routes_profile.router)
app.include_router(routes_membership.router)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
                   allow_methods=["*"], allow_headers=["*"])
