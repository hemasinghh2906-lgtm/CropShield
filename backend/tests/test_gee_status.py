# GEE status endpoint + regression for login and root info
import os
import re
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")


@pytest.fixture(scope="module")
def gee_resp():
    return requests.get(f"{BASE_URL}/api/gee/status", timeout=60)


# GEE status: shape and connection
class TestGeeStatus:
    def test_status_200_and_keys(self, gee_resp):
        assert gee_resp.status_code == 200
        d = gee_resp.json()
        for k in ("authenticated", "project_configured", "connection_status", "error"):
            assert k in d
        assert isinstance(d["authenticated"], bool)
        assert isinstance(d["project_configured"], bool)

    def test_connected(self, gee_resp):
        d = gee_resp.json()
        assert d["authenticated"] is True, d.get("error")
        assert d["project_configured"] is True
        assert d["connection_status"] == "connected"
        assert d["error"] is None

    def test_no_secret_leak(self, gee_resp):
        body = gee_resp.text
        assert "PRIVATE KEY" not in body
        assert "private_key" not in body
        assert ".iam.gserviceaccount.com" not in body
        assert not re.search(r"[\w.-]+@[\w.-]+\.\w+", body)
        for var in ("GEE_SERVICE_ACCOUNT", "GEE_PROJECT_ID"):
            val = os.environ.get(var)
            if val:
                assert val not in body

    def test_repeat_call_stable(self):
        r = requests.get(f"{BASE_URL}/api/gee/status", timeout=60)
        assert r.status_code == 200
        assert r.json()["connection_status"] == "connected"


# Regression: existing endpoints
class TestRegression:
    def test_root(self):
        r = requests.get(f"{BASE_URL}/api/", timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["app"] == "CropShield"
        assert "satellite" in d

    def test_insurance_login(self):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={
            "portal": "insurance", "institution_code": "AIC-MAHA-089",
            "employee_id": "INS-4402", "password": "Insure@123"}, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert isinstance(d.get("token"), str) and len(d["token"]) > 10
