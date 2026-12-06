import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, KeyRound, Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLang } from "@/lib/i18n";
import { Wordmark } from "@/components/Logo";
import { Btn, Field, inputCls } from "@/components/kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const CFG = {
  insurance: { emoji: "🛡️", title: "Insurance Employee Login", tag: "Claims · Monitoring · Payments", accent: "#133E2B", img: "/img/fields.jpg", inst: "Institution ID", ph: "e.g. AIC-MAHA-089", home: "/insurance" },
  bank: { emoji: "🏦", title: "Bank Employee Login", tag: "Agricultural lending desk", accent: "#1565C0", img: "/img/road.jpg", inst: "Bank Institution ID", ph: "e.g. GKB-NSK-01", home: "/bank" },
  government: { emoji: "⚖️", title: "Government Employee Login", tag: "Agriculture & revenue department", accent: "#8A5A12", img: "/img/hero.jpg", inst: "Department ID", ph: "e.g. MAHA-AGRI-DEPT-07", home: "/gov" },
  admin: { emoji: "🔐", title: "Administrator Login", tag: "Account approvals · Settings", accent: "#133E2B", img: "/img/hero.jpg", home: "/admin" },
  farmer: { emoji: "👨‍🌾", title: "किसान / शेतकरी Login", tag: "Farmer Portal", accent: "#2E7D32", img: "/img/fields.jpg", home: "/farmer" },
};
const FT = {
  id: { en: "Farmer ID or registered mobile", hi: "किसान आईडी या मोबाइल नंबर", mr: "शेतकरी आयडी किंवा मोबाइल नंबर" },
  pw: { en: "Password", hi: "पासवर्ड", mr: "पासवर्ड" }, otp: { en: "OTP", hi: "ओटीपी", mr: "ओटीपी" },
  send: { en: "Send OTP", hi: "ओटीपी भेजें", mr: "ओटीपी पाठवा" }, login: { en: "Login", hi: "लॉगिन करें", mr: "लॉगिन करा" },
  lang: { en: "Language", hi: "भाषा", mr: "भाषा" },
};

function Forgot({ open, setOpen, portal, form }) {
  const [token, setToken] = useState(null);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const req = async () => {
    try {
      const { data } = await api.post("/auth/forgot-password", { portal, ...form });
      setMsg(data.message); setToken(data.demo_token);
    } catch (e) { setMsg(errMsg(e)); }
  };
  const reset = async () => {
    try { await api.post("/auth/reset-password", { token, new_password: pw }); toast.success("Password updated. Please log in."); setOpen(false); setToken(null); setMsg(""); } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-testid="forgot-password-dialog">
        <DialogHeader><DialogTitle>Reset password</DialogTitle></DialogHeader>
        <p className="text-sm text-[#5C6B62]">Uses the {portal === "farmer" ? "Farmer ID / mobile" : "Institution ID and Employee ID"} entered on the login form.</p>
        {!token ? <Btn onClick={req} data-testid="forgot-request-button"><KeyRound className="h-4 w-4" />Request reset</Btn> : (
          <div className="space-y-3">
            <Field label="Demo reset token (email/SMS delivery not connected)"><input readOnly value={token} className={`${inputCls} font-mono-data text-xs`} /></Field>
            <Field label="New password (min 8 characters)"><input data-testid="forgot-new-password" type="password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputCls} /></Field>
            <Btn onClick={reset} data-testid="forgot-reset-button">Set new password</Btn>
          </div>
        )}
        {msg && <p className="text-sm text-[#133E2B]" data-testid="forgot-message">{msg}</p>}
      </DialogContent>
    </Dialog>
  );
}

