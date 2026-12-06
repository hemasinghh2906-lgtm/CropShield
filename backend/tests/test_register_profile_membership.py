# Iteration 9: registration with generated IDs, institution membership gating, admin approval, profile APIs
import base64
import os
import random
import time

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
STAMP = str(int(time.time()))[-6:]
ORG = f"TEST_Auto Insurers {STAMP} Ltd"
CREATED = []  # (email, user_code) of created users for manual cleanup
S = {}


def mob():
    return f"9{random.randint(100000000, 999999999)}"


def reg(acct, email, org=None, mobile=None, pw="Pass1234"):
    body = {"full_name": f"TEST_{acct} {STAMP}", "email": email, "mobile": mobile or mob(), "password": pw, "confirm_password": pw, "account_type": acct}
    if org is not None:
        body["organization"] = org
    r = requests.post(f"{API}/auth/register", json=body, timeout=30)
    if r.status_code == 201:
        CREATED.append((email, r.json().get("user_code")))
    return r, body


def login(portal, **kw):
    return requests.post(f"{API}/auth/login", json={"portal": portal, **kw}, timeout=30)


def hdr(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def admin_tok():
    r = login("admin", identifier="admin@cropshield.demo", password="Admin@12345")
    assert r.status_code == 200, r.text
    return r.json()["token"]


# --- Registration ---
class TestRegister:
    def test_farmer_register_and_login(self):
        email = f"test_farmer_{STAMP}@example.com"
        r, b = reg("farmer", email)
        assert r.status_code == 201, r.text
        d = r.json()
        assert d["user_code"].startswith("USR-") and len(d["user_code"]) == 12
        assert d["farmer_id"].startswith("FRM-REG-")
        assert "approv" not in d["message"].lower()
        lr = login("farmer", identifier=email, password="Pass1234")
        assert lr.status_code == 200, lr.text
        S["farmer"] = {"tok": lr.json()["token"], "email": email, "mobile": b["mobile"], **d}
        p = requests.get(f"{API}/profile", headers=hdr(S["farmer"]["tok"])).json()
        assert p["user_code"] == d["user_code"] and p["role"] == "farmer" and p["farmer_id"] == d["farmer_id"]
        assert p["status"] == "active" and p["membership_status"] == "not_applicable"
        assert "password_hash" not in p

    def test_insurance_register_new_inst(self):
        r, b = reg("insurance", f"test_ins1_{STAMP}@example.com", ORG)
        assert r.status_code == 201, r.text
        d = r.json()
        assert d["employee_id"].startswith("EMP-") and d["institution"]["code"].startswith("INS-")
        assert d["membership_status"] == "pending" and d["institution"]["newly_registered"] is True
        S["ins1"] = {**d, "email": b["email"], "mobile": b["mobile"]}

    def test_insurance_same_org_diff_case_reuses(self):
        r, b = reg("insurance", f"test_ins2_{STAMP}@example.com", "  " + ORG.upper() + " ")
        assert r.status_code == 201, r.text
        d = r.json()
        assert d["institution"]["code"] == S["ins1"]["institution"]["code"]
        assert d["institution"]["newly_registered"] is False
        assert d["employee_id"] != S["ins1"]["employee_id"]
        S["ins2"] = {**d, "email": b["email"]}

    def test_field_officer_role_insurance(self):
        r, _ = reg("field_officer", f"test_fo_{STAMP}@example.com", ORG)
        assert r.status_code == 201, r.text
        assert r.json()["role"] == "insurance" and r.json()["institution"]["code"] == S["ins1"]["institution"]["code"]

    def test_bank_same_name_separate(self):
        r, b = reg("bank", f"test_bank_{STAMP}@example.com", ORG)
        assert r.status_code == 201, r.text
        assert r.json()["institution"]["code"].startswith("BNK-")
        S["bank"] = {**r.json(), "email": b["email"]}

    def test_government(self):
        r, b = reg("government", f"test_gov_{STAMP}@example.com", f"TEST_Agri Dept {STAMP}")
        assert r.status_code == 201, r.text
        assert r.json()["institution"]["code"].startswith("GOV-")
        S["gov"] = {**r.json(), "email": b["email"]}

    def test_missing_org(self):
        for t in ("insurance", "bank", "government", "field_officer"):
            r, _ = reg(t, f"test_noorg_{t}_{STAMP}@example.com")
            assert r.status_code == 400, (t, r.text)

    def test_duplicates(self):
        r, _ = reg("farmer", S["farmer"]["email"].upper())
        assert r.status_code == 409
        r, _ = reg("farmer", f"test_dupm_{STAMP}@example.com", mobile=S["farmer"]["mobile"])
        assert r.status_code == 409


# --- Access control ---
class TestAccess:
    def test_pending_insurance_403(self):
        lr = login("insurance", identifier=S["ins1"]["email"], password="Pass1234")
        assert lr.status_code == 200, lr.text
        u = lr.json()["user"]
        assert u["institution_id"] is None and u["membership_status"] == "pending"
        t = lr.json()["token"]
        S["ins1"]["tok"] = t
        for ep in ("/insurance/farmers", "/insurance/alerts", "/insurance/overview", "/insurance/claims"):
            r = requests.get(f"{API}{ep}", headers=hdr(t))
            assert r.status_code == 403, (ep, r.status_code)
            assert "membership" in r.json()["detail"].lower()
        p = requests.get(f"{API}/profile", headers=hdr(t)).json()
        assert p["membership_status"] == "pending" and p["institution"] is None
        assert p["requested_institution"]["code"] == S["ins1"]["institution"]["code"]

    def test_pending_bank_gov_403(self):
        t = login("bank", identifier=S["bank"]["email"], password="Pass1234").json()["token"]
        assert requests.get(f"{API}/bank/loans", headers=hdr(t)).status_code == 403
        assert requests.get(f"{API}/bank/overview", headers=hdr(t)).status_code == 403
        t = login("government", identifier=S["gov"]["email"], password="Pass1234").json()["token"]
        assert requests.get(f"{API}/gov/overview", headers=hdr(t)).status_code == 403
        assert requests.get(f"{API}/gov/farmers", headers=hdr(t)).status_code == 403

    def test_farmer_403_insurance(self):
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(S["farmer"]["tok"])).status_code == 403

    def test_seeded_logins(self):
        cases = [("insurance", "AIC-MAHA-089", "INS-4402", "Insure@123", "/insurance/farmers"),
                 ("bank", "GKB-NSK-01", "BNK-8812", "Bank@123", "/bank/loans"),
                 ("government", "MAHA-AGRI-DEPT-07", "GOV-204", "Gov@123", "/gov/overview")]
        for portal, ic, eid, pw, ep in cases:
            r = login(portal, institution_code=ic, employee_id=eid, password=pw)
            assert r.status_code == 200, (portal, r.text)
            t = r.json()["token"]
            assert requests.get(f"{API}{ep}", headers=hdr(t)).status_code == 200, ep
            p = requests.get(f"{API}/profile", headers=hdr(t)).json()
            assert p["institution"]["code"] == ic and p["membership_status"] == "verified"
        r = login("farmer", identifier="FRM-NSK-0001", password="Farmer@123")
        assert r.status_code == 200

    def test_no_other_profile_route(self):
        r = requests.get(f"{API}/profile/some-other-id", headers=hdr(S["farmer"]["tok"]))
        assert r.status_code in (404, 405)
        assert requests.get(f"{API}/profile").status_code == 401


