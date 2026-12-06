import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Bot, Loader2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Btn, Card } from "@/components/kit";
import { useAuth } from "@/lib/auth";

const TONE = { Low: "bg-emerald-600", Moderate: "bg-amber-600", High: "bg-red-700", "Insufficient Data": "bg-slate-600" };

export default function GeeAnalysis({ farmId, onDone }) {
  const { user } = useAuth();
  const [a, setA] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { api.get(`/farms/${farmId}/ai-analysis`).then((r) => setA(r.data.risk ? r.data : null)).catch(() => {}); }, [farmId]);
  const run = async () => {
    setBusy(true); setErr("");
    try { setA((await api.post(`/farms/${farmId}/ai-analysis`, null, { timeout: 200000 })).data); onDone?.(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const w = a?.weather;
  return (
    <Card title="AI analysis from real measurements" subtitle="Rule-based interpretation of Sentinel-2, Sentinel-1, CHIRPS and ERA5-Land values retrieved for this parcel" testid="gee-analysis"
      action={user.role !== "farmer" && <Btn onClick={run} disabled={busy} data-testid="gee-analysis-run">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}{a ? "Re-run analysis" : "Run analysis"}</Btn>}>
      {err && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" data-testid="gee-analysis-error">{err}</p>}
      {!a && !err && <p className="text-sm text-[#5C6B62]">No analysis yet. It uses only measurements actually retrieved from Earth Engine.</p>}
      {a && (
        <div className="space-y-4" data-testid="gee-analysis-result">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`rounded-full px-3 py-1 text-xs font-bold text-white ${TONE[a.risk]}`} data-testid="gee-analysis-risk">RISK: {a.risk.toUpperCase()}</span>
            <span className="text-sm text-[#5C6B62]">Confidence {a.confidence}% · generated {a.generated_at.slice(0, 16)} UTC</span>
          </div>
          <dl className="grid gap-2 text-sm md:grid-cols-3">
            {[["Farm", a.farm_id], ["Farmer ref", a.farmer_id], ["Survey/Gat", a.survey_no], ["Area", `${a.area_ha} ha`], ["Boundary type", a.boundary_type], ["Usable S2 / S1", `${a.counts.sentinel2_usable} / ${a.counts.sentinel1}`]].map(([k, v]) => (
              <div key={k}><dt className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B62]">{k}</dt><dd className="font-mono-data text-xs">{v}</dd></div>))}
          </dl>
          <div className="rounded-xl bg-[#F4F6F5] p-3 text-sm"><b>Detected anomaly:</b> {a.anomaly}</div>
          <ul className="space-y-1 text-sm" data-testid="gee-analysis-evidence">{a.evidence.map((e) => <li key={e} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#4E8D68]" />{e}</li>)}</ul>
          {a.ndvi?.series && <div className="h-40"><ResponsiveContainer><LineChart data={a.ndvi.series}><CartesianGrid stroke="#EEF2EF" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 10 }} /><YAxis domain={[0, 1]} tick={{ fontSize: 10 }} /><Tooltip /><Line dataKey="ndvi" stroke="#133E2B" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>}
          {w && <div className="grid gap-2 text-xs md:grid-cols-2" data-testid="gee-weather">
            <div className="rounded-xl border border-[#E2E8E5] p-3"><b>CHIRPS · observed</b><br />{w.chirps.rain_mm} mm in {w.chirps.window_days} days to {w.chirps.window_end} (5-yr mean {w.chirps.baseline_mm_5yr_same_window} mm, {w.chirps.deviation_pct}%)</div>
            <div className="rounded-xl border border-[#E2E8E5] p-3"><b>ERA5-Land · reanalysis (not a forecast)</b><br />Soil moisture {w.era5_land.soil_moisture_m3m3}, mean Tmax {w.era5_land.tmax_mean_c} °C, to {w.era5_land.window_end}</div>
          </div>}
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><b>Recommended field verification:</b> {a.recommended}</div>
          <details className="text-xs text-[#5C6B62]" data-testid="gee-analysis-limitations"><summary className="cursor-pointer font-semibold">Limitations</summary><ul className="mt-1 list-disc pl-5">{a.limitations.map((l) => <li key={l}>{l}</li>)}</ul></details>
        </div>
      )}
    </Card>
  );
}
