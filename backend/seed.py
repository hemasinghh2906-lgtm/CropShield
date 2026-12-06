"""Synthetic demonstration dataset for Nashik, Maharashtra. All personal, financial and imagery values are synthetic."""
import math
import random
from datetime import date, timedelta

from core import db, hash_password, now_iso, new_id
from engine import analyze, S2_DATASET, S1_DATASET, L9_DATASET
from templates_i18n import render

SEED_VERSION = "v3"
TODAY = date.today()
DEMO_META = {"demo": True, "data_label": "SYNTHETIC DEMONSTRATION DATA"}

VILLAGES = [
    ("Pimpalgaon Baswant", "Niphad", 20.1667, 73.9833, -34), ("Ozar", "Niphad", 20.0950, 73.9280, -12),
    ("Lasalgaon", "Niphad", 20.1500, 74.2333, -18), ("Dindori", "Dindori", 20.2028, 73.8330, -6),
    ("Sinnar", "Sinnar", 19.8500, 74.0000, -38), ("Igatpuri", "Igatpuri", 19.6950, 73.5600, 46),
    ("Trimbakeshwar", "Trimbakeshwar", 19.9320, 73.5310, 28), ("Chandwad", "Chandwad", 20.3290, 74.2470, -26),
    ("Yeola", "Yeola", 20.0420, 74.4890, -31), ("Makhmalabad", "Nashik", 20.0270, 73.7480, -4),
]
FIRST = ["Ramesh", "Suresh", "Sunita", "Vitthal", "Kavita", "Dnyaneshwar", "Sarika", "Balasaheb", "Mangal", "Prakash",
         "Anita", "Sanjay", "Lata", "Dattatray", "Rohini", "Nivrutti", "Shobha", "Ganesh", "Ujwala", "Tukaram",
         "Meena", "Bhausaheb", "Archana", "Shankar", "Pushpa", "Kailas", "Vandana", "Machhindra", "Savita", "Eknath",
         "Jayashree", "Raosaheb"]
LAST = ["Pawar", "Jadhav", "Shinde", "Kadam", "Gaikwad", "More", "Bhosale", "Sonawane", "Aher", "Thakare", "Wagh",
        "Kale", "Deshmukh", "Patil", "Chavan", "Shelke"]
CROPS = ["Onion", "Grapes", "Wheat", "Rice", "Cotton", "Soybean", "Sugarcane", "Maize", "Tomato", "Gram (Chana)"]
SCEN = ["severe", "healthy", "normal", "moderate", "healthy", "flood", "normal", "healthy", "severe", "moderate",
        "healthy", "normal", "insufficient", "healthy", "moderate", "normal", "healthy", "severe", "healthy", "normal",
        "flood", "healthy", "moderate", "normal", "healthy", "healthy", "normal", "severe", "healthy", "moderate",
        "normal", "healthy", "moderate", "healthy"]

INSTITUTIONS = [
    {"id": "inst-ins-1", "code": "AIC-MAHA-089", "name": "Sahyadri Crop Insurance Co. (synthetic)", "type": "insurance"},
    {"id": "inst-ins-2", "code": "KSG-MAHA-021", "name": "Krishi Suraksha General Insurance (synthetic)", "type": "insurance"},
    {"id": "inst-bank-1", "code": "GKB-NSK-01", "name": "Godavari Krishi Bank (synthetic)", "type": "bank"},
    {"id": "inst-bank-2", "code": "DRB-NSK-02", "name": "Deccan Rural Bank (synthetic)", "type": "bank"},
    {"id": "inst-gov-1", "code": "MAHA-AGRI-DEPT-07", "name": "Agriculture Department, Nashik District (demo)", "type": "government"},
]
STAFF = [
    ("inst-ins-1", "INS-4402", "Priya Kulkarni", "Field Claims Officer", "insurance", "Insure@123"),
    ("inst-ins-2", "INS-7710", "Amit Joshi", "Underwriting Officer", "insurance", "Insure@123"),
    ("inst-bank-1", "BNK-8812", "Neha Deshpande", "Agri Loan Officer", "bank", "Bank@123"),
    ("inst-bank-2", "BNK-3301", "Rahul Mehta", "Credit Officer", "bank", "Bank@123"),
    ("inst-gov-1", "GOV-204", "Sachin Bhamre", "Taluka Agriculture Officer", "government", "Gov@123"),
]


