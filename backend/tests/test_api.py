"""End-to-end API tests. Run: REACT_APP_BACKEND_URL=<url> pytest backend/tests -q"""
import os
import uuid

import requests

API = os.environ.get("API_URL") or f"{os.environ['REACT_APP_BACKEND_URL']}/api"
INS = {"portal": "insurance", "institution_code": "AIC-MAHA-089", "employee_id": "INS-4402", "password": "Insure@123"}
INS2 = {"portal": "insurance", "institution_code": "KSG-MAHA-021", "employee_id": "INS-7710", "password": "Insure@123"}
BANK = {"portal": "bank", "institution_code": "GKB-NSK-01", "employee_id": "BNK-8812", "password": "Bank@123"}
GOV = {"portal": "government", "institution_code": "MAHA-AGRI-DEPT-07", "employee_id": "GOV-204", "password": "Gov@123"}


def h(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=20)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_invalid_login():
    assert requests.post(f"{API}/auth/login", json={**INS, "password": "nope"}).status_code == 401


def test_refresh_and_me():
    t = requests.post(f"{API}/auth/refresh", headers=h(INS)).json()["token"]
    assert requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {t}"}).json()["role"] == "insurance"


def test_role_restrictions():
    assert requests.post(f"{API}/insurance/claims/CLM-26-1001/action", json={"action": "approve"}, headers=h(BANK)).status_code == 403
    assert requests.post(f"{API}/insurance/claims/CLM-26-1001/action", json={"action": "initiate_payment"}, headers=h(GOV)).status_code == 403
    assert requests.patch(f"{API}/gov/land/FARM-NSK-0001", json={"status": "Verified"}, headers=h(INS)).status_code == 403
    assert requests.post(f"{API}/insurance/farms", json={}, headers=h(BANK)).status_code == 403


def test_institution_isolation():
    claims = requests.get(f"{API}/insurance/claims", headers=h(INS2)).json()
    assert all(c["institution_id"] == "inst-ins-2" for c in claims)
    assert requests.get(f"{API}/insurance/farmers/FRM-NSK-0001", headers=h(INS2)).status_code == 403


def test_farmer_only_own_data():
    f = h({"portal": "farmer", "identifier": "FRM-NSK-0002", "password": "Farmer@123"})
    farms = requests.get(f"{API}/farmer/farms", headers=f).json()
    assert farms and all(x["id"] for x in farms)
    assert requests.get(f"{API}/insurance/claims", headers=f).status_code == 403


def test_polygon_validation_and_ai_missing_data():
    hd = h(INS)
    bad = requests.post(f"{API}/insurance/farms", headers=hd, json={"farmer_id": "FRM-NSK-0001", "geometry": {"type": "Polygon", "coordinates": [[[73.9, 20.1], [73.91, 20.1]]]}})
    assert bad.status_code == 400
    sat = requests.get(f"{API}/farms/FARM-NSK-0013/satellite", headers=hd).json()
    assert sat["analysis"]["category"] in ("Insufficient Data", "Healthy", "Normal", "Moderate Stress", "Severe Stress")


def test_offline_sync_dedupe_and_claim_flow():
    hd, ref = h(GOV), str(uuid.uuid4())
    body = {"name": f"TEST_Sync {ref[:6]}", "village_id": "VIL-OZAR", "client_ref": ref}
    a = requests.post(f"{API}/gov/farmers", json=body, headers=hd).json()
    b = requests.post(f"{API}/gov/farmers", json=body, headers=hd).json()
    assert a["id"] == b["id"] and b.get("synced_duplicate")
    rej = requests.post(f"{API}/insurance/claims/CLM-26-1002/action", json={"action": "reject"}, headers=h(INS))
    assert rej.status_code == 400
