from core import db


async def insurance_farmer_ids(inst_id: str) -> set:
    pol = await db.insurance_policies.distinct("farmer_id", {"institution_id": inst_id})
    reg = await db.farmers.distinct("id", {"registered_by": inst_id})
    return set(pol) | set(reg)


async def bank_farmer_ids(inst_id: str) -> set:
    return set(await db.loan_applications.distinct("farmer_id", {"bank_id": inst_id}))


async def scoped_farmer_ids(user: dict):
    if user["role"] == "insurance":
        return await insurance_farmer_ids(user["institution_id"])
    if user["role"] == "bank":
        return await bank_farmer_ids(user["institution_id"])
    return None


def text_query(q: str, fields: list) -> dict:
    import re
    if not q:
        return {}
    rx = {"$regex": re.escape(q.strip()), "$options": "i"}
    return {"$or": [{f: rx} for f in fields]}


async def farmer_rows(farmer_filter: dict, farm_filter: dict | None = None) -> list:
    farmers = {f["id"]: f for f in await db.farmers.find(farmer_filter, {"_id": 0}).to_list(2000)}
    q = {"farmer_id": {"$in": list(farmers)}}
    if farm_filter:
        q.update(farm_filter)
    farms = await db.farms.find(q, {"_id": 0, "geometry": 0}).to_list(2000)
    return [{**f, "farmer_name": farmers[f["farmer_id"]]["name"], "farmer": farmers[f["farmer_id"]]} for f in farms]


async def search_farms(q: str, allowed_ids) -> list:
    """Search farmer name / farmer ID / village / farm ID within an allowed farmer set (None = all)."""
    base = {} if allowed_ids is None else {"id": {"$in": list(allowed_ids)}}
    if not q:
        return await farmer_rows(base)
    by_farmer = await farmer_rows({**base, **text_query(q, ["name", "id", "village", "reference_id"])})
    by_farm = await farmer_rows(base, text_query(q, ["id", "village", "survey_no"]))
    seen, out = set(), []
    for r in by_farmer + by_farm:
        if r["id"] not in seen:
            seen.add(r["id"])
            out.append(r)
    return out
