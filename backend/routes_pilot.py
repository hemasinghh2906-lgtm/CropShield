import csv
import io
import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core import NOPID, audit, db, find, new_id, now_iso, require
from scope import insurance_farmer_ids, bank_farmer_ids
from seed import polygon_area_ha

router = APIRouter(prefix="/api/pilot", tags=["pilot"])
WRITE = require("insurance", "government")
READ = require("insurance", "government")
LV_STATUSES = ["Not verified", "Under review", "Verified (authorised record)", "Rejected"]
CONSENT_METHODS = ["Written consent form", "Recorded verbal consent", "Digital consent"]
BOUNDS = (15.6, 22.1, 72.6, 80.9)  # Maharashtra bounding box (lat_min, lat_max, lon_min, lon_max)


async def ensure_data_class():
    q = {"data_class": {"$exists": False}}
    await db.farmers.update_many({**q, "self_registered": True}, {"$set": {"data_class": "self_registered"}})
    await db.farmers.update_many(q, {"$set": {"data_class": "demo"}})
    await db.farms.update_many(q, {"$set": {"data_class": "demo"}})


async def pilot_access(user: dict, farm: dict):
    """Backend access rule for a farm; raises 403 when the caller may not see it."""
    if user["role"] == "farmer":
        if farm["farmer_id"] != user.get("farmer_id"):
            raise HTTPException(403, "You can only view your own farm")
        return
    if farm.get("data_class") != "pilot" or user["role"] == "government":
        return
    allowed = await insurance_farmer_ids(user["institution_id"]) if user["role"] == "insurance" else await bank_farmer_ids(user["institution_id"])
    if farm["farmer_id"] not in allowed:
        raise HTTPException(403, "This pilot farm is not linked to your institution")


class ConsentIn(BaseModel):
    given: bool
    method: str
    date: str | None = None
    contact_consent: bool = False
    note: str | None = None


class PilotFarmerIn(BaseModel):
    name: str
    village: str
    taluka: str
    district: str = "Nashik"
    mobile: str | None = None
    official_farmer_id: str | None = None
    crop: str | None = None
    crop_confirmed_by_farmer: bool = False
    survey_no: str | None = None
    survey_document_ref: str | None = None
    data_source: str
    consent: ConsentIn


BOUNDARY_TYPES = {"official_cadastral": "Official cadastral boundary", "authorized_import": "Authorized imported boundary",
                  "farmer_provided": "Farmer-provided boundary", "unverified_manual": "Unverified manually mapped boundary"}


class BoundaryIn(BaseModel):
    geometry: dict
    boundary_source: str
    boundary_type: str = "unverified_manual"
    recorded_area_ha: float | None = None
    source_reference: str | None = None
    farmer_confirmed: bool = False
    farm_id: str | None = None
    crop: str | None = None


class LandVerifyIn(BaseModel):
    status: str
    evidence_source: str | None = None
    evidence_reference: str | None = None
    remarks: str | None = None


def _ring(geometry: dict) -> list:
    try:
        ring = [[float(p[0]), float(p[1])] for p in geometry["coordinates"][0]]
        assert geometry["type"] == "Polygon"
    except Exception:
        raise HTTPException(400, "Boundary must be a GeoJSON Polygon with [lon, lat] coordinates")
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    if len(ring) < 4:
        raise HTTPException(400, "A farm boundary needs at least 3 distinct points")
    if not all(BOUNDS[0] < p[1] < BOUNDS[1] and BOUNDS[2] < p[0] < BOUNDS[3] for p in ring):
        raise HTTPException(400, "Coordinates must be [longitude, latitude] inside Maharashtra")
    return ring


