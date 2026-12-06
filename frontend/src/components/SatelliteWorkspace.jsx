import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Bot, CloudRain, Droplets, Gauge, Leaf, Loader2, Radar, ShieldAlert, Sparkles, TrendingDown } from "lucide-react";
import { api, errMsg, fdate, HEALTH_COLORS } from "@/lib/api";
import { Badge, Btn, Card, DemoTag } from "@/components/kit";
import SatTile from "@/components/SatTile";
import GeeObservation from "@/components/GeeObservation";
import GeeHistory from "@/components/GeeHistory";
import GeeAnalysis from "@/components/GeeAnalysis";
import { ExportBtns, printReport } from "@/lib/exporting";

const TABS = [
  { key: "Sentinel-2", label: "Sentinel-2 optical", mode: "optical" }, { key: "Sentinel-1", label: "Sentinel-1 radar", mode: "radar" },
  { key: "NDVI", label: "NDVI", mode: "ndvi" }, { key: "Landsat-9", label: "Landsat-9", mode: "landsat" }, { key: "All", label: "All history", mode: null },
];
const modeOf = (o, tab) => tab.mode || (o.source === "Sentinel-1" ? "radar" : o.source === "Landsat-9" ? "landsat" : "optical");

function Metric({ icon: Icon, label, value, tone }) {
  return (
    <div className="rounded-xl border border-[#E2E8E5] bg-[#FBFCFB] p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5C6B62]"><Icon className="h-3.5 w-3.5" />{label}</div>
      <div className="mt-1 font-display text-lg font-semibold" style={{ color: tone || "#18241D" }}>{value ?? "—"}</div>
    </div>
  );
}

function Analysis({ a, farmId, decision }) {
  const [ai, setAi] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setAi(null); }, [farmId]);
  const gen = async () => {
    setBusy(true);
    try { const { data } = await api.post(`/farms/${farmId}/ai-summary`); setAi(data.summary); } catch (e) { setAi(`⚠ ${errMsg(e)}`); }
    setBusy(false);
  };
  const lvl = { healthy: ["#2E7D32", "bg-emerald-50"], attention: ["#E65100", "bg-amber-50"], damage: ["#C62828", "bg-red-50"] }[a.decision_level] || ["#5C6B62", "bg-slate-50"];
  return (
    <div className="space-y-4" data-testid="ai-analysis-panel">
      <div className="flex items-center justify-between rounded-2xl p-4 text-white" style={{ background: HEALTH_COLORS[a.category] || "#133E2B" }}>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/80">Farm health status</div>
          <div className="font-display text-2xl font-semibold" data-testid="analysis-category">{a.category}</div>
        </div>
        <div className="text-right">
          <div className="text-[11px] uppercase tracking-wider text-white/80">Health score</div>
          <div className="font-display text-3xl font-semibold">{a.health_score ?? "—"}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Metric icon={Leaf} label={a.demo ? "NDVI (latest, SAMPLE)" : "NDVI (latest)"} value={a.ndvi?.toFixed?.(2)} />
        <Metric icon={TrendingDown} label="Vegetation decline" value={a.decline_pct != null ? `${a.decline_pct}%` : null} tone={a.decline_pct > 20 ? "#C62828" : undefined} />
        <Metric icon={Gauge} label="Condition" value={a.vegetation_condition} />
        <Metric icon={TrendingDown} label="Historical trend" value={a.trend} />
        <Metric icon={Droplets} label="Drought stress" value={a.drought_stress} tone={a.drought_stress === "Likely" ? "#C62828" : undefined} />
        <Metric icon={Radar} label="Flood damage" value={a.flood_damage} tone={a.flood_damage === "Possible" ? "#1565C0" : undefined} />
        <Metric icon={CloudRain} label="Rainfall deviation" value={a.rainfall_deviation_pct != null ? `${a.rainfall_deviation_pct > 0 ? "+" : ""}${a.rainfall_deviation_pct}%` : null} />
        <Metric icon={ShieldAlert} label="Environmental risk" value={a.env_risk_score != null ? `${a.env_risk_score}/100` : null} />
      </div>
      <div className="rounded-xl border border-[#E2E8E5] p-3">
        <div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#5C6B62]"><span>AI confidence</span><span>{a.confidence}% · {a.confidence_label}</span></div>
        <div className="h-2 rounded-full bg-[#EEF2EF]"><div className="h-2 rounded-full bg-[#4E8D68]" style={{ width: `${a.confidence}%` }} /></div>
      </div>
      {decision && (
        <div className={`rounded-xl border p-3 ${lvl[1]}`} data-testid="insurance-decision-support">
          <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: lvl[0] }}>Insurance decision support</div>
          <div className="mt-1 text-sm font-semibold text-[#18241D]">{a.decision}</div>
          <div className="mt-1 text-xs text-[#5C6B62]">Recommended: {a.recommended_action}</div>
          <div className="mt-2 text-[11px] text-[#5C6B62]">This is a potential indicator, not a verified claim. Claims are never auto-approved from AI results.</div>
        </div>
      )}
      {!decision && <div className="rounded-xl bg-[#F4F6F5] p-3 text-sm"><b>Recommended:</b> {a.recommended_action}</div>}
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">Supporting evidence</div>
        <ul className="space-y-1 text-sm text-[#18241D]">{(a.evidence || []).map((e) => <li key={e} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#4E8D68]" />{e}</li>)}</ul>
      </div>
      <div className="rounded-xl border border-dashed border-[#4E8D68]/50 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#133E2B]"><Bot className="h-4 w-4" /> AI-written summary</span>
          <Btn variant="soft" className="px-3 py-1.5 text-xs" onClick={gen} disabled={busy} data-testid="generate-ai-summary-button">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} {ai ? "Regenerate" : "Generate"}
          </Btn>
        </div>
        {ai && <p className="mt-2 text-sm leading-relaxed text-[#18241D]" data-testid="ai-summary-text">{ai}</p>}
      </div>
    </div>
  );
}

