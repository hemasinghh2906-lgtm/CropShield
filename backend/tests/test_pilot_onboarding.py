# Pilot onboarding (routes_pilot.py) + GEE pilot access + demo/real separation regression tests.
# Creates ONE clearly labelled workflow-test record and deletes it at the end (plus the TEST farmer user it registers).
import os
import time
import uuid

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
TEST_SOURCE = "AUTOMATED WORKFLOW TEST - not a real farmer"
RING = [[73.9840, 20.1660], [73.9849, 20.1660], [73.9849, 20.1669], [73.9840, 20.1669], [73.9840, 20.1660]]
TEST_MOBILE = "98" + str(int(time.time()))[-8:]
S = {}


def _env(key):
    for line in open("/app/backend/.env"):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


def mdb():
    return MongoClient(_env("MONGO_URL"))[_env("DB_NAME")]


def login(portal, code=None, emp=None, password=None, identifier=None):
    body = {"portal": portal, "password": password}
    if code:
        body.update(institution_code=code, employee_id=emp)
    else:
        body["identifier"] = identifier
    r = requests.post(f"{API}/auth/login", json=body, timeout=30)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def valid_body(**over):
    b = {"name": "Workflow Test Record", "village": "Pimpalgaon", "taluka": "Niphad", "district": "Nashik", "mobile": TEST_MOBILE,
         "crop": "Grapes", "crop_confirmed_by_farmer": True, "data_source": TEST_SOURCE,
         "consent": {"given": True, "method": "Digital consent", "contact_consent": True}}
    b.update(over)
    return b


@pytest.fixture(scope="module")
def H():
    return {"ins": login("insurance", "AIC-MAHA-089", "INS-4402", "Insure@123"),
            "ins2": login("insurance", "KSG-MAHA-021", "INS-7710", "Insure@123"),
            "bank": login("bank", "GKB-NSK-01", "BNK-8812", "Bank@123"),
            "gov": login("government", "MAHA-AGRI-DEPT-07", "GOV-204", "Gov@123"),
            "farmer": login("farmer", password="Farmer@123", identifier="FRM-NSK-0001")}


