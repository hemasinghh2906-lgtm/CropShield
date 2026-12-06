import { useCallback, useEffect, useState } from "react";
import { FileUp, MapPin, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, ha } from "@/lib/api";
import { Badge, Btn, Card, DataTable, Field, inputCls, PageHeader } from "@/components/kit";
import GeoMap from "@/components/GeoMap";
import SatelliteWorkspace from "@/components/SatelliteWorkspace";
import { useAuth } from "@/lib/auth";

const METHODS = ["Written consent form", "Recorded verbal consent", "Digital consent"];
const LV = ["Not verified", "Under review", "Verified (authorised record)", "Rejected"];
const BTYPES = [["official_cadastral", "Official cadastral boundary"], ["authorized_import", "Authorized imported boundary"], ["farmer_provided", "Farmer-provided boundary"], ["unverified_manual", "Unverified manually mapped boundary"]];
const EMPTY = { name: "", village: "", taluka: "", district: "Nashik", mobile: "", official_farmer_id: "", crop: "", crop_confirmed_by_farmer: false, survey_no: "", survey_document_ref: "", data_source: "",
  consent: { given: false, method: METHODS[0], date: new Date().toISOString().slice(0, 10), contact_consent: false } };
const CSV_HEAD = "name,village,taluka,district,mobile,official_farmer_id,crop,crop_confirmed,survey_no,survey_document_ref,consent_given,consent_method,consent_date,contact_consent,data_source";

const Chk = ({ id, checked, onChange, children }) => (
  <label className="flex items-start gap-2 text-sm"><input type="checkbox" data-testid={id} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5" />{children}</label>
);

function parseBoundary(txt, coords) {
  if (txt.trim()) {
    const g = JSON.parse(txt);
    const geom = g.type === "FeatureCollection" ? g.features?.[0]?.geometry : g.type === "Feature" ? g.geometry : g;
    if (geom?.type !== "Polygon") throw new Error("GeoJSON must contain a Polygon");
    return geom;
  }
  const pts = coords.split("\n").map((l) => l.split(/[,\s]+/).filter(Boolean).map(Number)).filter((x) => x.length === 2 && x.every((n) => !isNaN(n)));
  if (pts.length < 3) throw new Error("Enter at least 3 lines of 'latitude, longitude' or paste a GeoJSON Polygon");
  return { type: "Polygon", coordinates: [[...pts.map(([a, b]) => [b, a]), [pts[0][1], pts[0][0]]]] };
}