# --- Admin approval ---
class TestAdmin:
    def test_pending_list(self, admin_tok):
        rows = requests.get(f"{API}/admin/pending-users", headers=hdr(admin_tok)).json()
        emails = {r["email"]: r for r in rows}
        assert S["ins1"]["email"] in emails
        row = emails[S["ins1"]["email"]]
        assert row["organization"] and row["employee_id"] == S["ins1"]["employee_id"] and row["pending_institution_id"]
        assert "password_hash" not in row
        hema = [r for r in rows if r["email"] == "hemasinghh2906@gmail.com"]
        print("hema:", hema[:1])

    def test_mismatch_400(self, admin_tok):
        r = requests.post(f"{API}/admin/users/{self._uid(admin_tok, S['ins1']['email'])}/approve", headers=hdr(admin_tok),
                          json={"institution_code": S["bank"]["institution"]["code"]})
        assert r.status_code == 400

    def _uid(self, admin_tok, email):
        rows = requests.get(f"{API}/admin/pending-users", headers=hdr(admin_tok)).json()
        return next(r["id"] for r in rows if r["email"] == email)

    def test_approve(self, admin_tok):
        uid = self._uid(admin_tok, S["ins1"]["email"])
        r = requests.post(f"{API}/admin/users/{uid}/approve", headers=hdr(admin_tok),
                          json={"institution_code": S["ins1"]["institution"]["code"], "department": "Claims"})
        assert r.status_code == 200, r.text
        # old token now works too (require reads DB)
        lr = login("insurance", identifier=S["ins1"]["email"], password="Pass1234")
        assert lr.json()["user"]["institution_id"]
        t = lr.json()["token"]
        S["ins1"]["tok"] = t
        for ep in ("/insurance/farmers", "/insurance/alerts", "/insurance/overview"):
            assert requests.get(f"{API}{ep}", headers=hdr(t)).status_code == 200, ep
        p = requests.get(f"{API}/profile", headers=hdr(t)).json()
        assert p["institution"]["code"] == S["ins1"]["institution"]["code"] and p["department"] == "Claims"
        assert p["membership_status"] == "verified"

    def test_reject(self, admin_tok):
        uid = self._uid(admin_tok, S["ins2"]["email"])
        assert requests.post(f"{API}/admin/users/{uid}/reject", headers=hdr(admin_tok)).status_code == 200
        lr = login("insurance", identifier=S["ins2"]["email"], password="Pass1234")
        assert lr.status_code == 200, lr.text
        t = lr.json()["token"]
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(t)).status_code == 403
        assert requests.get(f"{API}/profile", headers=hdr(t)).json()["membership_status"] == "rejected"

    def test_admin_profile(self, admin_tok):
        p = requests.get(f"{API}/profile", headers=hdr(admin_tok)).json()
        assert p["role"] == "super_admin" and p["admin"]["permissions"]
        assert isinstance(p["admin"]["pending_requests"], int) and p["admin"]["institutions"] > 0
        acts = [a["action"] for a in p["admin"]["activity"]]
        assert "approve_user" in acts and "reject_user" in acts
        assert p["admin"]["last_login"]


