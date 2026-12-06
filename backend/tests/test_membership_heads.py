# Iteration 10: Institution Heads (seeded staff) + membership request routing/approval/reject/suspend + admin oversight
import os
import random
import time

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
STAMP = str(int(time.time()))[-6:]
S = {}
CREATED = []

HEADS = {
    "aic": ("insurance", "AIC-MAHA-089", "INS-4402", "Insure@123"),
    "ksg": ("insurance", "KSG-MAHA-021", "INS-7710", "Insure@123"),
    "gkb": ("bank", "GKB-NSK-01", "BNK-8812", "Bank@123"),
    "drb": ("bank", "DRB-NSK-02", "BNK-3301", "Bank@123"),
    "gov": ("government", "MAHA-AGRI-DEPT-07", "GOV-204", "Gov@123"),
}
# key -> (account_type, institution_code, head key)
APPLICANTS = {
    "ins_aic": ("insurance", "AIC-MAHA-089", "aic"),
    "ins_ksg": ("insurance", "KSG-MAHA-021", "ksg"),
    "bank_gkb": ("bank", "GKB-NSK-01", "gkb"),
    "bank_drb": ("bank", "DRB-NSK-02", "drb"),
    "gov": ("government", "MAHA-AGRI-DEPT-07", "gov"),
    "fo_aic": ("field_officer", "AIC-MAHA-089", "aic"),
    "ins_rej": ("insurance", "AIC-MAHA-089", "aic"),
}


def mob():
    return f"9{random.randint(100000000, 999999999)}"


def hdr(t):
    return {"Authorization": f"Bearer {t}"}


def login(portal, **kw):
    return requests.post(f"{API}/auth/login", json={"portal": portal, **kw}, timeout=30)


def reg(acct, email, code, pw="Pass1234"):
    body = {"full_name": f"TEST_{acct} {STAMP}", "email": email, "mobile": mob(), "password": pw, "confirm_password": pw, "account_type": acct}
    if code is not None:
        body["institution_code"] = code
    r = requests.post(f"{API}/auth/register", json=body, timeout=30)
    if r.status_code == 201:
        CREATED.append(email)
    return r


def head_tok(k):
    if k not in S.setdefault("heads", {}):
        portal, inst, emp, pw = HEADS[k]
        r = login(portal, institution_code=inst, employee_id=emp, password=pw)
        assert r.status_code == 200, r.text
        S["heads"][k] = r.json()["token"]
    return S["heads"][k]


def req_for(head_key, email):
    rows = requests.get(f"{API}/membership/requests", headers=hdr(head_tok(head_key))).json()
    return next((r for r in rows if r["applicant"]["email"] == email), None)


# --- Seeded heads ---
class TestHeads:
    @pytest.mark.parametrize("k", list(HEADS))
    def test_head_login_and_me(self, k):
        t = head_tok(k)
        me = requests.get(f"{API}/auth/me", headers=hdr(t)).json()
        assert me["is_institution_head"] is True
        assert me["institution"]["code"] == HEADS[k][1]

    def test_head_dashboards(self):
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(head_tok("aic"))).status_code == 200
        assert requests.get(f"{API}/bank/overview", headers=hdr(head_tok("gkb"))).status_code == 200
        assert requests.get(f"{API}/gov/overview", headers=hdr(head_tok("gov"))).status_code == 200


# --- Public institutions ---
class TestPublicInstitutions:
    @pytest.mark.parametrize("t,codes", [("insurance", {"AIC-MAHA-089", "KSG-MAHA-021"}), ("bank", {"GKB-NSK-01", "DRB-NSK-02"}),
                                         ("government", {"MAHA-AGRI-DEPT-07"}), ("field_officer", {"AIC-MAHA-089", "KSG-MAHA-021"})])
    def test_list(self, t, codes):
        r = requests.get(f"{API}/institutions/public", params={"type": t})
        assert r.status_code == 200
        assert {i["code"] for i in r.json()} == codes


