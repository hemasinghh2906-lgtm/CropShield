# Monitoring schedule "Run check now" (POST /api/insurance/monitoring/{sid}/run) - live Earth Engine path
import os
import time
import json
import requests
import pytest
from datetime import date

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
FARM = "FARM-NSK-0001"
STATE = {}


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"portal": "insurance", "institution_code": "AIC-MAHA-089",
                                                         "employee_id": "INS-4402", "password": "Insure@123"}, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _sched(H, farm):
    rows = requests.get(f"{BASE_URL}/api/insurance/monitoring", headers=H, timeout=30).json()
    s = [x for x in rows if x["farm_id"] == farm]
    return s[0] if s else None


def _genuine(H, farm):
    r = requests.get(f"{BASE_URL}/api/farms/{farm}/satellite", headers=H, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    obs = d.get("observations", d) if isinstance(d, dict) else d
    return [o for o in obs if isinstance(o, dict) and o.get("demo") is False]


# Run check: live mode, then duplicate suppression
class TestRun:
    def test_run_live(self, H):
        s = _sched(H, FARM)
        if not s:
            r = requests.post(f"{BASE_URL}/api/insurance/monitoring", headers=H, json={"farm_id": FARM, "start_date": date.today().isoformat(),
                              "duration": "90 days", "frequency_days": 7, "assigned_to": "INS-4402"}, timeout=30)
            assert r.status_code == 200, r.text
            s = r.json()
        STATE["sid"] = s["id"]
        last = (s.get("runs") or [None])[-1]
        if last:
            from datetime import datetime, timezone
            age = (datetime.now(timezone.utc) - datetime.fromisoformat(last["at"])).total_seconds()
            if age < 62:
                time.sleep(62 - age)
        STATE["runs_before"] = len(s.get("runs") or [])
        STATE["gen_before"] = _genuine(H, FARM)
        t = time.time()
        r = requests.post(f"{BASE_URL}/api/insurance/monitoring/{s['id']}/run", headers=H, timeout=150)
        print("run1", r.status_code, round(time.time() - t, 1), r.text[:500])
        assert r.status_code == 200, r.text
        d = r.json()
        STATE["run1"] = d
        assert d["mode"] == "live"
        assert isinstance(d["new_acquisitions"], int) and isinstance(d["usable"], int)
        assert d.get("category")
        assert not d.get("duplicate_suppressed")

    def test_duplicate_suppressed(self, H):
        sid = STATE["sid"]
        r = requests.post(f"{BASE_URL}/api/insurance/monitoring/{sid}/run", headers=H, timeout=150)
        print("run2", r.status_code, r.text[:400])
        assert r.status_code == 200
        d = r.json()
        assert d.get("duplicate_suppressed") is True
        s = [x for x in requests.get(f"{BASE_URL}/api/insurance/monitoring", headers=H, timeout=30).json() if x["id"] == sid][0]
        assert len(s["runs"]) == STATE["runs_before"] + 1
        assert s["last_check"][:10] == date.today().isoformat()
        assert s["runs"][-1]["at"] == d["at"]
        assert s["runs"][-1]["category"] == STATE["run1"]["category"]

    def test_genuine_obs_unique_and_valid(self, H):
        gen = _genuine(H, FARM)
        ids = [o["image_id"] for o in gen if o.get("image_id")]
        print("genuine obs", [(o.get("acquired"), o.get("ndvi"), o.get("image_id")) for o in gen])
        assert len(ids) == len(set(ids)), "duplicate image_id"
        assert len(gen) == len(STATE["gen_before"]) + STATE["run1"]["new_acquisitions"]
        for o in gen:
            assert o["image_id"].startswith("COPERNICUS/S2_SR_HARMONIZED/")
            assert -1 <= o["ndvi"] <= 1
            assert "2026-" in o["acquired"] and o["acquired"] <= date.today().isoformat()


# Error handling + regression
class TestErrors:
    def test_unknown_schedule_404(self, H):
        r = requests.post(f"{BASE_URL}/api/insurance/monitoring/nope-xyz/run", headers=H, timeout=30)
        assert r.status_code == 404
        assert "private_key" not in r.text and "gserviceaccount" not in r.text

    def test_unauth(self):
        r = requests.post(f"{BASE_URL}/api/insurance/monitoring/nope/run", timeout=30)
        assert r.status_code in (401, 403)

    def test_gee_observation_regression(self, H):
        r = requests.get(f"{BASE_URL}/api/farms/{FARM}/gee-observation", headers=H, timeout=150)
        print("gee-obs", r.status_code, r.text[:300])
        assert r.status_code == 200
        assert "private_key" not in r.text and "gserviceaccount" not in r.text


# No-imagery: farm polygon over open Pacific
class TestOcean:
    def test_ocean_farm_run(self, H):
        lon, lat = -150.0, 0.0
        ring = [[lon, lat], [lon + 0.003, lat], [lon + 0.003, lat + 0.003], [lon, lat + 0.003], [lon, lat]]
        r = requests.post(f"{BASE_URL}/api/insurance/farms", headers=H, json={"farmer_id": "FRM-NSK-0001", "geometry": {"type": "Polygon", "coordinates": [ring]},
                          "survey_no": "TEST_OCEAN", "crop": "TEST_crop", "create_policy": False, "client_ref": "TEST_ocean_mon_run"}, timeout=30)
        print("farm save", r.status_code, r.text[:300])
        if r.status_code != 200:
            pytest.skip(f"farm save rejected: {r.status_code} {r.text[:200]}")
        fid = r.json()["farm_id"]
        STATE["ocean_farm"] = fid
        s = _sched(H, fid)
        if not s:
            r = requests.post(f"{BASE_URL}/api/insurance/monitoring", headers=H, json={"farm_id": fid, "start_date": date.today().isoformat(),
                              "duration": "30 days", "frequency_days": 7, "assigned_to": "INS-4402"}, timeout=30)
            assert r.status_code == 200, r.text
            s = r.json()
        STATE["ocean_sid"] = s["id"]
        r = requests.post(f"{BASE_URL}/api/insurance/monitoring/{s['id']}/run", headers=H, timeout=150)
        print("ocean run", r.status_code, r.text[:500])
        assert r.status_code != 500
        assert "private_key" not in r.text and "gserviceaccount" not in r.text
        if r.status_code == 200:
            d = r.json()
            if not d.get("duplicate_suppressed"):
                assert d["new_acquisitions"] == 0
                assert (d.get("message") or "").startswith("NO RECENT DATA AVAILABLE")
        else:
            assert "detail" in r.json()
        with open("/tmp/ocean_ids.json", "w") as f:
            json.dump(STATE, f, default=str)
