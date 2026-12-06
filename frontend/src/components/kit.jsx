import { ArrowLeft, Inbox } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { STATUS_TONE } from "@/lib/api";

const TONES = {
  green: "bg-emerald-50 text-emerald-800 border-emerald-200", blue: "bg-sky-50 text-sky-800 border-sky-200",
  amber: "bg-amber-50 text-amber-900 border-amber-200", red: "bg-red-50 text-red-800 border-red-200", grey: "bg-slate-100 text-slate-700 border-slate-200",
};

export const Badge = ({ value, tone, testid }) => (
  <span data-testid={testid} className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${TONES[tone || STATUS_TONE[value] || "grey"]}`}>
    {value ?? "—"}
  </span>
);

export const Card = ({ title, action, children, className = "", testid, subtitle }) => (
  <section data-testid={testid} className={`min-w-0 rounded-2xl border border-[#E2E8E5] bg-white p-5 shadow-[0_1px_2px_rgba(19,62,43,0.04)] ${className}`}>
    {(title || action) && (
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          {title && <h3 className="text-base font-semibold text-[#18241D] sm:text-lg">{title}</h3>}
          {subtitle && <p className="mt-0.5 text-xs text-[#5C6B62]">{subtitle}</p>}
        </div>
        {action}
      </div>
    )}
    {children}
  </section>
);

export function PageHeader({ title, subtitle, back = true, children }) {
  const nav = useNavigate();
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-start gap-3">
        {back && (
          <button data-testid="page-back-button" onClick={() => nav(-1)} className="mt-1 rounded-full border border-[#E2E8E5] bg-white p-2 text-[#133E2B] transition-colors hover:bg-[#EAF4EE]" aria-label="Go back">
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#18241D] sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-[#5C6B62]">{subtitle}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

export const Empty = ({ text = "No records found" }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-10 text-sm text-[#5C6B62]" data-testid="empty-state">
    <Inbox className="h-6 w-6 text-[#4E8D68]" /> {text}
  </div>
);

export function DataTable({ columns, rows, onRow, testid, empty, selectedKey, rowKey = "id" }) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return <Empty text={empty} />;
  return (
    <div className="thin-scroll overflow-x-auto" data-testid={testid}>
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-[#E2E8E5] text-left text-xs uppercase tracking-wider text-[#5C6B62]">
            {columns.map((c) => <th key={c.key} className="px-3 py-2.5 font-semibold">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {list.map((r, i) => (
            <tr key={r[rowKey] ?? i} data-testid={`${testid}-row-${i}`} onClick={onRow ? () => onRow(r) : undefined}
              className={`border-b border-[#F0F3F1] transition-colors ${onRow ? "cursor-pointer hover:bg-[#F4F8F5]" : ""} ${selectedKey && selectedKey === r[rowKey] ? "bg-[#EAF4EE]" : ""}`}>
              {columns.map((c) => <td key={c.key} className="px-3 py-2.5 align-middle text-[#18241D]">{c.render ? c.render(r) : r[c.key] ?? "—"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StatCard({ label, value, icon: Icon, active, onClick, tone = "#133E2B", testid }) {
  return (
    <button data-testid={testid} onClick={onClick}
      className={`group relative overflow-hidden rounded-2xl border p-4 text-left transition-[transform,box-shadow,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:shadow-lg ${active ? "border-[#133E2B] bg-[#133E2B] text-white shadow-lg" : "border-[#E2E8E5] bg-white"}`}>
      <div className="flex items-center justify-between">
        <span className={`text-xs font-semibold uppercase tracking-wider ${active ? "text-emerald-100" : "text-[#5C6B62]"}`}>{label}</span>
        {Icon && <Icon className="h-4 w-4" style={{ color: active ? "#A7E3BF" : tone }} />}
      </div>
      <div className={`mt-3 font-display text-2xl font-semibold sm:text-3xl ${active ? "text-white" : "text-[#18241D]"}`}>{value ?? 0}</div>
      <span className={`absolute bottom-0 left-0 h-1 transition-[width] duration-300 ${active ? "w-full bg-[#F9A825]" : "w-0 bg-[#4E8D68] group-hover:w-full"}`} />
    </button>
  );
}

export const Field = ({ label, children, hint }) => (
  <label className="block space-y-1.5">
    <span className="text-xs font-semibold uppercase tracking-wider text-[#5C6B62]">{label}</span>
    {children}
    {hint && <span className="block text-xs text-[#5C6B62]">{hint}</span>}
  </label>
);

export const inputCls = "w-full rounded-xl border border-[#D5DED9] bg-white px-3 py-2.5 text-sm text-[#18241D] outline-none transition-[border-color,box-shadow] focus:border-[#4E8D68] focus:ring-2 focus:ring-[#4E8D68]/20";

export const Btn = ({ children, variant = "primary", className = "", ...p }) => {
  const v = {
    primary: "bg-[#133E2B] text-white hover:bg-[#0B261A]", soft: "bg-[#EAF4EE] text-[#133E2B] hover:bg-[#d9ecdf]",
    outline: "border border-[#D5DED9] bg-white text-[#18241D] hover:border-[#133E2B]", danger: "bg-[#C62828] text-white hover:bg-[#a51f1f]",
    amber: "bg-[#F9A825] text-[#18241D] hover:bg-[#e69a1c]",
  }[variant];
  return <button {...p} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-[background-color,border-color,transform] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`}>{children}</button>;
};

export const DemoTag = ({ text = "SYNTHETIC DEMO DATA" }) => (
  <span className="inline-flex items-center rounded-md border border-dashed border-amber-400 bg-amber-50 px-2 py-0.5 font-mono-data text-[10px] font-semibold uppercase tracking-wider text-amber-900">{text}</span>
);
