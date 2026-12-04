import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Printer } from "lucide-react";
import {
  REPORT_SECTION_LABELS,
  fetchProgressReport,
  printProgressReport,
  reportDate,
  type ProgressReport,
  type ReportSectionId,
} from "@/lib/progress-report";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LabeledDateField } from "@/components/shared/labeled-date-field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
function today() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function ProgressReportCard({
  tenantId,
  workspaceName,
}: {
  tenantId: string;
  workspaceName: string;
}) {
  const initial = today();
  const [from, setFrom] = useState(`${initial.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(initial);
  const [purpose, setPurpose] = useState("Research progress report");
  const [selected, setSelected] = useState<ReportSectionId[]>([
    "projects",
    "papers",
    "submissions",
    "conferences",
    "funding",
    "hdr",
    "reviews",
    "service",
  ]);
  const [report, setReport] = useState<ProgressReport | null>(null);
  const [reportTitle, setReportTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
    },
    [],
  );
  function change() {
    setReport(null);
    setError(null);
  }
  async function generate() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const result = await fetchProgressReport(
        tenantId,
        from,
        to,
        selected,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setReport(result);
        setReportTitle(purpose);
      }
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "The report could not be generated.",
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  async function excel() {
    if (!report || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const { downloadProgressExcel } =
        await import("@/lib/progress-report-excel");
      await downloadProgressExcel(
        report,
        reportTitle,
        workspaceName,
        controller.signal,
      );
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "Excel could not be prepared.",
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  async function print() {
    if (!report) return;
    const preview = window.open("", "_blank");
    if (!preview) {
      setError(
        "Allow pop-ups for this site, then try Print / Save as PDF again.",
      );
      return;
    }
    try {
      await printProgressReport(report, reportTitle, workspaceName, preview);
    } catch {
      preview.close();
      setError("The printable report could not be prepared.");
    }
  }
  return (
    <Card id="progress-report">
      <CardHeader>
        <CardTitle>Research progress report</CardTitle>
        <CardDescription>
          Prepare a date-range summary for performance reviews, promotion
          applications or career conversations.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="space-y-1.5 text-sm font-medium">
              Report for
              <select
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={purpose}
                onChange={(e) => {
                  setPurpose(e.target.value);
                  change();
                }}
              >
                {[
                  "Research progress report",
                  "Performance review",
                  "Promotion application",
                  "Career conversation",
                ].map((label) => (
                  <option key={label}>{label}</option>
                ))}
              </select>
            </label>
            <LabeledDateField
              id="report-from"
              label="From"
              value={from}
              onChange={(value) => {
                setFrom(value);
                change();
              }}
            />
            <LabeledDateField
              id="report-to"
              label="To"
              value={to}
              onChange={(value) => {
                setTo(value);
                change();
              }}
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">
              Include sections
            </legend>
            <div className="flex flex-wrap gap-x-5 gap-y-3">
              {(
                Object.entries(REPORT_SECTION_LABELS) as [
                  ReportSectionId,
                  string,
                ][]
              ).map(([id, label]) => (
                <label key={id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.includes(id)}
                    onChange={(e) => {
                      setSelected((values) =>
                        e.target.checked
                          ? [...values, id]
                          : values.filter((v) => v !== id),
                      );
                      change();
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </fieldset>
        <p className="text-xs text-muted-foreground">
          Uses accessible work in {workspaceName}. Current values are a
          snapshot, not a complete activity history. Each section explains its
          date rules. Dates use Australia/Sydney. No research participation or
          platform usage data is included.
        </p>
        <Button
          type="button"
          disabled={busy || !selected.length || !from || !to || to < from}
          onClick={() => void generate()}
        >
          {busy ? "Preparing…" : "Generate report"}
        </Button>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {report ? (
          <section
            className="space-y-5 border-t pt-5"
            aria-label="Report preview"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">{reportTitle}</h3>
                <p className="text-sm text-muted-foreground">
                  {reportDate(report.from)}–{reportDate(report.to)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void print()}
                >
                  <Printer className="h-4 w-4" />
                  Print / Save as PDF
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void excel()}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Download Excel
                </Button>
              </div>
            </div>
            {report.sections.map((section) => (
              <details key={section.id} className="rounded-md border p-4">
                <summary className="cursor-pointer font-medium">
                  {section.title} ({section.rows.length})
                </summary>
                <p className="my-3 text-sm text-muted-foreground">
                  {section.description}
                </p>
                {section.rows.length ? (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {section.columns.map((c) => (
                            <TableHead key={c}>{c}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {section.rows.slice(0, 20).map((row, i) => (
                          <TableRow key={i}>
                            {section.columns.map((c) => (
                              <TableCell key={c}>
                                {reportDate(String(row[c] ?? "—"))}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {section.rows.length > 20 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Preview shows the first 20 records. PDF and Excel
                        include all {section.rows.length}.
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No matching records.
                  </p>
                )}
              </details>
            ))}
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
