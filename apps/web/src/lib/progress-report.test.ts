import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticatedJson } from "@/api/client";
import {
  buildProgressReportHtml,
  fetchProgressReport,
  type ProgressReport,
} from "./progress-report";
import { buildProgressWorkbook } from "./progress-report-excel";
vi.mock("@/api/client", () => ({ authenticatedJson: vi.fn() }));
const report: ProgressReport = {
  from: "2026-01-01",
  to: "2026-12-04",
  generatedAt: "2026-12-04T01:00:00Z",
  timeZone: "Australia/Sydney",
  sections: [
    {
      id: "papers",
      title: "Papers",
      description: "Current status, not a complete history.",
      columns: ["Paper", "Status", "Date"],
      rows: [
        {
          Paper: "<script>alert(1)</script>",
          Status: "Active",
          Date: "2026-12-04",
        },
        { Paper: "=1+1", Status: null, Date: null },
      ],
    },
  ],
};
beforeEach(() => vi.clearAllMocks());
describe("Progress report output", () => {
  it("fetches only selected sections for the requested workspace and exact date range", async () => {
    vi.mocked(authenticatedJson).mockResolvedValue(report);
    const signal = new AbortController().signal;
    await fetchProgressReport(
      "workspace",
      "2026-01-01",
      "2026-12-04",
      ["papers"],
      signal,
    );
    expect(authenticatedJson).toHaveBeenCalledWith(
      "/api/v1/tenant/workspace/progress-report?from=2026-01-01&to=2026-12-04&sections=papers",
      { signal },
    );
  });
  it("rejects missing sections instead of exporting an incomplete report", async () => {
    vi.mocked(authenticatedJson).mockResolvedValue({ ...report, sections: [] });
    await expect(
      fetchProgressReport("workspace", report.from, report.to, ["papers"]),
    ).rejects.toThrow("incomplete");
  });
  it("escapes user-entered text in the printable document and uses UK/Australian dates", () => {
    const html = buildProgressReportHtml(
      report,
      "Review <test>",
      "Workspace <img src=x>",
    );
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("04/12/2026");
    expect(html).toContain("Workspace &lt;img src=x&gt;");
    expect(html).toContain("Current status, not a complete history.");
    expect(html).toContain("Papers (2)");
  });
  it("writes every record to Excel with text kept as text, not executable formulas", async () => {
    const workbook = await buildProgressWorkbook(
      report,
      "Performance review",
      "Workspace",
    );
    const sheet = workbook.getWorksheet("Papers")!;
    expect(sheet.getRow(3).values).toEqual([
      undefined,
      "Paper",
      "Status",
      "Date",
    ]);
    expect(sheet.getCell("A5").value).toBe("=1+1");
    expect(sheet.getCell("C4").value).toBe("04/12/2026");
    expect(sheet.getCell("A2").value).toBe(report.sections[0].description);
    const bytes = await workbook.xlsx.writeBuffer();
    expect(bytes.byteLength).toBeGreaterThan(1000);
  }, 20_000);
});
