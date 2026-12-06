import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, fdate, ha } from "@/lib/api";
import { Badge, Btn, Card, DataTable, DemoTag, Field, inputCls, PageHeader } from "@/components/kit";
import GeoMap from "@/components/GeoMap";
import SyncPanel from "@/components/SyncPanel";
import { submitOrQueue } from "@/lib/offline";

const EMPTY = { name: "", reference_id: "", village_id: "", gram_panchayat: "", survey_no: "", land_area_ha: "", crop: "", language: "mr", mobile: "" };

export function GovRegistration() {
  const [villages, setVillages] = useState([]);
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  const [recent, setRecent] = useState([]);
  const loadRecent = () => api.get("/gov/farmers").then((r) => setRecent(r.data || [])).catch(() => {});
  useEffect(() => { api.get("/villages").then((r) => setVillages(r.data || [])).catch(() => {}); loadRecent(); }, []);
  useEffect(() => { const h = () => loadRecent(); window.addEventListener("cs-queue", h); return () => window.removeEventListener("cs-queue", h); }, []);
  const v = villages.find((x) => x.id === f.village_id);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setErr("");
    if (!f.name.trim() || !f.village_id) return setErr("Farmer name and village are required.");
    try {
      const res = await submitOrQueue("/gov/farmers", { ...f, land_area_ha: f.land_area_ha ? Number(f.land_area_ha) : null, gram_panchayat: f.gram_panchayat || v?.gram_panchayat }, `Farmer ${f.name} (${v?.name})`);
      setF(EMPTY);
      if (res.queued) { toast.warning("No connection - registration saved on this device and queued for sync"); return; }
      const data = res.data; setDone(data); loadRecent();
      toast.success(data.synced_duplicate ? `Already registered earlier as ${data.id}` : `Farmer registered: ${data.id}`);
    } catch (ex) { setErr(errMsg(ex)); }
  };
  return (
    <div>
      <PageHeader title="Farmer Registration" subtitle="Register farmers and their agricultural land reference" />
      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <Card testid="gov-registration-form">
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <Field label="Farmer name *"><input data-testid="gov-reg-name" className={inputCls} value={f.name} onChange={set("name")} /></Field>
            <Field label="Farmer reference ID"><input data-testid="gov-reg-ref" className={inputCls} value={f.reference_id} onChange={set("reference_id")} placeholder="AgriStack / state reference" /></Field>
            <Field label="State"><input className={inputCls} value="Maharashtra" readOnly /></Field>
            <Field label="District"><input className={inputCls} value="Nashik" readOnly /></Field>
            <Field label="Village *"><select data-testid="gov-reg-village" className={inputCls} value={f.village_id} onChange={set("village_id")}><option value="">Select…</option>{villages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Taluka"><input className={inputCls} value={v?.taluka || ""} readOnly placeholder="Auto from village" /></Field>
            <Field label="Gram Panchayat"><input data-testid="gov-reg-gp" className={inputCls} value={f.gram_panchayat || v?.gram_panchayat || ""} onChange={set("gram_panchayat")} /></Field>
            <Field label="Survey / Gat number"><input data-testid="gov-reg-survey" className={inputCls} value={f.survey_no} onChange={set("survey_no")} placeholder="Gat No. 215/2" /></Field>
            <Field label="Agricultural land area (ha)"><input data-testid="gov-reg-area" type="number" step="0.01" className={inputCls} value={f.land_area_ha} onChange={set("land_area_ha")} /></Field>
            <Field label="Crop"><input data-testid="gov-reg-crop" className={inputCls} value={f.crop} onChange={set("crop")} /></Field>
            <Field label="Preferred language"><select data-testid="gov-reg-language" className={inputCls} value={f.language} onChange={set("language")}><option value="mr">Marathi</option><option value="hi">Hindi</option><option value="en">English</option></select></Field>
            <Field label="Mobile (where available)"><input data-testid="gov-reg-mobile" className={inputCls} value={f.mobile} onChange={set("mobile")} /></Field>
            {err && <p className="text-sm text-red-700 sm:col-span-2" data-testid="gov-reg-error">{err}</p>}
            <div className="sm:col-span-2"><Btn type="submit" data-testid="gov-reg-submit"><UserPlus className="h-4 w-4" />Save farmer record</Btn></div>
            <div className="sm:col-span-2"><SyncPanel /></div>
          </form>
        </Card>
        <div className="space-y-5">
          {done && <Card testid="gov-reg-confirmation"><div className="flex items-start gap-3"><CheckCircle2 className="h-8 w-8 text-[#2E7D32]" /><div><div className="font-display text-xl font-semibold">Registration confirmed</div><div className="mt-1 text-sm">Unique Farmer ID: <b className="font-mono-data" data-testid="gov-reg-farmer-id">{done.id}</b></div><div className="text-sm text-[#5C6B62]">{done.name} · {done.village} · Farmer portal default password: {done.default_password}</div></div></div></Card>}
          <Card title="Recently registered by your department" testid="gov-recent-farmers"><DataTable testid="gov-recent-table" rows={recent} columns={[{ key: "id", label: "Farmer ID" }, { key: "name", label: "Name" }, { key: "village", label: "Village" }, { key: "registered_at", label: "Date", render: (r) => fdate(r.registered_at) }]} /></Card>
        </div>
      </div>
    </div>
  );
}

