# Helpline contact (vCard) feature: public config, vcard download, admin config RBAC/validation, registration regression
# Run with: pytest tests/test_helpline.py -n 0 -v  (order matters: unconfigured checks run first only if DB has no helpline)
import os
import time
import requests
import pytest

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
TEST_NUM, TEST_NUM2 = "+912212345678", "+912298765432"
TEST_EMAIL, TEST_SITE = "support@example.org", "https://cropshield.example.org"


def _login(payload):
    r = requests.post(f"{API}/auth/login", json=payload)
    if r.status_code != 200:
        pytest.skip(f"login failed {payload.get('portal')}: {r.text}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def admin_h():
    return _login({"portal": "admin", "identifier": "admin@cropshield.demo", "password": "Admin@12345"})


@pytest.fixture(scope="module")
def ins_h():
    return _login({"portal": "insurance", "institution_code": "AIC-MAHA-089", "employee_id": "INS-4402", "password": "Insure@123"})


# Unconfigured state (only meaningful before any admin config exists)
class TestUnconfigured:
    def test_public_and_vcard_unconfigured(self):
        pub = requests.get(f"{API}/helpline/public").json()
        if pub["configured"]:
            pytest.skip("helpline already configured")
        assert pub["number"] is None and pub["org"] == "CropShield"
        r = requests.get(f"{API}/helpline/vcard", params={"type": "farmer"})
        assert r.status_code == 404
        assert "not been configured" in r.json()["detail"]


# Admin config RBAC + validation
class TestAdminConfig:
    def test_unauthenticated(self):
        r = requests.put(f"{API}/admin/helpline", json={"number": TEST_NUM})
        assert r.status_code in (401, 403)

    def test_non_admin_forbidden(self, ins_h):
        r = requests.put(f"{API}/admin/helpline", json={"number": TEST_NUM}, headers=ins_h)
        assert r.status_code == 403

    @pytest.mark.parametrize("body", [
        {"number": "abc"},
        {"number": "12345"},
        {"number": TEST_NUM, "email": "not-an-email"},
        {"number": TEST_NUM, "website": "cropshield.example.org"},
        {"number": TEST_NUM, "website": "ftp://x.org"},
    ])
    def test_invalid_input(self, admin_h, body):
        r = requests.put(f"{API}/admin/helpline", json=body, headers=admin_h)
        assert r.status_code == 400, r.text
        assert "detail" in r.json()

    def test_set_valid(self, admin_h):
        r = requests.put(f"{API}/admin/helpline", json={"number": TEST_NUM, "email": TEST_EMAIL, "website": TEST_SITE}, headers=admin_h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["configured"] is True and d["number"] == TEST_NUM and d["email"] == TEST_EMAIL and d["website"] == TEST_SITE
        pub = requests.get(f"{API}/helpline/public").json()
        assert pub["number"] == TEST_NUM and pub["email"] == TEST_EMAIL and pub["website"] == TEST_SITE


# vCard generation
class TestVcard:
    def test_farmer_vcard(self):
        r = requests.get(f"{API}/helpline/vcard", params={"type": "farmer"})
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("text/vcard")
        assert 'filename="CropShield-Farmer-Support.vcf"' in r.headers["content-disposition"]
        assert r.headers["content-disposition"].startswith("attachment")
        b = r.text
        for s in ["BEGIN:VCARD", "VERSION:3.0", "FN:CropShield Farmer Support", "ORG:CropShield", f"EMAIL;TYPE=WORK:{TEST_EMAIL}", f"URL:{TEST_SITE}"]:
            assert s in b, s
        assert any(l.startswith("TEL") and TEST_NUM in l for l in b.splitlines())
        assert b.strip().endswith("END:VCARD") and b.startswith("BEGIN:VCARD")

    def test_insurance_vcard(self):
        r = requests.get(f"{API}/helpline/vcard", params={"type": "insurance"})
        assert r.status_code == 200
        assert "FN:CropShield Insurance Support" in r.text
        assert "CropShield-Insurance-Support.vcf" in r.headers["content-disposition"]

    def test_bad_type(self):
        r = requests.get(f"{API}/helpline/vcard", params={"type": "bank"})
        assert r.status_code == 400

    def test_update_changes_vcard(self, admin_h):
        r = requests.put(f"{API}/admin/helpline", json={"number": TEST_NUM2, "email": TEST_EMAIL, "website": TEST_SITE}, headers=admin_h)
        assert r.status_code == 200
        v = requests.get(f"{API}/helpline/vcard", params={"type": "farmer"}).text
        assert TEST_NUM2 in v and TEST_NUM not in v
        # restore primary test value
        r = requests.put(f"{API}/admin/helpline", json={"number": TEST_NUM, "email": TEST_EMAIL, "website": TEST_SITE}, headers=admin_h)
        assert r.status_code == 200
        assert TEST_NUM in requests.get(f"{API}/helpline/vcard", params={"type": "farmer"}).text


# Registration validation regression (no account created)
class TestRegisterRegression:
    base = {"full_name": "TEST_Reg", "mobile": "9000000001", "password": "Pass1234", "confirm_password": "Pass1234", "account_type": "farmer"}

    def test_duplicate_email(self):
        r = requests.post(f"{API}/auth/register", json={**self.base, "email": "farm1@test.com", "mobile": f"9{int(time.time()) % 10**9:09d}"})
        assert r.status_code == 409

    def test_bad_mobile(self):
        r = requests.post(f"{API}/auth/register", json={**self.base, "email": "x_test@test.com", "mobile": "12345"})
        assert r.status_code == 400

    def test_password_mismatch(self):
        r = requests.post(f"{API}/auth/register", json={**self.base, "email": "x_test@test.com", "confirm_password": "Other1234"})
        assert r.status_code == 400
