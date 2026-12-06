# Boundary type/recorded-area validation (routes_pilot._save_boundary), CHIRPS/ERA5 weather + AI analysis (routes_gee) and RBAC.
# Uses the pre-existing labelled workflow test record PLT-019509 / PLT-FARM-073ef9 (deleted manually at the end of the session).
# Creates one extra TEST farmer for boundary validation and deletes it in teardown.
import os
import time

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
FARMER, FARM = "PLT-019509", "PLT-FARM-073ef9"
RING = [[73.9840, 20.1660], [73.9849, 20.1660], [73.9849, 20.1669], [73.9840, 20.1669], [73.9840, 20.1660]]
S = {}


def login(portal, code=None, emp=None, password=None, identifier=None):
    body = {"portal": portal, "password": password}
    if code:
        body.update(institution_code=code, employee_id=emp)
    else:
        body["identifier"] = identifier
    r = requests.post(f"{API}/auth/login", json=body, timeout=30)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def H():
    h = {"ins": login("insurance", "AIC-MAHA-089", "INS-4402", "Insure@123"),
         "ins2": login("insurance", "KSG-MAHA-021", "INS-7710", "Insure@123"),
         "bank": login("bank", "GKB-NSK-01", "BNK-8812", "Bank@123"),
         "gov": login("government", "MAHA-AGRI-DEPT-07", "GOV-204", "Gov@123"),
         "farmer": login("farmer", password="Farmer@123", identifier="FRM-NSK-0001")}
    yield h
    for fid in S.get("created", []):
        requests.delete(f"{API}/pilot/farmers/{fid}", headers=h["ins"], timeout=30)


def bnd(**over):
    b = {"geometry": {"type": "Polygon", "coordinates": [RING]}, "boundary_source": "TEST boundary", "farmer_confirmed": True}
    b.update(over)
    return b


# ---- boundary types ----
class TestBoundary:
    def test_create_test_farmer(self, H):
        r = requests.post(f"{API}/pilot/farmers", headers=H["ins"], timeout=30, json={
            "name": f"TEST_Boundary Check {int(time.time())}", "village": "Pimpalgaon", "taluka": "Niphad",
            "data_source": "AUTOMATED WORKFLOW TEST - not a real farmer", "consent": {"given": True, "method": "Digital consent"}})
        assert r.status_code == 201, r.text
        S["fid"] = r.json()["id"]
        S.setdefault("created", []).append(S["fid"])

    @pytest.mark.parametrize("bt", ["official_cadastral", "authorized_import"])
    def test_official_needs_reference(self, H, bt):
        r = requests.post(f"{API}/pilot/farmers/{S['fid']}/farm", headers=H["ins"], json=bnd(boundary_type=bt), timeout=30)
        assert r.status_code == 400 and "source reference" in r.json()["detail"]
        r = requests.post(f"{API}/pilot/farmers/{S['fid']}/farm", headers=H["ins"], json=bnd(boundary_type=bt, source_reference="   "), timeout=30)
        assert r.status_code == 400

    def test_unknown_type(self, H):
        r = requests.post(f"{API}/pilot/farmers/{S['fid']}/farm", headers=H["ins"], json=bnd(boundary_type="satellite_guess"), timeout=30)
        assert r.status_code == 400 and "boundary_type" in r.json()["detail"]

    def test_discrepancy_and_list(self, H):
        r = requests.post(f"{API}/pilot/farmers/{S['fid']}/farm", headers=H["ins"], timeout=30,
                          json=bnd(boundary_type="official_cadastral", source_reference="TEST 7/12 ref", recorded_area_ha=0.8))
        assert r.status_code == 200, r.text
        area = r.json()["area_ha"]
        rows = requests.get(f"{API}/pilot/farmers", headers=H["ins"], timeout=30).json()
        fm = [x for x in rows if x["id"] == S["fid"]][0]["farms"][0]
        assert fm["boundary_type_label"] == "Official cadastral boundary"
        assert fm["recorded_area_ha"] == 0.8 and fm["source_reference"] == "TEST 7/12 ref"
        assert fm["area_discrepancy_pct"] == round((area - 0.8) / 0.8 * 100, 1)

    def test_existing_record_listed(self, H):
        rows = requests.get(f"{API}/pilot/farmers", headers=H["ins"], timeout=30).json()
        fm = [x for x in rows if x["id"] == FARMER][0]["farms"][0]
        assert fm["farm_id"] == FARM and fm["boundary_type_label"] == "Authorized imported boundary"
        assert fm["recorded_area_ha"] == 1.0 and fm["area_discrepancy_pct"] is not None and fm["source_reference"]


