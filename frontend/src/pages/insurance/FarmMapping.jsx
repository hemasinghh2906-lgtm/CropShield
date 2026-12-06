import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Marker, Polygon, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import turfArea from "@turf/area";
import { Crosshair, FileUp, Locate, MousePointerClick, Pencil, Save, Search, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, ha } from "@/lib/api";
import { Btn, Card, Field, inputCls, PageHeader } from "@/components/kit";
import GeoMap from "@/components/GeoMap";
import SyncPanel from "@/components/SyncPanel";
import { submitOrQueue } from "@/lib/offline";

const vIcon = L.divIcon({ className: "", iconSize: [14, 14], iconAnchor: [7, 7], html: '<span style="display:block;width:14px;height:14px;border-radius:50%;background:#F9A825;border:2px solid #0B261A"></span>' });

function DrawLayer({ pts, setPts, drawing, setCursor, flyTo }) {
  const map = useMap();
  useMapEvents({
    click: (e) => { if (drawing) setPts((p) => [...p, [e.latlng.lat, e.latlng.lng]]); },
    mousemove: (e) => setCursor([e.latlng.lat.toFixed(6), e.latlng.lng.toFixed(6)]),
  });
  useEffect(() => { if (flyTo) map.flyTo(flyTo, 16, { duration: 0.8 }); }, [flyTo, map]);
  useEffect(() => { map.getContainer().style.cursor = drawing ? "crosshair" : ""; }, [drawing, map]);
  return (
    <>
      {pts.length > 1 && <Polygon positions={pts} pathOptions={{ color: "#F9A825", weight: 3, fillOpacity: 0.25 }} />}
      {pts.map((p, i) => (
        <Marker key={i} position={p} draggable icon={vIcon} eventHandlers={{ dragend: (e) => { const ll = e.target.getLatLng(); setPts((arr) => arr.map((x, j) => (j === i ? [ll.lat, ll.lng] : x))); } }} />
      ))}
    </>
  );
}

function parseGeoJSON(txt) {
  const g = JSON.parse(txt);
  const geom = g.type === "FeatureCollection" ? g.features?.[0]?.geometry : g.type === "Feature" ? g.geometry : g;
  const ring = geom?.type === "Polygon" ? geom.coordinates[0] : geom?.type === "MultiPolygon" ? geom.coordinates[0][0] : null;
  if (!ring) throw new Error("No Polygon found in GeoJSON");
  return ring.slice(0, ring.length - (JSON.stringify(ring[0]) === JSON.stringify(ring[ring.length - 1]) ? 1 : 0)).map(([lon, lat]) => [lat, lon]);
}

