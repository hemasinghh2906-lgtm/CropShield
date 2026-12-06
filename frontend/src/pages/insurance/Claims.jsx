import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Banknote, Check, FilePlus2, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, fdate, inr } from "@/lib/api";
import { Badge, Btn, Card, DataTable, DemoTag, Field, inputCls, PageHeader } from "@/components/kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SatTile from "@/components/SatTile";
import { downloadCSV, ExportBtns, printReport } from "@/lib/exporting";

const EVIDENCE = ["Satellite NDVI time series", "Sentinel-1 backscatter", "Field verification report", "Field photographs", "Farmer consent (IVR)"];
const CATS = ["Drought stress", "Flood / waterlogging", "Vegetation decline", "Hailstorm", "Pest / localized calamity"];
const approval = (s) => (["Approved", "Payment Initiated", "Payment Completed"].includes(s) ? "Approved" : s === "Rejected" ? "Rejected" : "Pending");
const payStatus = (c) => c.payment?.status || (c.status === "Approved" ? "Awaiting initiation" : "—");

function CreateClaim({ open, setOpen, alertId, onDone }) {
  const [farmers, setFarmers] = useState([]);
  const [fq, setFq] = useState("");
  const [f, setF] = useState({ farmer_id: "", farm_id: "", policy_id: "", alert_id: alertId || "", damage_category: CATS[0], evidence: [EVIDENCE[0]], amount: "", remarks: "" });
  const [farms, setFarms] = useState([]);
  const [pols, setPols] = useState([]);
  const [alerts, setAlerts] = useState([]);
  useEffect(() => { if (open) api.get("/insurance/alerts").then((r) => setAlerts(r.data || [])).catch(() => {}); }, [open]);
  useEffect(() => { if (open) api.get("/insurance/farmer-list", { params: { q: fq } }).then((r) => setFarmers(r.data || [])).catch(() => {}); }, [open, fq]);
  useEffect(() => {
    if (!alertId || !alerts.length) return;
    const a = alerts.find((x) => x.id === alertId);
    if (a) { setFq(a.farmer_id); pickFarmer(a.farmer_id, a); }
  }, [alertId, alerts]); // eslint-disable-line react-hooks/exhaustive-deps
  async function pickFarmer(id, a) {
    const [p, pl] = await Promise.all([api.get(`/insurance/farmers/${id}`), api.get("/insurance/policies", { params: { farmer_id: id } })]);
    setFarms(p.data.farms || []); setPols(pl.data || []);
    const farm = a?.farm_id || p.data.farms?.[0]?.id || "";
    setF((x) => ({ ...x, farmer_id: id, farm_id: farm, policy_id: (pl.data || []).find((q) => q.farm_id === farm)?.id || "", alert_id: a?.id || "", damage_category: a?.damage_category || x.damage_category }));
  }
  const save = async (submit) => {
    try { const { data } = await api.post("/insurance/claims", { ...f, alert_id: f.alert_id || null, amount: Number(f.amount), submit }); toast.success(`Claim ${data.id} ${submit ? "submitted" : "saved as draft"}`); setOpen(false); onDone(data.id); } catch (e) { toast.error(errMsg(e)); }
  };
  const pol = pols.find((p) => p.id === f.policy_id);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl" data-testid="create-claim-dialog">
        <DialogHeader><DialogTitle>Create insurance claim</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Search farmer"><input data-testid="claim-farmer-search" className={inputCls} value={fq} onChange={(e) => setFq(e.target.value)} placeholder="Name or ID" /></Field>
          <Field label="Farmer *"><select data-testid="claim-farmer-select" className={inputCls} value={f.farmer_id} onChange={(e) => pickFarmer(e.target.value)}><option value="">Select…</option>{farmers.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.id}</option>)}</select></Field>
          <Field label="Farm *"><select data-testid="claim-farm-select" className={inputCls} value={f.farm_id} onChange={(e) => setF({ ...f, farm_id: e.target.value, policy_id: pols.find((q) => q.farm_id === e.target.value)?.id || "" })}><option value="">Select…</option>{farms.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.crop}</option>)}</select></Field>
          <Field label="Insurance policy *"><select data-testid="claim-policy-select" className={inputCls} value={f.policy_id} onChange={(e) => setF({ ...f, policy_id: e.target.value })}><option value="">Select…</option>{pols.filter((p) => p.farm_id === f.farm_id).map((p) => <option key={p.id} value={p.id}>{p.policy_no} · {inr(p.sum_insured)}</option>)}</select></Field>
          <Field label="Damage alert"><select data-testid="claim-alert-select" className={inputCls} value={f.alert_id} onChange={(e) => setF({ ...f, alert_id: e.target.value })}><option value="">— none —</option>{alerts.filter((a) => a.farm_id === f.farm_id).map((a) => <option key={a.id} value={a.id}>{a.id} · {a.damage_category} · {a.status}</option>)}</select></Field>
          <Field label="Damage category"><select data-testid="claim-category-select" className={inputCls} value={f.damage_category} onChange={(e) => setF({ ...f, damage_category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label={`Claim amount (max ${inr(pol?.sum_insured)})`}><input data-testid="claim-amount-input" type="number" className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Remarks"><input data-testid="claim-remarks-input" className={inputCls} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
        </div>
        <Field label="Supporting evidence"><div className="flex flex-wrap gap-2">{EVIDENCE.map((e) => (
          <label key={e} className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold ${f.evidence.includes(e) ? "border-[#133E2B] bg-[#EAF4EE]" : "border-[#D5DED9]"}`}>
            <input type="checkbox" className="mr-1.5" checked={f.evidence.includes(e)} onChange={(ev) => setF({ ...f, evidence: ev.target.checked ? [...f.evidence, e] : f.evidence.filter((x) => x !== e) })} />{e}
          </label>))}</div></Field>
        <div className="flex gap-2"><Btn variant="outline" onClick={() => save(false)} disabled={!f.policy_id} data-testid="claim-save-draft">Save draft</Btn><Btn onClick={() => save(true)} disabled={!f.policy_id || !f.amount} data-testid="claim-submit-button">Submit claim</Btn></div>
      </DialogContent>
    </Dialog>
  );
}

function ClaimDetail({ id, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [remark, setRemark] = useState("");
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setD(null); if (id) api.get(`/insurance/claims/${id}`).then((r) => { setD(r.data); setAmount(r.data.claim.amount); }).catch((e) => toast.error(errMsg(e))); }, [id]);
  if (!id) return null;
  const act = async (action) => {
    setBusy(true);
    try { const { data } = await api.post(`/insurance/claims/${id}/action`, { action, remark: remark || null, reason: reason || null, amount: amount ? Number(amount) : null }); setD(data); setRemark(""); setReason(""); toast.success(`Claim now: ${data.claim.status}`); onChanged(); } catch (e) { toast.error(errMsg(e)); }
    setBusy(false);
  };
  const c = d?.claim;
  const s = c?.status;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto" data-testid="claim-detail-dialog">
        <DialogHeader><DialogTitle>{id} {c && <Badge value={s} testid="claim-detail-status" />}</DialogTitle></DialogHeader>
        {d && <ExportBtns testid="claim-report" onPdf={() => printReport({
          title: "Insurance claim evidence & decision report", reference: `${c.id} · ${d.farmer?.name} · ${c.farm_id} · ${c.policy_no}`, source: "Sentinel-2/Sentinel-1 (demo values), policy & claim records",
          observed: d.analysis.history?.slice(-1)[0]?.date, assessment: `Claim status: ${c.status}. AI indicator: ${d.analysis.category}. ${c.rejection_reason ? `Rejection reason: ${c.rejection_reason}` : ""}`,
          sections: [{ title: "Claim", rows: [["Damage", c.damage_category], ["Claimed", c.amount], ["Approved", c.approved_amount ?? "—"], ["Evidence", (c.evidence || []).join("; ")]] },
            { title: "Satellite evidence", rows: d.analysis.evidence.map((e) => [e]) }, { title: "Decision history", rows: c.history.map((h) => [h.status, h.at, h.by, h.note || ""]) },
            ...(d.payment ? [{ title: "Payment status (SIMULATED)", rows: [["Amount", d.payment.amount], ["Transaction ref", d.payment.transaction_ref], ["Status", d.payment.status]] }] : [])],
        })} />}
        {!d ? <Loader2 className="h-5 w-5 animate-spin" /> : (
          <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                {[["Farmer", d.farmer?.name], ["Farm", c.farm_id], ["Policy", c.policy_no], ["Submitted", fdate(c.submitted_at)], ["Claimed", inr(c.amount)], ["Approved", inr(c.approved_amount)], ["Damage", c.damage_category], ["Priority", c.priority]].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-[#F4F6F5] p-2.5"><div className="text-[11px] uppercase tracking-wider text-[#5C6B62]">{k}</div><div className="font-semibold">{v ?? "—"}</div></div>))}
              </div>
              <div className="grid gap-4 sm:grid-cols-[180px_1fr]" data-testid="claim-satellite-evidence">
                <div className="space-y-1"><SatTile geometry={d.farm.geometry} mode="ndvi" ndvi={d.analysis.ndvi} /><DemoTag text="SAMPLE NDVI" /></div>
                <div className="text-sm"><div className="font-semibold">AI analysis: <Badge value={d.analysis.category} /></div>
                  <ul className="mt-2 space-y-1 text-xs">{d.analysis.evidence.map((e) => <li key={e}>• {e}</li>)}</ul>
                  <p className="mt-2 text-xs text-[#5C6B62]">{d.analysis.disclaimer}</p></div>
              </div>
              <div className="rounded-xl border border-[#E2E8E5] p-3 text-sm"><b>Policy conditions:</b> {d.policy?.conditions} <span className="text-[#5C6B62]">Valid {fdate(d.policy?.valid_from)} – {fdate(d.policy?.valid_to)} · Sum insured {inr(d.policy?.sum_insured)}</span></div>
              <div className="text-sm"><b>Evidence attached:</b> {(c.evidence || []).join(", ") || "—"}</div>
              {c.rejection_reason && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800"><b>Rejection reason:</b> {c.rejection_reason}</div>}
              <div><div className="mb-1 text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">Claim history</div>
                <ol className="space-y-1 border-l-2 border-[#4E8D68] pl-4 text-sm" data-testid="claim-history">{c.history.map((h, i) => <li key={i}><b>{h.status}</b> <span className="text-xs text-[#5C6B62]">{h.at?.slice(0, 16).replace("T", " ")} · {h.by}{h.note ? ` · ${h.note}` : ""}</span></li>)}</ol></div>
              {c.remarks?.length > 0 && <div className="text-sm"><b>Remarks:</b>{c.remarks.map((r, i) => <div key={i} className="text-xs">• {r.text} — {r.by}</div>)}</div>}
            </div>
            <div className="space-y-3 rounded-2xl border border-[#E2E8E5] p-4" data-testid="claim-actions">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">Review & decision</div>
              <Field label="Remark"><input data-testid="claim-action-remark" className={inputCls} value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
              <Btn variant="outline" className="w-full" disabled={!remark || busy} onClick={() => act("remark")} data-testid="claim-add-remark">Record remark</Btn>
              {s === "Draft" && <Btn className="w-full" onClick={() => act("submit")} disabled={busy} data-testid="claim-action-submit">Submit claim</Btn>}
              {["Submitted", "Additional Verification Required"].includes(s) && <Btn variant="soft" className="w-full" onClick={() => act("review")} disabled={busy} data-testid="claim-action-review">Start review</Btn>}
              {["Submitted", "Under Review"].includes(s) && <Btn variant="soft" className="w-full" onClick={() => act("request_verification")} disabled={busy} data-testid="claim-action-verify">Request additional verification</Btn>}
              {["Submitted", "Under Review", "Additional Verification Required"].includes(s) && (<>
                <Field label="Approved amount"><input data-testid="claim-approve-amount" type="number" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
                <Btn className="w-full" onClick={() => act("approve")} disabled={busy} data-testid="claim-action-approve"><Check className="h-4 w-4" />Approve claim</Btn>
              </>)}
              {["Draft", "Submitted", "Under Review", "Additional Verification Required"].includes(s) && (<>
                <Field label="Rejection reason (mandatory)"><input data-testid="claim-reject-reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <Btn variant="danger" className="w-full" onClick={() => act("reject")} disabled={busy || !reason.trim()} data-testid="claim-action-reject"><X className="h-4 w-4" />Reject claim</Btn>
              </>)}
              {s === "Approved" && <Btn variant="amber" className="w-full" onClick={() => act("initiate_payment")} disabled={busy} data-testid="claim-action-initiate-payment"><Banknote className="h-4 w-4" />Initiate payment (simulated)</Btn>}
              {s === "Payment Initiated" && <Btn className="w-full" onClick={() => act("complete_payment")} disabled={busy} data-testid="claim-action-complete-payment">Mark payment completed (simulated)</Btn>}
              {d.payment && <div className="rounded-xl bg-[#F4F6F5] p-3 text-xs" data-testid="claim-payment-panel"><DemoTag text="SIMULATED PAYMENT" /><div className="mt-2 space-y-0.5"><div>Amount: <b>{inr(d.payment.amount)}</b></div><div>Beneficiary ref: {d.payment.beneficiary_ref}</div><div>Transaction ref: <b className="font-mono-data">{d.payment.transaction_ref}</b></div><div>Status: {d.payment.status}</div><div>Date: {fdate(d.payment.completed_at || d.payment.initiated_at)}</div><div className="text-[#5C6B62]">{d.payment.note}</div></div></div>}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function Claims() {
  const [sp, setSp] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [pays, setPays] = useState([]);
  const [filter, setFilter] = useState("");
  const [create, setCreate] = useState(!!sp.get("alert"));
  const open = sp.get("claim");
  const load = () => { api.get("/insurance/claims").then((r) => setRows(r.data || [])).catch(() => {}); api.get("/insurance/payments").then((r) => setPays(r.data || [])).catch(() => {}); };
  useEffect(load, []);
  const counts = rows.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {});
  return (
    <div className="space-y-5">
      <PageHeader title="Claims & Payments" subtitle="Create, review and settle claims · payments are simulated">
        <Btn onClick={() => setCreate(true)} data-testid="open-create-claim"><FilePlus2 className="h-4 w-4" />Create claim</Btn>
      </PageHeader>
      <div className="flex flex-wrap gap-2" data-testid="claim-status-filters">
        {["", "Draft", "Submitted", "Under Review", "Additional Verification Required", "Approved", "Rejected", "Payment Initiated", "Payment Completed"].map((s) => (
          <button key={s || "all"} data-testid={`claim-filter-${s || "all"}`} onClick={() => setFilter(s)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition-colors ${filter === s ? "bg-[#133E2B] text-white ring-[#133E2B]" : "bg-white ring-[#E2E8E5] hover:ring-[#133E2B]"}`}>{s || "All"} · {s ? counts[s] || 0 : rows.length}</button>
        ))}
      </div>
      <Card title="Claims" testid="claims-card" action={<ExportBtns testid="claims-export" onCsv={() => downloadCSV("claims", rows, [["id", "Claim ID"], ["farmer_name", "Farmer"], ["farm_id", "Farm ID"], ["policy_no", "Policy"], ["submitted_at", "Submitted"], ["amount", "Amount"], ["approved_amount", "Approved"], ["status", "Status"], [(r) => payStatus(r), "Payment"]])} />}>
        <DataTable testid="claims-table" rows={rows.filter((r) => !filter || r.status === filter)} onRow={(r) => setSp({ claim: r.id })} columns={[
          { key: "id", label: "Claim ID" }, { key: "farmer_name", label: "Farmer" }, { key: "farm_id", label: "Farm ID" }, { key: "policy_no", label: "Policy" },
          { key: "submitted_at", label: "Submitted", render: (r) => fdate(r.submitted_at) }, { key: "amount", label: "Amount", render: (r) => inr(r.approved_amount || r.amount) },
          { key: "status", label: "Claim status", render: (r) => <Badge value={r.status} /> }, { key: "ap", label: "Approval", render: (r) => <Badge value={approval(r.status)} tone={approval(r.status) === "Pending" ? "amber" : undefined} /> },
          { key: "pay", label: "Payment", render: (r) => <Badge value={payStatus(r)} tone={r.payment ? undefined : "grey"} /> }, { key: "act", label: "Action", render: () => <span className="text-xs font-semibold text-[#4E8D68]">Open →</span> },
        ]} />
      </Card>
      <Card title="Payment processing" action={<div className="flex items-center gap-2"><DemoTag text="SIMULATED · NO REAL MONEY MOVED" /><ExportBtns testid="payments-export" onCsv={() => downloadCSV("payments-simulated", pays, [["claim_id", "Claim"], ["amount", "Amount"], ["beneficiary_ref", "Beneficiary ref"], ["status", "Status"], ["transaction_ref", "Transaction ref (simulated)"], [(r) => r.completed_at || r.initiated_at, "Date"]])} /></div>} testid="payments-card">
        <DataTable testid="payments-table" rows={pays} onRow={(r) => setSp({ claim: r.claim_id })} columns={[
          { key: "claim_id", label: "Claim" }, { key: "amount", label: "Approved amount", render: (r) => inr(r.amount) }, { key: "beneficiary_ref", label: "Farmer payment ref" },
          { key: "status", label: "Status", render: (r) => <Badge value={r.status} /> }, { key: "transaction_ref", label: "Transaction ref", render: (r) => <span className="font-mono-data text-xs">{r.transaction_ref}</span> },
          { key: "date", label: "Payment date", render: (r) => fdate(r.completed_at || r.initiated_at) },
        ]} empty="No payments yet — approve a claim and initiate payment" />
      </Card>
      <CreateClaim open={create} setOpen={(o) => { setCreate(o); if (!o && sp.get("alert")) setSp({}); }} alertId={sp.get("alert")} onDone={(id) => { load(); setSp({ claim: id }); }} />
      <ClaimDetail id={open} onClose={() => setSp({})} onChanged={load} />
    </div>
  );
}
