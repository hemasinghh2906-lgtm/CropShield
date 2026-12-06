# Earth Engine farm-specific Sentinel-2 observation + verify endpoints
import os
import re
from datetime import datetime
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
DS = "COPERNICUS/S2_SR_HARMONIZED/"
T = 180


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"portal": "insurance", "institution_code": "AIC-MAHA-089",
                                                         "employee_id": "INS-4402", "password": "Insure@123"}, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code}")
    return r.json()["token"]


@pytest.fixture(scope="module")
def H(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def obs1(H):
    r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation", headers=H, timeout=T)
    assert r.status_code == 200, r.text[:300]
    return r


def _check_genuine(d):
    assert d["provenance"] in ("genuine", "cached"), d.get("detail")
    assert d["image_id"].startswith(DS)
    ts = datetime.fromisoformat(d["acquisition_timestamp"]).date().isoformat()
    assert d["requested_range"]["start"] <= ts <= d["requested_range"]["end"]
    n = d["ndvi"]
    assert -1 <= n["mean"] <= 1 and -1 <= n["min"] <= n["mean"] <= n["max"] <= 1
    assert 0 < n["valid_pixels"] <= n["total_pixels"]
    assert d["images"]["true_color"].startswith("data:image/png;base64,")
    assert d["images"]["ndvi"].startswith("data:image/png;base64,")


# Observation for FARM-NSK-0001
class TestObservation:
    def test_genuine(self, obs1):
        _check_genuine(obs1.json())

    def test_no_secrets(self, obs1):
        body = obs1.text
        assert "PRIVATE KEY" not in body and "private_key" not in body
        assert ".iam.gserviceaccount.com" not in body
        assert "_id" not in obs1.json()

    def test_cached_second_call(self, H, obs1):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation", headers=H, timeout=T)
        d = r.json()
        assert d["provenance"] == "cached"
        assert d["image_id"] == obs1.json()["image_id"]

    def test_no_data_range(self, H):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation", params={"start": "2026-12-02", "end": "2026-12-03"}, headers=H, timeout=T)
        assert r.status_code == 200
        d = r.json()
        assert d["provenance"] == "no_data", d
        assert d["message"] == "NO RECENT DATA AVAILABLE"
        for k in ("ndvi", "images", "image_id"):
            assert k not in d

    @pytest.mark.parametrize("p", [{"start": "2026-12-05", "end": "2026-12-01"}, {"start": "2026-12-01", "end": "2026-12-01"},
                                   {"start": "bad", "end": "2026-12-01"}, {"start": "2026/11/01", "end": "2026-12-01"},
                                   {"start": "2024-01-01", "end": "2026-12-01"}])
    def test_invalid_dates(self, H, p):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation", params=p, headers=H, timeout=60)
        assert r.status_code == 400, r.text

    def test_no_token(self):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation", timeout=60)
        assert r.status_code == 401

    def test_unknown_farm(self, H):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NOPE-9999/gee-observation", headers=H, timeout=60)
        assert r.status_code == 404


# Verify endpoint
class TestVerify:
    def test_verify_ok(self, H, obs1):
        d = obs1.json()
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation/verify", headers=H, timeout=T,
                         params={"image_id": d["image_id"], "acquisition_date": d["acquisition_timestamp"][:10]})
        assert r.status_code == 200
        v = r.json()
        print(v)
        assert v["verified"] is True, v
        assert all(c["passed"] for c in v["checks"])
        assert any("NDVI" in c["check"] for c in v["checks"])

    def test_verify_wrong_date(self, H, obs1):
        d = obs1.json()
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation/verify", headers=H, timeout=T,
                         params={"image_id": d["image_id"], "acquisition_date": "2020-01-01"})
        assert r.status_code == 200
        assert r.json()["verified"] is False

    def test_verify_other_dataset(self, H):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation/verify", headers=H, timeout=60,
                         params={"image_id": "LANDSAT/LC08/C02/T1_L2/LC08_147046_20240101"})
        assert r.status_code == 400

    def test_verify_nonexistent_s2_image(self, H):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/gee-observation/verify", headers=H, timeout=T,
                         params={"image_id": DS + "20990101T000000_20990101T000000_T43QCA"})
        print(r.status_code, r.text[:300])
        assert r.status_code in (200, 400, 404)
        if r.status_code == 200:
            assert r.json()["verified"] is False


# Farm specificity
class TestFarmSpecific:
    def test_different_farms(self, H, obs1):
        res = {"FARM-NSK-0001": obs1.json()}
        for f in ("FARM-NSK-0002", "FARM-NSK-0010"):
            r = requests.get(f"{BASE_URL}/api/farms/{f}/gee-observation", headers=H, timeout=T)
            assert r.status_code == 200
            d = r.json()
            _check_genuine(d)
            res[f] = d
        polys = {str(d["polygon_used"]) for d in res.values()}
        assert len(polys) == 3
        stats = {(d["ndvi"]["mean"], d["ndvi"]["total_pixels"]) for d in res.values()}
        print({k: (v["ndvi"], v["image_id"]) for k, v in res.items()})
        assert len(stats) == 3


# Regression
class TestRegression:
    def test_gee_status(self):
        r = requests.get(f"{BASE_URL}/api/gee/status", timeout=60)
        assert r.status_code == 200 and r.json()["authenticated"] is True

    def test_satellite(self, H):
        r = requests.get(f"{BASE_URL}/api/farms/FARM-NSK-0001/satellite", headers=H, timeout=60)
        assert r.status_code == 200
