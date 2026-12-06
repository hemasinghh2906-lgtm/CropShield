import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, Play, Search } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, fdate, ha } from "@/lib/api";
import { Badge, Btn, Card, DataTable, Field, inputCls, PageHeader } from "@/components/kit";
import SatelliteWorkspace from "@/components/SatelliteWorkspace";

function Monitoring({ farmId, onRun }) {
  const [rows, setRows] = useState([]);
  const [running, setRunning] = useState(null);
  const [f, setF] = useState({ start_date: new Date().toISOString().slice(0, 10), duration: "90 days", frequency_days: 7, assigned_to: "INS-4402" });
  const load = () => api.get("/insurance/monitoring").then((r) => setRows(r.data || [])).catch(() => {});
  useEffect(() => { load(); }, []);
  const create = async () => { try { await api.post("/insurance/monitoring", { ...f, farm_id: farmId, frequency_days: Number(f.frequency_days) }); toast.success("Monitoring assignment saved"); load(); } catch (e) { toast.error(errMsg(e)); } };
  const run = async (s) => {
    if (running) return;
    setRunning(s.id);
    try {
      const { data } = await api.post(`/insurance/monitoring/${s.id}/run`);
      if (data.message) toast.info(data.message);
      toast.success(`Check complete (${data.mode}): ${data.new_acquisitions} new acquisitions, ${data.usable} usable · ${data.category}${data.alert_created ? ` · alert ${data.alert_created} created` : ""}`);
      load(); onRun?.(s.farm_id);
    } catch (e) { toast.error(errMsg(e)); }
    setRunning(null);
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Card title="Monitoring schedule" subtitle="Check intervals look for new acquisitions — they do not guarantee new usable imagery" testid="monitoring-card">
      {farmId && (
        <div className="mb-4 grid gap-3 rounded-xl bg-[#F4F6F5] p-3 md:grid-cols-5">
          <Field label="Start date"><input type="date" data-testid="mon-start" className={inputCls} value={f.start_date} onChange={set("start_date")} /></Field>
          <Field label="Duration"><select data-testid="mon-duration" className={inputCls} value={f.duration} onChange={set("duration")}>{["30 days", "60 days", "90 days", "120 days", "Full crop season"].map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Frequency"><select data-testid="mon-frequency" className={inputCls} value={f.frequency_days} onChange={set("frequency_days")}>{[[5, "Every 5 days"], [7, "Every 7 days"], [14, "Every 14 days"], [30, "Monthly"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Assigned employee"><input data-testid="mon-assigned" className={inputCls} value={f.assigned_to} onChange={set("assigned_to")} /></Field>
          <div className="flex items-end"><Btn className="w-full" onClick={create} data-testid="mon-create-button"><CalendarClock className="h-4 w-4" />Assign {farmId}</Btn></div>
        </div>
      )}
      <DataTable testid="monitoring-table" rows={rows} columns={[
        { key: "farm_id", label: "Farm" }, { key: "farmer_name", label: "Farmer" }, { key: "crop", label: "Crop" }, { key: "duration", label: "Duration" },
        { key: "frequency_days", label: "Every", render: (r) => `${r.frequency_days} days` }, { key: "assigned_to", label: "Assigned" },
        { key: "last_check", label: "Last check", render: (r) => fdate(r.last_check) }, { key: "next_check", label: "Next check", render: (r) => fdate(r.next_check) },
        { key: "runs", label: "Last result", render: (r) => (r.runs?.length ? <Badge value={r.runs[r.runs.length - 1].category} /> : "—") },
        { key: "run", label: "Action", render: (r) => <Btn variant="soft" className="px-3 py-1.5 text-xs" onClick={() => run(r)} disabled={!!running} data-testid={`mon-run-${r.id}`}><Play className="h-3 w-3" />{running === r.id ? "Checking…" : "Run check now"}</Btn> },
      ]} empty="No monitoring assignments yet" />
    </Card>
  );
}

export default function Satellite() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get("q") || "");
  const [rows, setRows] = useState([]);
  const [farmId, setFarmId] = useState(sp.get("farm"));
  const [ver, setVer] = useState(0);
  const [dc, setDc] = useState("");
  useEffect(() => { setQ(sp.get("q") || ""); if (sp.get("farm")) setFarmId(sp.get("farm")); }, [sp]);
  useEffect(() => { const t = setTimeout(() => api.get("/insurance/search", { params: { q, data_class: dc } }).then((r) => setRows(r.data || [])).catch(() => {}), 250); return () => clearTimeout(t); }, [q, dc]);
  const pick = (r) => { setFarmId(r.farm_id); setSp({ farm: r.farm_id }); };
  return (
    <div className="space-y-5">
      <PageHeader title="Satellite Monitoring" subtitle="Search a farmer, select a farm and review imagery with AI crop-health analysis" />
      <div className="relative" data-testid="satellite-search">
        <Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#4E8D68]" />
        <input data-testid="satellite-search-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search farmer name, Farmer ID, Farm ID or village…"
          className="w-full rounded-2xl border-2 border-[#133E2B]/15 bg-white py-4 pl-14 pr-4 text-base shadow-sm outline-none transition-[border-color] focus:border-[#4E8D68]" />
      </div>
      <Card title={`Registered farms (${rows.length})`} testid="satellite-results" action={<select data-testid="satellite-dataclass-filter" value={dc} onChange={(e) => setDc(e.target.value)} className="rounded-lg border border-[#D5DED9] px-2 py-1.5 text-xs font-semibold"><option value="">All data</option><option value="pilot">Real pilot data</option><option value="demo">Demo data</option></select>}>
        <div className="thin-scroll max-h-64 overflow-y-auto">
          <DataTable testid="satellite-results-table" rowKey="farm_id" rows={rows} onRow={pick} selectedKey={farmId} columns={[
            { key: "farm_id", label: "Farm ID", render: (r) => <span>{r.farm_id} <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${r.data_class === "pilot" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`} data-testid={`dc-${r.farm_id}`}>{r.data_class === "pilot" ? "REAL PILOT" : "DEMO DATA"}</span></span> }, { key: "farmer_name", label: "Farmer", render: (r) => <span><b>{r.farmer_name}</b> <span className="text-xs text-[#5C6B62]">{r.farmer_id}</span></span> },
            { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Area", render: (r) => ha(r.area_ha) }, { key: "health", label: "AI status", render: (r) => <Badge value={r.health} /> },
          ]} />
        </div>
      </Card>
      {farmId ? <SatelliteWorkspace key={`${farmId}-${ver}`} farmId={farmId} decision /> : <Card><p className="text-sm text-[#5C6B62]">Select a farm above to load its satellite monitoring workspace.</p></Card>}
      <Monitoring farmId={farmId} onRun={(f) => { if (f === farmId) setVer((v) => v + 1); }} />
    </div>
  );
}
