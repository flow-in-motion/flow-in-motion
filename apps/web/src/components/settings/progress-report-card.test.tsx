import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProgressReportCard } from "./progress-report-card";
import {
  fetchProgressReport,
  printProgressReport,
} from "@/lib/progress-report";
vi.mock("@/lib/progress-report", async () => {
  const actual = await vi.importActual<typeof import("@/lib/progress-report")>(
    "@/lib/progress-report",
  );
  return {
    ...actual,
    fetchProgressReport: vi.fn(),
    printProgressReport: vi.fn(),
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchProgressReport).mockImplementation(
    async (_tenant, from, to, sections) => ({
      from,
      to,
      generatedAt: "2026-12-04T01:00:00Z",
      timeZone: "Australia/Sydney",
      sections: sections.map((id) => ({
        id,
        title: id,
        description: "Current values",
        columns: ["Title"],
        rows: [{ Title: "Saved work" }],
      })),
    }),
  );
});
describe("On-demand progress report controls", () => {
  it("makes no request until explicitly generated, and passes section/date choices", async () => {
    render(
      <ProgressReportCard tenantId="tenant" workspaceName="Sample workspace" />,
    );
    expect(fetchProgressReport).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "01/02/2026" },
    });
    fireEvent.change(screen.getByLabelText("To"), {
      target: { value: "30/11/2026" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Service" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate report" }));
    await screen.findByRole("region", { name: "Report preview" });
    expect(fetchProgressReport).toHaveBeenCalledWith(
      "tenant",
      "2026-02-01",
      "2026-11-30",
      expect.not.arrayContaining(["service"]),
      expect.any(AbortSignal),
    );
    expect(
      screen.getByRole("button", { name: "Download Excel" }),
    ).toBeEnabled();
  });
  it("clears a stale preview when dates or sections change", async () => {
    render(<ProgressReportCard tenantId="tenant" workspaceName="Workspace" />);
    fireEvent.click(screen.getByRole("button", { name: "Generate report" }));
    await screen.findByRole("region", { name: "Report preview" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Notes" }));
    expect(
      screen.queryByRole("region", { name: "Report preview" }),
    ).not.toBeInTheDocument();
    expect(fetchProgressReport).toHaveBeenCalledTimes(1);
  });
  it("does not generate an invalid reversed date range", () => {
    render(<ProgressReportCard tenantId="tenant" workspaceName="Workspace" />);
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "01/01/2027" },
    });
    fireEvent.change(screen.getByLabelText("To"), {
      target: { value: "31/12/2026" },
    });
    expect(
      screen.getByRole("button", { name: "Generate report" }),
    ).toBeDisabled();
  });
  it("reports a blocked print window without discarding the preview", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    render(<ProgressReportCard tenantId="tenant" workspaceName="Workspace" />);
    fireEvent.click(screen.getByRole("button", { name: "Generate report" }));
    await screen.findByRole("region", { name: "Report preview" });
    fireEvent.click(
      screen.getByRole("button", { name: "Print / Save as PDF" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Allow pop-ups"),
    );
    expect(printProgressReport).not.toHaveBeenCalled();
    expect(
      screen.getByRole("region", { name: "Report preview" }),
    ).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
