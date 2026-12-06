import { useCallback, useEffect, useState } from "react";
import { Check, Pause, Play, X } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Btn, Card, inputCls, PageHeader } from "@/components/kit";

const TABS = [["pending", "Pending"], ["approved", "Members"], ["history", "History"]];
const TONE = { pending: "bg-amber-100 text-amber-800", approved: "bg-emerald-100 text-emerald-800", rejected: "bg-red-100 text-red-800", suspended: "bg-slate-200 text-slate-700" };
const when = (d) => (d ? new Date(d).toLocaleString() : "—");

export default function MembershipPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState("pending");
  const [rows, setRows] = useState([]);
  const [note, setNote] = useState({});
  const [dept, setDept] = useState({});
  const [err, setErr] = useState("");
  const load = useCallback(() => api.get("/membership/requests").then((r) => { setRows(r.data); setErr(""); }).catch((e) => setErr(errMsg(e))), []);
  useEffect(() => { if (user?.is_institution_head) load(); }, [load, user]);
  const act = async (r, kind) => {
    try {
      await api.post(`/membership/requests/${r.id}/${kind}`, { reason: note[r.id] || null, department: dept[r.id] || null });
      toast.success(`Request ${kind === "approve" ? "approved" : kind === "reject" ? "rejected" : kind === "suspend" ? "— member suspended" : "— member reactivated"}`); setNote({ ...note, [r.id]: "" }); load();
    } catch (e) { toast.error(errMsg(e)); }
  };
  if (!user?.is_institution_head) return <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900" data-testid="membership-denied">Only the Institution Head can manage membership.</div>;
  const view = rows.filter((r) => (tab === "history" ? ["approved", "rejected", "suspended"].includes(r.status) : r.status === tab));
  return (
    <div className="space-y-5" data-testid="membership-page">
      <PageHeader title="Membership Management" subtitle={`Requests to join ${user.institution?.name || "your institution"} — you decide who gets institutional access`} />
      <div className="flex gap-2">{TABS.map(([k, l]) => <button key={k} data-testid={`membership-tab-${k}`} onClick={() => setTab(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === k ? "bg-[#133E2B] text-white" : "border border-[#D5DED9] text-[#133E2B]"}`}>{l}{k === "pending" ? ` (${rows.filter((r) => r.status === "pending").length})` : ""}</button>)}</div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{err}</p>}
      <Card title={TABS.find((t) => t[0] === tab)[1]} testid="membership-list">
        {!view.length && <p className="py-6 text-center text-sm text-[#5C6B62]" data-testid="membership-empty">Nothing here yet.</p>}
        <div className="space-y-3">
          {view.map((r) => (
            <div key={r.id} className="rounded-xl border border-[#E2E8E5] p-4" data-testid={`membership-row-${r.applicant.email}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#18241D]">{r.applicant.name} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${TONE[r.status]}`}>{r.status}</span></div>
                  <div className="break-all text-sm text-[#5C6B62]">{r.applicant.email} · {r.applicant.mobile}</div>
                  <div className="text-xs text-[#5C6B62]">Requested: {r.requested_designation} ({r.requested_role}) · {r.institution.name} ({r.institution.code}) · registered {when(r.submitted_at)} · {r.applicant.employee_id}</div>
                  {r.status !== "pending" && <div className="mt-1 text-xs text-[#5C6B62]">Decision by {r.decided_by_name || "—"} on {when(r.decided_at)}{r.reason ? ` · Reason: ${r.reason}` : ""}</div>}
                </div>
                {r.status === "pending" && (
                  <div className="flex w-full flex-col gap-2 lg:w-[26rem]">
                    <input data-testid={`dept-${r.applicant.email}`} className={inputCls} placeholder="Department / branch (optional)" value={dept[r.id] || ""} onChange={(e) => setDept({ ...dept, [r.id]: e.target.value })} />
                    <input data-testid={`reason-${r.applicant.email}`} className={inputCls} placeholder="Reason (required to reject)" value={note[r.id] || ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                    <div className="flex gap-2"><Btn onClick={() => act(r, "approve")} data-testid={`approve-${r.applicant.email}`}><Check className="h-4 w-4" />Approve</Btn>
                      <Btn variant="soft" onClick={() => act(r, "reject")} data-testid={`reject-${r.applicant.email}`}><X className="h-4 w-4" />Reject</Btn></div>
                  </div>
                )}
                {tab === "approved" && r.status === "approved" && (
                  <div className="flex w-full gap-2 lg:w-96"><input data-testid={`suspend-reason-${r.applicant.email}`} className={inputCls} placeholder="Reason for suspension" value={note[r.id] || ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                    <Btn variant="soft" onClick={() => act(r, "suspend")} data-testid={`suspend-${r.applicant.email}`}><Pause className="h-4 w-4" />Suspend</Btn></div>
                )}
                {r.status === "suspended" && <Btn variant="soft" onClick={() => act(r, "reactivate")} data-testid={`reactivate-${r.applicant.email}`}><Play className="h-4 w-4" />Reactivate</Btn>}
              </div>
              {tab === "history" && <ul className="mt-2 border-t border-[#EEF2EF] pt-2 text-xs text-[#5C6B62]" data-testid={`history-${r.applicant.email}`}>{r.history.map((h, i) => <li key={i}>{when(h.at)} — {h.action}{h.reason ? ` (${h.reason})` : ""}{h.via ? ` via ${h.via}` : ""}</li>)}</ul>}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