export function GovLand() {
  const [sp] = useSearchParams();
  const [villages, setVillages] = useState([]);
  const [f, setF] = useState({ taluka: "", village: "", gram_panchayat: "", survey: "", farmer_id: sp.get("farmer") || "", q: sp.get("q") || "" });
  const [rows, setRows] = useState([]);
  const [sel, setSel] = useState(null);
  const [remark, setRemark] = useState("");
  const load = () => api.get("/gov/land/search", { params: f }).then((r) => { setRows(r.data || []); if (r.data?.length === 1) setSel(r.data[0]); }).catch(() => {});
  useEffect(() => { api.get("/villages").then((r) => setVillages(r.data || [])).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [f]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const verify = async (status) => {
    try { const { data } = await api.patch(`/gov/land/${sel.id}`, { status, remark: remark || null }); toast.success(`${sel.id}: ${data.status}`); setRemark(""); const upd = { ...sel, verification: data }; setSel(upd); setRows((rs) => rs.map((r) => (r.id === sel.id ? upd : r))); } catch (e) { toast.error(errMsg(e)); }
  };
  const vr = sel?.verification;
  return (
    <div className="space-y-5">
      <PageHeader title="Land Verification & Regional Map" subtitle="Search agricultural parcels and verify geographical land information" />
      <Card testid="land-search">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
          <input className={inputCls} value="Maharashtra" readOnly aria-label="State" /><input className={inputCls} value="Nashik" readOnly aria-label="District" />
          <select data-testid="land-taluka" className={inputCls} value={f.taluka} onChange={set("taluka")}><option value="">All talukas</option>{[...new Set(villages.map((v) => v.taluka))].map((t) => <option key={t}>{t}</option>)}</select>
          <select data-testid="land-village" className={inputCls} value={f.village} onChange={set("village")}><option value="">All villages</option>{villages.filter((v) => !f.taluka || v.taluka === f.taluka).map((v) => <option key={v.id}>{v.name}</option>)}</select>
          <input data-testid="land-gp" className={inputCls} placeholder="Gram Panchayat" value={f.gram_panchayat} onChange={set("gram_panchayat")} />
          <input data-testid="land-survey" className={inputCls} placeholder="Survey / Gat no." value={f.survey} onChange={set("survey")} />
          <input data-testid="land-farmer" className={inputCls} placeholder="Farmer ID" value={f.farmer_id} onChange={set("farmer_id")} />
        </div>
        <div className="relative mt-3"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6B62]" /><input data-testid="land-q" className={`${inputCls} pl-9`} placeholder="Quick search: Farm ID / Survey no." value={f.q} onChange={set("q")} /></div>
      </Card>
      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Card title={`Agricultural parcels (${rows.length})`} subtitle="Click a parcel on the map or in the list" testid="land-map-card">
          <GeoMap farms={rows.map((r) => ({ ...r, farm_id: r.id, farmer: r.farmer_name }))} selected={sel?.id} onSelect={(r) => setSel(rows.find((x) => x.id === (r.farm_id || r.id)))} base="sat" height={480} testid="land-map" />
          <div className="thin-scroll mt-3 max-h-56 overflow-y-auto"><DataTable testid="land-table" rows={rows} onRow={setSel} selectedKey={sel?.id} columns={[{ key: "id", label: "Farm ID" }, { key: "farmer_name", label: "Farmer" }, { key: "survey_no", label: "Survey/Gat" }, { key: "village", label: "Village" }, { key: "area_ha", label: "Mapped", render: (r) => ha(r.area_ha) }, { key: "v", label: "Verification", render: (r) => <Badge value={r.verification?.status} /> }]} /></div>
        </Card>
        <Card title="Land verification" testid="land-verification-panel">
          {!sel ? <p className="text-sm text-[#5C6B62]">Select a parcel.</p> : (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                {[["Farmer reference", `${sel.farmer_name} (${sel.farmer_id})`], ["Survey/Gat no.", sel.survey_no], ["Record land area", ha(vr?.record_area_ha)], ["Mapped area", ha(sel.area_ha)], ["Gram Panchayat", sel.gram_panchayat], ["Centroid", sel.centroid?.join(", ")], ["Record reference", vr?.record_reference], ["Boundary source", sel.boundary_source]].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-[#F4F6F5] p-2"><div className="text-[11px] uppercase tracking-wider text-[#5C6B62]">{k}</div><div className="font-semibold">{v ?? "—"}</div></div>))}
              </div>
              <div className="font-mono-data text-[10px] text-[#5C6B62]" data-testid="land-boundary-coords">Boundary: {sel.geometry?.coordinates?.[0]?.slice(0, -1).map((p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(" | ")}</div>
              <div className="flex items-center gap-2">Status: <Badge value={vr?.status} testid="land-verification-status" />{vr?.verified_by && <span className="text-xs text-[#5C6B62]">by {vr.verified_by}</span>}</div>
              <DemoTag text="Demonstration boundary - not an official cadastral record" />
              <Field label="Verification remarks"><input data-testid="land-remark" className={inputCls} value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
              <div className="flex flex-wrap gap-2">
                <Btn onClick={() => verify("Verified")} data-testid="land-mark-verified">Mark verified</Btn>
                <Btn variant="amber" onClick={() => verify("Further Verification Required")} data-testid="land-mark-further">Requires further verification</Btn>
              </div>
              {vr?.remarks?.length > 0 && <ul className="space-y-1 text-xs">{vr.remarks.map((r, i) => <li key={i}>• {r.text} — {r.by}</li>)}</ul>}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
