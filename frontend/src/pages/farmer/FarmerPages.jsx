import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Banknote, Bell, CloudRain, HeartPulse, Landmark, MapPin, MessageSquare, Phone, ShieldCheck, Sprout, Sun, TriangleAlert } from "lucide-react";
import { api, fdate, inr } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import GeoMap from "@/components/GeoMap";

const COND = { good: ["#2E7D32", "bg-emerald-50"], watch: ["#E65100", "bg-amber-50"], bad: ["#C62828", "bg-red-50"], unknown: ["#5C6B62", "bg-slate-50"] };
const W_ICON = { healthy: Sprout, attention: TriangleAlert, no_data: CloudRain, drought_possible: Sun, drought_up: Sun, low_rain: CloudRain, flood_possible: CloudRain, contact_officer: Phone };
const useGet = (url) => {
  const [d, setD] = useState(null);
  useEffect(() => { api.get(url).then((r) => setD(r.data)).catch(() => setD(false)); }, [url]);
  return d;
};
const Title = ({ children }) => <h1 className="mb-6 font-display text-3xl font-semibold text-[#18241D]">{children}</h1>;
const Big = ({ icon: I, label, value, tone = "#2E7D32", to, testid }) => {
  const body = (<><div className="flex h-12 w-12 items-center justify-center rounded-2xl" style={{ background: `${tone}18`, color: tone }}><I className="h-6 w-6" /></div><div><div className="text-sm text-[#5C6B62]">{label}</div><div className="text-lg font-semibold leading-snug text-[#18241D]">{value}</div></div></>);
  const cls = "flex items-center gap-4 rounded-3xl border border-[#E2E8E5] bg-white p-5 transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-md";
  return to ? <Link to={to} className={cls} data-testid={testid}>{body}</Link> : <div className={cls} data-testid={testid}>{body}</div>;
};
const Loading = ({ d }) => <p className="text-lg text-[#5C6B62]">{d === false ? "⚠" : "…"}</p>;

function Warnings({ codes }) {
  const { t } = useLang();
  return <div className="space-y-2">{codes.map((c) => { const I = W_ICON[c] || TriangleAlert; return <div key={c} className={`flex items-center gap-3 rounded-2xl p-4 text-base font-semibold ${c === "healthy" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`} data-testid={`farmer-warning-${c}`}><I className="h-6 w-6 shrink-0" />{t(`w_${c}`)}</div>; })}</div>;
}

export function FarmerOverview() {
  const d = useGet("/farmer/overview");
  const { t, lang } = useLang();
  if (!d) return <Loading d={d} />;
  return (
    <div>
      <Title>{t("namaste")}, {d.farmer.name} 🙏</Title>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="farmer-overview">
        <Big icon={Landmark} label={t("farmer_id")} value={d.farmer.id} testid="farmer-ov-id" />
        <Big icon={Sprout} label={t("farms_registered")} value={d.farm_count} to="/farmer/farm" testid="farmer-ov-farms" />
        <Big icon={ShieldCheck} label={t("insurance_status")} value={t(d.insurance === "active" ? "ins_active" : "ins_none")} to="/farmer/insurance" testid="farmer-ov-insurance" />
        <Big icon={ShieldCheck} label={t("claim_status")} value={d.claim ? t(`c_${d.claim}`) : t("no_claim")} tone="#1565C0" to="/farmer/insurance" testid="farmer-ov-claim" />
        <Big icon={Banknote} label={t("loan_status")} value={d.loan ? t(`l_${d.loan}`) : t("no_loan")} tone="#8A5A12" to="/farmer/loan" testid="farmer-ov-loan" />
        <Big icon={HeartPulse} label={t("crop_summary")} value={t(`cond_${d.crop}`)} tone={COND[d.crop][0]} to="/farmer/health" testid="farmer-ov-crop" />
      </div>
      <h2 className="mb-3 mt-8 text-xl font-semibold">{t("important_msgs")}</h2>
      <div className="space-y-3">{d.notifications.length ? d.notifications.map((n, i) => <Link to="/farmer/notifications" key={i} className="block rounded-2xl border border-[#E2E8E5] bg-white p-4 text-base" data-testid={`farmer-ov-msg-${i}`}><Bell className="mr-2 inline h-4 w-4 text-[#2E7D32]" />{n.text[lang] || n.text.en}<div className="mt-1 text-xs text-[#5C6B62]">{fdate(n.at)}</div></Link>) : <p>{t("no_msgs")}</p>}</div>
    </div>
  );
}

const FarmMap = ({ farms }) => <GeoMap farms={farms.map((f) => ({ ...f, farm_id: f.id, health: f.condition === "good" ? "Healthy" : f.condition === "watch" ? "Moderate Stress" : f.condition === "bad" ? "Severe Stress" : "Insufficient Data" }))} base="sat" height={340} testid="farmer-farm-map" />;

