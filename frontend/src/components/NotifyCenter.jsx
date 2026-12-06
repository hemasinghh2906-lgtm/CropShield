import { useEffect, useMemo, useState } from "react";
import { MessageSquare, Phone, RefreshCw, Search, Send, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { Badge, Btn, Card, DataTable, DemoTag, Field, inputCls } from "@/components/kit";

const LANGS = { hi: "Hindi", mr: "Marathi", en: "English" };
const fill = (s, ctx) => (s || "").replace(/\{(\w+)\}/g, (_, k) => ctx[k] || `{${k}}`);
const holes = (s) => [...new Set([...(s || "").matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].filter((k) => !["name", "farmer_id"].includes(k));

export default function NotifyCenter({ role, alertsUrl }) {
  const [tpls, setTpls] = useState({ templates: [], ivr_options: {} });
  const [q, setQ] = useState("");
  const [farmers, setFarmers] = useState([]);
  const [farmer, setFarmer] = useState(null);
  const [tk, setTk] = useState("");
  const [lang, setLang] = useState("hi");
  const [ch, setCh] = useState({ sms: true, voice: true });
  const [ctx, setCtx] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [alertId, setAlertId] = useState("");
  const [hist, setHist] = useState([]);
  const [busy, setBusy] = useState(false);

  const loadHist = () => api.get("/notify/history").then((r) => setHist(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  useEffect(() => {
    api.get("/notify/templates").then((r) => { setTpls(r.data); setTk(r.data.templates?.[0]?.key || ""); }).catch(() => {});
    loadHist();
    if (alertsUrl) api.get(alertsUrl).then((r) => setAlerts(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  }, [alertsUrl]);
  useEffect(() => {
    const t = setTimeout(() => api.get("/notify/farmers", { params: { q } }).then((r) => setFarmers(r.data || [])).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const tpl = tpls.templates.find((t) => t.key === tk);
  const base = { name: farmer?.name, farmer_id: farmer?.id, farm_id: farmer?.farm_ids?.[0], ...ctx };
  const fAlerts = useMemo(() => alerts.filter((a) => a.farmer_id === farmer?.id), [alerts, farmer]);
  const pick = (f) => { setFarmer(f); setLang(f.language === "en" ? "hi" : f.language); setCtx({}); setAlertId(""); };

  const send = async () => {
    setBusy(true);
    try {
      const channels = Object.keys(ch).filter((k) => ch[k]);
      const { data } = await api.post("/notify/send", { farmer_id: farmer.id, template: tk, language: lang, channels, context: { ...base }, alert_id: alertId || null });
      const st = channels.map((c) => `${c.toUpperCase()}: ${data[`${c}_status`]}`).join(" · ");
      (channels.some((c) => data[`${c}_status`] === "Failed") ? toast.warning : toast.success)(`Simulated delivery — ${st}`);
      loadHist();
    } catch (e) { toast.error(errMsg(e)); }
    setBusy(false);
  };
  const retry = async (n) => { try { const { data } = await api.post(`/notify/${n.id}/retry`); toast.info(`Retry: SMS ${data.sms_status || "-"} · Voice ${data.voice_status || "-"}`); loadHist(); } catch (e) { toast.error(errMsg(e)); } };
  const ivr = async (n, digit) => { try { await api.post(`/notify/${n.id}/ivr`, { digit }); toast.success(`Farmer response recorded: ${tpls.ivr_options[digit]}`); loadHist(); } catch (e) { toast.error(errMsg(e)); } };

  const cols = [
    { key: "created_at", label: "Date", render: (r) => <span className="font-mono-data text-xs">{r.created_at?.slice(0, 16).replace("T", " ")}</span> },
    { key: "farmer_name", label: "Farmer" }, { key: "template_label", label: "Message type", render: (r) => r.template_label || r.template },
    { key: "language", label: "Language", render: (r) => LANGS[r.language] || r.language },
    { key: "sms", label: "SMS", render: (r) => (r.channels?.includes("sms") ? <Badge value={r.sms_status} /> : "—") },
    { key: "voice", label: "Voice call", render: (r) => (r.channels?.includes("voice") ? <Badge value={r.voice_status} /> : "—") },
    { key: "act", label: "Action / IVR", render: (r) => (
      <div className="flex flex-wrap items-center gap-1.5">
        {(r.sms_status === "Failed" || r.voice_status === "Failed") && <Btn variant="outline" className="px-2 py-1 text-xs" onClick={() => retry(r)} data-testid={`retry-${r.id}`}><RefreshCw className="h-3 w-3" />Retry</Btn>}
        {r.ivr_enabled && r.voice_status === "Completed" && !r.ivr_response && Object.entries(tpls.ivr_options).map(([d, m]) => (
          <button key={d} title={m} data-testid={`ivr-${r.id}-${d}`} onClick={() => ivr(r, d)} className="rounded-md bg-[#EAF4EE] px-2 py-1 text-[11px] font-semibold text-[#133E2B] hover:bg-[#d4eadb]">{d}: {m.split(",")[0].replace("I want to initiate a claim", "").trim() || m}</button>
        ))}
        {r.ivr_response && <Badge value={`IVR ${r.ivr_response.digit}: ${r.ivr_response.meaning}`} tone="blue" />}
      </div>
    ) },
  ];

  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[320px_1fr]">
        <Card title="1 · Find farmer" testid="notify-farmer-search">
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6B62]" />
            <input data-testid="notify-farmer-search-input" className={`${inputCls} pl-9`} placeholder="Name, Farmer ID, village…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="thin-scroll max-h-[420px] space-y-1.5 overflow-y-auto">
            {farmers.map((f) => (
              <button key={f.id} data-testid={`notify-farmer-${f.id}`} onClick={() => pick(f)} className={`w-full rounded-xl border px-3 py-2 text-left transition-colors ${farmer?.id === f.id ? "border-[#133E2B] bg-[#EAF4EE]" : "border-[#E2E8E5] hover:bg-[#F4F6F5]"}`}>
                <div className="text-sm font-semibold">{f.name}</div>
                <div className="text-xs text-[#5C6B62]">{f.id} · {f.village} · prefers {LANGS[f.language]}{f.has_mobile ? "" : " · no mobile"}</div>
              </button>
            ))}
          </div>
        </Card>
        <Card title="2 · Compose & trigger" subtitle="SMS and prerecorded voice calls are SIMULATED in this prototype — no real messages are sent" testid="notify-compose">
          {!farmer ? <p className="text-sm text-[#5C6B62]">Select a farmer to start.</p> : (
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="rounded-xl bg-[#F4F6F5] p-3 text-sm" data-testid="notify-selected-farmer"><b>{farmer.name}</b> · {farmer.id}<br /><span className="text-xs text-[#5C6B62]">Preferred language: <b>{LANGS[farmer.language]}</b> · Mobile {farmer.has_mobile ? "registered" : "not available (delivery will fail)"}</span></div>
                <Field label="Notification purpose">
                  <select data-testid="notify-template-select" className={inputCls} value={tk} onChange={(e) => { setTk(e.target.value); setCtx({}); }}>
                    {tpls.templates.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                </Field>
                <Field label="Language">
                  <div className="flex gap-2">{Object.entries(LANGS).map(([k, v]) => (
                    <button key={k} data-testid={`notify-lang-${k}`} onClick={() => setLang(k)} className={`flex-1 rounded-xl border px-3 py-2 text-sm font-semibold ${lang === k ? "border-[#133E2B] bg-[#133E2B] text-white" : "border-[#D5DED9]"}`}>{v}</button>
                  ))}</div>
                </Field>
                {holes(tpl?.sms?.en).map((h) => (
                  <Field key={h} label={h.replace("_", " ")}>
                    {h === "farm_id" ? (
                      <select className={inputCls} value={base.farm_id || ""} onChange={(e) => setCtx({ ...ctx, farm_id: e.target.value })} data-testid="notify-ctx-farm_id">
                        {farmer.farm_ids.map((f) => <option key={f}>{f}</option>)}
                      </select>
                    ) : <input data-testid={`notify-ctx-${h}`} className={inputCls} value={ctx[h] || ""} onChange={(e) => setCtx({ ...ctx, [h]: e.target.value })} />}
                  </Field>
                ))}
                {tk === "potential_damage" && alertsUrl && (
                  <Field label="Link to damage alert (IVR consent updates it)">
                    <select data-testid="notify-alert-select" className={inputCls} value={alertId} onChange={(e) => setAlertId(e.target.value)}>
                      <option value="">— none —</option>{fAlerts.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.farm_id} · {a.damage_category} · {a.status}</option>)}
                    </select>
                  </Field>
                )}
              </div>
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#0B261A] p-4 text-white" data-testid="notify-sms-preview">
                  <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-emerald-200"><MessageSquare className="h-4 w-4" /> SMS preview · {LANGS[lang]}</div>
                  <p className="text-[15px] leading-relaxed">{fill(tpl?.sms?.[lang], base)}</p>
                </div>
                <div className="rounded-2xl border border-[#E2E8E5] p-4" data-testid="notify-voice-preview">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#5C6B62]"><Volume2 className="h-4 w-4" /> Prerecorded voice · {LANGS[lang === "en" ? farmer.language : lang] || "Hindi"}</div>
                  <p className="mb-2 text-sm text-[#18241D]">{tpl?.voice_script?.[lang === "en" ? farmer.language : lang] || tpl?.voice_script?.hi}</p>
                  <audio key={`${tk}-${lang}`} controls className="w-full" src={tpl?.voice?.[lang === "en" ? (farmer.language === "en" ? "hi" : farmer.language) : lang]} data-testid="notify-voice-audio" />
                </div>
                <div className="flex gap-3">
                  {[["sms", MessageSquare, "SMS"], ["voice", Phone, "Automated voice call"]].map(([k, I, l]) => (
                    <label key={k} className={`flex flex-1 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${ch[k] ? "border-[#4E8D68] bg-[#EAF4EE]" : "border-[#D5DED9]"}`}>
                      <input type="checkbox" checked={ch[k]} onChange={(e) => setCh({ ...ch, [k]: e.target.checked })} data-testid={`notify-channel-${k}`} /><I className="h-4 w-4" />{l}
                    </label>
                  ))}
                </div>
                <Btn className="w-full" onClick={send} disabled={busy || (!ch.sms && !ch.voice)} data-testid="notify-send-button"><Send className="h-4 w-4" /> Trigger communication</Btn>
              </div>
            </div>
          )}
        </Card>
      </div>
      <Card title="Delivery status & communication history" action={<DemoTag text="SIMULATED DELIVERY" />} testid="notify-history">
        <DataTable testid="notify-history-table" columns={cols} rows={hist} empty="No communication yet" />
      </Card>
    </div>
  );
}
