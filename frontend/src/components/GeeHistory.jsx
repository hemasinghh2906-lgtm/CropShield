import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Loader2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Btn, Card } from "@/components/kit";

export default function GeeHistory({ farmId }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try { setD((await api.get(`/farms/${farmId}/gee-history`, { timeout: 150000 })).data); } catch (e) { setD({ message: errMsg(e), sentinel2: [], sentinel1: [] }); }
    setBusy(false);
  };
  const ok = (d?.sentinel2 || []).filter((r) => r.usable);
  return (
    <Card title="Historical observations (last 12 months)" subtitle="Real Sentinel-2 NDVI and Sentinel-1 backscatter over the saved polygon · COPERNICUS/S2_SR_HARMONIZED · COPERNICUS/S1_GRD" testid="gee-history"
      action={<Btn variant="soft" onClick={load} disabled={busy} data-testid="gee-history-load">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{d ? "Reload" : "Load history"}</Btn>}>
      {!d && <p className="text-sm text-[#5C6B62]">Press “Load history” to query Earth Engine for all available acquisitions.</p>}
      {d?.message && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="gee-history-message">{d.message}</p>}
      {d && !d.message && (
        <div className="space-y-4">
          <div className="h-52" data-testid="gee-history-chart"><ResponsiveContainer><LineChart data={ok.map((r) => ({ date: r.acquired.slice(0, 10), ndvi: r.ndvi_mean }))}>
            <CartesianGrid stroke="#EEF2EF" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 11 }} /><YAxis domain={[0, 1]} tick={{ fontSize: 11 }} /><Tooltip />
            <Line dataKey="ndvi" stroke="#133E2B" strokeWidth={2.5} dot={{ r: 3, fill: "#F9A825" }} /></LineChart></ResponsiveContainer></div>
          <div className="thin-scroll max-h-56 overflow-auto text-xs" data-testid="gee-history-s2">
            <div className="mb-1 font-semibold uppercase tracking-wider text-[#5C6B62]">Sentinel-2 ({d.sentinel2.length} acquisitions, {ok.length} usable)</div>
            <table className="w-full"><thead><tr className="text-left text-[#5C6B62]"><th>Acquired (UTC)</th><th>Cloud %</th><th>Valid px</th><th>NDVI</th><th>Quality</th></tr></thead><tbody>
              {[...d.sentinel2].reverse().map((r) => <tr key={r.image_id} className="border-t border-[#EEF2EF]"><td className="font-mono-data">{r.acquired.slice(0, 16)}</td><td>{r.cloud_pct?.toFixed(1)}</td><td>{Math.round(r.valid_fraction * 100)}%</td><td>{r.ndvi_mean ?? "—"}</td><td>{r.usable ? "Usable" : "Cloud/shadow-masked"}</td></tr>)}</tbody></table>
          </div>
          <div className="thin-scroll max-h-48 overflow-auto text-xs" data-testid="gee-history-s1">
            <div className="mb-1 font-semibold uppercase tracking-wider text-[#5C6B62]">Sentinel-1 IW radar ({d.sentinel1.length} acquisitions)</div>
            <table className="w-full"><thead><tr className="text-left text-[#5C6B62]"><th>Acquired (UTC)</th><th>Orbit</th><th>VV dB</th><th>VH dB</th></tr></thead><tbody>
              {[...d.sentinel1].reverse().map((r) => <tr key={r.image_id} className="border-t border-[#EEF2EF]"><td className="font-mono-data">{r.acquired.slice(0, 16)}</td><td>{r.orbit}</td><td>{r.vv_db ?? "—"}</td><td>{r.vh_db ?? "—"}</td></tr>)}</tbody></table>
          </div>
        </div>
      )}
    </Card>
  );
}
