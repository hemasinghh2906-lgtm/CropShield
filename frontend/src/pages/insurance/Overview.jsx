import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BadgeCheck, Ban, Banknote, Clock, HeartPulse, IndianRupee, Map, Tractor, Users } from "lucide-react";
import { api, ha, inr } from "@/lib/api";
import { Badge, Card, DataTable, PageHeader } from "@/components/kit";
import OverviewBoard from "@/components/OverviewBoard";
import GeoMap from "@/components/GeoMap";

const PIE = ["#133E2B", "#4E8D68", "#F9A825", "#1565C0", "#E65100", "#C62828", "#7A869A", "#8A5A12"];
const farmCols = [{ key: "farm_id", label: "Farm ID" }, { key: "farmer", label: "Farmer" }, { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Area", render: (r) => ha(r.area_ha) }, { key: "health", label: "AI status", render: (r) => <Badge value={r.health} /> }];
const claimCols = [{ key: "claim_id", label: "Claim" }, { key: "farmer", label: "Farmer" }, { key: "farm_id", label: "Farm ID" }, { key: "village", label: "Village" }, { key: "damage_category", label: "Damage" }, { key: "amount", label: "Amount", render: (r) => inr(r.amount) }, { key: "status", label: "Status", render: (r) => <Badge value={r.status} /> }];

export default function InsOverview() {
  const [d, setD] = useState(null);
  const [slice, setSlice] = useState(null);
  const nav = useNavigate();
  useEffect(() => { api.get("/insurance/overview").then((r) => setD(r.data)).catch(() => setD(false)); }, []);
  if (d === false) return <p className="text-sm text-red-700">Could not load overview.</p>;
  if (!d) return <p className="text-sm text-[#5C6B62]">Loading…</p>;
  const s = d.stats || {};
  const cards = [
    { key: "insured_farmers", label: "Insured farmers", value: s.insured_farmers, icon: Users },
    { key: "insured_farms", label: "Insured farms", value: s.insured_farms, icon: Tractor },
    { key: "monitored_plots", label: "Monitored plots", value: s.monitored_plots, icon: Map },
    { key: "healthy_farms", label: "Healthy farms", value: s.healthy_farms, icon: HeartPulse, tone: "#2E7D32" },
    { key: "attention_farms", label: "Need attention", value: s.attention_farms, icon: AlertTriangle, tone: "#E65100" },
    { key: "pending_claims", label: "Pending claims", value: s.pending_claims, icon: Clock },
    { key: "approved_claims", label: "Approved claims", value: s.approved_claims, icon: BadgeCheck, tone: "#2E7D32" },
    { key: "rejected_claims", label: "Rejected claims", value: s.rejected_claims, icon: Ban, tone: "#C62828" },
    { key: "payments_pending", label: "Payments pending", value: s.payments_pending, icon: Banknote },
    { key: "compensation_processed", label: "Compensation paid", value: inr(s.compensation_processed_amount), icon: IndianRupee },
  ];
  const columns = {
    insured_farmers: [{ key: "farmer_id", label: "Farmer ID" }, { key: "farmer", label: "Farmer" }, { key: "village", label: "Village" }, { key: "farms", label: "Insured farms" }],
    insured_farms: [...farmCols.slice(0, 5), { key: "policy_no", label: "Policy" }, { key: "sum_insured", label: "Sum insured", render: (r) => inr(r.sum_insured) }],
    monitored_plots: farmCols, healthy_farms: farmCols, attention_farms: farmCols,
    pending_claims: claimCols, approved_claims: claimCols, rejected_claims: claimCols, payments_pending: claimCols, compensation_processed: claimCols,
  };
  const onRow = (k, r) => (r.claim_id ? nav(`/insurance/claims?claim=${r.claim_id}`) : r.farm_id ? nav(`/insurance/satellite?farm=${r.farm_id}`) : nav(`/insurance/farmers?q=${r.farmer_id}`));
  const sliceRows = slice ? [...d.lists.pending_claims, ...d.lists.approved_claims, ...d.lists.rejected_claims].filter((c) => c.status === slice || c.damage_category === slice || c.village === slice) : [];
  return (
    <div className="space-y-6">
      <PageHeader back={false} title="Insurance overview" subtitle="Click any card, chart segment or farm to open the underlying records" />
      <OverviewBoard cards={cards} lists={d.lists} columns={columns} onRow={onRow} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Claim processing status" subtitle="Click a segment" testid="chart-claim-status">
          <div className="h-60"><ResponsiveContainer><PieChart><Pie data={d.charts.status} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} onClick={(e) => setSlice(e.name)} cursor="pointer">
            {d.charts.status.map((x, i) => <Cell key={x.name} fill={PIE[i % PIE.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div>
        </Card>
        <Card title="Monthly claims: pending vs approved" testid="chart-monthly-claims">
          <div className="h-60"><ResponsiveContainer><BarChart data={d.charts.monthly}><CartesianGrid vertical={false} stroke="#EEF2EF" /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Legend />
            <Bar dataKey="pending" fill="#F9A825" radius={[6, 6, 0, 0]} /><Bar dataKey="approved" fill="#133E2B" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
        </Card>
        <Card title="Compensation by village" subtitle="Click a bar" testid="chart-compensation">
          <div className="h-60"><ResponsiveContainer><BarChart data={d.charts.compensation} layout="vertical"><XAxis type="number" tick={{ fontSize: 10 }} /><YAxis type="category" dataKey="village" width={110} tick={{ fontSize: 11 }} /><Tooltip formatter={(v) => inr(v)} />
            <Bar dataKey="amount" fill="#4E8D68" radius={[0, 6, 6, 0]} cursor="pointer" onClick={(e) => setSlice(e.village)} /></BarChart></ResponsiveContainer></div>
        </Card>
      </div>
      <div className="flex flex-wrap gap-2" data-testid="chart-category-chips">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">Claim distribution by damage:</span>
        {d.charts.category.map((c) => <button key={c.name} onClick={() => setSlice(c.name)} className="rounded-full bg-white px-3 py-1 text-xs font-semibold ring-1 ring-[#E2E8E5] hover:ring-[#133E2B]" data-testid={`chip-${c.name}`}>{c.name} · {c.value}</button>)}
      </div>
      {slice && <Card title={`Claims · ${slice}`} action={<button className="text-sm font-semibold text-[#4E8D68]" onClick={() => setSlice(null)} data-testid="clear-chart-filter">Clear</button>} testid="chart-filter-results">
        <DataTable testid="chart-slice-table" columns={claimCols} rows={sliceRows} rowKey="claim_id" onRow={(r) => nav(`/insurance/claims?claim=${r.claim_id}`)} />
      </Card>}
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Card title="Geographical farm distribution · Nashik" subtitle="Insured farm boundaries coloured by AI status · switch layers top-right · click a farm" testid="insurance-map-card">
          <GeoMap farms={d.map} height={440} onSelect={(f) => nav(`/insurance/satellite?farm=${f.farm_id}`)} />
        </Card>
        <Card title="Claims requiring attention" testid="claims-attention">
          <DataTable testid="claims-attention-table" rowKey="claim_id" rows={d.attention_claims} onRow={(r) => nav(`/insurance/claims?claim=${r.claim_id}`)}
            columns={[{ key: "farmer", label: "Farmer" }, { key: "farm_id", label: "Farm ID" }, { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "damage_category", label: "Damage" }, { key: "priority", label: "Risk level", render: (r) => <Badge value={r.priority} /> }, { key: "status", label: "Claim status", render: (r) => <Badge value={r.status} /> }, { key: "a", label: "Action", render: () => <span className="text-xs font-semibold text-[#4E8D68]">Open →</span> }]} />
        </Card>
      </div>
    </div>
  );
}
