import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Btn, Card, inputCls } from "@/components/kit";

const iso = (d) => d.toISOString().slice(0, 10);
const PROV = {
  genuine: ["GENUINE · LIVE FROM EARTH ENGINE", "bg-emerald-600"],
  cached: ["GENUINE · CACHED EARTH ENGINE RESULT", "bg-sky-700"],
  no_data: ["NO DATA", "bg-slate-600"],
  error: ["EARTH ENGINE ERROR", "bg-red-700"],
};

export default function GeeObservation({ farmId }) {
  const [range, setRange] = useState({ start: iso(new Date(Date.now() - 90 * 864e5)), end: iso(new Date()) });
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ver, setVer] = useState(null);
  const load = useCallback(async (refresh = false) => {
    setBusy(true); setVer(null);
    try { setD((await api.get(`/farms/${farmId}/gee-observation`, { params: { ...range, refresh }, timeout: 150000 })).data); }
    catch (e) { setD({ provenance: "error", message: "NO RECENT DATA AVAILABLE", detail: errMsg(e) }); }
    setBusy(false);
  }, [farmId, range]);
  useEffect(() => { load(false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [farmId]);
  const verify = async () => {
    try { setVer((await api.get(`/farms/${farmId}/gee-observation/verify`, { params: { image_id: d.image_id, acquisition_date: d.acquisition_timestamp.slice(0, 10) } })).data); }
    catch (e) { setVer({ verified: false, error: errMsg(e) }); }
  };
  const [label, cls] = PROV[d?.provenance] || PROV.error;
  const rows = d?.image_id ? [
    ["Farm ID", d.farm_id], ["Dataset ID", d.dataset_id], ["Image ID", d.image_id], ["Acquisition timestamp (UTC)", d.acquisition_timestamp],
    ["Processing timestamp (UTC)", d.processed_at], ["Scene cloud cover", `${d.cloud.cloudy_pixel_percentage_scene?.toFixed?.(2)}%`],
    ["Cloud shadow (scene)", `${d.cloud.cloud_shadow_percentage_scene}%`], ["Cloud/shadow-free pixels in polygon", `${d.cloud.valid_pixel_percentage_in_polygon}%`],
    ["Data quality", d.quality_status], ["Cloud/shadow mask", d.mask], ["Spacecraft · tile", `${d.scene.spacecraft} · ${d.scene.mgrs_tile}`],
    ["Earth Engine status", d.ee_status], ["Polygon used", `${d.polygon_used.coordinates[0].length - 1} vertices (saved farm boundary)`],
  ] : [];
  return (
    <Card title="Genuine Sentinel-2 observation (Earth Engine)" subtitle="Filtered to this farm's saved polygon · NDVI from bands B8 and B4 · no synthetic values" testid="gee-observation"
      action={<span className={`rounded-full px-3 py-1 text-[11px] font-bold tracking-wider text-white ${cls}`} data-testid="gee-provenance">{label}</span>}>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {["start", "end"].map((k) => (
          <label key={k} className="text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">{k === "start" ? "From" : "To"}
            <input type="date" data-testid={`gee-${k}`} className={`${inputCls} mt-1`} value={range[k]} onChange={(e) => setRange({ ...range, [k]: e.target.value })} />
          </label>
        ))}
        <Btn onClick={() => load(true)} disabled={busy} data-testid="gee-fetch-button">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Fetch observation</Btn>
      </div>
      {busy && !d && <p className="text-sm text-[#5C6B62]">Querying Earth Engine…</p>}
      {d && !d.image_id && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4" data-testid="gee-no-data">
          <div className="font-display text-xl font-semibold text-amber-900">NO RECENT DATA AVAILABLE</div>
          <p className="mt-1 text-sm text-amber-900">{d.detail}</p>
          {d.requested_range && <p className="mt-1 text-xs text-amber-800">Range searched: {d.requested_range.start} → {d.requested_range.end} · {d.dataset_id}</p>}
        </div>
      )}
      {d?.image_id && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {[["True-colour (B4/B3/B2) — actual acquisition", d.images.true_color, "gee-image-rgb"], ["NDVI (B8, B4) — clipped to farm polygon", d.images.ndvi, "gee-image-ndvi"]].map(([t, src, id]) => (
              <figure key={id}>
                <img src={src} alt={t} data-testid={id} className="w-full rounded-xl border border-[#E2E8E5] bg-[#EEF2EF]" style={{ imageRendering: "pixelated" }} />
                <figcaption className="mt-1 text-xs text-[#5C6B62]">{t} · {d.acquisition_timestamp.slice(0, 10)} · yellow line = saved farm boundary · not a basemap</figcaption>
              </figure>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5" data-testid="gee-ndvi-stats">
            {[["Mean NDVI", d.ndvi.mean], ["Min", d.ndvi.min], ["Max", d.ndvi.max], ["Std dev", d.ndvi.std], ["Valid / total px (10 m)", `${d.ndvi.valid_pixels} / ${d.ndvi.total_pixels}`]].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-[#E2E8E5] bg-[#FBFCFB] p-3"><div className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B62]">{k}</div><div className="font-display text-lg font-semibold text-[#133E2B]">{v}</div></div>
            ))}
          </div>
          <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2" data-testid="gee-metadata">
            {rows.map(([k, v]) => <div key={k}><dt className="text-[11px] font-semibold uppercase tracking-wider text-[#5C6B62]">{k}</dt><dd className="break-all font-mono-data text-xs text-[#18241D]">{v}</dd></div>)}
          </dl>
          <div className="flex flex-wrap items-center gap-3">
            <Btn variant="soft" onClick={verify} data-testid="gee-verify-button"><ShieldCheck className="h-4 w-4" />Verify image belongs to this farm</Btn>
            {ver && <span className={`inline-flex items-center gap-1 text-sm font-semibold ${ver.verified ? "text-emerald-700" : "text-red-700"}`} data-testid="gee-verify-result"><BadgeCheck className="h-4 w-4" />{ver.verified ? "Verified" : `Not verified${ver.error ? `: ${ver.error}` : ""}`}</span>}
          </div>
          {ver?.checks && <ul className="space-y-1 text-xs" data-testid="gee-verify-checks">{ver.checks.map((c) => <li key={c.check} className={c.passed ? "text-emerald-800" : "text-red-700"}>{c.passed ? "✓" : "✗"} {c.check}</li>)}</ul>}
        </div>
      )}
    </Card>
  );
}
