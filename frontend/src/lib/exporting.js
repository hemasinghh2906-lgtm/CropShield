import { FileDown, Printer } from "lucide-react";

const esc = (v) => String(v ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
export const reportId = () => `RPT-${Date.now().toString(36).toUpperCase()}`;

export function downloadCSV(name, rows, cols) {
  const head = cols.map((c) => c[1]).join(",");
  const body = (rows || []).map((r) => cols.map(([k]) => `"${String(typeof k === "function" ? k(r) : r[k] ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([`${head}\n${body}`], { type: "text/csv" }));
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

export function printReport({ title, reference, source, observed, assessment, demo = true, sections = [] }) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<html><head><title>${esc(title)}</title><style>body{font-family:Arial,sans-serif;color:#18241D;padding:32px}h1{color:#133E2B;margin:0}table{border-collapse:collapse;width:100%;margin:8px 0 18px}td,th{border:1px solid #ccd;padding:6px;font-size:12px;text-align:left}.m{font-size:12px;color:#555}.tag{display:inline-block;border:1px dashed #c90;background:#fff8e1;padding:2px 8px;font-size:11px;margin-top:8px}</style></head><body>
  <h1>CropShield · ${esc(title)}</h1>
  <p class="m">Report ID: <b>${reportId()}</b> · Generated: ${new Date().toLocaleString("en-IN")} · Reference: ${esc(reference)}<br/>Data source: ${esc(source)} · Observation date: ${esc(observed)}</p>
  <div class="tag">${demo ? "DEMONSTRATION DATA - synthetic satellite values / simulated transactions" : "LIVE DATA"}</div>
  <h3>Assessment</h3><p>${esc(assessment)}</p>
  ${sections.map((s) => `<h3>${esc(s.title)}</h3><table>${s.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`).join("")}
  <p class="m">AI indicators are decision support only and require field verification. No certification or legal compliance is claimed.</p>
  <script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

export const ExportBtns = ({ onCsv, onPdf, testid = "export" }) => (
  <div className="flex gap-2">
    {onCsv && <button onClick={onCsv} data-testid={`${testid}-csv`} className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DED9] bg-white px-3 py-1.5 text-xs font-semibold hover:border-[#133E2B]"><FileDown className="h-3.5 w-3.5" />CSV</button>}
    {onPdf && <button onClick={onPdf} data-testid={`${testid}-pdf`} className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DED9] bg-white px-3 py-1.5 text-xs font-semibold hover:border-[#133E2B]"><Printer className="h-3.5 w-3.5" />PDF report</button>}
  </div>
);