# ---- CHIRPS + ERA5 weather ----
class TestWeather:
    def test_weather(self, H):
        r = requests.get(f"{API}/farms/{FARM}/gee-weather", headers=H["ins"], timeout=150)
        assert r.status_code == 200
        w = r.json()
        print("WEATHER", {k: w.get(k) for k in ("provenance", "chirps", "era5_land", "message")})
        assert w["provenance"] in ("genuine", "cached"), w
        c, e = w["chirps"], w["era5_land"]
        assert c["dataset"] == "UCSB-CHG/CHIRPS/DAILY" and e["dataset"] == "ECMWF/ERA5_LAND/DAILY_AGGR"
        assert isinstance(c["rain_mm"], (int, float)) and isinstance(c["baseline_mm_5yr_same_window"], (int, float))
        assert isinstance(c["deviation_pct"], (int, float)) and len(c["window_end"]) == 10
        assert isinstance(e["soil_moisture_m3m3"], float) and 0 < e["soil_moisture_m3m3"] < 1
        assert isinstance(e["tmax_mean_c"], float) and 5 < e["tmax_mean_c"] < 50
        assert "Reanalysis" in e["kind"] and "not a forecast" in e["kind"]
        r2 = requests.get(f"{API}/farms/{FARM}/gee-weather", headers=H["ins"], timeout=150).json()
        assert r2["provenance"] == "cached" and r2["chirps"] == c


# ---- AI analysis ----
class TestAnalysis:
    def test_post_analysis(self, H):
        t = time.time()
        r = requests.post(f"{API}/farms/{FARM}/ai-analysis", headers=H["ins"], timeout=200)
        print("ANALYSIS took", round(time.time() - t, 1), "s")
        assert r.status_code == 200, r.text
        a = r.json()
        S["a"] = a
        print("RISK", a["risk"], a["confidence"], a["anomaly"], a["evidence"], a.get("radar"))
        assert a["risk"] in ("Low", "Moderate", "High", "Insufficient Data")
        assert isinstance(a["confidence"], int) and 0 < a["confidence"] <= 85
        assert a["sources"] == ["COPERNICUS/S2_SR_HARMONIZED", "COPERNICUS/S1_GRD", "UCSB-CHG/CHIRPS/DAILY", "ECMWF/ERA5_LAND/DAILY_AGGR"]
        lim = " ".join(a["limitations"])
        assert "crop loss" in lim and "ownership" in lim and "insurance eligibility" in lim
        assert a["recommended"]
        if a["risk"] != "Insufficient Data":
            assert len(a["ndvi"]["series"]) >= 3 and a["ndvi"]["latest_date"] in a["evidence"][0]
            assert f"{a['ndvi']['latest']:.3f}" in a["evidence"][0]
            assert a["weather"]["chirps"]["window_end"] in " ".join(a["evidence"])
            assert a["radar"] is None or a["radar"]["date"] in " ".join(a["evidence"])

    def test_get_last(self, H):
        g = requests.get(f"{API}/farms/{FARM}/ai-analysis", headers=H["ins"], timeout=30).json()
        assert g["id"] == S["a"]["id"] and g["risk"] == S["a"]["risk"]

    def test_health_updated(self, H):
        r = requests.get(f"{API}/farms/{FARM}/satellite", headers=H["ins"], timeout=60)
        assert r.status_code == 200, r.text
        m = {"Low": "Normal", "Moderate": "Moderate Stress", "High": "Severe Stress", "Insufficient Data": "Insufficient Data"}
        assert r.json()["farm"]["health"]["category"] == m[S["a"]["risk"]]

    def test_gov_can_post(self, H):
        r = requests.post(f"{API}/farms/{FARM}/ai-analysis", headers=H["gov"], timeout=200)
        assert r.status_code == 200 and r.json()["risk"] == S["a"]["risk"]


# ---- access control ----
class TestAccess:
    @pytest.mark.parametrize("who", ["ins2", "bank", "farmer"])
    def test_forbidden(self, H, who):
        for m, p in (("get", "gee-weather"), ("get", "ai-analysis"), ("post", "ai-analysis")):
            r = getattr(requests, m)(f"{API}/farms/{FARM}/{p}", headers=H[who], timeout=60)
            assert r.status_code == 403, (who, m, p, r.status_code)

    def test_farmer_cannot_post_own(self, H):
        r = requests.post(f"{API}/farms/FARM-NSK-0001/ai-analysis", headers=H["farmer"], timeout=60)
        assert r.status_code == 403

    def test_unauth(self):
        for m, p in (("get", "gee-weather"), ("get", "ai-analysis"), ("post", "ai-analysis")):
            assert getattr(requests, m)(f"{API}/farms/{FARM}/{p}", timeout=30).status_code == 401

    def test_gee_status(self, H):
        r = requests.get(f"{API}/gee/status", headers=H["ins"], timeout=60)
        assert r.status_code == 200 and r.json().get("authenticated") is True, r.text
