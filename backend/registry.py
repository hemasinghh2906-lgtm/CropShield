from fastapi import HTTPException

from core import db, NOPID, new_id, now_iso
from seed import polygon_area_ha


async def next_id(coll: str, prefix: str) -> str:
    n = await db[coll].count_documents({}) + 1
    while await db[coll].find_one({"id": f"{prefix}{n:04d}"}):
        n += 1
    return f"{prefix}{n:04d}"


async def register_farmer(data: dict, user: dict) -> dict:
    from core import hash_password
    if data.get("client_ref"):
        prior = await db.farmers.find_one({"client_ref": data["client_ref"]}, NOPID)
        if prior:
            return {**prior, "synced_duplicate": True}
    v = await db.villages.find_one({"id": data.get("village_id")}, NOPID)
    if not v:
        raise HTTPException(400, "Select a valid village")
    name = data.get("name", "").strip()
    if len(name) < 3:
        raise HTTPException(400, "Farmer name must be at least 3 characters")
    mobile = (data.get("mobile") or "").strip() or None
    if mobile and (not mobile.isdigit() or len(mobile) != 10):
        raise HTTPException(400, "Mobile number must be 10 digits")
    ref = (data.get("reference_id") or "").strip().upper() or None
    dup = []
    if ref:
        dup.append({"reference_id": ref})
    if mobile:
        dup.append({"mobile": mobile})
    dup.append({"name": {"$regex": f"^{name}$", "$options": "i"}, "village_id": v["id"]})
    existing = await db.farmers.find_one({"$or": dup}, NOPID)
    if existing:
        raise HTTPException(409, f"Duplicate record: farmer already registered as {existing['id']} ({existing['name']})")
    fid = await next_id("farmers", "FRM-NSK-")
    farmer = {"id": fid, "name": name, "reference_id": ref, "state": "Maharashtra", "district": v["district"], "taluka": v["taluka"],
              "village_id": v["id"], "village": v["name"], "gram_panchayat": data.get("gram_panchayat") or v["gram_panchayat"],
              "language": data.get("language") if data.get("language") in ("hi", "mr", "en") else "mr", "mobile": mobile,
              "registered_by": user["institution_id"], "registered_role": user["role"], "registered_at": now_iso(),
              "client_ref": data.get("client_ref"), "crop": data.get("crop")}
    await db.farmers.insert_one(dict(farmer))
    await db.users.insert_one({"id": new_id(), "role": "farmer", "farmer_id": fid, "mobile": mobile, "name": name,
                               "institution_id": None, "password_hash": hash_password("Farmer@123"), "created_at": now_iso()})
    if data.get("survey_no"):
        await db.land_parcels.insert_one({"id": new_id(), "farmer_id": fid, "village_id": v["id"], "survey_no": data["survey_no"],
                                          "record_area_ha": data.get("land_area_ha"), "crop": data.get("crop"),
                                          "source": "Entered by authorised employee (awaiting boundary mapping)", "at": now_iso()})
    return {**farmer, "default_password": "Farmer@123"}


def validate_polygon(geometry: dict) -> list:
    try:
        ring = geometry["coordinates"][0]
        ring = [[float(p[0]), float(p[1])] for p in ring]
    except Exception:
        raise HTTPException(400, "Boundary must be a GeoJSON Polygon")
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    if len(ring) < 4:
        raise HTTPException(400, "A farm boundary needs at least 3 points")
    if not all(19.3 < p[1] < 20.9 and 73.2 < p[0] < 74.9 for p in ring):
        raise HTTPException(400, "Boundary must be within the Nashik demonstration region")
    return ring


async def save_farm(body: dict, user: dict) -> dict:
    if body.get("client_ref"):
        prior = await db.farms.find_one({"client_ref": body["client_ref"]}, NOPID)
        if prior:
            return {"farm_id": prior["id"], "created": False, "area_ha": prior["area_ha"], "centroid": prior["centroid"], "policy": None, "synced_duplicate": True}
    farmer = await db.farmers.find_one({"id": body["farmer_id"]}, NOPID)
    if not farmer:
        raise HTTPException(404, "Farmer not found")
    ring = validate_polygon(body["geometry"])
    lat, lon = sum(p[1] for p in ring[:-1]) / (len(ring) - 1), sum(p[0] for p in ring[:-1]) / (len(ring) - 1)
    area = polygon_area_ha(ring)
    if not 0.01 <= area <= 200:
        raise HTTPException(400, f"Calculated area {area} ha is outside the allowed range (0.01-200 ha)")
    v = await db.villages.find_one({"id": body.get("village_id") or farmer["village_id"]}, NOPID)
    fields = {"geometry": {"type": "Polygon", "coordinates": [ring]}, "centroid": [round(lat, 6), round(lon, 6)], "area_ha": area,
              "survey_no": body.get("survey_no") or "Not provided", "crop": body.get("crop") or "Not specified",
              "boundary_source": "Field-mapped by authorised employee (not an official cadastral boundary)",
              "village_id": v["id"], "village": v["name"], "taluka": v["taluka"], "gram_panchayat": v["gram_panchayat"],
              "updated_at": now_iso()}
    if body.get("farm_id"):
        farm = await db.farms.find_one({"id": body["farm_id"], "farmer_id": farmer["id"]}, NOPID)
        if not farm:
            raise HTTPException(404, "Farm not found for this farmer")
        await db.farms.update_one({"id": farm["id"]}, {"$set": fields})
        farm_id, created = farm["id"], False
    else:
        farm_id, created = await next_id("farms", "FARM-NSK-"), True
        await db.farms.insert_one({"id": farm_id, "farmer_id": farmer["id"], "registered_by": user["institution_id"], "client_ref": body.get("client_ref"),
                                   "registered_at": now_iso(), "monitored": True,
                                   "health": {"category": "Insufficient Data", "health_score": None, "ndvi": None}, **fields})
        await db.land_verification_records.insert_one({"id": new_id(), "farm_id": farm_id, "farmer_id": farmer["id"],
                                                       "survey_no": fields["survey_no"], "record_area_ha": body.get("record_area_ha"),
                                                       "mapped_area_ha": area, "status": "Pending", "remarks": [],
                                                       "record_reference": "Awaiting authorised land record"})
    policy = None
    if body.get("create_policy") and user["role"] == "insurance" and not await db.insurance_policies.find_one({"farm_id": farm_id}):
        policy = {"id": new_id(), "policy_no": f"PMFBY-R26-{await db.insurance_policies.count_documents({}) + 7100}",
                  "institution_id": user["institution_id"], "farmer_id": farmer["id"], "farm_id": farm_id,
                  "scheme": "PMFBY (synthetic policy)", "season": "Rabi 2026-27", "crop": fields["crop"], "insured_area_ha": area,
                  "sum_insured": round(area * 62000), "premium": round(area * 62000 * 0.015), "valid_from": now_iso()[:10],
                  "valid_to": "2027-04-30", "status": "Active", "conditions": "Covers yield loss from drought, flood and localized "
                  "calamities after field verification. AI indicators alone are not proof of loss."}
        await db.insurance_policies.insert_one(dict(policy))
    return {"farm_id": farm_id, "created": created, "area_ha": area, "centroid": fields["centroid"], "policy": policy}