export default function FarmMapping() {
  const [fq, setFq] = useState("");
  const [farmers, setFarmers] = useState([]);
  const [farmer, setFarmer] = useState(null);
  const [farms, setFarms] = useState([]);
  const [target, setTarget] = useState("");
  const [loc, setLoc] = useState("");
  const [results, setResults] = useState([]);
  const [flyTo, setFlyTo] = useState(null);
  const [pts, setPts] = useState([]);
  const [drawing, setDrawing] = useState(false);
  const [cursor, setCursor] = useState(null);
  const [manual, setManual] = useState("");
  const [gj, setGj] = useState("");
  const [meta, setMeta] = useState({ survey_no: "", crop: "", create_policy: true });
  const [saved, setSaved] = useState(null);

  useEffect(() => { const t = setTimeout(() => api.get("/insurance/farmer-list", { params: { q: fq } }).then((r) => setFarmers(r.data || [])).catch(() => {}), 250); return () => clearTimeout(t); }, [fq]);
  const pickFarmer = async (f) => {
    setFarmer(f); setTarget(""); setPts([]); setSaved(null);
    const { data } = await api.get(`/insurance/farmers/${f.id}`);
    setFarms(data.farms || []);
    if (!data.farms?.length) setFlyTo([f.lat, f.lon]);
  };
  const area = useMemo(() => (pts.length >= 3 ? turfArea({ type: "Polygon", coordinates: [[...pts.map(([a, b]) => [b, a]), [pts[0][1], pts[0][0]]]] }) / 10000 : 0), [pts]);
  const searchLoc = async (e) => {
    e.preventDefault();
    if (!loc.trim()) return;
    const own = await api.get("/insurance/mapping/search", { params: { q: loc } }).then((r) => r.data).catch(() => []);
    let osm = [];
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&viewbox=73.2,20.9,74.9,19.3&bounded=1&q=${encodeURIComponent(loc)}`);
      osm = (await r.json()).map((x) => ({ type: "locality", label: x.display_name, lat: +x.lat, lon: +x.lon }));
    } catch { /* geocoder optional */ }
    setResults([...own, ...osm]);
    if (![...own, ...osm].length) toast.info("No matching village, survey/Gat number or locality");
  };
  const applyManual = (txt = manual) => {
    const p = txt.split("\n").map((l) => l.split(/[,\s]+/).filter(Boolean).map(Number)).filter((x) => x.length === 2 && x.every((n) => !isNaN(n)));
    if (p.length < 3) return toast.error("Enter at least 3 lines of 'latitude, longitude'");
    setPts(p); setFlyTo(p[0]); setDrawing(false);
  };
  const applyGj = (txt) => { try { const p = parseGeoJSON(txt); setPts(p); setFlyTo(p[0]); setDrawing(false); toast.success(`Imported ${p.length} boundary points`); } catch (e) { toast.error(`GeoJSON error: ${e.message}`); } };
  const save = async () => {
    try {
      const ring = [...pts.map(([a, b]) => [b, a]), [pts[0][1], pts[0][0]]];
      const res = await submitOrQueue("/insurance/farms", { farmer_id: farmer.id, geometry: { type: "Polygon", coordinates: [ring] }, farm_id: target || null, ...meta }, `Boundary for ${farmer.name} (${area.toFixed(2)} ha)`);
      if (res.queued) { setPts([]); return toast.warning("Offline - boundary saved on this device; it will sync and enter satellite processing when back online"); }
      const data = res.data;
      setSaved(data); toast.success(`${data.created ? "Registered" : "Updated"} ${data.farm_id} · ${data.area_ha} ha`);
      const r = await api.get(`/insurance/farmers/${farmer.id}`); setFarms(r.data.farms || []); setPts([]);
    } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div>
      <PageHeader title="Farm Mapping" subtitle="Locate the farmer's land, mark its boundary and save it for satellite monitoring" />
      <div className="grid gap-5 xl:grid-cols-[340px_1fr]">
        <div className="space-y-4">
          <Card title="1 · Select farmer" testid="mapping-farmer-card">
            <input data-testid="mapping-farmer-search" className={inputCls} placeholder="Search name / Farmer ID / village" value={fq} onChange={(e) => setFq(e.target.value)} />
            <div className="thin-scroll mt-2 max-h-48 space-y-1 overflow-y-auto">
              {farmers.map((f) => (
                <button key={f.id} data-testid={`mapping-farmer-${f.id}`} onClick={() => pickFarmer(f)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${farmer?.id === f.id ? "bg-[#133E2B] text-white" : "hover:bg-[#F4F6F5]"}`}>
                  <b>{f.name}</b> <span className="opacity-75">· {f.id} · {f.village}</span>
                </button>
              ))}
            </div>
            {farmer && (
              <Field label="Boundary for">
                <select data-testid="mapping-target-select" className={`${inputCls} mt-1`} value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">New farm (generate Farm ID)</option>{farms.map((f) => <option key={f.id} value={f.id}>Update {f.id} · {f.survey_no}</option>)}
                </select>
              </Field>
            )}
          </Card>
          <Card title="2 · Locate land" testid="mapping-search-card">
            <form onSubmit={searchLoc} className="flex gap-2">
              <input data-testid="mapping-location-search" className={inputCls} placeholder="Village, locality, Survey or Gat no." value={loc} onChange={(e) => setLoc(e.target.value)} />
              <Btn type="submit" className="px-3" data-testid="mapping-location-search-button"><Search className="h-4 w-4" /></Btn>
            </form>
            <div className="thin-scroll mt-2 max-h-40 space-y-1 overflow-y-auto">
              {results.map((r, i) => (
                <button key={i} data-testid={`mapping-result-${i}`} onClick={() => setFlyTo([r.lat, r.lon])} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[#F4F6F5]">
                  <Locate className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4E8D68]" /><span><b className="uppercase">{r.type}</b> · {r.label}</span>
                </button>
              ))}
            </div>
          </Card>
          <Card title="Manual coordinates / GeoJSON" testid="mapping-manual-card">
            <textarea data-testid="mapping-manual-coords" rows={3} className={`${inputCls} font-mono-data text-xs`} placeholder={"20.1701, 73.9851\n20.1708, 73.9862\n20.1697, 73.9869"} value={manual} onChange={(e) => setManual(e.target.value)} />
            <Btn variant="soft" className="mt-2 w-full" onClick={() => applyManual()} data-testid="mapping-apply-coords"><Crosshair className="h-4 w-4" />Apply coordinates</Btn>
            <textarea data-testid="mapping-geojson-input" rows={2} className={`${inputCls} mt-3 font-mono-data text-xs`} placeholder="Paste GeoJSON Polygon…" value={gj} onChange={(e) => setGj(e.target.value)} />
            <div className="mt-2 flex gap-2">
              <Btn variant="soft" className="flex-1" onClick={() => applyGj(gj)} data-testid="mapping-import-geojson">Import pasted</Btn>
              <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#D5DED9] px-3 py-2.5 text-sm font-semibold hover:border-[#133E2B]">
                <FileUp className="h-4 w-4" />GeoJSON / CSV<input type="file" accept=".json,.geojson,.csv" className="hidden" data-testid="mapping-geojson-file" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const txt = await f.text(); if (f.name.toLowerCase().endsWith(".csv")) { setManual(txt); applyManual(txt); } else applyGj(txt); }} />
              </label>
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card testid="mapping-map-card">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Btn variant={drawing ? "amber" : "primary"} onClick={() => setDrawing(!drawing)} disabled={!farmer} data-testid="mapping-draw-toggle"><Pencil className="h-4 w-4" />{drawing ? "Finish drawing" : pts.length ? "Add / edit points" : "Draw farm boundary"}</Btn>
              <Btn variant="outline" onClick={() => setPts((p) => p.slice(0, -1))} disabled={!pts.length} data-testid="mapping-undo"><Undo2 className="h-4 w-4" />Undo point</Btn>
              <Btn variant="outline" onClick={() => { setPts([]); setDrawing(false); }} disabled={!pts.length} data-testid="mapping-delete-polygon"><Trash2 className="h-4 w-4" />Delete polygon</Btn>
              <span className="ml-auto flex items-center gap-1.5 font-mono-data text-xs text-[#5C6B62]" data-testid="mapping-cursor-coords"><MousePointerClick className="h-3.5 w-3.5" />{cursor ? `${cursor[0]}, ${cursor[1]}` : "move over map"}</span>
            </div>
            {!farmer && <p className="mb-2 text-sm text-[#E65100]">Select a farmer first to enable drawing.</p>}
            {drawing && <p className="mb-2 text-sm text-[#133E2B]">Click on the map to add boundary corners. Drag yellow points to edit.</p>}
            <GeoMap farms={farms.map((f) => ({ ...f, farm_id: f.id, health: "Normal" }))} base="sat" height={560} testid="mapping-map" fit={farms.length > 0 && !pts.length} selected={target}>
              <DrawLayer pts={pts} setPts={setPts} drawing={drawing} setCursor={setCursor} flyTo={flyTo} />
            </GeoMap>
          </Card>
          <Card title="3 · Save boundary" testid="mapping-save-card">
            <div className="grid gap-3 md:grid-cols-4">
              <div className="rounded-xl bg-[#EAF4EE] p-3"><div className="text-[11px] uppercase tracking-wider text-[#5C6B62]">Calculated area</div><div className="font-display text-2xl font-semibold text-[#133E2B]" data-testid="mapping-area">{ha(area)}</div><div className="text-xs text-[#5C6B62]">{(area * 2.471).toFixed(2)} acres · {pts.length} points</div></div>
              <Field label="Survey / Gat number"><input data-testid="mapping-survey-input" className={inputCls} value={meta.survey_no} onChange={(e) => setMeta({ ...meta, survey_no: e.target.value })} placeholder="Gat No. 412/3" /></Field>
              <Field label="Crop"><input data-testid="mapping-crop-input" className={inputCls} value={meta.crop} onChange={(e) => setMeta({ ...meta, crop: e.target.value })} placeholder="Onion" /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={meta.create_policy} onChange={(e) => setMeta({ ...meta, create_policy: e.target.checked })} data-testid="mapping-create-policy" />Create Rabi 2026-27 policy for this farm</label>
            </div>
            {pts.length > 0 && <div className="mt-3 font-mono-data text-[11px] text-[#5C6B62]" data-testid="mapping-points-list">{pts.map((p) => `${p[0].toFixed(5)}, ${p[1].toFixed(5)}`).join("  |  ")}</div>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Btn onClick={save} disabled={!farmer || pts.length < 3} data-testid="mapping-save-button"><Save className="h-4 w-4" />Save farm boundary</Btn>
              {saved && <span className="text-sm text-[#133E2B]" data-testid="mapping-saved-message">Saved <b>{saved.farm_id}</b> ({saved.area_ha} ha){saved.policy ? ` · policy ${saved.policy.policy_no}` : ""} — <Link className="font-semibold underline" to={`/insurance/satellite?farm=${saved.farm_id}`}>open in Satellite Monitoring</Link></span>}
            </div>
            <p className="mt-3 text-xs text-[#5C6B62]">Field-mapped boundaries are approximate and are not official cadastral records.</p>
            <div className="mt-3"><SyncPanel /></div>
          </Card>
        </div>
      </div>
    </div>
  );
}