class TestPilotFlow:
    def test_00_demo_baseline(self, H):
        r = requests.get(f"{API}/insurance/search", params={"data_class": "demo"}, headers=H["ins"], timeout=30)
        assert r.status_code == 200
        S["demo_count"] = len(r.json())
        assert S["demo_count"] > 0 and all(x["data_class"] == "demo" for x in r.json())
        S["db_demo_farms"] = mdb().farms.count_documents({"data_class": "demo"})
        assert mdb().farms.count_documents({"data_class": {"$exists": False}}) == 0

    def test_01_validation(self, H):
        cases = [
            valid_body(consent={"given": False, "method": "Digital consent", "contact_consent": True}),
            valid_body(consent={"given": True, "method": "Digital consent", "contact_consent": False}),
            valid_body(survey_no="123/4"),
            valid_body(crop_confirmed_by_farmer=False),
            valid_body(data_source=""),
            valid_body(consent={"given": True, "method": "Phone call", "contact_consent": True}),
        ]
        for c in cases:
            r = requests.post(f"{API}/pilot/farmers", json=c, headers=H["ins"], timeout=30)
            assert r.status_code == 400, (c, r.status_code, r.text)
        nb = valid_body(); nb.pop("data_source")
        r = requests.post(f"{API}/pilot/farmers", json=nb, headers=H["ins"], timeout=30)
        assert r.status_code in (400, 422), r.text
        S["missing_source_status"] = r.status_code
        r = requests.post(f"{API}/pilot/farmers", json=valid_body(), headers=H["bank"], timeout=30)
        assert r.status_code == 403

    def test_02_create_and_duplicate(self, H):
        r = requests.post(f"{API}/pilot/farmers", json=valid_body(), headers=H["ins"], timeout=30)
        assert r.status_code == 201, r.text
        S["fid"] = r.json()["id"]
        assert S["fid"].startswith("PLT-") and len(S["fid"]) == 10
        r = requests.post(f"{API}/pilot/farmers", json=valid_body(), headers=H["ins"], timeout=30)
        assert r.status_code == 409

    def test_03_boundary(self, H):
        fid = S["fid"]
        u = f"{API}/pilot/farmers/{fid}/farm"
        base = {"geometry": {"type": "Polygon", "coordinates": [RING]}, "boundary_source": "TEST walked with GPS", "farmer_confirmed": True}
        assert requests.post(u, json={**base, "farmer_confirmed": False}, headers=H["ins"], timeout=30).status_code == 400
        out = {"type": "Polygon", "coordinates": [[[77.2, 28.6], [77.21, 28.6], [77.21, 28.61], [77.2, 28.6]]]}
        assert requests.post(u, json={**base, "geometry": out}, headers=H["ins"], timeout=30).status_code == 400
        assert requests.post(u, json={**base, "geometry": {"type": "Point", "coordinates": [73.98, 20.16]}}, headers=H["ins"], timeout=30).status_code == 400
        assert requests.post(u, json={**base, "geometry": {"type": "Polygon", "coordinates": "x"}}, headers=H["ins"], timeout=30).status_code == 400
        r = requests.post(u, json=base, headers=H["ins"], timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        S["farm"] = d["farm_id"]
        assert d["farm_id"].startswith("PLT-FARM-") and d["created"] is True
        assert 0.85 <= d["area_ha"] <= 1.05, d

    def test_04_list_visibility(self, H):
        r = requests.get(f"{API}/pilot/farmers", headers=H["gov"], timeout=30)
        assert r.status_code == 200
        rec = next(x for x in r.json() if x["id"] == S["fid"])
        assert rec["farms"][0]["farm_id"] == S["farm"]
        assert rec["farms"][0]["land_verification"]["status"] == "Not verified"
        assert rec["mobile"] == TEST_MOBILE
        r = requests.get(f"{API}/pilot/farmers", headers=H["ins"], timeout=30)
        assert any(x["id"] == S["fid"] for x in r.json())
        r = requests.get(f"{API}/pilot/farmers", headers=H["ins2"], timeout=30)
        assert r.status_code == 200 and not any(x["id"] == S["fid"] for x in r.json())
        assert requests.get(f"{API}/pilot/farmers", headers=H["bank"], timeout=30).status_code == 403
        assert requests.get(f"{API}/pilot/farmers", headers=H["farmer"], timeout=30).status_code == 403

    def test_05_access_control(self, H):
        farm = S["farm"]
        for who in ("ins2", "bank", "farmer"):
            r = requests.get(f"{API}/farms/{farm}/gee-observation", headers=H[who], timeout=60)
            assert r.status_code == 403, (who, r.status_code, r.text[:200])
        assert requests.get(f"{API}/farms/{farm}/satellite", headers=H["ins2"], timeout=30).status_code == 403
        assert requests.get(f"{API}/farms/{farm}/satellite", headers=H["bank"], timeout=30).status_code == 403
        r = requests.get(f"{API}/farms/{farm}/satellite", headers=H["ins"], timeout=30)
        assert r.status_code == 200 and "mobile" not in (r.json().get("farmer") or {})
        r = requests.get(f"{API}/farms/{farm}/satellite", headers=H["gov"], timeout=30)
        assert r.status_code == 200 and r.json()["farmer"].get("mobile") == TEST_MOBILE
        assert requests.get(f"{API}/pilot/me", headers=H["ins"], timeout=30).status_code == 403
        r = requests.get(f"{API}/pilot/me", headers=H["farmer"], timeout=30)
        assert r.status_code == 200 and r.json()["id"] == "FRM-NSK-0001"

    def test_06_gee_observation(self, H):
        r = requests.get(f"{API}/farms/{S['farm']}/gee-observation", headers=H["ins"], timeout=150)
        assert r.status_code == 200, r.text[:300]
        d = r.json()
        S["gee"] = d
        print("GEE keys:", list(d.keys()), "prov:", d.get("provenance"), "status:", d.get("quality_status"))
        if d.get("ndvi"):
            assert d["image_id"].startswith("COPERNICUS/S2_SR_HARMONIZED/")
            assert isinstance(d["ndvi"]["mean"], float) and -1 <= d["ndvi"]["mean"] <= 1
            assert d.get("acquisition_timestamp") and "cloud" in d

    def test_07_gee_history(self, H):
        r = requests.get(f"{API}/farms/{S['farm']}/gee-history", headers=H["ins"], timeout=200)
        assert r.status_code == 200, r.text[:300]
        d = r.json()
        print("history:", d["ee_status"], d.get("message"), len(d["sentinel2"]), len(d["sentinel1"]))
        assert d["datasets"] == {"sentinel2": "COPERNICUS/S2_SR_HARMONIZED", "sentinel1": "COPERNICUS/S1_GRD"}
        assert d["ee_status"] == "completed", d.get("message")
        if not d["sentinel2"] and not d["sentinel1"]:
            assert "NO DATA AVAILABLE" in d["message"]
        else:
            s2 = d["sentinel2"][0]
            assert {"ndvi_mean", "usable", "image_id", "acquired", "cloud_pct"} <= set(s2)
            assert d["sentinel1"] and {"vv_db", "vh_db"} <= set(d["sentinel1"][0])
            assert d["sentinel1"][0]["image_id"].startswith("COPERNICUS/S1_GRD/")
        assert requests.get(f"{API}/farms/{S['farm']}/gee-history", headers=H["ins2"], timeout=30).status_code == 403
        assert requests.get(f"{API}/farms/{S['farm']}/gee-history", params={"start": "2026-05-01", "end": "2026-01-01"}, headers=H["ins"], timeout=30).status_code == 400

    def test_08_land_verification(self, H):
        u = f"{API}/pilot/farms/{S['farm']}/land-verification"
        assert requests.patch(u, json={"status": "Under review"}, headers=H["ins"], timeout=30).status_code == 403
        assert requests.patch(u, json={"status": "Verified (authorised record)"}, headers=H["gov"], timeout=30).status_code == 400
        assert requests.patch(u, json={"status": "Bogus"}, headers=H["gov"], timeout=30).status_code == 400
        r = requests.patch(u, json={"status": "Verified (authorised record)", "evidence_source": "TEST 7/12 extract", "evidence_reference": "TEST-REF-1"}, headers=H["gov"], timeout=30)
        assert r.status_code == 200 and r.json()["status"] == "Verified (authorised record)"
        rec = next(x for x in requests.get(f"{API}/pilot/farmers", headers=H["gov"], timeout=30).json() if x["id"] == S["fid"])
        assert rec["farms"][0]["land_verification"]["status"] == "Verified (authorised record)"
        assert rec["farms"][0]["land_verification"]["evidence"][0]["reference"] == "TEST-REF-1"

    def test_09_farmer_linking(self, H):
        email = f"test_pilot_{uuid.uuid4().hex[:6]}@example.com"
        S["email"] = email
        r = requests.post(f"{API}/auth/register", json={"full_name": "TEST Pilot Farmer User", "email": email, "mobile": TEST_MOBILE,
                                                         "password": "Pass1234", "confirm_password": "Pass1234", "account_type": "farmer"}, timeout=30)
        assert r.status_code == 201, r.text
        u = mdb().users.find_one({"email": email}, {"_id": 0, "id": 1, "farmer_id": 1})
        S["uid"] = u["id"]
        assert u["farmer_id"] == S["fid"]
        h = login("farmer", password="Pass1234", identifier=TEST_MOBILE)
        S["hf"] = h
        r = requests.get(f"{API}/pilot/me", headers=h, timeout=30)
        assert r.status_code == 200 and r.json()["id"] == S["fid"] and r.json()["farms"][0]["id"] == S["farm"]
        assert "mobile" not in r.json()
        r = requests.get(f"{API}/farmer/farms", headers=h, timeout=30)
        assert r.status_code == 200, r.text[:300]
        rows = r.json() if isinstance(r.json(), list) else r.json().get("farms", [])
        print("farmer/farms:", rows)
        assert len(rows) == 1 and rows[0]["data_class"] == "pilot"
        r = requests.get(f"{API}/farms/FRM-NSK-0001-F1/gee-observation", headers=h, timeout=30)
        other = mdb().farms.find_one({"farmer_id": "FRM-NSK-0001"}, {"_id": 0, "id": 1})["id"]
        assert requests.get(f"{API}/farms/{other}/gee-observation", headers=h, timeout=30).status_code == 403
        r = requests.get(f"{API}/farms/{S['farm']}/gee-observation", headers=h, timeout=150)
        assert r.status_code == 200, r.text[:300]

    def test_10_csv_and_geojson_import(self, H):
        head = "name,village,taluka,district,mobile,official_farmer_id,crop,crop_confirmed,survey_no,survey_document_ref,consent_given,consent_method,consent_date,contact_consent,data_source"
        row = f"TEST CSV No Consent,Pimpalgaon,Niphad,Nashik,,,,no,,,no,Digital consent,2026-12-01,no,{TEST_SOURCE}"
        r = requests.post(f"{API}/pilot/import/farmers", json={"csv": head + "\n" + row}, headers=H["ins"], timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["imported"] == 0 and d["results"][0]["ok"] is False and "consent" in d["results"][0]["error"].lower()
        ring2 = [[73.9841, 20.1661], [73.9850, 20.1661], [73.9850, 20.1670], [73.9841, 20.1670], [73.9841, 20.1661]]
        gj = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring2]},
              "properties": {"farmer_id": S["fid"], "boundary_source": "TEST GeoJSON import", "farmer_confirmed": True}}
        r = requests.post(f"{API}/pilot/import/boundaries", json={"geojson": gj}, headers=H["ins"], timeout=30)
        assert r.status_code == 200 and r.json()["saved"] == 1, r.text
        S["farm2"] = r.json()["results"][0]["farm_id"]
        bad = {**gj, "properties": {**gj["properties"], "farmer_confirmed": False}}
        r = requests.post(f"{API}/pilot/import/boundaries", json={"geojson": bad}, headers=H["ins"], timeout=30)
        assert r.json()["saved"] == 0
        r = requests.post(f"{API}/pilot/import/boundaries", json={"geojson": gj}, headers=H["ins2"], timeout=30)
        assert r.json()["saved"] == 0

    def test_11_demo_pilot_separation(self, H):
        r = requests.get(f"{API}/insurance/search", params={"data_class": "pilot"}, headers=H["ins"], timeout=30)
        assert r.status_code == 200
        assert r.json() and all(x["data_class"] == "pilot" for x in r.json())
        assert any(x["farm_id"] == S["farm"] for x in r.json())
        r = requests.get(f"{API}/insurance/search", params={"data_class": "demo"}, headers=H["ins"], timeout=30)
        assert all(x["data_class"] == "demo" for x in r.json())
        r = requests.get(f"{API}/insurance/farmer-list", headers=H["ins"], timeout=30)
        assert r.status_code == 200 and not any(x["id"] == S["fid"] for x in r.json())

    def test_12_delete_and_audit(self, H):
        assert requests.delete(f"{API}/pilot/farmers/{S['fid']}", headers=H["ins2"], timeout=30).status_code == 403
        r = requests.delete(f"{API}/pilot/farmers/{S['fid']}", headers=H["ins"], timeout=30)
        assert r.status_code == 200 and r.json()["farms_removed"] == 2
        db = mdb()
        assert db.farmers.count_documents({"id": S["fid"]}) == 0
        assert db.farms.count_documents({"farmer_id": S["fid"]}) == 0
        assert db.gee_observations.count_documents({"farm_id": {"$in": [S["farm"], S.get("farm2")]}}) == 0
        assert requests.get(f"{API}/farms/{S['farm']}/gee-observation", headers=H["ins"], timeout=30).status_code == 404
        r = requests.get(f"{API}/insurance/search", params={"data_class": "demo"}, headers=H["ins"], timeout=30)
        assert len(r.json()) == S["demo_count"]
        assert db.farms.count_documents({"data_class": "demo"}) == S["db_demo_farms"]
        acts = set(db.audit_logs.distinct("action", {"entity_id": {"$in": [S["fid"], S["farm"], "*"]}}))
        for a in ("pilot_register_farmer", "pilot_save_boundary", "pilot_list_view", "pilot_delete_farmer", "pilot_land_verification"):
            assert a in acts, a
        r = requests.get(f"{API}/pilot/me", headers=S["hf"], timeout=30)
        S["me_after_delete"] = r.status_code
        print("pilot/me after erase:", r.status_code)
        assert r.status_code in (404, 403)


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    db = mdb()
    if S.get("fid") and db.farmers.find_one({"id": S["fid"], "data_source": TEST_SOURCE}):
        fids = [f["id"] for f in db.farms.find({"farmer_id": S["fid"]}, {"id": 1})]
        db.farms.delete_many({"farmer_id": S["fid"]})
        db.gee_observations.delete_many({"farm_id": {"$in": fids}})
        db.farmers.delete_one({"id": S["fid"]})
    if S.get("uid"):
        db.users.delete_one({"id": S["uid"]})