# --- Profile editing ---
class TestProfileEdit:
    def test_edit_name_mobile(self):
        t = S["farmer"]["tok"]
        nm = mob()
        r = requests.patch(f"{API}/profile", headers=hdr(t), json={"name": f"TEST_Renamed {STAMP}", "mobile": nm})
        assert r.status_code == 200, r.text
        p = requests.get(f"{API}/profile", headers=hdr(t)).json()
        assert p["name"] == f"TEST_Renamed {STAMP}" and p["mobile"] == nm
        S["farmer"]["mobile"] = nm

    def test_dup_and_invalid_mobile(self):
        t = S["farmer"]["tok"]
        other = requests.get(f"{API}/profile", headers=hdr(S["ins1"]["tok"])).json()["mobile"]
        assert requests.patch(f"{API}/profile", headers=hdr(t), json={"mobile": other}).status_code == 409
        assert requests.patch(f"{API}/profile", headers=hdr(t), json={"mobile": "12345"}).status_code == 400
        assert requests.patch(f"{API}/profile", headers=hdr(t), json={"name": "a"}).status_code == 400

    def test_photo(self):
        t = S["farmer"]["tok"]
        png = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 100).decode()
        assert requests.put(f"{API}/profile/photo", headers=hdr(t), json={"image": png}).status_code == 200
        assert requests.get(f"{API}/profile", headers=hdr(t)).json()["photo"] == png
        big = "data:image/png;base64," + "A" * 450_000
        assert requests.put(f"{API}/profile/photo", headers=hdr(t), json={"image": big}).status_code == 400
        assert requests.put(f"{API}/profile/photo", headers=hdr(t), json={"image": "data:text/html;base64,PGI+"}).status_code == 400
        assert requests.put(f"{API}/profile/photo", headers=hdr(t), json={"image": None}).status_code == 200
        assert requests.get(f"{API}/profile", headers=hdr(t)).json()["photo"] is None

    def test_password(self):
        t = S["farmer"]["tok"]
        u = f"{API}/profile/password"
        assert requests.post(u, headers=hdr(t), json={"current_password": "Wrong1234", "new_password": "NewPass123"}).status_code == 400
        assert requests.post(u, headers=hdr(t), json={"current_password": "Pass1234", "new_password": "short"}).status_code == 400
        assert requests.post(u, headers=hdr(t), json={"current_password": "Pass1234", "new_password": "Pass1234"}).status_code == 400
        assert requests.post(u, headers=hdr(t), json={"current_password": "Pass1234", "new_password": "NewPass123"}).status_code == 200
        assert login("farmer", identifier=S["farmer"]["email"], password="NewPass123").status_code == 200
        assert login("farmer", identifier=S["farmer"]["email"], password="Pass1234").status_code == 401


def test_zz_print_created():
    print("CREATED USERS:", CREATED)
    print("INSTITUTIONS:", {k: v.get("institution", {}).get("code") for k, v in S.items() if isinstance(v, dict) and v.get("institution")})