function Compare({ farm, s2 }) {
  const [a, setA] = useState(s2[0]?.id);
  const [b, setB] = useState(s2[s2.length - 1]?.id);
  useEffect(() => { setA(s2[0]?.id); setB(s2[s2.length - 1]?.id); }, [s2]);
  const oa = s2.find((o) => o.id === a), ob = s2.find((o) => o.id === b);
  if (!oa || !ob) return null;
  const delta = ob.ndvi - oa.ndvi;
  const verdict = delta > 0.03 ? ["Improving", "#2E7D32"] : delta < -0.03 ? ["Deteriorating", "#C62828"] : ["Stable", "#4E8D68"];
  const sel = (v, set, id) => (
    <select data-testid={id} value={v} onChange={(e) => set(e.target.value)} className="w-full rounded-lg border border-[#D5DED9] px-2 py-1.5 text-sm">
      {s2.map((o) => <option key={o.id} value={o.id}>{o.acquired} · {o.source} · NDVI {o.ndvi?.toFixed(2)}</option>)}
    </select>
  );
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_1fr_220px]" data-testid="historical-comparison">
      {[[oa, a, setA, "compare-earlier-select", "Earlier"], [ob, b, setB, "compare-later-select", "Recent"]].map(([o, v, set, id, l]) => (
        <div key={id} className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">{l} observation</div>
          {sel(v, set, id)}
          <SatTile geometry={farm.geometry} mode="ndvi" ndvi={o.ndvi} />
        </div>
      ))}
      <div className="flex flex-col justify-center rounded-2xl bg-[#F4F6F5] p-4">
        <div className="text-xs uppercase tracking-wider text-[#5C6B62]">NDVI change</div>
        <div className="font-display text-3xl font-semibold" style={{ color: verdict[1] }} data-testid="compare-delta">{delta > 0 ? "+" : ""}{delta.toFixed(2)}</div>
        <div className="mt-1 text-sm font-semibold" style={{ color: verdict[1] }}>{verdict[0]}</div>
        <div className="mt-2 text-xs text-[#5C6B62]">{oa.acquired} → {ob.acquired}</div>
      </div>
    </div>
  );
}