def d(n: int) -> str:
    return (TODAY - timedelta(days=n)).isoformat()


def polygon_area_ha(coords):
    lat0 = math.radians(sum(c[1] for c in coords) / len(coords))
    pts = [(c[0] * 111320 * math.cos(lat0), c[1] * 110540) for c in coords]
    a = sum(pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1] for i in range(len(pts) - 1))
    return round(abs(a) / 2 / 10000, 2)


def make_polygon(r, lat, lon):
    ang = r.uniform(0, math.pi)
    w, h = r.uniform(90, 200), r.uniform(70, 160)
    cos_l = math.cos(math.radians(lat))
    pts = []
    for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]:
        x, y = sx * w / 2 * r.uniform(0.85, 1.1), sy * h / 2 * r.uniform(0.85, 1.1)
        xr, yr = x * math.cos(ang) - y * math.sin(ang), x * math.sin(ang) + y * math.cos(ang)
        pts.append([round(lon + xr / (111320 * cos_l), 6), round(lat + yr / 110540, 6)])
    pts.append(pts[0])
    return pts


def ndvi_curve(scen, t, r):
    base = {"healthy": 0.58 + 0.2 * t, "normal": 0.5 + 0.05 * t, "moderate": 0.7 - 0.24 * t ** 2,
            "severe": 0.72 - 0.42 * t ** 1.5, "flood": 0.7 - (0.3 if t > 0.85 else 0.02 * t), "insufficient": 0.6}[scen]
    return round(max(0.08, min(0.9, base + r.uniform(-0.02, 0.02))), 3)


def observations_for(farm_id, scen, r):
    obs = []
    for i in range(11):
        t, cloud = i / 10, r.choice([2, 5, 8, 12, 18, 25, 35, 62, 78])
        if scen == "insufficient" and i != 4:
            cloud = r.choice([71, 84, 92])
        usable = cloud < 60
        obs.append({"source": "Sentinel-2", "dataset": S2_DATASET, "acquired": d(100 - i * 10), "cloud_pct": cloud,
                    "ndvi": ndvi_curve(scen, t, r) if usable else None, "usable": usable,
                    "ndwi": round((0.22 if scen == "flood" and i == 10 else -0.25 + r.uniform(-0.05, 0.05)), 3) if usable else None,
                    "bands": "B4 (Red), B8 (NIR), B3 (Green), SCL cloud mask"})
    for i in range(8):
        last = scen == "flood" and i == 7
        obs.append({"source": "Sentinel-1", "dataset": S1_DATASET, "acquired": d(96 - i * 12), "cloud_pct": None,
                    "vv_db": round(-19.4 if last else r.uniform(-11.5, -9.5), 2),
                    "vh_db": round(-26.0 if last else r.uniform(-18.5, -16), 2), "usable": True,
                    "bands": "VV, VH (IW mode, GRD)"})
    for i in range(6):
        t, cloud = (i * 16) / 100, r.choice([4, 10, 22, 45, 70])
        usable = cloud < 50 and scen != "insufficient"
        obs.append({"source": "Landsat-9", "dataset": L9_DATASET, "acquired": d(98 - i * 16), "cloud_pct": cloud,
                    "ndvi": ndvi_curve(scen, t, r) if usable else None, "usable": usable, "bands": "SR_B4, SR_B5, QA_PIXEL"})
    for o in obs:
        o.update({"id": new_id(), "farm_id": farm_id, "processed": o["acquired"], **DEMO_META})
    return obs


def damage_category(a):
    if a["flood_damage"] == "Possible":
        return "Flood / waterlogging"
    if a["drought_stress"] in ("Likely", "Possible"):
        return "Drought stress"
    return "Vegetation decline"


