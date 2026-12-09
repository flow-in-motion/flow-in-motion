import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import {
  useAddPaperTimeEntry,
  useDeleteTimeEntry,
  useLiveTimer,
  usePaperTime,
  useUpdateTimeEntry,
  type ApiTimeEntry,
} from "@/api/time-tracking";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDuration } from "@/lib/time-format";

import { PaperTimeEntryForm } from "./paper-time-entry-form";
import { TimeProgress } from "./time-progress";
import { useTimeEntryEditor } from "./use-time-entry-editor";

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const clockFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

function whenLabel(entry: ApiTimeEntry) {
  const start = new Date(entry.startedAt);
  const day = dayFormat.format(start);
  if (entry.source === "manual") return `${day} · added by hand`;
  if (!entry.endedAt) return `${day} · from ${clockFormat.format(start)}`;
  return `${day} · ${clockFormat.format(start)}–${clockFormat.format(new Date(entry.endedAt))}`;
}

/**
 * Estimated vs logged time on a paper, and the caller's own time entries,
 * which can be added by hand, corrected or deleted. (The paper page header
 * holds the Start timer button.)
 */
export function PaperTimeCard({
  paper,
}: {
  paper: { id: string };
}) {
  const time = usePaperTime(paper.id);
  const live = useLiveTimer();
  const addEntry = useAddPaperTimeEntry(paper.id);
  const updateEntry = useUpdateTimeEntry();
  const deleteEntry = useDeleteTimeEntry();
  const { form, changeForm, closeForm, setDirty } = useTimeEntryEditor(
    addEntry.isPending || updateEntry.isPending,
  );
  const [error, setError] = useState<string | null>(null);

  const running = live.extraSecondsForPaper(paper.id);
  const mine = (time.data?.mySeconds ?? 0) + running;
  const total = (time.data?.totalSeconds ?? 0) + running;
  const entries = time.data?.entries ?? [];

  async function handleDelete(entry: ApiTimeEntry) {
    if (
      !window.confirm(
        `Delete ${formatDuration(entry.durationSeconds)} logged on ${dayFormat.format(new Date(entry.startedAt))}?`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deleteEntry.mutateAsync(entry.id);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Couldn't delete the time. Please try again.",
      );
    }
  }

  return (
    <section aria-labelledby="paper-time-heading">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle id="paper-time-heading">Time</CardTitle>
          <div className="flex flex-wrap items-start gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => changeForm({ mode: "add" })}
              disabled={form?.mode === "add"}
            >
              <Plus /> Add time
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
            Time logged directly on this paper. Time on linked tasks is
            recorded separately.
          </p>
          {time.isError ? (
            <p role="alert" className="text-sm text-destructive">
              Couldn&apos;t load the time on this paper.
            </p>
          ) : (
            <>
              <TimeProgress
                loggedSeconds={total}
                estimateSeconds={null}
              />
              {total !== mine ? (
                <p className="text-xs text-muted-foreground">
                  You: {formatDuration(mine)} · Everyone:{" "}
                  {formatDuration(total)}
                </p>
              ) : null}
            </>
          )}

          {form?.mode === "add" ? (
            <PaperTimeEntryForm
              idPrefix="add-time"
              isSaving={addEntry.isPending}
              onCancel={closeForm}
              onDirtyChange={setDirty}
              onSubmit={async (input) => {
                await addEntry.mutateAsync(input);
                closeForm();
              }}
            />
          ) : null}

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          {time.isPending ? (
            <p className="text-sm text-muted-foreground">Loading time…</p>
          ) : entries.length === 0 && !form ? (
            <p className="text-sm text-muted-foreground">
              No time logged yet. Start the timer while you work, or add time
              by hand.
            </p>
          ) : entries.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                Your time
              </h3>
              <ul className="space-y-2">
                {entries.map((entry) =>
                  form?.mode === "edit" && form.entry.id === entry.id ? (
                    <li key={entry.id}>
                      <PaperTimeEntryForm
                        entry={entry}
                        idPrefix={`edit-time-${entry.id}`}
                        isSaving={updateEntry.isPending}
                        onCancel={closeForm}
                        onDirtyChange={setDirty}
                        onSubmit={async (input) => {
                          await updateEntry.mutateAsync({
                            entryId: entry.id,
                            input,
                          });
                          closeForm();
                        }}
                      />
                    </li>
                  ) : (
                    <li
                      key={entry.id}
                      className="flex items-start justify-between gap-3 rounded-md border border-border bg-card px-3 py-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm">
                          <span className="font-semibold tabular-nums">
                            {formatDuration(
                                                            live.elapsedSecondsFor(
                                                              entry.id,
                                                              entry.durationSeconds,
                                                            ),
                            )}
                          </span>{" "}
                          <span className="text-muted-foreground">
                            {whenLabel(entry)}
                          </span>
                        </p>
                        {entry.note ? (
                          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                            {entry.note}
                          </p>
                        ) : null}
                      </div>
                      {entry.isOpen ? (
                        <Badge variant="outline" className="shrink-0">
                                                    {(
                            live.timers.find(
                              (timer) => timer.id === entry.id,
                            )?.isRunning ?? entry.isRunning
                          )
                            ? "In progress"
                            : "Paused"}
                        </Badge>
                      ) : (
                        <span className="flex shrink-0 items-center">
                          <button
                            type="button"
                            onClick={() => changeForm({ mode: "edit", entry })}
                            aria-label={`Edit time logged ${whenLabel(entry)}`}
                            title="Edit"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(entry)}
                            disabled={deleteEntry.isPending}
                            aria-label={`Delete time logged ${whenLabel(entry)}`}
                            title="Delete"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      )}
                    </li>
                  ),
                )}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