export function FarmerFarm() {
  const d = useGet("/farmer/farms");
  const { t, crop } = useLang();
  if (!d) return <Loading d={d} />;
  return (
    <div>
      <Title>{t("my_farm")}</Title>
      <FarmMap farms={d} />
      <p className="mt-2 text-sm text-[#5C6B62]">{t("map_hint")}</p>
      <div className="mt-6 space-y-5">{d.map((f) => (
        <div key={f.id} className="rounded-3xl border border-[#E2E8E5] bg-white p-5" data-testid={`farmer-farm-${f.id}`}>
          <div className="grid gap-3 sm:grid-cols-3">
            {[["farm_id", f.id], ["village", f.village], ["crop", crop(f.crop)], ["area", `${f.area_ha} ha`], ["survey", f.survey_no], ["location", f.centroid.join(", ")]].map(([k, v]) => <div key={k}><div className="text-sm text-[#5C6B62]">{t(k)}</div><div className="text-lg font-semibold">{v}</div></div>)}
          </div>
          <div className={`mt-4 rounded-2xl p-4 text-lg font-semibold ${COND[f.condition][1]}`} style={{ color: COND[f.condition][0] }}><MapPin className="mr-2 inline h-5 w-5" />{t("condition")}: {t(`cond_${f.condition}`)}</div>
          <div className="mt-3"><Warnings codes={f.warnings.filter((w) => w !== "healthy")} /></div>
        </div>
      ))}</div>
    </div>
  );
}

export function FarmerInsurance() {
  const d = useGet("/farmer/insurance");
  const { t, crop } = useLang();
  if (!d) return <Loading d={d} />;
  return (
    <div>
      <Title>{t("insurance")}</Title>
      <div className="space-y-4">{d.policies.length ? d.policies.map((p) => (
        <div key={p.policy_no} className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5" data-testid={`farmer-policy-${p.policy_no}`}>
          <div className="text-xl font-semibold text-emerald-900"><ShieldCheck className="mr-2 inline h-6 w-6" />{t(p.status === "Active" ? "ins_active" : "ins_none")}</div>
          <div className="mt-3 grid gap-3 text-base sm:grid-cols-4">
            {[["policy", p.policy_no], ["ins_period", `${fdate(p.valid_from)} – ${fdate(p.valid_to)}`], ["insured_crop", crop(p.crop)], ["insured_area", `${p.insured_area_ha} ha`]].map(([k, v]) => <div key={k}><div className="text-sm text-[#5C6B62]">{t(k)}</div><div className="font-semibold">{v}</div></div>)}
          </div>
        </div>)) : <p className="text-lg">{t("ins_none")}</p>}</div>
      <h2 className="mb-3 mt-8 text-xl font-semibold">{t("claim_app")}</h2>
      <div className="space-y-4">{d.claims.length ? d.claims.map((c) => (
        <div key={c.id} className="rounded-3xl border border-[#E2E8E5] bg-white p-5" data-testid={`farmer-claim-${c.id}`}>
          <div className="text-xl font-semibold text-[#133E2B]">{t(`c_${c.status}`)}</div>
          <div className="mt-1 text-sm text-[#5C6B62]">{c.id} · {t("farm_id")} {c.farm_id}</div>
          {c.approved_amount && <div className="mt-2 text-base">{t("approved_amount")}: <b>{inr(c.approved_amount)}</b></div>}
          <div className="mt-2 text-base">{t("payment")}: <b>{c.payment ? t(c.payment.status === "Completed" ? "c_Payment Completed" : "c_Payment Initiated") : t("no")}</b></div>
          <div className="mt-3 text-sm font-semibold text-[#5C6B62]">{t("dates")}</div>
          <ol className="mt-1 space-y-1 text-sm">{c.history.map((h, i) => <li key={i}>• {t(`c_${h.status}`)} — {fdate(h.at)}</li>)}</ol>
        </div>)) : <p className="text-lg">{t("no_claim")}</p>}</div>
    </div>
  );
}