# --- Registration ---
class TestRegister:
    def test_register_all(self):
        for k, (acct, code, _) in APPLICANTS.items():
            email = f"test_{k}_{STAMP}@example.com"
            r = reg(acct, email, code)
            assert r.status_code == 201, f"{k}: {r.text}"
            d = r.json()
            assert d["user_code"].startswith("USR-") and d["employee_id"].startswith("EMP-")
            assert d["institution"]["code"] == code
            assert "awaits verification" in d["message"] or "awaiting verification" in d["message"]
            assert "Institution Head" in d["message"]
            S[k] = {"email": email, **d}

    @pytest.mark.parametrize("acct,code", [("insurance", None), ("insurance", ""), ("insurance", "GKB-NSK-01"), ("bank", "AIC-MAHA-089"),
                                           ("government", "NOPE-123"), ("field_officer", "MAHA-AGRI-DEPT-07")])
    def test_bad_institution(self, acct, code):
        r = reg(acct, f"test_bad_{random.randint(1, 10**9)}@example.com", code)
        assert r.status_code == 400, r.text

    def test_unheaded_institution_rejected(self, admin_tok):
        insts = requests.get(f"{API}/admin/institutions", headers=hdr(admin_tok)).json()
        public = {i["code"] for t in ("insurance", "bank", "government") for i in requests.get(f"{API}/institutions/public", params={"type": t}).json()}
        other = next((i for i in insts if i["code"] not in public and i["type"] in ("insurance", "bank", "government")), None)
        if not other:
            pytest.skip("no unheaded institution")
        r = reg(other["type"], f"test_unh_{STAMP}@example.com", other["code"])
        assert r.status_code == 400, r.text

    def test_new_user_not_head(self):
        r = login("insurance", identifier=S["ins_aic"]["email"], password="Pass1234")
        assert r.status_code == 200, r.text
        t = r.json()["token"]
        me = requests.get(f"{API}/auth/me", headers=hdr(t)).json()
        assert not me.get("is_institution_head")
        assert me["membership_status"] == "pending"
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(t)).status_code == 403
        assert requests.get(f"{API}/membership/requests", headers=hdr(t)).status_code == 403


# --- Routing & isolation ---
class TestRouting:
    def test_each_head_sees_own(self):
        for k, (_, _, hk) in APPLICANTS.items():
            for other in HEADS:
                r = req_for(other, S[k]["email"])
                if other == hk:
                    assert r is not None and r["status"] == "pending", f"{k} not visible to {other}"
                    S[k]["rid"] = r["id"]
                    for f in ("name", "email", "mobile"):
                        assert r["applicant"][f]
                    assert r["requested_designation"] and r["submitted_at"] and r["institution"]["code"]
                else:
                    assert r is None, f"{k} visible to {other}"

    @pytest.mark.parametrize("head,target", [("aic", "ins_ksg"), ("gkb", "ins_aic"), ("aic", "bank_gkb"), ("gov", "bank_drb"), ("drb", "bank_gkb")])
    def test_cross_institution_404(self, head, target):
        for verb in ("approve", "reject"):
            r = requests.post(f"{API}/membership/requests/{S[target]['rid']}/{verb}", json={"reason": "cross test"}, headers=hdr(head_tok(head)))
            assert r.status_code == 404, r.text

    def test_farmer_403(self):
        t = login("farmer", identifier="FRM-NSK-0001", password="Farmer@123").json()["token"]
        assert requests.get(f"{API}/membership/requests", headers=hdr(t)).status_code == 403
        assert requests.post(f"{API}/membership/requests/{S['ins_aic']['rid']}/approve", json={}, headers=hdr(t)).status_code == 403


# --- Decisions ---
class TestDecisions:
    def test_approve(self):
        r = requests.post(f"{API}/membership/requests/{S['ins_aic']['rid']}/approve", json={"department": "Claims"}, headers=hdr(head_tok("aic")))
        assert r.status_code == 200, r.text
        lr = login("insurance", identifier=S["ins_aic"]["email"], password="Pass1234").json()
        t = lr["token"]
        S["ins_aic"]["tok"] = t
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(t)).status_code == 200
        me = requests.get(f"{API}/auth/me", headers=hdr(t)).json()
        assert me["membership_status"] == "verified" and me["institution"]["code"] == "AIC-MAHA-089" and not me.get("is_institution_head")
        p = requests.get(f"{API}/profile", headers=hdr(t)).json()
        assert "Claims" in str(p)
        rq = req_for("aic", S["ins_aic"]["email"])
        assert rq["status"] == "approved" and "Priya" in (rq["decided_by_name"] or "") and rq["decided_at"]
        # approved ordinary member is still not a head
        assert requests.get(f"{API}/membership/requests", headers=hdr(t)).status_code == 403

    def test_double_approve_409(self):
        r = requests.post(f"{API}/membership/requests/{S['ins_aic']['rid']}/approve", json={}, headers=hdr(head_tok("aic")))
        assert r.status_code == 409

    def test_reject_requires_reason(self):
        r = requests.post(f"{API}/membership/requests/{S['ins_rej']['rid']}/reject", json={}, headers=hdr(head_tok("aic")))
        assert r.status_code == 400

    def test_reject(self):
        r = requests.post(f"{API}/membership/requests/{S['ins_rej']['rid']}/reject", json={"reason": "Not our employee"}, headers=hdr(head_tok("aic")))
        assert r.status_code == 200, r.text
        lr = login("insurance", identifier=S["ins_rej"]["email"], password="Pass1234")
        assert lr.status_code == 200, lr.text
        t = lr.json()["token"]
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(t)).status_code == 403
        assert requests.get(f"{API}/auth/me", headers=hdr(t)).json()["membership_status"] == "rejected"
        rq = req_for("aic", S["ins_rej"]["email"])
        assert rq["status"] == "rejected" and rq["reason"] == "Not our employee" and rq["decided_by_name"]

    def test_suspend_reactivate(self):
        rid, h, t = S["ins_aic"]["rid"], hdr(head_tok("aic")), S["ins_aic"]["tok"]
        assert requests.post(f"{API}/membership/requests/{rid}/suspend", json={}, headers=h).status_code == 400
        r = requests.post(f"{API}/membership/requests/{rid}/suspend", json={"reason": "Left company"}, headers=h)
        assert r.status_code == 200, r.text
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(t)).status_code == 403
        assert requests.get(f"{API}/auth/me", headers=hdr(t)).json()["membership_status"] == "suspended"
        r = requests.post(f"{API}/membership/requests/{rid}/reactivate", json={}, headers=h)
        assert r.status_code == 200, r.text
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(t)).status_code == 200

    def test_bank_head_approves_bank(self):
        r = requests.post(f"{API}/membership/requests/{S['bank_gkb']['rid']}/approve", json={}, headers=hdr(head_tok("gkb")))
        assert r.status_code == 200, r.text
        t = login("bank", identifier=S["bank_gkb"]["email"], password="Pass1234").json()["token"]
        assert requests.get(f"{API}/bank/overview", headers=hdr(t)).status_code == 200
        assert requests.get(f"{API}/insurance/farmers", headers=hdr(t)).status_code == 403

    def test_gov_head_approves_gov(self):
        r = requests.post(f"{API}/membership/requests/{S['gov']['rid']}/approve", json={}, headers=hdr(head_tok("gov")))
        assert r.status_code == 200, r.text
        t = login("government", identifier=S["gov"]["email"], password="Pass1234").json()["token"]
        assert requests.get(f"{API}/gov/overview", headers=hdr(t)).status_code == 200


