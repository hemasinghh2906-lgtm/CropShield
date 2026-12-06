import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BadgeCheck, Ban, Briefcase, Clock, FileText, Map, Users, Search } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, fdate, ha, inr } from "@/lib/api";
import { Badge, Btn, Card, DataTable, Field, inputCls, PageHeader } from "@/components/kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import OverviewBoard from "@/components/OverviewBoard";
import GeoMap from "@/components/GeoMap";
import SatelliteWorkspace from "@/components/SatelliteWorkspace";
import { downloadCSV, ExportBtns, printReport } from "@/lib/exporting";

const LOAN_CSV = [["id", "Loan ID"], ["farmer_name", "Farmer"], ["farmer_id", "Farmer ID"], ["village", "Village"], ["farm_id", "Farm ID"], ["crop", "Crop"], ["requested_amount", "Requested"], ["approved_amount", "Approved"], ["applied_at", "Applied"], ["status", "Status"]];

const PIE = ["#1565C0", "#133E2B", "#F9A825", "#4E8D68", "#C62828", "#E65100"];
const loanCols = [
  { key: "farmer_name", label: "Farmer", render: (r) => <span><b>{r.farmer_name}</b> <span className="text-xs text-[#5C6B62]">{r.farmer_id}</span></span> },
  { key: "village", label: "Village" }, { key: "farm_id", label: "Farm ID" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Farm area", render: (r) => ha(r.area_ha) },
  { key: "requested_amount", label: "Requested", render: (r) => inr(r.requested_amount) }, { key: "applied_at", label: "Applied", render: (r) => fdate(r.applied_at) },
  { key: "status", label: "Status", render: (r) => <Badge value={r.status} /> },
];
const farmCols = [{ key: "farm_id", label: "Farm ID" }, { key: "farmer", label: "Farmer" }, { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Area", render: (r) => ha(r.area_ha) }, { key: "health", label: "Crop status", render: (r) => <Badge value={r.health} /> }];

export function BankOverview() {
  const [d, setD] = useState(null);
  const [slice, setSlice] = useState(null);
  const nav = useNavigate();
  useEffect(() => { api.get("/bank/overview").then((r) => setD(r.data)).catch(() => setD(false)); }, []);
  if (!d) return <p className="text-sm text-[#5C6B62]">{d === false ? "Could not load overview." : "Loading…"}</p>;
  const s = d.stats;
  const cards = [
    { key: "total", label: "Loan applications", value: s.total, icon: FileText }, { key: "awaiting", label: "Awaiting review", value: s.awaiting, icon: Clock },
    { key: "approved", label: "Approved loans", value: s.approved, icon: BadgeCheck, tone: "#2E7D32" }, { key: "rejected", label: "Rejected loans", value: s.rejected, icon: Ban, tone: "#C62828" },
    { key: "active", label: "Active loans", value: s.active, icon: Briefcase }, { key: "farmers_with_farms", label: "Farmers with farms", value: s.farmers_with_farms, icon: Users },
    { key: "monitored", label: "Farms monitored", value: s.monitored, icon: Map }, { key: "attention", label: "Farms need attention", value: s.attention, icon: AlertTriangle, tone: "#E65100" },
  ];
  const columns = { total: loanCols, awaiting: loanCols, approved: loanCols, rejected: loanCols, active: loanCols, monitored: farmCols, attention: farmCols, farmers_with_farms: [{ key: "farmer_id", label: "Farmer ID" }, { key: "farmer", label: "Farmer" }, { key: "farms", label: "Registered farms" }] };
  const onRow = (k, r) => (r.requested_amount ? nav(`/bank/loans?loan=${r.id}`) : nav(`/bank/verification?q=${r.farm_id || r.farmer_id}`));
  return (
    <div className="space-y-6">
      <PageHeader back={false} title="Bank overview" subtitle="Agricultural lending at a glance · click any card or chart" />
      <OverviewBoard cards={cards} lists={d.lists} columns={columns} onRow={onRow} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Loan approval status" subtitle="Click a segment" testid="bank-chart-status"><div className="h-60"><ResponsiveContainer><PieChart><Pie data={d.charts.status} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} cursor="pointer" onClick={(e) => setSlice({ k: "status", v: e.name })}>{d.charts.status.map((x, i) => <Cell key={x.name} fill={PIE[i % PIE.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div></Card>
        <Card title="Loan amount distribution" subtitle="Requested amount buckets" testid="bank-chart-amount"><div className="h-60"><ResponsiveContainer><BarChart data={d.charts.amount}><CartesianGrid vertical={false} stroke="#EEF2EF" /><XAxis dataKey="bucket" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#1565C0" radius={[6, 6, 0, 0]} cursor="pointer" onClick={(e) => setSlice({ k: "bucket", v: e.bucket })} /></BarChart></ResponsiveContainer></div></Card>
        <Card title="Active agricultural loans by village" testid="bank-chart-active"><div className="h-60"><ResponsiveContainer><BarChart data={d.charts.active_by_village} layout="vertical"><XAxis type="number" tick={{ fontSize: 10 }} /><YAxis type="category" dataKey="village" width={110} tick={{ fontSize: 11 }} /><Tooltip formatter={(v) => inr(v)} /><Bar dataKey="amount" fill="#133E2B" radius={[0, 6, 6, 0]} cursor="pointer" onClick={(e) => setSlice({ k: "village", v: e.village })} /></BarChart></ResponsiveContainer></div></Card>
      </div>
      {slice && <Card title={`Applications · ${slice.v}`} action={<button className="text-sm font-semibold text-[#4E8D68]" onClick={() => setSlice(null)} data-testid="bank-clear-slice">Clear</button>} testid="bank-slice-results">
        <DataTable testid="bank-slice-table" columns={loanCols} onRow={(r) => nav(`/bank/loans?loan=${r.id}`)} rows={d.lists.total.filter((r) => (slice.k === "status" ? r.status === slice.v : slice.k === "village" ? r.village === slice.v && r.status === "Active" : (slice.v === "≤1L" ? r.requested_amount <= 100000 : slice.v === "1-2L" ? r.requested_amount > 100000 && r.requested_amount <= 200000 : r.requested_amount > 200000)))} />
      </Card>}
      <Card title="Registered farm locations · Nashik" subtitle="Farms of loan applicants · click to verify" testid="bank-map-card"><GeoMap farms={d.map} height={420} onSelect={(f) => nav(`/bank/verification?q=${f.farm_id}`)} /></Card>
    </div>
  );
}

function LoanDetail({ id, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState({ remark: "", reason: "", amount: "", duration_months: 12 });
  useEffect(() => { setD(null); if (id) api.get(`/bank/loans/${id}`).then((r) => { setD(r.data); setF((x) => ({ ...x, amount: r.data.loan.requested_amount })); }).catch((e) => toast.error(errMsg(e))); }, [id]);
  if (!id) return null;
  const act = async (action) => {
    try { const { data } = await api.post(`/bank/loans/${id}/action`, { action, remark: f.remark || null, reason: f.reason || null, amount: Number(f.amount) || null, duration_months: Number(f.duration_months) }); setD(data); setF({ ...f, remark: "", reason: "" }); toast.success(`Application now: ${data.loan.status}`); onChanged(); } catch (e) { toast.error(errMsg(e)); }
  };
  const l = d?.loan, s = l?.status, aw = ["Submitted", "Under Review", "Additional Verification Required"].includes(s);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto" data-testid="loan-detail-dialog">
        <DialogHeader><DialogTitle>{id} {l && <Badge value={s} testid="loan-detail-status" />}</DialogTitle></DialogHeader>
        {d && <ExportBtns testid="loan-report" onPdf={() => printReport({
          title: "Agricultural loan assessment", reference: `${l.id} · ${d.farmer.name} · ${d.farm.id}`, source: "Loan records; Sentinel-2/1 farm indicators (demo values)",
          observed: new Date().toISOString().slice(0, 10), assessment: `Application ${s}. Farm condition ${d.agri_info.category}, drought stress ${d.agri_info.drought_stress}. Decision is made by the bank officer, never automatically.`,
          sections: [{ title: "Application", rows: [["Product", l.product], ["Requested", l.requested_amount], ["Approved", l.approved_amount ?? "—"], ["Applied", l.applied_at]] }, { title: "Farm risk evidence", rows: (d.agri_info.evidence || []).map((e) => [e]) }],
        })} />}
        {d && (
          <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                {[["Farmer", d.farmer.name], ["Farmer ID", d.farmer.id], ["Village", d.farmer.village], ["Mobile", d.farmer.mobile || "—"], ["Product", l.product], ["Requested", inr(l.requested_amount)], ["Approved", inr(l.approved_amount)], ["Applied", fdate(l.applied_at)]].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-[#F4F6F5] p-2.5"><div className="text-[11px] uppercase tracking-wider text-[#5C6B62]">{k}</div><div className="font-semibold">{v}</div></div>))}
              </div>
              <div className="rounded-xl border border-[#E2E8E5] p-3 text-sm" data-testid="loan-agri-info">
                <div className="mb-2 font-semibold">Authorised agricultural information · {d.farm.id} ({d.farm.crop}, {ha(d.farm.area_ha)})</div>
                <div className="flex flex-wrap gap-2"><Badge value={d.agri_info.category} /><Badge value={`NDVI ${d.agri_info.ndvi ?? "—"}`} tone="blue" /><Badge value={`Trend: ${d.agri_info.trend}`} tone="grey" /><Badge value={`Drought: ${d.agri_info.drought_stress}`} tone="amber" /><Badge value={`Env. risk ${d.agri_info.env_risk_score ?? "—"}/100`} tone="grey" /></div>
                <ul className="mt-2 space-y-0.5 text-xs">{(d.agri_info.evidence || []).map((e) => <li key={e}>• {e}</li>)}</ul>
              </div>
              {l.rejection_reason && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800"><b>Rejection reason:</b> {l.rejection_reason}</div>}
              {l.remarks?.length > 0 && <div className="text-sm"><b>Remarks</b>{l.remarks.map((r, i) => <div key={i} className="text-xs">• {r.text} — {r.by}</div>)}</div>}
              <div className="text-sm"><b>History</b>{(l.history || []).map((h, i) => <div key={i} className="text-xs">• {h.status} · {h.at?.slice(0, 10)}</div>)}</div>
            </div>
            <div className="space-y-3 rounded-2xl border border-[#E2E8E5] p-4" data-testid="loan-actions">
              <Field label="Remark"><input data-testid="loan-remark-input" className={inputCls} value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} /></Field>
              <Btn variant="outline" className="w-full" disabled={!f.remark} onClick={() => act("remark")} data-testid="loan-add-remark">Record remark</Btn>
              {["Submitted", "Additional Verification Required"].includes(s) && <Btn variant="soft" className="w-full" onClick={() => act("review")} data-testid="loan-action-review">Mark under review</Btn>}
              {["Submitted", "Under Review"].includes(s) && <Btn variant="soft" className="w-full" onClick={() => act("request_verification")} data-testid="loan-action-verify">Request additional verification</Btn>}
              {aw && (<><Field label="Approved amount"><input type="number" data-testid="loan-approve-amount" className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field><Btn className="w-full" onClick={() => act("approve")} data-testid="loan-action-approve">Approve application</Btn>
                <Field label="Rejection reason (mandatory)"><input data-testid="loan-reject-reason" className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field><Btn variant="danger" className="w-full" disabled={!f.reason.trim()} onClick={() => act("reject")} data-testid="loan-action-reject">Reject application</Btn></>)}
              {s === "Approved" && (<><Field label="Loan duration"><select data-testid="loan-duration" className={inputCls} value={f.duration_months} onChange={(e) => setF({ ...f, duration_months: e.target.value })}>{[6, 12, 18, 24, 36].map((m) => <option key={m} value={m}>{m} months</option>)}</select></Field><Btn variant="amber" className="w-full" onClick={() => act("activate")} data-testid="loan-action-activate">Activate & disburse (simulated)</Btn></>)}
              {s === "Active" && <p className="text-sm text-[#133E2B]">Loan is active. See Active Loans for repayment details.</p>}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function BankLoans() {
  const [sp, setSp] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const load = () => api.get("/bank/loans", { params: { q, status } }).then((r) => setRows(r.data || [])).catch(() => {});
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q, status]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <PageHeader title="Loan Applications" subtitle="Review agricultural loan applications with authorised farm intelligence"><ExportBtns testid="loans-export" onCsv={() => downloadCSV("loan-applications", rows, LOAN_CSV)} /></PageHeader>
      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_260px]">
          <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6B62]" /><input data-testid="loans-search-input" className={`${inputCls} pl-9`} placeholder="Farmer name, Farmer ID, village, Farm ID, Loan ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select data-testid="loans-status-filter" className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{["Submitted", "Under Review", "Additional Verification Required", "Approved", "Active", "Rejected"].map((s) => <option key={s}>{s}</option>)}</select>
        </div>
        <DataTable testid="loans-table" rows={rows} onRow={(r) => setSp({ loan: r.id })} columns={[...loanCols.slice(0, 1), { key: "fid", label: "Farmer ID", render: (r) => r.farmer_id }, ...loanCols.slice(1), { key: "act", label: "Action", render: () => <span className="text-xs font-semibold text-[#1565C0]">Review →</span> }]} />
      </Card>
      <LoanDetail id={sp.get("loan")} onClose={() => setSp({})} onChanged={load} />
    </div>
  );
}

export function BankVerification() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get("q") || "");
  const [rows, setRows] = useState([]);
  const [farm, setFarm] = useState(null);
  useEffect(() => { setQ(sp.get("q") || ""); }, [sp]);
  useEffect(() => {
    const t = setTimeout(() => api.get("/bank/verification/search", { params: { q } }).then((r) => { setRows(r.data || []); if (r.data?.length === 1) setFarm(r.data[0]); }).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="space-y-5">
      <PageHeader title="Farmer & Farm Verification" subtitle="Search registered farmers and verify their farm location, imagery and crop condition (view-only)" />
      <div className="relative"><Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#1565C0]" />
        <input data-testid="verify-search-input" value={q} onChange={(e) => { setQ(e.target.value); setSp({}); }} placeholder="Farmer name, Farmer ID, village or Farm ID…" className="w-full rounded-2xl border-2 border-[#1565C0]/20 bg-white py-4 pl-14 pr-4 text-base outline-none focus:border-[#1565C0]" /></div>
      <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
        <Card title={`Results (${rows.length})`} testid="verify-results"><div className="thin-scroll max-h-[380px] overflow-y-auto">
          <DataTable testid="verify-results-table" rowKey="farm_id" rows={rows} onRow={setFarm} selectedKey={farm?.farm_id} columns={[{ key: "farmer_name", label: "Farmer", render: (r) => <span><b>{r.farmer_name}</b> <span className="text-xs text-[#5C6B62]">{r.farmer_id}</span></span> }, { key: "farm_id", label: "Farm ID" }, { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Area", render: (r) => ha(r.area_ha) }]} />
        </div></Card>
        <Card title="Farm location" subtitle={farm ? `${farm.farm_id} · ${farm.village}` : "Select a farm"} testid="verify-map-card">
          {farm ? <VerifyMap farmId={farm.farm_id} /> : <p className="text-sm text-[#5C6B62]">Select a result to view its geographical boundary.</p>}
        </Card>
      </div>
      {farm && <SatelliteWorkspace key={farm.farm_id} farmId={farm.farm_id} decision={false} />}
    </div>
  );
}

function VerifyMap({ farmId }) {
  const [d, setD] = useState(null);
  useEffect(() => { api.get(`/farms/${farmId}/satellite`).then((r) => setD(r.data)).catch(() => {}); }, [farmId]);
  if (!d) return null;
  return (
    <div className="space-y-3">
      <GeoMap farms={[{ ...d.farm, farm_id: d.farm.id, health: d.analysis.category }]} selected={d.farm.id} base="sat" height={300} testid="verify-map" />
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        {[["Farmer", d.farmer?.name], ["Survey/Gat", d.farm.survey_no], ["Coordinates", d.farm.centroid?.join(", ")], ["Crop health", d.analysis.category]].map(([k, v]) => <div key={k} className="rounded-lg bg-[#F4F6F5] p-2"><div className="uppercase tracking-wider text-[#5C6B62]">{k}</div><div className="font-semibold">{v}</div></div>)}
      </div>
    </div>
  );
}

export function BankActive() {
  const [rows, setRows] = useState([]);
  useEffect(() => { api.get("/bank/active-loans").then((r) => setRows(r.data || [])).catch(() => {}); }, []);
  return (
    <div>
      <PageHeader title="Active Loans" subtitle="Only approved and activated (disbursed) loans"><ExportBtns testid="active-export" onCsv={() => downloadCSV("active-loan-portfolio", rows, [...LOAN_CSV, [(r) => r.active?.outstanding, "Outstanding"], [(r) => r.active?.next_due, "Next due"]])} /></PageHeader>
      <Card><DataTable testid="active-loans-table" rows={rows} columns={[
        { key: "farmer_name", label: "Farmer" }, { key: "id", label: "Loan ID" }, { key: "approved_amount", label: "Approved", render: (r) => inr(r.approved_amount) },
        { key: "start", label: "Start date", render: (r) => fdate(r.active?.start_date) }, { key: "dur", label: "Duration", render: (r) => `${r.active?.duration_months} months` },
        { key: "rep", label: "Repayment", render: (r) => <div className="text-xs">EMI {inr(r.active?.emi)} · paid {r.active?.instalments_paid}/{r.active?.duration_months}<br />Outstanding {inr(r.active?.outstanding)} · next {fdate(r.active?.next_due)}</div> },
        { key: "ls", label: "Loan status", render: (r) => <Badge value={r.active?.loan_status === "Regular" ? "Active" : r.active?.loan_status} /> },
      ]} empty="No active loans" /></Card>
    </div>
  );
}