export function FarmerLoan() {
  const d = useGet("/farmer/loans");
  const { t } = useLang();
  if (!d) return <Loading d={d} />;
  return (
    <div>
      <Title>{t("loan")}</Title>
      {!d.length ? <p className="text-lg" data-testid="farmer-no-loan">{t("no_loan")}</p> : d.map((l) => (
        <div key={l.id} className="mb-4 rounded-3xl border border-[#E2E8E5] bg-white p-5" data-testid={`farmer-loan-${l.id}`}>
          <div className="text-xl font-semibold text-[#8A5A12]"><Banknote className="mr-2 inline h-6 w-6" />{t(`l_${l.status}`)}</div>
          <div className="mt-3 grid gap-3 text-base sm:grid-cols-3">
            {[["loan_product", l.product], ["requested", inr(l.requested_amount)], ["applied_on", fdate(l.applied_at)], ["approved_amount", inr(l.approved_amount)], ["disbursement", t(l.status === "Active" ? "yes" : "no")]].map(([k, v]) => <div key={k}><div className="text-sm text-[#5C6B62]">{t(k)}</div><div className="font-semibold">{v}</div></div>)}
            {l.active && [["emi", inr(l.active.emi)], ["paid", `${l.active.instalments_paid} / ${l.active.duration_months}`], ["outstanding", inr(l.active.outstanding)], ["next_due", fdate(l.active.next_due)]].map(([k, v]) => <div key={k}><div className="text-sm text-[#5C6B62]">{t(k)}</div><div className="font-semibold">{v}</div></div>)}
          </div>
        </div>
      ))}
    </div>
  );
}

import GeeObservation from "@/components/GeeObservation";

export function FarmerHealth() {
  const d = useGet("/farmer/farms");
  const { t, crop } = useLang();
  if (!d) return <Loading d={d} />;
  return (
    <div>
      <Title>{t("crop_health")}</Title>
      <div className="space-y-5">{d.map((f) => (
        <div key={f.id} className="rounded-3xl border border-[#E2E8E5] bg-white p-5" data-testid={`farmer-health-${f.id}`}>
          <div className="mb-3 text-sm text-[#5C6B62]">{f.id} · {crop(f.crop)} · {f.village}</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className={`rounded-2xl p-4 ${COND[f.condition][1]}`}><div className="text-sm text-[#5C6B62]">{t("condition")}</div><div className="text-lg font-semibold" style={{ color: COND[f.condition][0] }}>{t(`cond_${f.condition}`)}</div></div>
            <div className="rounded-2xl bg-[#F4F6F5] p-4"><div className="text-sm text-[#5C6B62]">{t("drought")}</div><div className="text-lg font-semibold">{t(f.drought === "Likely" ? "likely" : f.drought === "Possible" ? "possible" : "low")}</div></div>
            <div className="rounded-2xl bg-[#F4F6F5] p-4"><div className="text-sm text-[#5C6B62]">{t("rain")}</div><div className="text-lg font-semibold">{f.rain_dev <= -20 ? t("w_low_rain") : f.rain_dev >= 40 ? t("w_flood_possible") : t("rain_normal")}</div></div>
            <div className="rounded-2xl bg-[#F4F6F5] p-4"><div className="text-sm text-[#5C6B62]">{t("needs_attention")}</div><div className="text-lg font-semibold">{["watch", "bad"].includes(f.condition) ? t("yes") : t("no")}</div></div>
          </div>
          <div className="mt-4 text-sm font-semibold text-[#5C6B62]">{t("alerts")}</div>
          <div className="mt-2"><Warnings codes={f.warnings} /></div>
          {f.data_class === "pilot" && <div className="mt-4"><GeeObservation farmId={f.id} /></div>}
        </div>
      ))}</div>
      <div className="mt-6"><FarmMap farms={d} /></div>
    </div>
  );
}

export function FarmerNotifications() {
  const d = useGet("/farmer/notifications");
  const { t, lang } = useLang();
  if (!d) return <Loading d={d} />;
  return (
    <div>
      <Title>{t("notifications")}</Title>
      <p className="mb-4 text-sm text-[#5C6B62]" data-testid="farmer-view-only-note">{t("view_only")}</p>
      <div className="space-y-3" data-testid="farmer-notifications-list">{d.length ? d.map((n) => (
        <div key={n.id} className="rounded-3xl border border-[#E2E8E5] bg-white p-5" data-testid={`farmer-note-${n.id}`}>
          <div className="text-sm font-semibold text-[#2E7D32]">{t(`from_${n.sender}`)} · {fdate(n.at)}</div>
          <p className="mt-1 text-lg leading-relaxed">{n.text?.[lang] || n.text?.en}</p>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-[#5C6B62]">
            {n.channels?.includes("sms") && <span><MessageSquare className="mr-1 inline h-3.5 w-3.5" />{t("sms")}: {n.sms_status}</span>}
            {n.channels?.includes("voice") && <span><Phone className="mr-1 inline h-3.5 w-3.5" />{t("voice")}: {n.voice_status}</span>}
          </div>
          {n.voice_file && <div className="mt-2"><div className="text-xs font-semibold">{t("listen")}</div><audio controls src={n.voice_file} className="mt-1 w-full max-w-md" /></div>}
        </div>)) : <p className="text-lg">{t("no_msgs")}</p>}</div>
    </div>
  );
}