async def _create_farmer(b: PilotFarmerIn, user: dict) -> dict:
    name = b.name.strip()
    if len(name) < 3 or not b.village.strip() or not b.taluka.strip() or not b.data_source.strip():
        raise HTTPException(400, "Name, village, taluka and data source are required")
    if not b.consent.given:
        raise HTTPException(400, "Recorded farmer consent is required before registration")
    if b.consent.method not in CONSENT_METHODS:
        raise HTTPException(400, f"Consent method must be one of: {', '.join(CONSENT_METHODS)}")
    mobile = re.sub(r"\D", "", b.mobile or "")[-10:] or None
    if mobile and not b.consent.contact_consent:
        raise HTTPException(400, "Contact details can only be stored with the farmer's contact consent")
    if mobile and not re.fullmatch(r"[6-9]\d{9}", mobile):
        raise HTTPException(400, "Mobile number must be 10 digits")
    if b.survey_no and not (b.survey_document_ref or "").strip():
        raise HTTPException(400, "Gat/survey number requires a reference to authorised documentation")
    if b.crop and not b.crop_confirmed_by_farmer:
        raise HTTPException(400, "Crop must be confirmed by the farmer")
    off = (b.official_farmer_id or "").strip().upper() or None
    dup = [{"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}, "village": b.village.strip(), "data_class": "pilot"}]
    if off:
        dup.append({"official_farmer_id": off})
    if mobile:
        dup.append({"mobile": mobile, "data_class": "pilot"})
    ex = await db.farmers.find_one({"$or": dup}, NOPID)
    if ex:
        raise HTTPException(409, f"Duplicate pilot record: already registered as {ex['id']}")
    v = await db.villages.find_one({"name": {"$regex": f"^{re.escape(b.village.strip())}$", "$options": "i"}}, NOPID)
    fid = "PLT-" + new_id()[:6]
    doc = {"id": fid, "data_class": "pilot", "name": name, "official_farmer_id": off, "village": b.village.strip(), "taluka": b.taluka.strip(),
           "district": b.district.strip(), "state": "Maharashtra", "village_id": v["id"] if v else None, "mobile": mobile, "language": "mr",
           "crop": b.crop, "crop_confirmed_by_farmer": bool(b.crop and b.crop_confirmed_by_farmer), "survey_no": b.survey_no,
           "survey_document_ref": b.survey_document_ref, "data_source": b.data_source.strip(),
           "consent": {**b.consent.model_dump(), "date": b.consent.date or date.today().isoformat(), "recorded_by": user["id"], "recorded_at": now_iso()},
           "registration_status": "Pilot-registered (consent on file; not an official government registration)",
           "registered_by": user["institution_id"], "registered_role": user["role"], "registered_at": now_iso()}
    await db.farmers.insert_one(dict(doc))
    if mobile:
        await db.users.update_one({"role": "farmer", "mobile": mobile, "farmer_id": {"$regex": "^FRM-REG-"}}, {"$set": {"farmer_id": fid}})
    await audit(user, "pilot_register_farmer", "farmer", fid, b.data_source[:80])
    return doc


async def _save_boundary(farmer: dict, b: BoundaryIn, user: dict) -> dict:
    if not b.farmer_confirmed:
        raise HTTPException(400, "The farmer must confirm the location/boundary")
    if not b.boundary_source.strip():
        raise HTTPException(400, "Boundary source is required")
    if b.boundary_type not in BOUNDARY_TYPES:
        raise HTTPException(400, f"boundary_type must be one of: {', '.join(BOUNDARY_TYPES)}")
    if b.boundary_type in ("official_cadastral", "authorized_import") and not (b.source_reference or "").strip():
        raise HTTPException(400, "Official/authorized boundaries need a source reference (document, dataset or permit)")
    ring = _ring(b.geometry)
    area = polygon_area_ha(ring)
    if not 0.01 <= area <= 200:
        raise HTTPException(400, f"Calculated area {area} ha is outside the allowed range (0.01-200 ha)")
    lat, lon = sum(p[1] for p in ring[:-1]) / (len(ring) - 1), sum(p[0] for p in ring[:-1]) / (len(ring) - 1)
    fields = {"geometry": {"type": "Polygon", "coordinates": [ring]}, "centroid": [round(lat, 6), round(lon, 6)], "area_ha": area,
              "crop": b.crop or farmer.get("crop") or "Not specified", "boundary_source": b.boundary_source.strip(), "farmer_confirmed_boundary": True,
              "boundary_type": b.boundary_type, "boundary_type_label": BOUNDARY_TYPES[b.boundary_type], "source_reference": b.source_reference,
              "recorded_area_ha": b.recorded_area_ha,
              "area_discrepancy_pct": round((area - b.recorded_area_ha) / b.recorded_area_ha * 100, 1) if b.recorded_area_ha else None,
              "updated_at": now_iso()}
    farm = await db.farms.find_one({"id": b.farm_id, "farmer_id": farmer["id"]}, NOPID) if b.farm_id else None
    if b.farm_id and not farm:
        raise HTTPException(404, "Farm not found for this farmer")
    if farm:
        await db.farms.update_one({"id": farm["id"]}, {"$set": fields})
        await db.gee_observations.delete_many({"farm_id": farm["id"]})
        fid, created = farm["id"], False
    else:
        fid, created = "PLT-FARM-" + new_id()[:6], True
        await db.farms.insert_one({"id": fid, "data_class": "pilot", "farmer_id": farmer["id"], "village": farmer["village"], "village_id": farmer.get("village_id"),
                                   "taluka": farmer["taluka"], "gram_panchayat": None, "survey_no": farmer.get("survey_no") or "Not provided",
                                   "registered_by": user["institution_id"], "registered_at": now_iso(), "monitored": True,
                                   "land_verification": {"status": "Not verified", "evidence": [], "note": "Satellite imagery and a mapped boundary do not verify land ownership."},
                                   "health": {"category": "Insufficient Data", "health_score": None, "ndvi": None}, **fields})
    await audit(user, "pilot_save_boundary", "farm", fid, f"{area} ha; source: {b.boundary_source[:60]}")
    return {"farm_id": fid, "created": created, "area_ha": area, "centroid": fields["centroid"]}


async def _get_farmer(fid: str, user: dict) -> dict:
    f = await db.farmers.find_one({"id": fid, "data_class": "pilot"}, NOPID)
    if not f:
        raise HTTPException(404, "Pilot farmer not found")
    if user["role"] == "insurance" and f["registered_by"] != user["institution_id"] and fid not in await insurance_farmer_ids(user["institution_id"]):
        raise HTTPException(403, "This pilot farmer is not linked to your institution")
    return f


def _public(f: dict, farms: list, obs: dict) -> dict:
    rows = []
    for fm in farms:
        o = obs.get(fm["id"])
        rows.append({"farm_id": fm["id"], "area_ha": fm.get("area_ha"), "crop": fm.get("crop"), "geometry": fm.get("geometry"), "centroid": fm.get("centroid"),
                     "boundary_source": fm.get("boundary_source"), "boundary_type_label": fm.get("boundary_type_label"), "recorded_area_ha": fm.get("recorded_area_ha"),
                     "area_discrepancy_pct": fm.get("area_discrepancy_pct"), "source_reference": fm.get("source_reference"), "land_verification": fm.get("land_verification"), "survey_no": fm.get("survey_no"),
                     "latest_observation": o})
    return {k: f.get(k) for k in ("id", "name", "official_farmer_id", "village", "taluka", "district", "mobile", "crop", "crop_confirmed_by_farmer",
                                  "data_source", "consent", "registration_status", "registered_at", "survey_no", "survey_document_ref")} | {"data_class": "pilot", "farms": rows}


async def _latest_obs(farm_ids: list) -> dict:
    out = {}
    for fid in farm_ids:
        r = await db.gee_observations.find_one({"farm_id": fid}, NOPID, sort=[("saved_at", -1)])
        if r and r["result"].get("ndvi"):
            x = r["result"]
            out[fid] = {"acquired": x["acquisition_timestamp"], "ndvi_mean": x["ndvi"]["mean"], "cloud_pct": x["cloud"]["cloudy_pixel_percentage_scene"], "quality": x["quality_status"]}
    return out


@router.post("/farmers", status_code=201)
async def create_pilot_farmer(body: PilotFarmerIn, user=Depends(WRITE)):
    doc = await _create_farmer(body, user)
    return {"id": doc["id"], "message": "Pilot farmer registered with consent on file. Next: save the farm boundary."}


@router.post("/farmers/{fid}/farm")
async def save_pilot_farm(fid: str, body: BoundaryIn, user=Depends(WRITE)):
    return await _save_boundary(await _get_farmer(fid, user), body, user)


@router.get("/farmers")
async def list_pilot(user=Depends(READ)):
    q = {"data_class": "pilot"}
    if user["role"] == "insurance":
        q["id"] = {"$in": list(await insurance_farmer_ids(user["institution_id"]))}
    farmers = await find("farmers", q, ("registered_at", -1), 300)
    farms = await find("farms", {"farmer_id": {"$in": [f["id"] for f in farmers]}, "data_class": "pilot"})
    obs = await _latest_obs([f["id"] for f in farms])
    await audit(user, "pilot_list_view", "farmers", "*", f"{len(farmers)} records")
    return [_public(f, [x for x in farms if x["farmer_id"] == f["id"]], obs) for f in farmers]


@router.patch("/farms/{farm_id}/land-verification")
async def land_verification(farm_id: str, body: LandVerifyIn, user=Depends(require("government"))):
    farm = await db.farms.find_one({"id": farm_id, "data_class": "pilot"}, NOPID)
    if not farm:
        raise HTTPException(404, "Pilot farm not found")
    if body.status not in LV_STATUSES:
        raise HTTPException(400, f"Status must be one of: {', '.join(LV_STATUSES)}")
    if body.status.startswith("Verified") and not ((body.evidence_source or "").strip() and (body.evidence_reference or "").strip()):
        raise HTTPException(400, "Marking land as verified requires an authorised evidence source and document reference")
    lv = farm.get("land_verification") or {"evidence": []}
    ev = lv.get("evidence", []) + ([{"source": body.evidence_source, "reference": body.evidence_reference, "by": user["id"], "at": now_iso()}] if body.evidence_source else [])
    new = {"status": body.status, "evidence": ev, "remarks": body.remarks, "updated_at": now_iso(), "updated_by": user["id"],
           "note": "Satellite imagery and a mapped boundary do not verify land ownership."}
    await db.farms.update_one({"id": farm_id}, {"$set": {"land_verification": new}})
    await audit(user, "pilot_land_verification", "farm", farm_id, body.status)
    return new


@router.get("/me")
async def my_pilot(user=Depends(require("farmer"))):
    f = await db.farmers.find_one({"id": user.get("farmer_id")}, NOPID)
    farms = await find("farms", {"farmer_id": user.get("farmer_id")})
    if not f:
        raise HTTPException(404, "Farmer record not found")
    return {**{k: f.get(k) for k in ("id", "name", "village", "taluka", "district", "crop", "data_class", "consent", "registration_status")},
            "farms": [{k: x.get(k) for k in ("id", "area_ha", "crop", "geometry", "land_verification", "boundary_source")} for x in farms]}


@router.delete("/farmers/{fid}")
async def delete_pilot(fid: str, user=Depends(WRITE)):
    f = await _get_farmer(fid, user)
    farms = [x["id"] for x in await find("farms", {"farmer_id": fid})]
    await db.farms.delete_many({"farmer_id": fid})
    for coll in ("gee_observations", "gee_weather", "gee_history_cache", "ai_analyses", "farm_health_history"):
        await db[coll].delete_many({"farm_id": {"$in": farms}})
    await db.satellite_observations.delete_many({"farm_id": {"$in": farms}})
    await db.monitoring_schedules.delete_many({"farm_id": {"$in": farms}})
    await db.users.update_many({"farmer_id": fid}, {"$set": {"farmer_id": None}})
    await db.farmers.delete_one({"id": fid})
    await audit(user, "pilot_delete_farmer", "farmer", fid, f"consent withdrawal / erasure; {len(farms)} farms removed")
    return {"deleted": fid, "farms_removed": len(farms)}


@router.post("/import/farmers")
async def import_csv(body: dict, user=Depends(WRITE)):
    rows = list(csv.DictReader(io.StringIO(body.get("csv", ""))))
    if not rows or len(rows) > 200:
        raise HTTPException(400, "CSV must contain 1-200 rows with a header line")
    out = []
    for i, r in enumerate(rows, start=2):
        r = {(k or "").strip().lower(): (v or "").strip() for k, v in r.items()}
        try:
            yes = lambda k: r.get(k, "").lower() in ("yes", "y", "true", "1")
            b = PilotFarmerIn(name=r.get("name", ""), village=r.get("village", ""), taluka=r.get("taluka", ""), district=r.get("district") or "Nashik",
                              mobile=r.get("mobile") or None, official_farmer_id=r.get("official_farmer_id") or None, crop=r.get("crop") or None,
                              crop_confirmed_by_farmer=yes("crop_confirmed"), survey_no=r.get("survey_no") or None,
                              survey_document_ref=r.get("survey_document_ref") or None, data_source=r.get("data_source", ""),
                              consent=ConsentIn(given=yes("consent_given"), method=r.get("consent_method", ""), date=r.get("consent_date") or None,
                                                contact_consent=yes("contact_consent")))
            d = await _create_farmer(b, user)
            out.append({"row": i, "ok": True, "id": d["id"], "name": d["name"]})
        except HTTPException as e:
            out.append({"row": i, "ok": False, "error": e.detail})
    await audit(user, "pilot_csv_import", "farmers", "*", f"{sum(1 for o in out if o['ok'])}/{len(out)} imported")
    return {"imported": sum(1 for o in out if o["ok"]), "results": out}


@router.post("/import/boundaries")
async def import_geojson(body: dict, user=Depends(WRITE)):
    gj = body.get("geojson") or {}
    feats = gj.get("features") if gj.get("type") == "FeatureCollection" else [gj] if gj.get("type") == "Feature" else []
    if not feats or len(feats) > 100:
        raise HTTPException(400, "GeoJSON must be a Feature or FeatureCollection (max 100 features) with properties.farmer_id")
    out = []
    for i, ft in enumerate(feats, start=1):
        p = ft.get("properties") or {}
        try:
            key = (p.get("farmer_id") or "").strip()
            farmer = await db.farmers.find_one({"$or": [{"id": key}, {"official_farmer_id": key.upper()}], "data_class": "pilot"}, NOPID)
            if not farmer:
                raise HTTPException(404, f"No pilot farmer with id '{key}'")
            await _get_farmer(farmer["id"], user)
            r = await _save_boundary(farmer, BoundaryIn(geometry=ft.get("geometry") or {}, boundary_source=p.get("boundary_source", ""), boundary_type=p.get("boundary_type", "unverified_manual"), recorded_area_ha=p.get("recorded_area_ha"), source_reference=p.get("source_reference"),
                                                         farmer_confirmed=bool(p.get("farmer_confirmed")), crop=p.get("crop")), user)
            out.append({"feature": i, "ok": True, **r})
        except HTTPException as e:
            out.append({"feature": i, "ok": False, "error": e.detail})
    return {"saved": sum(1 for o in out if o["ok"]), "results": out}
