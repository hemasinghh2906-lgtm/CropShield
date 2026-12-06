import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check, Headset, LogOut, X } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import { Btn, Card, Field, inputCls } from "@/components/kit";

const ROLE_LABEL = { insurance: "Insurance", bank: "Bank", government: "Government" };

function Pending({ rows, insts, reload }) {
  const [pick, setPick] = useState({});
  const [dept, setDept] = useState({});
  const val = (u) => pick[u.id] ?? insts.find((i) => i.id === u.pending_institution_id)?.code ?? "";
  const act = async (u, kind) => {
    try {
      if (kind === "approve") await api.post(`/admin/users/${u.id}/approve`, { institution_code: val(u), department: dept[u.id] || null });
      else await api.post(`/admin/users/${u.id}/reject`);
      toast.success(kind === "approve" ? `${u.name} approved` : `${u.name} rejected`); reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  if (!rows.length) return <p className="py-6 text-center text-sm text-[#5C6B62]" data-testid="admin-no-pending">No membership requests are waiting.</p>;
  return (
    <div className="space-y-3" data-testid="admin-pending-list">
      {rows.map((u) => (
        <div key={u.id} className="flex flex-col gap-3 rounded-xl border border-[#E2E8E5] p-4 lg:flex-row lg:items-center" data-testid={`pending-${u.email}`}>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-[#18241D]">{u.name} <span className="ml-1 rounded-full bg-[#EAF4EE] px-2 py-0.5 text-xs font-semibold text-[#133E2B]">{u.designation}</span></div>
            <div className="break-all text-sm text-[#5C6B62]">{u.email} · {u.mobile} · requested {u.created_at?.slice(0, 10)}{u.organization ? ` · Organisation: ${u.organization}` : ""}{u.employee_id ? ` · ${u.employee_id}` : ""}</div>
          </div>
          <select data-testid={`pending-inst-${u.email}`} className={`${inputCls} lg:w-64`} value={val(u)} onChange={(e) => setPick({ ...pick, [u.id]: e.target.value })}>
            <option value="">Assign {ROLE_LABEL[u.role]} institution…</option>
            {insts.filter((i) => i.type === u.role).map((i) => <option key={i.id} value={i.code}>{i.code} · {i.name}{i.verified === false ? " (unverified)" : ""}</option>)}
          </select>
          <input data-testid={`pending-dept-${u.email}`} className={`${inputCls} lg:w-40`} placeholder="Department (opt.)" value={dept[u.id] || ""} onChange={(e) => setDept({ ...dept, [u.id]: e.target.value })} />
          <div className="flex gap-2">
            <Btn onClick={() => act(u, "approve")} disabled={!val(u)} data-testid={`approve-${u.email}`}><Check className="h-4 w-4" />Approve</Btn>
            <Btn variant="soft" onClick={() => act(u, "reject")} data-testid={`reject-${u.email}`}><X className="h-4 w-4" />Reject</Btn>
          </div>
        </div>
      ))}
    </div>
  );
}

function Helpline() {
  const [f, setF] = useState({ number: "", email: "", website: "" });
  const [cur, setCur] = useState(null);
  useEffect(() => { api.get("/helpline/public").then((r) => { setCur(r.data); setF({ number: r.data.number || "", email: r.data.email || "", website: r.data.website || "" }); }); }, []);
  const save = async (e) => {
    e.preventDefault();
    try { const { data } = await api.put("/admin/helpline", f); setCur(data); toast.success("Helpline details saved. New contact cards will use them."); } catch (ex) { toast.error(errMsg(ex)); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={save} className="space-y-3" data-testid="admin-helpline-form">
      <p className="text-sm text-[#5C6B62]" data-testid="admin-helpline-status">{cur?.configured ? `Currently set: ${cur.number}` : "Not configured yet — users cannot save the helpline contact until you set a number."}</p>
      <Field label="Helpline number *"><input data-testid="helpline-number-input" className={inputCls} value={f.number} onChange={set("number")} placeholder="+91XXXXXXXXXX" /></Field>
      <Field label="Support email"><input data-testid="helpline-email-input" type="email" className={inputCls} value={f.email} onChange={set("email")} /></Field>
      <Field label="Website URL"><input data-testid="helpline-website-input" className={inputCls} value={f.website} onChange={set("website")} placeholder="https://" /></Field>
      <Btn type="submit" data-testid="helpline-save-submit"><Headset className="h-4 w-4" />Save helpline details</Btn>
    </form>
  );
}

export default function AdminPage() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState([]);
  const [insts, setInsts] = useState([]);
  const reload = useCallback(() => api.get("/admin/pending-users").then((r) => setRows(r.data)).catch((e) => toast.error(errMsg(e))), []);
  useEffect(() => { reload(); api.get("/admin/institutions").then((r) => setInsts(r.data)).catch(() => {}); }, [reload]);
  return (
    <div className="min-h-screen bg-[#F4F6F5]" data-testid="admin-page">
      <header className="flex items-center justify-between bg-[#0B261A] px-5 py-3 text-white">
        <div className="flex items-center gap-2.5"><Logo className="h-8 w-8" /><div className="font-display text-lg font-bold">Crop<span className="text-[#7FC29B]">Shield</span> <span className="text-xs font-normal uppercase tracking-widest text-emerald-200/80">Administrator</span></div></div>
        <div className="flex items-center gap-2"><Link to="/profile" data-testid="admin-profile-link" className="rounded-xl border border-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/10">My profile</Link>
        <button data-testid="admin-logout" onClick={async () => { await logout(); nav("/"); }} className="flex items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/10"><LogOut className="h-4 w-4" />{user?.name} · Logout</button></div>
      </header>
      <main className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
        <Card title={`Institution membership requests (${rows.length})`} subtitle="Accounts are created instantly; institutional access is granted only after you verify membership and assign an institution" testid="admin-approvals-card"><Pending rows={rows} insts={insts} reload={reload} /></Card>
        <Card title="Official helpline" subtitle="Used for the downloadable CropShield contact card" testid="admin-helpline-card"><Helpline /></Card>
      </main>
    </div>
  );
}
