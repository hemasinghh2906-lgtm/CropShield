import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, UserPlus } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Wordmark } from "@/components/Logo";
import { Field, inputCls } from "@/components/kit";
import { HelplineDialog } from "@/components/HelplineSave";

const TYPES = [
  ["farmer", "Farmer", "Instant access"],
  ["insurance", "Insurance Company", "Verified by Institution Head"],
  ["bank", "Bank", "Verified by Institution Head"],
  ["government", "Government Officer", "Verified by Institution Head"],
  ["field_officer", "Field Officer", "Verified by Institution Head"],
];
const HOME = { farmer: "farmer", insurance: "insurance", bank: "bank", government: "government", field_officer: "insurance" };

function PwInput({ id, value, onChange, show, toggle }) {
  return (
    <div className="relative">
      <input data-testid={`register-${id}-input`} type={show ? "text" : "password"} className={`${inputCls} pr-11`} value={value} onChange={onChange} autoComplete="new-password" />
      <button type="button" data-testid={`register-${id}-toggle`} onClick={toggle} aria-label={show ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5C6B62] hover:text-[#133E2B]">
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export default function Register() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const pre = sp.get("portal");
  const [f, setF] = useState({ full_name: "", email: "", mobile: "", password: "", confirm_password: "", account_type: TYPES.some((t) => t[0] === pre) ? pre : "farmer", institution_code: "" });
  const [insts, setInsts] = useState([]);
  useEffect(() => { if (f.account_type !== "farmer") api.get("/institutions/public", { params: { type: f.account_type } }).then((r) => setInsts(r.data)).catch(() => setInsts([])); }, [f.account_type]);
  const [show, setShow] = useState({ password: false, confirm_password: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const portal = HOME[f.account_type];

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (Object.entries(f).some(([k, v]) => (k !== "institution_code" || f.account_type !== "farmer") && !v.trim())) return setErr("Please fill in all fields.");
    if (f.password !== f.confirm_password) return setErr("Passwords do not match.");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/register", f);
      setDone(data);
      if (["farmer", "insurance", "field_officer"].includes(f.account_type)) setHelpOpen(true);
    } catch (ex) { setErr(errMsg(ex)); }
    setBusy(false);
  };

  return (
    <div className="min-h-screen bg-[#F4F6F5] px-4 py-8" data-testid="register-page">
      <HelplineDialog open={helpOpen} onClose={() => setHelpOpen(false)} type={f.account_type === "farmer" ? "farmer" : "insurance"} welcome />
      <div className="mx-auto max-w-xl">
        <div className="mb-6 flex items-center justify-between">
          <Link to={`/login/${portal}`} data-testid="register-back-to-login-top" className="inline-flex items-center gap-2 rounded-full border border-[#E2E8E5] bg-white px-4 py-2 text-sm font-semibold text-[#133E2B] hover:bg-[#EAF4EE]"><ArrowLeft className="h-4 w-4" /> Back to Login</Link>
          <Wordmark />
        </div>
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-[#E2E8E5] bg-white p-6 shadow-sm sm:p-8">
          {done ? (
            <div className="space-y-4 py-6 text-center" data-testid="register-success">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#2E7D32]" />
              <h1 className="font-display text-2xl font-semibold text-[#18241D]">Account created</h1>
              <p className="text-sm text-[#5C6B62]" data-testid="register-success-message">{done.message}</p>
              <dl className="mx-auto max-w-sm space-y-1 rounded-xl bg-[#F4F6F5] p-4 text-left text-sm" data-testid="register-generated-ids">
                <div className="flex justify-between gap-3"><dt className="text-[#5C6B62]">User ID</dt><dd className="font-mono-data font-semibold" data-testid="generated-user-id">{done.user_code}</dd></div>
                {done.farmer_id && <div className="flex justify-between gap-3"><dt className="text-[#5C6B62]">Farmer ID</dt><dd className="font-mono-data font-semibold" data-testid="generated-farmer-id">{done.farmer_id}</dd></div>}
                {done.employee_id && <div className="flex justify-between gap-3"><dt className="text-[#5C6B62]">Employee ID</dt><dd className="font-mono-data font-semibold" data-testid="generated-employee-id">{done.employee_id}</dd></div>}
                {done.institution && <div className="flex justify-between gap-3"><dt className="text-[#5C6B62]">Institution ID</dt><dd className="text-right font-mono-data font-semibold" data-testid="generated-institution-id">{done.institution.code}<span className="block font-sans text-xs font-normal text-[#5C6B62]">{done.institution.name} · request sent to Institution Head</span></dd></div>}
              </dl>
              <Link to={`/login/${portal}`} data-testid="register-success-login-link" className="inline-block rounded-xl bg-[#133E2B] px-6 py-3 text-sm font-semibold text-white hover:brightness-110">Go to Login</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4" data-testid="register-form" noValidate>
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight text-[#18241D]">Create Account</h1>
                <div className="mt-2 h-1 w-14 rounded-full bg-[#133E2B]" />
              </div>
              <Field label="Account Type">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {TYPES.map(([k, l, h]) => (
                    <button type="button" key={k} data-testid={`register-type-${k}`} onClick={() => setF({ ...f, account_type: k })} className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${f.account_type === k ? "border-[#133E2B] bg-[#EAF4EE]" : "border-[#D5DED9] hover:bg-[#F4F6F5]"}`}>
                      <div className="text-sm font-semibold text-[#18241D]">{l}</div>
                      <div className="text-xs text-[#5C6B62]">{h}</div>
                    </button>
                  ))}
                </div>
              </Field>
              {f.account_type !== "farmer" && <Field label="Your institution"><select data-testid="register-institution-select" className={inputCls} value={f.institution_code} onChange={set("institution_code")}><option value="">Select your institution…</option>{insts.map((i) => <option key={i.code} value={i.code}>{i.name} ({i.code})</option>)}</select></Field>}
              <Field label="Full Name"><input data-testid="register-name-input" className={inputCls} value={f.full_name} onChange={set("full_name")} autoComplete="name" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Email Address"><input data-testid="register-email-input" type="email" className={inputCls} value={f.email} onChange={set("email")} autoComplete="email" /></Field>
                <Field label="Mobile Number"><input data-testid="register-mobile-input" inputMode="numeric" className={inputCls} value={f.mobile} onChange={set("mobile")} placeholder="10-digit number" autoComplete="tel" /></Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Password"><PwInput id="password" value={f.password} onChange={set("password")} show={show.password} toggle={() => setShow({ ...show, password: !show.password })} /></Field>
                <Field label="Confirm Password"><PwInput id="confirm-password" value={f.confirm_password} onChange={set("confirm_password")} show={show.confirm_password} toggle={() => setShow({ ...show, confirm_password: !show.confirm_password })} /></Field>
              </div>
              <p className="text-xs text-[#5C6B62]">Password: at least 8 characters with a letter and a number.</p>
              {err && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="register-error">{err}</div>}
              <button type="submit" disabled={busy} data-testid="register-submit-button" className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#133E2B] py-3 text-base font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Create Account
              </button>
              <p className="text-center text-sm text-[#5C6B62]">Already have an account? <Link to={`/login/${portal}`} data-testid="register-login-link" className="font-semibold text-[#133E2B] hover:underline">Log in</Link></p>
            </form>
          )}
        </motion.div>
      </div>
    </div>
  );
}
