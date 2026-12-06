import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Bot, CloudRain, Loader2, Search, Sparkles, Thermometer, Waves } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, fdate, ha, HEALTH_COLORS } from "@/lib/api";
import { Badge, Btn, Card, DataTable, DemoTag, Field, inputCls, PageHeader } from "@/components/kit";
import GeoMap from "@/components/GeoMap";
import SatTile from "@/components/SatTile";
import NotifyCenter from "@/components/NotifyCenter";
import { ExportBtns, printReport } from "@/lib/exporting";

const TYPE_TONE = { "Satellite observation": "green", "Historical record": "grey", "Weather forecast": "blue", "AI prediction": "amber" };
const Kpi = ({ icon: I, label, value, sub, type }) => (
  <div className="rounded-2xl border border-[#E2E8E5] bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#5C6B62]"><span className="flex items-center gap-1.5"><I className="h-3.5 w-3.5" />{label}</span>{type && <Badge value={type} tone={TYPE_TONE[type]} />}</div>
    <div className="mt-2 font-display text-2xl font-semibold text-[#18241D]">{value ?? "—"}</div>
    {sub && <div className="text-xs text-[#5C6B62]">{sub}</div>}
  </div>
);

function VillageAnalysis({ vid }) {
  const [d, setD] = useState(null);
  const [ai, setAi] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setD(null); setAi(""); api.get(`/gov/village/${vid}`).then((r) => setD(r.data)).catch((e) => toast.error(errMsg(e))); }, [vid]);
  if (!d) return <Card><div className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Loading village analysis…</div></Card>;
  const w = d.weather || {};
  const r = d.rainfall || {};
  const gen = async () => { setBusy(true); try { const { data } = await api.post(`/gov/village/${vid}/ai-summary`); setAi(data.summary); } catch (e) { setAi(`⚠ ${errMsg(e)}`); } setBusy(false); };
  const f0 = d.farms[0];
  return (
    <div className="space-y-5" data-testid="village-analysis">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-[#0B261A] p-6 text-white">
        <div><div className="text-[11px] uppercase tracking-[0.2em] text-emerald-200">{d.village.gram_panchayat} · {d.village.taluka} taluka · {d.village.district}</div><h2 className="font-display text-3xl font-semibold" data-testid="village-name">{d.village.name}</h2></div>
        <div className="flex flex-wrap items-center gap-2"><ExportBtns testid="village-report" onPdf={() => printReport({
          title: "Village crop-health report", reference: `${d.village.name} · ${d.village.gram_panchayat} · ${d.village.taluka}`, source: "Sentinel-2/1 (demo values), Open-Meteo (live), seasonal rainfall (demo record)",
          observed: d.historical.late_month, assessment: d.rule_summary,
          sections: [{ title: "Risk", rows: [["Drought", d.risk.drought], ["Flood", d.risk.flood], ["Rainfall deviation %", d.risk.deviation_pct], ["Stressed farms", d.risk.stressed]] },
            { title: "Predictions (labelled by type)", rows: d.predictions.map((p) => [p.type, p.text]) }, { title: "Farms", rows: d.farms.map((f) => [f.id, f.crop, f.area_ha, f.health?.category, f.health?.ndvi]) }],
        })} /><Badge value={`Drought: ${d.risk.drought}`} tone={d.risk.drought === "Low" ? "green" : "red"} /><Badge value={`Flood: ${d.risk.flood}`} tone={d.risk.flood === "Low" ? "green" : "blue"} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={CloudRain} label="Seasonal rainfall" value={`${r.actual_mm ?? "—"} mm`} sub={`${r.deviation_pct > 0 ? "+" : ""}${r.deviation_pct}% vs normal ${r.normal_mm} mm · ${r.source}`} type="Historical record" />
        <Kpi icon={CloudRain} label="Rainfall last 30 days" value={w.available ? `${w.past_30d_rain_mm} mm` : "Unavailable"} sub={w.available ? `${w.source} · fetched ${fdate(w.fetched_at)}` : w.error} type="Historical record" />
        <Kpi icon={Thermometer} label="Avg max temperature (30d)" value={w.available ? `${w.avg_tmax_30d} °C` : "—"} sub="Open-Meteo" type="Historical record" />
        <Kpi icon={Waves} label="Soil moisture (0–1 cm)" value={w.soil_moisture_latest != null ? `${w.soil_moisture_latest} m³/m³` : "—"} sub={`Surface water on ${d.surface_water_farms} farm(s) · Sentinel-1`} type="Satellite observation" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Card title="Geographical map & registered farms" subtitle={`${d.farms.length} farms · ${ha(d.farms.reduce((s, f) => s + f.area_ha, 0))}`} testid="village-map-card">
          <GeoMap farms={d.farms.map((f) => ({ ...f, farm_id: f.id }))} base="sat" height={380} testid="village-map" />
        </Card>
        <Card title="Crop & land distribution" testid="village-crop-card">
          <div className="h-44"><ResponsiveContainer><BarChart data={d.crop_distribution}><XAxis dataKey="crop" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="area_ha" name="Area (ha)" fill="#4E8D68" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
          <div className="h-40"><ResponsiveContainer><PieChart><Pie data={d.health_distribution} dataKey="value" nameKey="name" outerRadius={60} innerRadius={35}>{d.health_distribution.map((h) => <Cell key={h.name} fill={HEALTH_COLORS[h.name]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div>
        </Card>
      </div>
      <Card title="Satellite imagery for this village" action={<DemoTag text={d.satellite.mode === "live" ? "LIVE" : "DEMO VALUES · EOX S2 2020 BACKDROP"} />} testid="village-imagery">
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          {Object.entries(d.acquisitions).map(([src, a]) => (
            <div key={src} className="rounded-xl bg-[#F4F6F5] p-3 text-sm"><div className="font-semibold">{src}</div><div className="font-mono-data text-[11px] text-[#5C6B62]">{a.dataset}</div><div className="mt-1 text-xs">{a.acquisitions} acquisitions ({a.usable} usable) · {a.first} → <b>{a.latest}</b>{a.avg_cloud != null ? ` · avg cloud ${a.avg_cloud}%` : ""}</div></div>
          ))}
        </div>
        {f0 && <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          <div><SatTile geometry={f0.geometry} mode="optical" /><div className="mt-1 text-[11px]">Sentinel-2 optical · {f0.id}</div></div>
          <div><SatTile geometry={f0.geometry} mode="radar" /><div className="mt-1 text-[11px]">Sentinel-1 radar · {f0.id}</div></div>
          {d.farms.slice(0, 4).map((f) => <div key={f.id}><SatTile geometry={f.geometry} mode="ndvi" ndvi={f.health?.ndvi} /><div className="mt-1 text-[11px]">NDVI {f.health?.ndvi ?? "—"} · {f.id}</div></div>)}
        </div>}
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="NDVI analysis & historical comparison" subtitle={`${d.historical.early_month}: ${d.historical.early_ndvi?.toFixed(2)} → ${d.historical.late_month}: ${d.historical.late_ndvi?.toFixed(2)}`} testid="village-ndvi">
          <div className="h-56"><ResponsiveContainer><LineChart data={d.ndvi_series}><CartesianGrid vertical={false} stroke="#EEF2EF" /><XAxis dataKey="month" /><YAxis domain={[0, 1]} /><Tooltip /><Line dataKey="ndvi" stroke="#133E2B" strokeWidth={2.5} /></LineChart></ResponsiveContainer></div>
          <ul className="mt-3 space-y-1 text-sm" data-testid="village-anomalies">{d.anomalies.map((a) => <li key={a}>• {a}</li>)}</ul>
        </Card>
        <Card title="4-day weather forecast & disaster risk" subtitle="Forecasts and AI predictions are possibilities, not confirmed disasters" testid="village-forecast">
          {w.available ? (
            <div className="mb-3 grid grid-cols-4 gap-2">{w.forecast.map((x) => (
              <div key={x.date} className="rounded-xl bg-[#EAF4EE] p-2 text-center text-xs"><div className="font-semibold">{x.date.slice(5)}</div><div className="font-display text-lg">{x.rain_mm} mm</div><div>{x.tmin}–{x.tmax} °C</div><div className="text-[#5C6B62]">{x.rain_prob ?? "—"}% chance</div></div>
            ))}</div>
          ) : <p className="mb-3 text-sm text-[#E65100]">{w.error}</p>}
          <div className="space-y-2" data-testid="village-predictions">{d.predictions.map((p, i) => <div key={i} className="flex items-start gap-2 text-sm"><Badge value={p.type} tone={TYPE_TONE[p.type]} /><span>{p.text}</span></div>)}</div>
          <div className="mt-3 h-32"><ResponsiveContainer><BarChart data={w.past_30d || []}><XAxis dataKey="date" hide /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="rain_mm" name="Rain (mm, observed)" fill="#1565C0" /></BarChart></ResponsiveContainer></div>
        </Card>
      </div>
      <Card title="AI-generated village analysis" testid="village-ai">
        <p className="text-sm leading-relaxed" data-testid="village-rule-summary"><Badge value="Rule-based" tone="grey" /> {d.rule_summary}</p>
        <div className="mt-3 flex items-center gap-3"><Btn variant="soft" onClick={gen} disabled={busy} data-testid="village-ai-button">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Generate AI narrative</Btn><span className="flex items-center gap-1 text-xs text-[#5C6B62]"><Bot className="h-3.5 w-3.5" />Claude Sonnet 5.5</span></div>
        {ai && <p className="mt-3 rounded-xl bg-[#F4F6F5] p-3 text-sm" data-testid="village-ai-text">{ai}</p>}
      </Card>
      <Card title="Registered farms" testid="village-farms"><DataTable testid="village-farms-table" rows={d.farms} columns={[{ key: "id", label: "Farm ID" }, { key: "crop", label: "Crop" }, { key: "survey_no", label: "Survey/Gat" }, { key: "area_ha", label: "Area", render: (x) => ha(x.area_ha) }, { key: "h", label: "Condition", render: (x) => <Badge value={x.health?.category} /> }, { key: "n", label: "NDVI", render: (x) => x.health?.ndvi ?? "—" }]} /></Card>
    </div>
  );
}

export function GovVillage() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get("q") || "");
  const [list, setList] = useState([]);
  const vid = sp.get("v");
  useEffect(() => { if (sp.get("q") != null) setQ(sp.get("q")); }, [sp]);
  useEffect(() => {
    const t = setTimeout(() => api.get("/gov/village/search", { params: { q } }).then((r) => { setList(r.data || []); if (!vid && q && r.data?.length === 1) setSp({ v: r.data[0].id }); }).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-5">
      <PageHeader title="Village Monitoring & Disaster Risk" subtitle="Village-specific satellite, weather and environmental analysis" />
      <div className="relative"><Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8A5A12]" />
        <input data-testid="village-search-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search village, Gram Panchayat, taluka, district or locality…" className="w-full rounded-2xl border-2 border-[#8A5A12]/20 bg-white py-4 pl-14 pr-4 text-base outline-none focus:border-[#8A5A12]" /></div>
      <div className="flex flex-wrap gap-2" data-testid="village-results">{list.map((v) => (
        <button key={v.id} data-testid={`village-result-${v.id}`} onClick={() => setSp({ v: v.id })} className={`rounded-full px-4 py-2 text-sm font-semibold ring-1 transition-colors ${vid === v.id ? "bg-[#133E2B] text-white ring-[#133E2B]" : "bg-white ring-[#E2E8E5] hover:ring-[#133E2B]"}`}>{v.name} <span className="opacity-70">· {v.taluka}</span></button>
      ))}{!list.length && <span className="text-sm text-[#5C6B62]">No village matches “{q}”.</span>}</div>
      {vid ? <VillageAnalysis vid={vid} /> : <Card><p className="text-sm text-[#5C6B62]">Select a village to load its analysis.</p></Card>}
    </div>
  );
}

export function GovNotifications() {
  const [d, setD] = useState(null);
  const [villages, setVillages] = useState([]);
  const [f, setF] = useState({ village_id: "", template: "drought_advisory", language: "preferred", channels: ["sms", "voice"], message: "" });
  const [res, setRes] = useState(null);
  useEffect(() => { api.get("/gov/alerts").then((r) => setD(r.data)).catch(() => {}); api.get("/villages").then((r) => setVillages(r.data || [])).catch(() => {}); }, []);
  const send = async () => { try { const { data } = await api.post("/gov/advisory", f); setRes(data); toast.success(`Advisory sent to ${data.sent} farmers in ${data.village} (simulated)`); } catch (e) { toast.error(errMsg(e)); } };
  return (
    <div className="space-y-5">
      <PageHeader title="Notifications" subtitle="Regional alerts, village monitoring updates and authorised farmer advisories" />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Regional environmental alerts" testid="gov-regional-alerts"><DataTable testid="gov-alerts-table" rows={d?.regional} columns={[{ key: "village", label: "Village" }, { key: "type", label: "Alert" }, { key: "level", label: "Level", render: (r) => <Badge value={r.level} /> }, { key: "detail", label: "Detail" }, { key: "basis", label: "Basis" }]} /></Card>
        <Card title="System notifications" testid="gov-system-notes"><ul className="space-y-2 text-sm">{(d?.system || []).map((s, i) => <li key={i} className="flex gap-2 rounded-lg bg-[#F4F6F5] px-3 py-2"><Badge value={s.type} tone="blue" /><span className="flex-1">{s.text}</span><span className="text-xs text-[#5C6B62]">{fdate(s.at)}</span></li>)}</ul></Card>
      </div>
      <Card title="Village monitoring updates" testid="gov-village-updates"><DataTable testid="gov-village-updates-table" rowKey="village_id" rows={d?.village_updates} columns={[{ key: "village", label: "Village" }, { key: "farms", label: "Farms" }, { key: "avg_ndvi", label: "Avg NDVI" }, { key: "drought", label: "Drought", render: (r) => <Badge value={r.drought} /> }, { key: "flood", label: "Flood", render: (r) => <Badge value={r.flood} /> }, { key: "stressed", label: "Stressed farms" }]} /></Card>
      <Card title="Authorised farmer advisory (village-wide)" subtitle="Sends SMS / prerecorded voice to all registered farmers of the village · SIMULATED delivery" testid="gov-advisory">
        <div className="grid gap-3 md:grid-cols-5">
          <Field label="Village"><select data-testid="gov-adv-village" className={inputCls} value={f.village_id} onChange={(e) => setF({ ...f, village_id: e.target.value })}><option value="">Select…</option>{villages.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
          <Field label="Template"><select data-testid="gov-adv-template" className={inputCls} value={f.template} onChange={(e) => setF({ ...f, template: e.target.value })}><option value="drought_advisory">Drought advisory</option><option value="regional_alert">Regional agricultural alert</option></select></Field>
          <Field label="Language"><select data-testid="gov-adv-language" className={inputCls} value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })}><option value="preferred">Each farmer's preferred</option><option value="hi">Hindi</option><option value="mr">Marathi</option></select></Field>
          <Field label="Message (regional alert)"><input data-testid="gov-adv-message" className={inputCls} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <div className="flex items-end"><Btn className="w-full" disabled={!f.village_id} onClick={send} data-testid="gov-adv-send">Send advisory</Btn></div>
        </div>
        {res && <p className="mt-3 text-sm" data-testid="gov-adv-result">Sent to {res.sent} farmers in {res.village}: {res.delivered} delivered, {res.failed} failed (simulated).</p>}
      </Card>
      <NotifyCenter role="government" />
    </div>
  );
}
