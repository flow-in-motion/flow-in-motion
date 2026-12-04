import { authenticatedJson } from "@/api/client";
export const REPORT_SECTION_LABELS = {
  projects: "Projects",
  papers: "Papers",
  tasks: "Tasks",
  notes: "Notes",
  submissions: "Journal submissions",
  conferences: "Conferences and events",
  funding: "Funding",
  hdr: "HDR students",
  reviews: "Reviews and HDR examinations",
  service: "Service",
  ethics: "Ethics management",
} as const;
export type ReportSectionId = keyof typeof REPORT_SECTION_LABELS;
export interface ProgressReportSection {
  id: ReportSectionId;
  title: string;
  description: string;
  columns: string[];
  rows: Record<string, string | null>[];
}
export interface ProgressReport {
  from: string;
  to: string;
  generatedAt: string;
  timeZone: string;
  sections: ProgressReportSection[];
}
export async function fetchProgressReport(
  tenant: string,
  from: string,
  to: string,
  sections: ReportSectionId[],
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    from,
    to,
    sections: sections.join(","),
  });
  const result = await authenticatedJson<ProgressReport>(
    `/api/v1/tenant/${encodeURIComponent(tenant)}/progress-report?${params}`,
    { signal },
  );
  if (
    result.from !== from ||
    result.to !== to ||
    !Array.isArray(result.sections) ||
    sections.length !== result.sections.length ||
    sections.some((id, index) => result.sections[index].id !== id) ||
    result.sections.some(
      (s) => !Array.isArray(s.rows) || !Array.isArray(s.columns),
    )
  )
    throw new Error("The report was incomplete. Please generate it again.");
  return result;
}
export function reportDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
    : date;
}
const escape = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
export function buildProgressReportHtml(
  report: ProgressReport,
  title: string,
  workspace: string,
) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title><style>body{font:12px Arial,sans-serif;color:#202020;margin:28px}h1{font-size:24px}h2{font-size:17px;margin-top:28px}p{line-height:1.5}table{border-collapse:collapse;width:100%;margin-top:12px;table-layout:fixed}th,td{text-align:left;border-bottom:1px solid #ddd;padding:8px;vertical-align:top;overflow-wrap:anywhere}th{background:#f4f4f4}thead{display:table-header-group}tr{break-inside:avoid}small{color:#555}@media print{@page{size:A4 landscape;margin:15mm}body{margin:0}.no-print{display:none}}</style></head><body><h1>${escape(title)}</h1><p>${escape(workspace)} · ${escape(reportDate(report.from))}–${escape(reportDate(report.to))}</p><p><small>Generated ${escape(new Date(report.generatedAt).toLocaleString("en-AU", { timeZone: "Australia/Sydney" }))} (Australia/Sydney). Accessible work in this workspace; shared records do not verify personal contribution. Current values are a snapshot. This is not a complete historical activity record. Retained data only.</small></p><button class="no-print" onclick="window.print()">Print / Save as PDF</button>${report.sections.map((section) => `<section><h2>${escape(section.title)} (${section.rows.length})</h2><p>${escape(section.description)}</p>${section.rows.length ? `<table><thead><tr>${section.columns.map((c) => `<th>${escape(c)}</th>`).join("")}</tr></thead><tbody>${section.rows.map((row) => `<tr>${section.columns.map((c) => `<td>${escape(reportDate(String(row[c] ?? "—")))}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "<p>No matching records.</p>"}</section>`).join("")}</body></html>`;
}
export async function printProgressReport(
  report: ProgressReport,
  title: string,
  workspace: string,
  preview: Window,
) {
  preview.opener = null;
  preview.document.open();
  preview.document.write(buildProgressReportHtml(report, title, workspace));
  preview.document.close();
  if (preview.document.fonts) await preview.document.fonts.ready;
  if (!preview.closed) {
    preview.focus();
    preview.print();
  }
}