export default function SatelliteWorkspace({ farmId, decision = true }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState(TABS[0]);
  const [selId, setSelId] = useState(null);
  useEffect(() => {
    let live = true;
    setD(null); setErr("");
    api.get(`/farms/${farmId}/satellite`).then((r) => { if (live) { setD(r.data); setSelId(null); } }).catch((e) => live && setErr(errMsg(e)));
    return () => { live = false; };
  }, [farmId]);
  const obs = useMemo(() => (Array.isArray(d?.observations) ? d.observations : []), [d]);
  const shown = useMemo(() => obs.filter((o) => tab.key === "All" || (tab.key === "NDVI" ? o.ndvi != null : o.source === tab.key)), [obs, tab]);
  const s2 = useMemo(() => obs.filter((o) => o.ndvi != null && o.source === "Sentinel-2").slice().reverse(), [obs]);
  if (err) return <Card><p className="text-sm text-red-700">{err}</p></Card>;
  if (!d) return <Card><div className="flex items-center gap-2 text-sm text-[#5C6B62]"><Loader2 className="h-4 w-4 animate-spin" /> Loading satellite workspace…</div></Card>;
  const sel = shown.find((o) => o.id === selId) || shown[0];
  if (d.farm.data_class === "pilot") {
    return (
      <div className="space-y-5" data-testid="satellite-workspace-pilot">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <DemoTag text="REAL PILOT FARM" /><span>Only genuine Earth Engine observations are shown for this farm. There are no sample or seeded values, and basemaps are never used as observations.</span>
        </div>
        <GeeObservation farmId={farmId} />
        <GeeHistory farmId={farmId} />
        <GeeAnalysis farmId={farmId} />
      </div>
    );
  }
  const chart = (d.analysis.history || []).map((h) => ({ date: h.date, ndvi: h.ndvi }));
  return (
    <div className="space-y-5" data-testid="satellite-workspace">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-2.5 text-xs text-amber-900" data-testid="satellite-mode-banner">
        <DemoTag text={d.status.mode === "live" ? "EARTH ENGINE CONNECTED" : "DEMONSTRATION MODE"} />
        <span>The genuine farm-specific Sentinel-2 observation is the panel below. The gallery and AI analysis further down use seeded SAMPLE values drawn over a static EOX 2020 basemap mosaic — a basemap, not an observation.</span>
      </div>
      <GeeObservation farmId={farmId} />
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <Card testid="satellite-gallery" title={`${d.farm.id} · ${d.farmer?.name}`} subtitle={`${d.farm.village} · ${d.farm.crop} · ${d.farm.area_ha} ha · ${d.farm.survey_no}`}
          action={<ExportBtns testid="farm-report" onPdf={() => printReport({
            title: decision ? "Farm damage assessment" : "Farm risk assessment", reference: `${d.farm.id} · ${d.farmer?.name} · ${d.farm.village}`,
            source: d.status.datasets.join(", "), observed: d.analysis.history?.slice(-1)[0]?.date || "—", demo: d.status.mode !== "live",
            assessment: `${d.analysis.category}. ${d.analysis.decision} Recommended: ${d.analysis.recommended_action}`,
            sections: [{ title: "Indicators", rows: [["NDVI", d.analysis.ndvi], ["Decline %", d.analysis.decline_pct], ["Trend", d.analysis.trend], ["Drought stress", d.analysis.drought_stress], ["Flood damage", d.analysis.flood_damage], ["Rainfall deviation %", d.analysis.rainfall_deviation_pct], ["Environmental risk", d.analysis.env_risk_score], ["Confidence %", d.analysis.confidence]] },
              { title: "Evidence", rows: (d.analysis.evidence || []).map((e) => [e]) }, { title: "NDVI history", rows: (d.analysis.history || []).map((h) => [h.date, h.source, h.ndvi]) }],
          })} />}>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {TABS.map((t) => (
              <button key={t.key} data-testid={`sat-tab-${t.key}`} onClick={() => { setTab(t); setSelId(null); }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${tab.key === t.key ? "bg-[#133E2B] text-white" : "bg-[#F4F6F5] text-[#18241D] hover:bg-[#EAF4EE]"}`}>{t.label}</button>
            ))}
          </div>
          {sel ? (
            <div className="grid gap-4 md:grid-cols-[1fr_200px]">
              <div className="relative overflow-hidden rounded-xl">
                <SatTile geometry={d.farm.geometry} mode={modeOf(sel, tab)} ndvi={sel.ndvi} cloud={tab.key === "NDVI" ? 0 : sel.cloud_pct} vv={sel.vv_db} testid="sat-main-image" />
                <div className="absolute left-3 top-3"><DemoTag text={sel.demo === false ? "LIVE" : "SAMPLE"} /></div>
              </div>
              <dl className="space-y-2 text-sm" data-testid="sat-image-metadata">
                {[["Source", sel.source], [sel.demo === false ? "Dataset" : "Dataset (sample label)", sel.dataset], [sel.demo === false ? "Acquisition date" : "Acquisition date (SAMPLE — not a real acquisition)", fdate(sel.acquired)], ["Observation (processed)", fdate(sel.processed)],
                  [sel.demo === false ? "Cloud cover" : "Cloud cover (sample)", sel.cloud_pct != null ? `${sel.cloud_pct}%` : "N/A (radar)"], ["Usable", sel.usable ? "Yes" : "No - cloud masked"],
                  [sel.source === "Sentinel-1" ? "VV / VH" : "NDVI", sel.source === "Sentinel-1" ? `${sel.vv_db} / ${sel.vh_db} dB` : sel.ndvi ?? "—"], ["Bands", sel.bands]].map(([k, v]) => (
                  <div key={k}><dt className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B62]">{k}</dt><dd className="font-mono-data text-xs text-[#18241D]">{v}</dd></div>
                ))}
              </dl>
            </div>
          ) : <p className="text-sm text-[#5C6B62]">No acquisitions for this source yet.</p>}
          <div className="thin-scroll mt-4 flex gap-2 overflow-x-auto pb-2" data-testid="sat-thumbnails">
            {shown.map((o) => (
              <button key={o.id} data-testid={`sat-thumb-${o.id}`} onClick={() => setSelId(o.id)} className={`w-24 shrink-0 rounded-xl border-2 p-0.5 text-left transition-colors ${sel?.id === o.id ? "border-[#F9A825]" : "border-transparent hover:border-[#4E8D68]"}`}>
                <SatTile geometry={d.farm.geometry} mode={modeOf(o, tab)} ndvi={o.ndvi} cloud={tab.key === "NDVI" ? 0 : o.cloud_pct} vv={o.vv_db} />
                <div className="mt-1 px-1 font-mono-data text-[10px] text-[#18241D]">{o.acquired}</div>
                <div className="px-1 text-[10px] text-[#5C6B62]">{o.source === "Sentinel-1" ? "SAR" : o.usable ? `☁ ${o.cloud_pct}%` : "cloudy"}</div>
              </button>
            ))}
          </div>
        </Card>
        <Card title="AI crop-health analysis" subtitle="Explainable rule-based engine · NDVI, NDWI, SAR, rainfall">
          <Analysis a={d.analysis} farmId={farmId} decision={decision} />
        </Card>
      </div>
      <Card testid="ndvi-history" title="Historical comparison" subtitle="Compare an earlier and a recent Sentinel-2 observation" action={<Badge value={d.analysis.trend} tone={d.analysis.trend === "Deteriorating" ? "red" : d.analysis.trend === "Improving" ? "green" : "blue"} />}>
        <div className="mb-5 h-52">
          <ResponsiveContainer>
            <LineChart data={chart} onClick={(e) => { const o = obs.find((x) => x.acquired === e?.activeLabel && x.ndvi != null); if (o) { setTab(TABS[2]); setSelId(o.id); } }}>
              <CartesianGrid stroke="#EEF2EF" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} /><YAxis domain={[0, 1]} tick={{ fontSize: 11 }} />
              <Tooltip /><Line dataKey="ndvi" stroke="#133E2B" strokeWidth={2.5} dot={{ r: 3, fill: "#F9A825" }} activeDot={{ r: 6 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        {s2.length >= 2 ? <Compare farm={d.farm} s2={s2} /> : <p className="text-sm text-[#5C6B62]">Not enough usable Sentinel-2 observations to compare.</p>}
      </Card>
    </div>
  );
}