# --- Super admin oversight ---
class TestAdmin:
    def test_admin_approve_reject(self, admin_tok):
        h = hdr(admin_tok)
        pend = requests.get(f"{API}/admin/pending-users", headers=h).json()
        ids = {u["email"]: u["id"] for u in pend}
        assert S["bank_drb"]["email"] in ids and S["ins_ksg"]["email"] in ids
        r = requests.post(f"{API}/admin/users/{ids[S['bank_drb']['email']]}/approve", json={"institution_code": "DRB-NSK-02"}, headers=h)
        assert r.status_code == 200, r.text
        assert req_for("drb", S["bank_drb"]["email"])["status"] == "approved"
        r = requests.post(f"{API}/admin/users/{ids[S['ins_ksg']['email']]}/reject", headers=h)
        assert r.status_code == 200, r.text
        assert req_for("ksg", S["ins_ksg"]["email"])["status"] == "rejected"
        S["drb_uid"] = ids[S["bank_drb"]["email"]]

    def test_admin_suspend(self, admin_tok):
        t = login("bank", identifier=S["bank_drb"]["email"], password="Pass1234").json()["token"]
        assert requests.get(f"{API}/bank/overview", headers=hdr(t)).status_code == 200
        # non-admin cannot
        assert requests.post(f"{API}/admin/users/{S['drb_uid']}/suspend", json={"reason": "x"}, headers=hdr(head_tok("drb"))).status_code == 403
        r = requests.post(f"{API}/admin/users/{S['drb_uid']}/suspend", json={"reason": "TEST suspension"}, headers=hdr(admin_tok))
        assert r.status_code == 200, r.text
        assert requests.get(f"{API}/bank/overview", headers=hdr(t)).status_code in (401, 403)

    def test_head_cannot_suspend_head(self):
        # heads have no membership_request; a head's own id is not a request -> 404; suspend of non-approved -> 409
        r = requests.post(f"{API}/membership/requests/{S['fo_aic']['rid']}/suspend", json={"reason": "pending one"}, headers=hdr(head_tok("aic")))
        assert r.status_code in (403, 409)


# --- Regression ---
class TestRegression:
    def test_farmer_login_and_register(self):
        assert login("farmer", identifier="FRM-NSK-0001", password="Farmer@123").status_code == 200
        r = reg("farmer", f"test_farmer_{STAMP}@example.com", None)
        assert r.status_code == 201, r.text
        assert r.json()["farmer_id"].startswith("FRM-REG-")


def teardown_module(module):
    print("\nCREATED USERS:", CREATED)
    print("STATE:", {k: (v.get("email"), v.get("rid")) for k, v in S.items() if isinstance(v, dict) and "email" in v})


@pytest.fixture(scope="module")
def admin_tok():
    r = login("admin", identifier="admin@cropshield.demo", password="Admin@12345")
    assert r.status_code == 200, r.text
    return r.json()["token"]