export default function PilotFarmers() {
  const { user } = useAuth();
  const gov = user.role === "government";
  const [rows, setRows] = useState([]);
  const [f, setF] = useState(EMPTY);
  const [sel, setSel] = useState(null);
  const [farmSel, setFarmSel] = useState(null);
  const [b, setB] = useState({ coords: "", gj: "", source: "", confirmed: false, type: "farmer_provided", recorded: "", ref: "" });
  const [csv, setCsv] = useState("");
  const [res, setRes] = useState(null);
  const [lv, setLv] = useState({ status: LV[1], evidence_source: "", evidence_reference: "", remarks: "" });
  const load = useCallback(() => api.get("/pilot/farmers").then((r) => setRows(r.data || [])).catch((e) => toast.error(errMsg(e))), []);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setC = (k, v) => setF({ ...f, consent: { ...f.consent, [k]: v } });

  const register = async (e) => {
    e.preventDefault();
    try {
      const body = { ...f, mobile: f.mobile || null, official_farmer_id: f.official_farmer_id || null, crop: f.crop || null, survey_no: f.survey_no || null, survey_document_ref: f.survey_document_ref || null };
      const { data } = await api.post("/pilot/farmers", body);
      toast.success(`Registered ${data.id}. Now save the farm boundary.`); setF(EMPTY); setSel(data.id); load();
    } catch (ex) { toast.error(errMsg(ex)); }
  };
  const saveBoundary = async () => {
    try {
      const geometry = parseBoundary(b.gj, b.coords);
      const { data } = await api.post(`/pilot/farmers/${sel}/farm`, { geometry, boundary_source: b.source, farmer_confirmed: b.confirmed, boundary_type: b.type, recorded_area_ha: b.recorded ? Number(b.recorded) : null, source_reference: b.ref || null });
      toast.success(`Saved ${data.farm_id} · area ${data.area_ha} ha (calculated from polygon)`); setB({ coords: "", gj: "", source: "", confirmed: false, type: "farmer_provided", recorded: "", ref: "" }); setFarmSel(data.farm_id); load();
    } catch (ex) { toast.error(ex.response ? errMsg(ex) : ex.message); }
  };
  const importCsv = async () => { try { const { data } = await api.post("/pilot/import/farmers", { csv }); setRes(data); toast.success(`${data.imported} farmer(s) imported`); load(); } catch (ex) { toast.error(errMsg(ex)); } };
  const importGj = async (txt) => { try { const { data } = await api.post("/pilot/import/boundaries", { geojson: JSON.parse(txt) }); setRes(data); toast.success(`${data.saved} boundary(ies) saved`); load(); } catch (ex) { toast.error(ex.response ? errMsg(ex) : ex.message); } };
  const del = async (r) => { if (!window.confirm(`Withdraw consent and erase ${r.name} (${r.id}) and their farms from CropShield?`)) return; try { await api.delete(`/pilot/farmers/${r.id}`); toast.success("Record erased"); setFarmSel(null); load(); } catch (ex) { toast.error(errMsg(ex)); } };
  const verify = async () => { try { await api.patch(`/pilot/farms/${farmSel}/land-verification`, lv); toast.success("Land verification status updated"); load(); } catch (ex) { toast.error(errMsg(ex)); } };

  const farms = rows.flatMap((r) => r.farms.map((x) => ({ ...x, id: x.farm_id, farm_id: x.farm_id, farmer: r.name, village: r.village, health: "Normal" })));
  const active = farms.find((x) => x.farm_id === farmSel);
  return (
    <div className="space-y-5" data-testid="pilot-page">
      <PageHeader title="Pilot Farmers" subtitle="Real participating farmers — consent recorded, boundary confirmed by the farmer. Kept separate from DEMO DATA." />
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
        REAL PILOT DATA. Registration here is a pilot record, not an official government registration. Satellite imagery and mapped boundaries never verify land ownership.
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="1 · Register farmer (with consent)" testid="pilot-register-card">
          <form onSubmit={register} className="space-y-3" data-testid="pilot-register-form">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Farmer name *"><input data-testid="pilot-name" className={inputCls} value={f.name} onChange={set("name")} /></Field>
              <Field label="Official Farmer ID (only if available)"><input data-testid="pilot-official-id" className={inputCls} value={f.official_farmer_id} onChange={set("official_farmer_id")} /></Field>
              <Field label="Village *"><input data-testid="pilot-village" className={inputCls} value={f.village} onChange={set("village")} /></Field>
              <Field label="Taluka *"><input data-testid="pilot-taluka" className={inputCls} value={f.taluka} onChange={set("taluka")} /></Field>
              <Field label="District"><input data-testid="pilot-district" className={inputCls} value={f.district} onChange={set("district")} /></Field>
              <Field label="Mobile (needs contact consent)"><input data-testid="pilot-mobile" inputMode="numeric" className={inputCls} value={f.mobile} onChange={set("mobile")} /></Field>
              <Field label="Crop (confirmed by farmer)"><input data-testid="pilot-crop" className={inputCls} value={f.crop} onChange={set("crop")} /></Field>
              <Field label="Data source *"><input data-testid="pilot-source" className={inputCls} value={f.data_source} onChange={set("data_source")} placeholder="e.g. Field visit by officer, date" /></Field>
              <Field label="Gat/Survey no. (needs document)"><input data-testid="pilot-survey" className={inputCls} value={f.survey_no} onChange={set("survey_no")} /></Field>
              <Field label="Survey document reference"><input data-testid="pilot-survey-doc" className={inputCls} value={f.survey_document_ref} onChange={set("survey_document_ref")} placeholder="e.g. 7/12 extract no." /></Field>
            </div>
            <Chk id="pilot-crop-confirmed" checked={f.crop_confirmed_by_farmer} onChange={(v) => setF({ ...f, crop_confirmed_by_farmer: v })}>The farmer confirmed this crop</Chk>
            <div className="space-y-2 rounded-xl bg-[#F4F6F5] p-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">Consent record</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <select data-testid="pilot-consent-method" className={inputCls} value={f.consent.method} onChange={(e) => setC("method", e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select>
                <input data-testid="pilot-consent-date" type="date" className={inputCls} value={f.consent.date} onChange={(e) => setC("date", e.target.value)} />
              </div>
              <Chk id="pilot-consent-given" checked={f.consent.given} onChange={(v) => setC("given", v)}>The farmer has given consent to register their farm and monitor it by satellite</Chk>
              <Chk id="pilot-contact-consent" checked={f.consent.contact_consent} onChange={(v) => setC("contact_consent", v)}>The farmer consents to storing their contact details</Chk>
            </div>
            <Btn type="submit" data-testid="pilot-register-submit"><UserPlus className="h-4 w-4" />Register pilot farmer</Btn>
          </form>
        </Card>
        <div className="space-y-5">
          <Card title="2 · Save farm boundary" testid="pilot-boundary-card">
            <Field label="Pilot farmer">
              <select data-testid="pilot-boundary-farmer" className={inputCls} value={sel || ""} onChange={(e) => setSel(e.target.value)}>
                <option value="">Select…</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.id}</option>)}
              </select>
            </Field>
            <textarea data-testid="pilot-boundary-coords" rows={3} className={`${inputCls} mt-3 font-mono-data text-xs`} placeholder={"latitude, longitude (one corner per line, min 3)"} value={b.coords} onChange={(e) => setB({ ...b, coords: e.target.value })} />
            <textarea data-testid="pilot-boundary-geojson" rows={2} className={`${inputCls} mt-2 font-mono-data text-xs`} placeholder="…or paste a GeoJSON Polygon (used instead of coordinates)" value={b.gj} onChange={(e) => setB({ ...b, gj: e.target.value })} />
            <input data-testid="pilot-boundary-source" className={`${inputCls} mt-2`} placeholder="Boundary source (e.g. walked with GPS app with the farmer)" value={b.source} onChange={(e) => setB({ ...b, source: e.target.value })} />
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <select data-testid="pilot-boundary-type" className={inputCls} value={b.type} onChange={(e) => setB({ ...b, type: e.target.value })}>{BTYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input data-testid="pilot-boundary-recorded" className={inputCls} placeholder="Recorded area (ha)" inputMode="decimal" value={b.recorded} onChange={(e) => setB({ ...b, recorded: e.target.value })} />
              <input data-testid="pilot-boundary-ref" className={inputCls} placeholder="Source reference (required if official/authorized)" value={b.ref} onChange={(e) => setB({ ...b, ref: e.target.value })} />
            </div>
            <div className="mt-2"><Chk id="pilot-boundary-confirmed" checked={b.confirmed} onChange={(v) => setB({ ...b, confirmed: v })}>The farmer confirmed this location and boundary</Chk></div>
            <Btn className="mt-3" onClick={saveBoundary} disabled={!sel} data-testid="pilot-boundary-save"><MapPin className="h-4 w-4" />Save boundary (area is calculated)</Btn>
          </Card>
          <Card title="3 · Bulk import" testid="pilot-import-card" subtitle="Only authorised records with consent_given = yes are imported">
            <textarea data-testid="pilot-csv-input" rows={3} className={`${inputCls} font-mono-data text-xs`} placeholder={CSV_HEAD} value={csv} onChange={(e) => setCsv(e.target.value)} />
            <div className="mt-2 flex flex-wrap gap-2">
              <Btn variant="soft" onClick={importCsv} disabled={!csv.trim()} data-testid="pilot-csv-import"><FileUp className="h-4 w-4" />Import CSV</Btn>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#D5DED9] px-3 py-2.5 text-sm font-semibold hover:border-[#133E2B]">CSV file
                <input type="file" accept=".csv" className="hidden" data-testid="pilot-csv-file" onChange={async (e) => { const t = await e.target.files?.[0]?.text(); if (t) setCsv(t); }} /></label>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#D5DED9] px-3 py-2.5 text-sm font-semibold hover:border-[#133E2B]">Boundaries GeoJSON
                <input type="file" accept=".json,.geojson" className="hidden" data-testid="pilot-geojson-file" onChange={async (e) => { const t = await e.target.files?.[0]?.text(); if (t) importGj(t); }} /></label>
            </div>
            <p className="mt-2 text-xs text-[#5C6B62]">GeoJSON features need properties: farmer_id, boundary_source, farmer_confirmed (true).</p>
            {res && <ul className="mt-2 space-y-1 text-xs" data-testid="pilot-import-results">{res.results.map((r, i) => <li key={i} className={r.ok ? "text-emerald-800" : "text-red-700"}>{r.ok ? "✓" : "✗"} {r.row ? `Row ${r.row}` : `Feature ${r.feature}`}: {r.ok ? r.id || r.farm_id : r.error}</li>)}</ul>}
          </Card>
        </div>
      </div>
      <Card title={`Participating farmers (${rows.length})`} testid="pilot-list-card">
        <DataTable testid="pilot-table" rows={rows.map((r) => ({ ...r, farm: r.farms[0] }))} empty="No real pilot farmers registered yet" onRow={(r) => { setSel(r.id); if (r.farms[0]) setFarmSel(r.farms[0].farm_id); }} selectedKey={sel} columns={[
          { key: "name", label: "Farmer", render: (r) => <span><b>{r.name}</b> <span className="text-xs text-[#5C6B62]">{r.id}{r.official_farmer_id ? ` · official ${r.official_farmer_id}` : ""}</span></span> },
          { key: "village", label: "Village / Taluka", render: (r) => `${r.village}, ${r.taluka}` },
          { key: "crop", label: "Crop", render: (r) => r.crop || "—" },
          { key: "area", label: "Area", render: (r) => (r.farm ? ha(r.farm.area_ha) : "No boundary") },
          { key: "consent", label: "Consent", render: (r) => <Badge value="Consent on file" tone="green" /> },
          { key: "lv", label: "Land verification", render: (r) => (r.farm ? <Badge value={r.farm.land_verification?.status || "Not verified"} tone={r.farm.land_verification?.status?.startsWith("Verified") ? "green" : "grey"} /> : "—") },
          { key: "ndvi", label: "Latest NDVI", render: (r) => (r.farm?.latest_observation ? `${r.farm.latest_observation.ndvi_mean} · ${r.farm.latest_observation.acquired.slice(0, 10)}` : "Not fetched") },
          { key: "del", label: "", render: (r) => <button className="text-red-700" onClick={(e) => { e.stopPropagation(); del(r); }} data-testid={`pilot-delete-${r.id}`} aria-label="Erase"><Trash2 className="h-4 w-4" /></button> },
        ]} />
      </Card>
      {active && (
        <>
          <Card title={`${active.farm_id} · ${active.farmer}`} subtitle={`${active.crop} · ${ha(active.area_ha)}${active.recorded_area_ha ? ` (recorded ${active.recorded_area_ha} ha, difference ${active.area_discrepancy_pct}%)` : ""} · ${active.boundary_type_label || "boundary"} · ${active.boundary_source}`} testid="pilot-farm-card">
            <GeoMap farms={[active]} base="sat" height={300} testid="pilot-map" selected={active.farm_id} />
            <p className="mt-2 text-xs text-[#5C6B62]">Map layers are basemaps for orientation only. Observation imagery is shown in the Earth Engine panel below.</p>
            {gov && (
              <div className="mt-4 grid gap-3 rounded-xl bg-[#F4F6F5] p-3 md:grid-cols-4" data-testid="pilot-lv-form">
                <Field label="Land verification status"><select data-testid="pilot-lv-status" className={inputCls} value={lv.status} onChange={(e) => setLv({ ...lv, status: e.target.value })}>{LV.map((s) => <option key={s}>{s}</option>)}</select></Field>
                <Field label="Authorised evidence source"><input data-testid="pilot-lv-source" className={inputCls} value={lv.evidence_source} onChange={(e) => setLv({ ...lv, evidence_source: e.target.value })} /></Field>
                <Field label="Document reference"><input data-testid="pilot-lv-ref" className={inputCls} value={lv.evidence_reference} onChange={(e) => setLv({ ...lv, evidence_reference: e.target.value })} /></Field>
                <div className="flex items-end"><Btn onClick={verify} className="w-full" data-testid="pilot-lv-save"><ShieldCheck className="h-4 w-4" />Update</Btn></div>
              </div>
            )}
            {active.land_verification?.evidence?.length > 0 && <ul className="mt-2 text-xs text-[#5C6B62]" data-testid="pilot-lv-evidence">{active.land_verification.evidence.map((e, i) => <li key={i}>Evidence: {e.source} — {e.reference}</li>)}</ul>}
          </Card>
          <SatelliteWorkspace key={active.farm_id} farmId={active.farm_id} decision={!gov} />
        </>
      )}
    </div>
  );
}
