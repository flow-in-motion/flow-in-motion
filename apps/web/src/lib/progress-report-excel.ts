import { type ProgressReport, reportDate } from "./progress-report";
export async function buildProgressWorkbook(
  report: ProgressReport,
  title: string,
  workspace: string,
) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet("Overview");
  summary.columns = [{ width: 34 }, { width: 100 }];
  summary.addRow([title]);
  summary.addRow(["Workspace", workspace]);
  summary.addRow([
    "Date range",
    `${reportDate(report.from)}–${reportDate(report.to)}`,
  ]);
  summary.addRow(["Generated", report.generatedAt]);
  summary.addRow([
    "Scope",
    "Accessible work in this workspace. Shared records do not verify personal contribution. Current values are a snapshot, not a full activity history. Retained data only.",
  ]);
  summary.addRow(["Date timezone", report.timeZone]);
  summary.addRow([]);
  summary.addRow(["Section", "Records"]);
  for (const section of report.sections) {
    const sheet = book.addWorksheet(
      section.title.replace(/[:\\/?*[\]]/g, " ").slice(0, 31),
    );
    sheet.columns = section.columns.map(() => ({ width: 30 }));
    sheet.addRow([section.title]);
    sheet.addRow([section.description]);
    sheet.mergeCells(2, 1, 2, section.columns.length);
    sheet.getRow(2).height = 60;
    sheet.addRow(section.columns);
    for (const row of section.rows)
      sheet.addRow(
        section.columns.map((c) => reportDate(String(row[c] ?? ""))),
      );
    sheet.views = [{ state: "frozen", ySplit: 3 }];
    sheet.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: Math.max(3, sheet.rowCount), column: section.columns.length },
    };
    sheet.getRow(3).font = { bold: true };
    sheet.eachRow((row) => {
      row.alignment = { wrapText: true, vertical: "top" };
    });
    summary.addRow([section.title, section.rows.length]);
  }
  summary.getRow(1).font = { bold: true, size: 18 };
  summary.eachRow((row) => {
    row.alignment = { wrapText: true, vertical: "top" };
  });
  summary.getRow(5).height = 55;
  return book;
}
export async function downloadProgressExcel(
  report: ProgressReport,
  title: string,
  workspace: string,
  signal?: AbortSignal,
) {
  const book = await buildProgressWorkbook(report, title, workspace);
  if (signal?.aborted) return;
  const buffer = await book.xlsx.writeBuffer();
  if (signal?.aborted) return;
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(buffer)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `flow-progress-report-${report.from}-${report.to}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
