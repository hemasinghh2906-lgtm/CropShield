import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg, fdate, ha, inr } from "@/lib/api";
import { Badge, Btn, Card, DataTable, Field, inputCls, PageHeader } from "@/components/kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { submitOrQueue } from "@/lib/offline";

export function RegisterFarmerDialog({ open, setOpen, onDone }) {
  const [villages, setVillages] = useState([]);
  const [f, setF] = useState({ name: "", reference_id: "", village_id: "", mobile: "", language: "mr" });
  const [err, setErr] = useState("");
  useEffect(() => { if (open) api.get("/villages").then((r) => setVillages(r.data || [])).catch(() => {}); }, [open]);
  const save = async () => {
    setErr("");
    try {
      const res = await submitOrQueue("/insurance/farmers", f, `Farmer ${f.name}`);
      setOpen(false); setF({ name: "", reference_id: "", village_id: "", mobile: "", language: "mr" });
      if (res.queued) return toast.warning("Offline - registration saved on this device and queued for sync");
      toast.success(`Registered ${res.data.name} · Farmer ID ${res.data.id}`); onDone?.(res.data);
    } catch (e) { setErr(errMsg(e)); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-testid="register-farmer-dialog">
        <DialogHeader><DialogTitle>Register farmer</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Farmer name *"><input data-testid="reg-name" className={inputCls} value={f.name} onChange={set("name")} /></Field>
          <Field label="Farmer reference ID"><input data-testid="reg-ref" className={inputCls} value={f.reference_id} onChange={set("reference_id")} placeholder="e.g. AGRI-REF-60010" /></Field>
          <Field label="Village *"><select data-testid="reg-village" className={inputCls} value={f.village_id} onChange={set("village_id")}><option value="">Select…</option>{villages.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.taluka})</option>)}</select></Field>
          <Field label="Mobile (10 digits)"><input data-testid="reg-mobile" className={inputCls} value={f.mobile} onChange={set("mobile")} /></Field>
          <Field label="Preferred language"><select data-testid="reg-language" className={inputCls} value={f.language} onChange={set("language")}><option value="mr">Marathi</option><option value="hi">Hindi</option><option value="en">English</option></select></Field>
        </div>
        {err && <p className="text-sm text-red-700" data-testid="reg-error">{err}</p>}
        <p className="text-xs text-[#5C6B62]">Next step: open Farm Mapping to draw and associate this farmer's farm boundary.</p>
        <Btn onClick={save} data-testid="reg-save-button">Save farmer</Btn>
      </DialogContent>
    </Dialog>
  );
}

function Profile({ id, onClose }) {
  const [p, setP] = useState(null);
  const nav = useNavigate();
  useEffect(() => { if (id) api.get(`/insurance/farmers/${id}`).then((r) => setP(r.data)).catch((e) => toast.error(errMsg(e))); }, [id]);
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl" data-testid="farmer-profile-dialog">
        <DialogHeader><DialogTitle>{p?.farmer?.name || "Farmer profile"}</DialogTitle></DialogHeader>
        {p && (
          <div className="thin-scroll max-h-[70vh] space-y-4 overflow-y-auto">
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {[["Farmer ID", p.farmer.id], ["Village", p.farmer.village], ["Taluka", p.farmer.taluka], ["Gram Panchayat", p.farmer.gram_panchayat], ["Language", p.farmer.language], ["Mobile", p.farmer.mobile || "Not available"], ["Reference ID", p.farmer.reference_id || "—"], ["Registered", fdate(p.farmer.registered_at)]].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-[#F4F6F5] p-2.5"><div className="text-[11px] uppercase tracking-wider text-[#5C6B62]">{k}</div><div className="font-semibold">{v}</div></div>
              ))}
            </div>
            <div><h4 className="mb-2 font-semibold">Registered farms</h4>
              <DataTable testid="profile-farms" rows={p.farms} onRow={(r) => nav(`/insurance/satellite?farm=${r.id}`)} columns={[{ key: "id", label: "Farm ID" }, { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Area", render: (r) => ha(r.area_ha) }, { key: "survey_no", label: "Survey/Gat" }]} />
            </div>
            <div><h4 className="mb-2 font-semibold">Insurance policies (your institution)</h4>
              <DataTable testid="profile-policies" rows={p.policies} columns={[{ key: "policy_no", label: "Policy" }, { key: "farm_id", label: "Farm" }, { key: "season", label: "Season" }, { key: "sum_insured", label: "Sum insured", render: (r) => inr(r.sum_insured) }, { key: "valid_to", label: "Valid to", render: (r) => fdate(r.valid_to) }, { key: "status", label: "Status", render: (r) => <Badge value={r.status} /> }]} empty="No policy with your institution" />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function InsFarmers() {
  const [sp] = useSearchParams();
  const [q, setQ] = useState(sp.get("q") || "");
  const [village, setVillage] = useState("");
  const [villages, setVillages] = useState([]);
  const [rows, setRows] = useState([]);
  const [profile, setProfile] = useState(null);
  const [reg, setReg] = useState(false);
  const nav = useNavigate();
  const load = () => api.get("/insurance/farmers", { params: { q, village } }).then((r) => setRows(r.data || [])).catch(() => {});
  useEffect(() => { api.get("/villages").then((r) => setVillages(r.data || [])).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q, village]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <PageHeader title="Farmers" subtitle="Registered farmers linked to your institution">
        <Btn onClick={() => setReg(true)} data-testid="open-register-farmer"><UserPlus className="h-4 w-4" />Register farmer</Btn>
      </PageHeader>
      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_240px]">
          <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6B62]" />
            <input data-testid="farmers-search-input" className={`${inputCls} pl-9`} placeholder="Search farmer name, Farmer ID, Farm ID or village" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select data-testid="farmers-village-filter" className={inputCls} value={village} onChange={(e) => setVillage(e.target.value)}><option value="">All villages</option>{villages.map((v) => <option key={v.id}>{v.name}</option>)}</select>
        </div>
        <DataTable testid="farmers-table" rowKey="farm_id" rows={rows} onRow={(r) => setProfile(r.farmer_id)} columns={[
          { key: "farmer_name", label: "Farmer Name", render: (r) => <div><div className="font-semibold">{r.farmer_name}</div><div className="text-xs text-[#5C6B62]">{r.farmer_id}</div></div> },
          { key: "farm_id", label: "Farm ID" }, { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Farm Area", render: (r) => ha(r.area_ha) },
          { key: "action", label: "Action", render: (r) => <div className="flex gap-2"><Btn variant="soft" className="px-3 py-1.5 text-xs" data-testid={`view-profile-${r.farm_id}`} onClick={(e) => { e.stopPropagation(); setProfile(r.farmer_id); }}>Profile</Btn>{r.farm_id ? <Btn variant="outline" className="px-3 py-1.5 text-xs" onClick={(e) => { e.stopPropagation(); nav(`/insurance/satellite?farm=${r.farm_id}`); }}>Satellite</Btn> : <Btn variant="outline" className="px-3 py-1.5 text-xs" onClick={(e) => { e.stopPropagation(); nav("/insurance/mapping"); }}>Map farm</Btn>}</div> },
        ]} />
      </Card>
      <Profile id={profile} onClose={() => setProfile(null)} />
      <RegisterFarmerDialog open={reg} setOpen={setReg} onDone={(f) => { setQ(f.id); load(); }} />
    </div>
  );
}