async def seed():
    if await db.meta.find_one({"key": "seed"}) or await db.farmers.count_documents({}) > 0:
        return False
    r = random.Random(42)
    await db.institutions.insert_many([{**i, "created_at": now_iso()} for i in INSTITUTIONS])
    users = [{"id": new_id(), "institution_id": i, "employee_id": e, "name": n, "designation": des, "role": role,
              "password_hash": hash_password(p), "created_at": now_iso()} for i, e, n, des, role, p in STAFF]
    villages = []
    for name, taluka, lat, lon, dev in VILLAGES:
        vid = "VIL-" + name[:4].upper()
        villages.append({"id": vid, "name": name, "taluka": taluka, "district": "Nashik", "state": "Maharashtra",
                         "gram_panchayat": f"{name} Gram Panchayat", "lat": lat, "lon": lon, "lgd_code": None})
        await db.rainfall_records.insert_one({"id": new_id(), "village_id": vid, "season": "Rabi 2026-27 (to date)",
                                              "normal_mm": 118.0, "actual_mm": round(118 * (1 + dev / 100), 1), "deviation_pct": dev,
                                              "source": "Demonstration rainfall record (CHIRPS-ready)", **DEMO_META})
    await db.villages.insert_many([dict(v) for v in villages])
    farmer_pw = hash_password("Farmer@123")
    farms, farmers, all_obs = [], [], []
    for i in range(32):
        v = villages[i % 10]
        fid = f"FRM-NSK-{i + 1:04d}"
        farmer = {"id": fid, "name": f"{FIRST[i]} {LAST[i % 16]}", "reference_id": f"AGRI-REF-{51200 + i}",
                  "state": "Maharashtra", "district": "Nashik", "taluka": v["taluka"], "village_id": v["id"], "village": v["name"],
                  "gram_panchayat": v["gram_panchayat"], "language": "mr" if i % 3 else "hi",
                  "mobile": None if i in (12, 25) else f"9{r.randint(100000000, 999999999)}",
                  "registered_by": "inst-gov-1" if i % 2 else "inst-ins-1", "registered_at": d(150 - i), **DEMO_META}
        farmers.append(farmer)
        users.append({"id": new_id(), "role": "farmer", "farmer_id": fid, "mobile": farmer["mobile"], "name": farmer["name"],
                      "institution_id": None, "password_hash": farmer_pw, "created_at": now_iso()})
        for k in range(2 if i in (3, 9) else 1):
            n = len(farms)
            lat, lon = v["lat"] + r.uniform(-0.025, 0.025), v["lon"] + r.uniform(-0.025, 0.025)
            coords = make_polygon(r, lat, lon)
            farm = {"id": f"FARM-NSK-{n + 1:04d}", "farmer_id": fid, "village_id": v["id"], "village": v["name"],
                    "taluka": v["taluka"], "gram_panchayat": v["gram_panchayat"], "crop": CROPS[(i + k) % len(CROPS)],
                    "survey_no": f"Gat No. {r.randint(40, 980)}/{r.randint(1, 6)}",
                    "geometry": {"type": "Polygon", "coordinates": [coords]}, "centroid": [round(lat, 6), round(lon, 6)],
                    "area_ha": polygon_area_ha(coords), "boundary_source": "Demonstration boundary (synthetic, not cadastral)",
                    "registered_by": farmer["registered_by"], "registered_at": d(140 - i), "monitored": True,
                    "scenario": SCEN[n], **DEMO_META}
            farms.append(farm)
            all_obs += observations_for(farm["id"], SCEN[n], r)
    vmap = {v["id"]: v for v in villages}
    rain = {x["village_id"]: x for x in await db.rainfall_records.find({}, {"_id": 0}).to_list(100)}
    policies, alerts, health = [], [], []
    for n, f in enumerate(farms):
        a = analyze(f, [o for o in all_obs if o["farm_id"] == f["id"]], rain[f["village_id"]])
        f["health"] = {k: a[k] for k in ("category", "health_score", "ndvi", "env_risk_score", "confidence")}
        health.append({"id": new_id(), "farm_id": f["id"], "at": now_iso(), **a})
        ins = "inst-ins-1" if n % 5 != 4 else "inst-ins-2"
        pol = {"id": new_id(), "policy_no": f"PMFBY-R26-{7100 + n}", "institution_id": ins, "farmer_id": f["farmer_id"],
               "farm_id": f["id"], "scheme": "PMFBY (synthetic policy)", "season": "Rabi 2026-27", "crop": f["crop"],
               "insured_area_ha": f["area_ha"], "sum_insured": round(f["area_ha"] * 62000),
               "premium": round(f["area_ha"] * 62000 * 0.015), "valid_from": "2026-10-15", "valid_to": "2027-04-30",
               "status": "Active", "conditions": "Covers yield loss from drought, flood, inundation and localized calamities "
                                                 "after field verification. AI indicators alone are not proof of loss.", **DEMO_META}
        policies.append(pol)
        if a["category"] in ("Moderate Stress", "Severe Stress"):
            alerts.append({"id": f"ALR-{n + 1:04d}", "institution_id": ins, "farm_id": f["id"], "farmer_id": f["farmer_id"],
                           "policy_id": pol["id"], "village": f["village"], "crop": f["crop"], "area_ha": f["area_ha"],
                           "damage_category": damage_category(a), "risk_level": "High" if a["category"] == "Severe Stress" else "Medium",
                           "observation_date": a["history"][-1]["date"], "ndvi": a["ndvi"], "summary": a["decision"],
                           "evidence": a["evidence"], "recommendation": "Forward for claim assessment" if a["category"] == "Severe Stress"
                           else "Physical verification recommended", "status": "Open", "remarks": [], "consent": None,
                           "created_at": now_iso(), "generated_by": "AI analysis workflow", **DEMO_META})
    await db.farmers.insert_many([dict(x) for x in farmers])
    await db.farms.insert_many([dict(x) for x in farms])
    await db.satellite_observations.insert_many(all_obs)
    await db.farm_health_history.insert_many(health)
    await db.insurance_policies.insert_many(policies)
    await db.users.insert_many(users)
    statuses = ["Approved", "Submitted", "Payment Initiated", "Under Review", "Payment Completed",
                "Additional Verification Required", "Rejected", "Draft", "Payment Completed", "Under Review"]
    claims, payments = [], []
    for k, al in enumerate([x for x in alerts if x["farm_id"] != "FARM-NSK-0001"]):
        st = statuses[k % len(statuses)]
        pol = next(p for p in policies if p["id"] == al["policy_id"])
        amt = round(pol["sum_insured"] * (0.55 if al["risk_level"] == "High" else 0.3))
        cid = f"CLM-26-{1001 + k}"
        al["status"] = "Forwarded for Claim"
        hist = [{"status": "Draft", "at": d(20), "by": "Seed"}] + ([{"status": st, "at": d(12 - k % 8), "by": "Seed"}] if st != "Draft" else [])
        claim = {"id": cid, "institution_id": al["institution_id"], "farmer_id": al["farmer_id"], "farm_id": al["farm_id"],
                 "policy_id": pol["id"], "policy_no": pol["policy_no"], "alert_id": al["id"], "damage_category": al["damage_category"],
                 "amount": amt, "approved_amount": amt if st in ("Approved", "Payment Initiated", "Payment Completed") else None,
                 "status": st, "submitted_at": d(18 - k % 9), "evidence": ["Satellite NDVI time series", "Sentinel-1 backscatter"],
                 "remarks": [], "rejection_reason": "Field verification found crop loss below policy threshold" if st == "Rejected" else None,
                 "history": hist, "priority": al["risk_level"], **DEMO_META}
        claims.append(claim)
        if st in ("Payment Initiated", "Payment Completed"):
            payments.append({"id": new_id(), "claim_id": cid, "institution_id": al["institution_id"], "farmer_id": al["farmer_id"],
                             "amount": amt, "beneficiary_ref": f"DBT-{al['farmer_id'][-4:]}-XX{r.randint(10, 99)}",
                             "transaction_ref": f"SIM-TXN-{r.randint(100000, 999999)}", "status": "Completed" if st == "Payment Completed" else "Initiated",
                             "initiated_at": d(6), "completed_at": d(3) if st == "Payment Completed" else None,
                             "simulated": True, "note": "Simulated payment - no real money moved"})
    await db.damage_alerts.insert_many(alerts)
    if claims:
        await db.insurance_claims.insert_many(claims)
    if payments:
        await db.payment_records.insert_many(payments)
    loan_st = ["Under Review", "Active", "Submitted", "Approved", "Rejected", "Additional Verification Required", "Active",
               "Active", "Submitted", "Under Review", "Active", "Rejected", "Active", "Approved", "Submitted", "Active",
               "Under Review", "Active", "Additional Verification Required", "Active", "Submitted", "Active"]
    loans = []
    for k, st in enumerate(loan_st):
        f = farms[k if k < 12 else k + 6]
        amt = r.choice([75000, 120000, 150000, 200000, 250000, 300000])
        loan = {"id": f"LN-26-{3001 + k}", "bank_id": "inst-bank-1" if k % 6 != 5 else "inst-bank-2", "farmer_id": f["farmer_id"],
                "farm_id": f["id"], "village": f["village"], "crop": f["crop"], "area_ha": f["area_ha"], "product": "Kisan Credit Card (crop loan)",
                "requested_amount": amt, "applied_at": d(60 - k * 2), "status": st, "remarks": [], "rejection_reason":
                "Insufficient repayment capacity for requested amount" if st == "Rejected" else None, "history": [{"status": "Submitted", "at": d(60 - k * 2)}] + ([{"status": st, "at": d(55 - k * 2)}] if st != "Submitted" else []), **DEMO_META}
        if st in ("Approved", "Active"):
            loan["approved_amount"] = amt
        if st == "Active":
            months = r.choice([12, 18, 24])
            emi = round(amt * 1.07 / months)
            paid = r.randint(1, 6)
            loan["active"] = {"start_date": d(200 - k * 5), "duration_months": months, "interest_rate": 7.0, "emi": emi,
                              "instalments_paid": paid, "outstanding": round(amt * 1.07 - emi * paid),
                              "next_due": (TODAY + timedelta(days=10 + k)).isoformat(), "loan_status": "Regular"}
        loans.append(loan)
    await db.loan_applications.insert_many(loans)
    await db.land_verification_records.insert_many([
        {"id": new_id(), "farm_id": f["id"], "farmer_id": f["farmer_id"], "survey_no": f["survey_no"],
         "record_area_ha": round(f["area_ha"] * r.uniform(0.92, 1.08), 2), "mapped_area_ha": f["area_ha"],
         "status": ["Verified", "Pending", "Further Verification Required", "Pending"][n % 4], "remarks": [],
         "record_reference": "Synthetic 7/12 extract reference (demo)", **DEMO_META} for n, f in enumerate(farms)])
    notes = []
    for k, f in enumerate(farmers[:12]):
        notes.append({"id": new_id(), "farmer_id": f["id"], "sender_role": "insurance" if k % 2 == 0 else "bank",
                      "institution_id": "inst-ins-1" if k % 2 == 0 else "inst-bank-1", "template": "policy_confirmation" if k % 2 == 0 else "loan_application",
                      "channels": ["sms", "voice"], "language": f["language"],
                      "text": {lg: render("policy_confirmation" if k % 2 == 0 else "loan_application", lg,
                                           {"policy_no": f"PMFBY-R26-{7100 + k}", "loan_id": f"LN-26-{3001 + k}", "status": "Under Review"})
                               for lg in ("en", "hi", "mr")},
                      "sms_status": "Delivered" if f["mobile"] else "Failed", "voice_status": "Completed" if f["mobile"] else "Failed",
                      "created_at": d(10 - k % 9) + "T10:00:00+00:00", "simulated": True})
    await db.notifications.insert_many(notes)
    await db.monitoring_schedules.insert_many([
        {"id": new_id(), "institution_id": "inst-ins-1", "farm_id": f["id"], "farmer_id": f["farmer_id"], "crop": f["crop"],
         "start_date": d(40), "duration": "90 days", "frequency_days": 7, "assigned_to": "INS-4402",
         "next_check": (TODAY + timedelta(days=2)).isoformat(), "last_check": d(5), "status": "Active", "runs": []} for f in farms[:5]])
    await db.meta.update_one({"key": "seed"}, {"$set": {"version": SEED_VERSION, "at": now_iso()}}, upsert=True)
    return True
