import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Camera, KeyRound, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import { Btn, Card, Field, inputCls } from "@/components/kit";

const HOME = { insurance: "/insurance", bank: "/bank", government: "/gov", farmer: "/farmer", super_admin: "/admin" };
const MEM = { verified: ["Institution verified", "bg-emerald-100 text-emerald-800"], pending: ["Membership pending verification", "bg-amber-100 text-amber-800"],
  rejected: ["Membership not approved", "bg-red-100 text-red-800"], not_applicable: ["Individual account", "bg-slate-100 text-slate-700"] };
const fmt = (d) => (d ? new Date(d).toLocaleString() : "—");

const Row = ({ k, v, id }) => (
  <div><dt className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B62]">{k}</dt><dd className="break-all text-sm text-[#18241D]" data-testid={id}>{v || "—"}</dd></div>
);

export default function ProfilePage() {
  const { logout, refreshUser } = useAuth();
  const nav = useNavigate();
  const [p, setP] = useState(null);
  const [f, setF] = useState({ name: "", mobile: "" });
  const [pw, setPw] = useState({ current_password: "", new_password: "", confirm: "" });
  const file = useRef();
  const load = () => api.get("/profile").then((r) => { setP(r.data); setF({ name: r.data.name || "", mobile: r.data.mobile || "" }); refreshUser().catch(() => {}); }).catch((e) => toast.error(errMsg(e)));
  useEffect(() => { load(); }, []);
  const save = async (e) => {
    e.preventDefault();
    try { const { data } = await api.patch("/profile", f); setP(data); toast.success("Profile updated"); refreshUser().catch(() => {}); }
    catch (ex) { toast.error(errMsg(ex)); }
  };
  const photo = (e) => {
    const img = e.target.files?.[0];
    if (!img) return;
    if (img.size > 250000) return toast.error("Photo must be under 250 KB");
    const r = new FileReader();
    r.onload = async () => { try { const { data } = await api.put("/profile/photo", { image: r.result }); setP({ ...p, photo: data.photo }); toast.success("Photo updated"); } catch (ex) { toast.error(errMsg(ex)); } };
    r.readAsDataURL(img);
    e.target.value = "";
  };
  const rmPhoto = async () => { try { await api.put("/profile/photo", { image: null }); setP({ ...p, photo: null }); toast.success("Photo removed"); } catch (ex) { toast.error(errMsg(ex)); } };
  const changePw = async (e) => {
    e.preventDefault();
    if (pw.new_password !== pw.confirm) return toast.error("New passwords do not match");
    try { await api.post("/profile/password", { current_password: pw.current_password, new_password: pw.new_password }); toast.success("Password changed"); setPw({ current_password: "", new_password: "", confirm: "" }); }
    catch (ex) { toast.error(errMsg(ex)); }
  };
  if (!p) return <div className="p-10 text-sm text-[#5C6B62]" data-testid="profile-loading">Loading profile…</div>;
  const [memLabel, memCls] = MEM[p.membership_status] || MEM.not_applicable;
  const admin = p.role === "super_admin";
  const blocked = ["insurance", "bank", "government"].includes(p.role) && !p.institution;
  return (
    <div className="min-h-screen bg-[#F4F6F5]" data-testid="profile-page">
      <header className="flex items-center justify-between bg-[#0B261A] px-5 py-3 text-white">
        <div className="flex items-center gap-2.5"><Logo className="h-8 w-8" /><div className="font-display text-lg font-bold">Crop<span className="text-[#7FC29B]">Shield</span> <span className="text-xs font-normal uppercase tracking-widest text-emerald-200/80">{admin ? "Administrator profile" : "My profile"}</span></div></div>
        <div className="flex gap-2">
          {!blocked && <Link to={HOME[p.role]} data-testid="profile-back-link" className="flex items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/10"><ArrowLeft className="h-4 w-4" />{admin ? "Admin" : "Dashboard"}</Link>}
          <button data-testid="profile-logout" onClick={async () => { await logout(); nav("/"); }} className="flex items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/10"><LogOut className="h-4 w-4" />Logout</button>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
        {blocked && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="profile-membership-banner">
          Your account is active, but institutional data stays locked until the Institution Head{p.requested_institution ? ` of ${p.requested_institution.name} (${p.requested_institution.code})` : ""} verifies your membership. Status: <b>{memLabel}</b>.{p.rejection_reason ? <> Reason given: <b>{p.rejection_reason}</b></> : null}</div>}
        <Card title={p.name || "Profile"} subtitle={p.designation} testid="profile-summary" action={<span className={`rounded-full px-3 py-1 text-xs font-bold ${memCls}`} data-testid="profile-membership-badge">{memLabel}</span>}>
          <div className="flex flex-col gap-5 sm:flex-row">
            <div className="flex flex-col items-center gap-2">
              <div className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-full bg-[#133E2B] font-display text-4xl text-white" data-testid="profile-photo">
                {p.photo ? <img src={p.photo} alt="Profile" className="h-full w-full object-cover" /> : (p.name || "?")[0]}
              </div>
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={photo} data-testid="profile-photo-input" />
              <div className="flex gap-2"><Btn variant="soft" onClick={() => file.current.click()} data-testid="profile-photo-upload"><Camera className="h-4 w-4" />Photo</Btn>
                {p.photo && <Btn variant="soft" onClick={rmPhoto} data-testid="profile-photo-remove" aria-label="Remove photo"><Trash2 className="h-4 w-4" /></Btn>}</div>
            </div>
            <dl className="grid flex-1 gap-3 sm:grid-cols-2">
              <Row k="User ID" v={p.user_code} id="profile-user-id" />
              <Row k="Role" v={p.role === "super_admin" ? "Super Admin" : p.role} id="profile-role" />
              <Row k="Designation" v={p.designation} id="profile-designation" />
              <Row k="Account status" v={p.status} id="profile-status" />
              <Row k="Email" v={p.email} id="profile-email" />
              <Row k="Phone" v={p.mobile} id="profile-mobile" />
              <Row k="Registered on" v={p.registered_at ? new Date(p.registered_at).toLocaleDateString() : "Not recorded"} id="profile-registered" />
              {p.farmer_id && <Row k="Farmer ID" v={p.farmer_id} id="profile-farmer-id" />}
              {p.employee_id && <Row k="Employee ID" v={p.employee_id} id="profile-employee-id" />}
              {!admin && p.role !== "farmer" && <>
                <Row k="Institution" v={p.institution?.name || (p.requested_institution ? `${p.requested_institution.name} (not yet verified)` : null)} id="profile-institution" />
                <Row k="Institution ID" v={p.institution?.code || p.requested_institution?.code} id="profile-institution-id" />
                <Row k="Branch / department" v={p.department || p.branch} id="profile-department" />
              </>}
              {p.farmer?.village && <Row k="Village" v={`${p.farmer.village}${p.farmer.taluka ? `, ${p.farmer.taluka}` : ""}`} id="profile-village" />}
            </dl>
          </div>
        </Card>
        {admin && p.admin && (
          <Card title="Administrator permissions and activity" testid="profile-admin-card" action={<ShieldCheck className="h-5 w-5 text-[#133E2B]" />}>
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <Row k="Pending membership requests" v={String(p.admin.pending_requests)} id="admin-stat-pending" /><Row k="Institutions" v={String(p.admin.institutions)} id="admin-stat-institutions" /><Row k="Last login" v={fmt(p.admin.last_login)} id="admin-last-login" />
            </div>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm" data-testid="admin-permissions">{p.admin.permissions.map((x) => <li key={x}>{x}</li>)}</ul>
            <div className="mt-4 text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">Recent activity</div>
            <ul className="mt-1 divide-y divide-[#EEF2EF] text-sm" data-testid="admin-activity">
              {p.admin.activity.length ? p.admin.activity.map((a, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span>{a.action}{a.detail ? ` · ${a.detail}` : ""}</span><span className="shrink-0 text-xs text-[#5C6B62]">{fmt(a.at)}</span></li>) : <li className="py-2 text-[#5C6B62]">No recorded actions yet.</li>}
            </ul>
          </Card>
        )}
        <div className="grid gap-5 md:grid-cols-2">
          <Card title="Edit personal details" testid="profile-edit-card">
            <form onSubmit={save} className="space-y-3" data-testid="profile-edit-form">
              <Field label="Full name"><input data-testid="profile-name-input" className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Mobile number"><input data-testid="profile-mobile-input" inputMode="numeric" className={inputCls} value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field>
              <p className="text-xs text-[#5C6B62]">Email, role, IDs and institution can only be changed by an administrator.</p>
              <Btn type="submit" data-testid="profile-save-button">Save changes</Btn>
            </form>
          </Card>
          <Card title="Change password" testid="profile-password-card">
            <form onSubmit={changePw} className="space-y-3" data-testid="profile-password-form">
              <Field label="Current password"><input data-testid="profile-current-password" type="password" autoComplete="current-password" className={inputCls} value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></Field>
              <Field label="New password"><input data-testid="profile-new-password" type="password" autoComplete="new-password" className={inputCls} value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></Field>
              <Field label="Confirm new password"><input data-testid="profile-confirm-password" type="password" autoComplete="new-password" className={inputCls} value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
              <Btn type="submit" data-testid="profile-password-button"><KeyRound className="h-4 w-4" />Update password</Btn>
            </form>
          </Card>
        </div>
      </main>
    </div>
  );
}