export default function Login() {
  const { portal } = useParams();
  const [sp] = useSearchParams();
  const c = CFG[portal];
  const { login } = useAuth();
  const { lang, setLang } = useLang();
  const nav = useNavigate();
  const [form, setForm] = useState({ institution_code: "", employee_id: "", identifier: "" });
  const [pw, setPw] = useState("");
  const [otpMode, setOtpMode] = useState(false);
  const [otp, setOtp] = useState("");
  const [err, setErr] = useState(sp.get("expired") ? "Your session expired. Please log in again." : "");
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [emailMode, setEmailMode] = useState(portal === "admin");
  if (!c) return <div className="p-10">Unknown portal. <Link to="/" className="underline">Back</Link></div>;
  const farmer = portal === "farmer";
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (farmer || emailMode ? !form.identifier.trim() : !form.institution_code.trim() || !form.employee_id.trim()) return setErr("Please fill in all fields.");
    if (otpMode ? otp.length !== 6 : pw.length < 1) return setErr(otpMode ? "Enter the 6-digit OTP." : "Please enter your password.");
    setBusy(true);
    try {
      const u = await login({ portal, ...(emailMode ? { identifier: form.identifier } : form), password: otpMode ? null : pw, otp: otpMode ? otp : null });
      nav(["insurance", "bank", "government"].includes(u.role) && !u.institution_id ? "/profile" : c.home);
    } catch (ex) { setErr(errMsg(ex)); }
    setBusy(false);
  };
  const sendOtp = async () => {
    try { const { data } = await api.post("/auth/otp/request", { identifier: form.identifier }); toast.success(`Demo SMS (simulated): your OTP is ${data.demo_otp}`, { duration: 12000 }); } catch (e) { setErr(errMsg(e)); }
  };
  const L = (k) => (farmer ? FT[k][lang] : FT[k].en);

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]" data-testid={`login-page-${portal}`}>
      <div className="relative hidden overflow-hidden lg:block" style={{ background: c.accent }}>
        <img src={c.img} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40 mix-blend-luminosity" />
        <div className="absolute inset-0" style={{ background: `linear-gradient(160deg, ${c.accent}ee, ${c.accent}88 55%, #0B261Acc)` }} />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <Wordmark dark />
          <div>
            <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-7xl">{c.emoji}</motion.div>
            <h2 className="mt-6 font-display text-4xl font-semibold leading-tight">{c.title}</h2>
            <p className="mt-3 text-sm uppercase tracking-[0.2em] text-white/80">{c.tag}</p>
          </div>
          <p className="text-xs text-white/70">Authorised personnel only. All access is logged.</p>
        </div>
      </div>
      <div className="flex flex-col bg-white px-5 py-8 sm:px-12">
        <div className="flex items-center justify-between">
          <Link to="/" data-testid="back-to-portals-link" className="inline-flex items-center gap-2 rounded-full border border-[#E2E8E5] px-4 py-2 text-sm font-semibold text-[#133E2B] transition-colors hover:bg-[#EAF4EE]"><ArrowLeft className="h-4 w-4" /> Back to portal selection</Link>
          <div className="lg:hidden"><Wordmark /></div>
        </div>
        <motion.form onSubmit={submit} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mx-auto my-auto w-full max-w-md space-y-5 py-10" data-testid="login-form">
          <div>
            <div className="text-4xl lg:hidden">{c.emoji}</div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#18241D]">{c.title}</h1>
            <div className="mt-2 h-1 w-14 rounded-full" style={{ background: c.accent }} />
          </div>
          {farmer && (
            <Field label={L("lang")}>
              <div className="grid grid-cols-3 gap-2">{[["hi", "हिन्दी"], ["mr", "मराठी"], ["en", "English"]].map(([k, l]) => (
                <button type="button" key={k} data-testid={`login-lang-${k}`} onClick={() => setLang(k)} className={`rounded-xl border px-3 py-3 text-base font-semibold ${lang === k ? "border-[#2E7D32] bg-[#2E7D32] text-white" : "border-[#D5DED9]"}`}>{l}</button>
              ))}</div>
            </Field>
          )}
          {farmer ? (
            <Field label={L("id")}><input data-testid="login-identifier-input" className={`${inputCls} text-base`} value={form.identifier} onChange={set("identifier")} placeholder="FRM-NSK-0001 / 98XXXXXXXX" /></Field>
          ) : (
            <>
              {portal !== "admin" && <div className="flex rounded-xl bg-[#F4F6F5] p-1 text-sm font-semibold">
                {[[false, "Institution ID"], [true, "Email / Mobile"]].map(([m, l]) => (
                  <button type="button" key={String(m)} data-testid={`login-id-mode-${m ? "email" : "institution"}`} onClick={() => setEmailMode(m)} className={`flex-1 rounded-lg py-2 ${emailMode === m ? "bg-white shadow" : "text-[#5C6B62]"}`}>{l}</button>
                ))}
              </div>}
              {emailMode ? (
                <Field label="Email or registered mobile"><input data-testid="login-identifier-input" className={inputCls} value={form.identifier} onChange={set("identifier")} placeholder="name@example.com / 98XXXXXXXX" /></Field>
              ) : (<>
              <Field label={c.inst}><input data-testid="login-institution-input" className={inputCls} value={form.institution_code} onChange={set("institution_code")} placeholder={c.ph} /></Field>
              <Field label="Employee ID"><input data-testid="login-employee-input" className={inputCls} value={form.employee_id} onChange={set("employee_id")} placeholder="e.g. INS-4402" /></Field>
              </>)}
            </>
          )}
          {farmer && (
            <div className="flex rounded-xl bg-[#F4F6F5] p-1 text-sm font-semibold">
              {[[false, L("pw")], [true, L("otp")]].map(([m, l]) => (
                <button type="button" key={String(m)} data-testid={`login-mode-${m ? "otp" : "password"}`} onClick={() => setOtpMode(m)} className={`flex-1 rounded-lg py-2 ${otpMode === m ? "bg-white shadow" : "text-[#5C6B62]"}`}>{l}</button>
              ))}
            </div>
          )}
          {otpMode ? (
            <Field label={L("otp")}>
              <div className="flex gap-2">
                <input data-testid="login-otp-input" inputMode="numeric" maxLength={6} className={`${inputCls} font-mono-data tracking-[0.4em]`} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} />
                <Btn type="button" variant="soft" onClick={sendOtp} disabled={!form.identifier} data-testid="login-send-otp-button">{L("send")}</Btn>
              </div>
            </Field>
          ) : (
            <Field label={L("pw")}><input data-testid="login-password-input" type="password" className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          )}
          {err && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="login-error">{err}</div>}
          <button type="submit" disabled={busy} data-testid="login-submit-button" className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-base font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] disabled:opacity-60" style={{ background: c.accent }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />} {L("login")}
          </button>
          {portal !== "admin" && (!farmer || !otpMode) ? <button type="button" onClick={() => setForgot(true)} className="w-full text-center text-sm font-semibold text-[#4E8D68] hover:underline" data-testid="forgot-password-link">Forgot password?</button> : null}
          {portal !== "admin" && <p className="text-center text-sm text-[#5C6B62]">Don&apos;t have an account? <Link to={`/register?portal=${portal}`} data-testid="login-register-link" className="font-semibold text-[#133E2B] hover:underline">Create Account</Link></p>}
        </motion.form>
      </div>
      <Forgot open={forgot} setOpen={setForgot} portal={portal} form={form} />
    </div>
  );
}
