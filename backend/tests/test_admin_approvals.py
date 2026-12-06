# Admin approvals + institutions + helpline admin API tests (iteration 8)
import os
import time
import random
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
STAMP = str(int(time.time()))[-6:]
CREATED = {}


def _login(**kw):
    return requests.post(f"{API}/auth/login", json=kw, timeout=30)


def _tok(r):
    d = r.json()
    return d.get("token") or d.get("access_token")


@pytest.fixture(scope="module")
def admin():
    r = _login(portal="admin", identifier="admin@cropshield.demo", password="Admin@12345")
    assert r.status_code == 200, r.text
    s = requests.Session()
    t = _tok(r)
    if t:
        s.headers["Authorization"] = f"Bearer {t}"
    else:
        s.cookies.update(r.cookies)
    return s


@pytest.fixture(scope="module")
def insurance():
    r = _login(portal="insurance", institution_code="AIC-MAHA-089", employee_id="INS-4402", password="Insure@123")
    assert r.status_code == 200, r.text
    s = requests.Session()
    t = _tok(r)
    if t:
        s.headers["Authorization"] = f"Bearer {t}"
    else:
        s.cookies.update(r.cookies)
    return s


def _register(kind):
    email = f"test_api_{kind}_{STAMP}@example.com"
    mobile = str(random.choice([6, 7, 8, 9])) + "".join(random.choice("0123456789") for _ in range(9))
    r = requests.post(f"{API}/auth/register", json={"full_name": f"TEST_API {kind}", "email": email, "mobile": mobile,
                                                    "password": "Pass1234", "confirm_password": "Pass1234", "account_type": kind}, timeout=30)
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "pending"
    CREATED[kind] = email
    return email


def _pending_id(admin, email):
    rows = admin.get(f"{API}/admin/pending-users").json()
    for u in rows:
        if u["email"] == email:
            assert "password_hash" not in u
            return u["id"]
    return None


class TestAdminAPI:
    def test_admin_login(self, admin):
        r = admin.get(f"{API}/auth/me")
        assert r.status_code == 200
        assert r.json().get("role") == "super_admin" or r.json().get("user", {}).get("role") == "super_admin"

    def test_institutions(self, admin):
        r = admin.get(f"{API}/admin/institutions")
        assert r.status_code == 200
        rows = r.json()
        assert rows and all(set(i.keys()) <= {"id", "code", "name", "type"} for i in rows)
        assert {"bank", "insurance", "government"} <= {i["type"] for i in rows}
        assert "password_hash" not in r.text

    def test_non_admin_403(self, insurance):
        assert insurance.get(f"{API}/admin/pending-users").status_code == 403
        assert insurance.get(f"{API}/admin/institutions").status_code == 403
        assert insurance.put(f"{API}/admin/helpline", json={"number": "+912212345678"}).status_code == 403

    def test_unauth_401(self):
        assert requests.get(f"{API}/admin/pending-users").status_code in (401, 403)
        assert requests.get(f"{API}/admin/institutions").status_code in (401, 403)

    def test_approve_unknown_404(self, admin):
        r = admin.post(f"{API}/admin/users/does-not-exist/approve", json={"institution_code": "GKB-NSK-01"})
        assert r.status_code == 404
        assert admin.post(f"{API}/admin/users/does-not-exist/reject").status_code == 404

    def test_pending_cannot_login_and_wrong_type_400(self, admin):
        email = _register("bank")
        r = _login(portal="bank", identifier=email, password="Pass1234")
        assert r.status_code == 403, r.text
        uid = _pending_id(admin, email)
        assert uid
        r = admin.post(f"{API}/admin/users/{uid}/approve", json={"institution_code": "AIC-MAHA-089"})
        assert r.status_code == 400, r.text
        insts = admin.get(f"{API}/admin/institutions").json()
        bank = next(i["code"] for i in insts if i["type"] == "bank")
        r = admin.post(f"{API}/admin/users/{uid}/approve", json={"institution_code": bank})
        assert r.status_code == 200 and r.json()["approved"] is True
        assert _pending_id(admin, email) is None
        r = _login(portal="bank", identifier=email, password="Pass1234")
        assert r.status_code == 200, r.text
        # approving twice -> 404
        assert admin.post(f"{API}/admin/users/{uid}/approve", json={"institution_code": bank}).status_code == 404

    def test_reject_flow(self, admin):
        email = _register("insurance")
        uid = _pending_id(admin, email)
        r = admin.post(f"{API}/admin/users/{uid}/reject")
        assert r.status_code == 200
        r = _login(portal="insurance", identifier=email, password="Pass1234")
        assert r.status_code == 403
        assert "not approved" in r.text

    def test_field_officer_insurance_inst(self, admin):
        email = _register("field_officer")
        uid = _pending_id(admin, email)
        insts = admin.get(f"{API}/admin/institutions").json()
        gov = next(i["code"] for i in insts if i["type"] == "government")
        assert admin.post(f"{API}/admin/users/{uid}/approve", json={"institution_code": gov}).status_code == 400
        r = admin.post(f"{API}/admin/users/{uid}/approve", json={"institution_code": "aic-maha-089"})
        assert r.status_code == 200
        r = _login(portal="insurance", identifier=email, password="Pass1234")
        assert r.status_code == 200, r.text

    def test_helpline_invalid_400(self, admin):
        assert admin.put(f"{API}/admin/helpline", json={"number": "abc"}).status_code == 400

    def test_regression_logins(self):
        assert _login(portal="insurance", institution_code="AIC-MAHA-089", employee_id="INS-4402", password="Insure@123").status_code == 200

    def test_print_created(self):
        print("CREATED_TEST_USERS:", CREATED)
