import { useEffect, useId, useMemo, useState } from "react";
import { Pencil, Plus, Presentation, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useSessionListState } from "@/hooks/use-session-list-state";
import { useConferenceFilters } from "@/hooks/use-conference-filters";

import {
  CONFERENCE_INTENTS,
  useConferences,
  useCreateConference,
  useCurrentWorkspace,
  useDeleteConference,
  useMe,
  useUpdateConference,
  useTrackEvent,
  type ApiConference,
} from "@/api/hooks";
import {
  ConferenceSubmissionDialog,
  type ConferenceSubmissionInput,
} from "@/components/dashboard/conference-submission-dialog";
import { ColumnVisibilityMenu } from "@/components/dashboard/column-visibility-menu";
import { MultiSelectFilter } from "@/components/dashboard/multi-select-filter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import {
  conferenceTypeBadgeClass as typeBadgeClass,
  conferenceUrgencyClass as urgencyClass,
  conferenceUrgencyLabel as urgencyLabel,
  formatConferenceDate as formatDate,
  formatConferenceDateRange as formatConferenceDates,
  matchesConferenceDeadline as matchesDeadline,
  matchesEventFilter,
  matchesIntentFilter,
} from "@/lib/conference-format";
import { cn } from "@/lib/utils";
import { paperDisplayTitle } from "@/lib/paper-title";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { SearchInput } from "@/components/shared/search-input";
import { SortableHeader } from "@/components/shared/sortable-header";
import { ConferenceNotesPreview } from "@/components/dashboard/conference-notes-preview";
import { EventCountdown } from "@/components/conferences/event-countdown";

const CONFERENCE_COLUMNS = [
  { id: "conference", label: "Event" },
  { id: "submissionDue", label: "Submission Due" },
  { id: "conferenceDates", label: "Event Dates" },
  { id: "type", label: "Type" },
  { id: "intent", label: "Intent" },
  { id: "linkedProjects", label: "Linked Projects or Papers" },
] as const;

type SortColumn = (typeof CONFERENCE_COLUMNS)[number]["id"];
type SortDirection = "asc" | "desc";
const SORT_HINTS: Record<SortColumn, Record<SortDirection, string>> = {
  conference: { asc: "A–Z", desc: "Z–A" },
  submissionDue: { asc: "Soonest first", desc: "Latest first" },
  conferenceDates: { asc: "Soonest first", desc: "Latest first" },
  type: { asc: "A–Z", desc: "Z–A" },
  intent: { asc: "Conference order*", desc: "Reverse order*" },
  linkedProjects: { asc: "A–Z", desc: "Z–A" },
};
const SORT_HINT_CLASS = "whitespace-nowrap text-[10px] font-normal normal-case text-muted-foreground";
const DEFAULT_SORT_COLUMN: SortColumn = "submissionDue";
const ACTIONS_COLUMN = { id: "actions", label: "Actions" } as const;
const textOrder = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

function isSortColumn(value: string): value is SortColumn {
  return CONFERENCE_COLUMNS.some((column) => column.id === value);
}

function IntentSortHint({ direction }: { direction: SortDirection }) {
  const orderId = useId();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            SORT_HINT_CLASS,
            "cursor-help rounded-sm underline decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          {SORT_HINTS.intent[direction]}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" aria-describedby={orderId} className="max-w-xs">
        <DropdownMenuLabel id={orderId} className="font-normal text-foreground">
          {CONFERENCE_INTENTS.join(" → ")}
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type UpcomingSubmission = NonNullable<ApiConference["upcomingSubmissions"]>[number];

/**
 * One deadline: an event's own submission deadline, or the deadline of one
 * submission to it that has its own (such as a PDW due later than papers).
 */
interface DeadlineRow {
  key: string;
  conference: ApiConference;
  submission: UpcomingSubmission | null;
  due: string | null;
  daysRemaining: number | null;
  pending: boolean;
  submissionType: string | null;
  intents: ApiConference["intents"];
}

function deadlineRows(conference: ApiConference, includeEvent = false): DeadlineRow[] {
  const intents = CONFERENCE_INTENTS.filter((intent) =>
    conference.intents.includes(intent),
  );
  const submissions = conference.upcomingSubmissions ?? [];
  const submissionRows = submissions.map((submission) => ({
    key: `submission:${submission.id}`,
    conference,
    submission,
    due: submission.submissionDue,
    daysRemaining: submission.daysRemaining,
    pending: true,
    submissionType: submission.submissionType,
    intents,
  }));
  // An event with no deadline of its own is still listed, unless its
  // submissions already give it deadlines.
  const eventRow =
    includeEvent || conference.submissionDue || submissionRows.length === 0
      ? [
          {
            key: `event:${conference.id}`,
            conference,
            submission: null,
            due: conference.submissionDue,
            daysRemaining: conference.daysRemaining,
            pending: conference.submissionDeadlinePending !== false,
            submissionType: conference.submissionType,
            intents,
          },
        ]
      : [];
  return [...eventRow, ...submissionRows];
}

function submissionHref(submission: UpcomingSubmission) {
  if (submission.moduleId) return `/modules/${submission.moduleId}`;
  if (submission.projectId) return `/projects/${submission.projectId}`;
  return null;
}

function linkedLabels({ conference, submission }: DeadlineRow): string[] {
  if (submission) {
    return submissionHref(submission) ? [submission.displayId ?? submission.name] : [];
  }
  return [
    ...conference.projects.map((project) => project.displayId ?? project.title),
    ...(conference.papers ?? []).map((paper) => paper.displayId ?? paperDisplayTitle(paper)),
  ];
}

function compareValues<T>(
  left: T | null,
  right: T | null,
  direction: SortDirection,
  compare: (left: T, right: T) => number,
): number {
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  return compare(left, right) * (direction === "asc" ? 1 : -1);
}

function compareLists<T>(
  left: readonly T[],
  right: readonly T[],
  direction: SortDirection,
  compare: (left: T, right: T) => number,
): number {
  return compareValues(left.length ? left : null, right.length ? right : null, direction, (a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const order = compare(a[i]!, b[i]!);
      if (order !== 0) return order;
    }
    return a.length - b.length;
  });
}

function compareColumn(a: DeadlineRow, b: DeadlineRow, column: SortColumn, direction: SortDirection): number {
  switch (column) {
    case "conference": {
      const order = compareValues(a.conference.name, b.conference.name, direction, textOrder.compare);
      if (order !== 0) return order;
      // Keep each event and its submissions together, even when event names match.
      if (a.conference.id !== b.conference.id) return a.conference.id.localeCompare(b.conference.id);
      if (!a.submission) return b.submission ? -1 : 0;
      if (!b.submission) return 1;
      return compareValues(a.submission.name, b.submission.name, direction, textOrder.compare);
    }
    case "submissionDue":
      return compareValues(a.due, b.due, direction, textOrder.compare);
    case "conferenceDates":
      return compareValues(
        a.conference.startDate ?? a.conference.endDate,
        b.conference.startDate ?? b.conference.endDate,
        direction,
        textOrder.compare,
      );
    case "type":
      return compareValues(a.submissionType, b.submissionType, direction, textOrder.compare);
    case "intent":
      return compareLists(a.intents, b.intents, direction, (left, right) =>
        CONFERENCE_INTENTS.indexOf(left) - CONFERENCE_INTENTS.indexOf(right),
      );
    case "linkedProjects":
      return compareLists(linkedLabels(a), linkedLabels(b), direction, textOrder.compare);
  }
}

export function ConferenceSubmissionsTable({
  showPast = false,
  dashboardView = false,
  hideCreateButton = false,
}: {
  showPast?: boolean;
  dashboardView?: boolean;
  hideCreateButton?: boolean;
}) {
  const preferenceKey = `${
    dashboardView ? "dashboard-conferences" : "conference-table"
  }:${showPast ? "past" : "upcoming"}`;
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const [page, setPage] = useState(1);
  const now = new Date();
  const dashboardDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const conferencesQuery = useConferences(tenantId, page, true,
    dashboardView && !showPast ? { dashboardDate } : undefined);
  const conferences = conferencesQuery.data?.data;
  const paginationMeta = conferencesQuery.data?.meta;
  const meQuery = useMe();
  const createConference = useCreateConference(tenantId);
  const updateConference = useUpdateConference(tenantId);
  const deleteConference = useDeleteConference(tenantId);
  const trackEvent = useTrackEvent(tenantId);
  const [search, setSearch] = useSessionListState<string>(
    meQuery.data?.id,
    tenantId,
    `${preferenceKey}:search`,
    "",
  );

  const filters = useConferenceFilters(
    meQuery.data?.id, tenantId, preferenceKey, showPast,
  );
  const {
    event: { selected: eventTypes },
    type: { selected: types },
    intent: { selected: intents },
    deadline: { selected: deadlines },
  } = filters;
  const [savedSortColumn, setSortColumn] = useSessionListState<string>(
    meQuery.data?.id,
    tenantId,
    `${preferenceKey}:sort-column`,
    DEFAULT_SORT_COLUMN,
  );
  const [savedSortDirection, setSortDirection] = useSessionListState<string>(
    meQuery.data?.id,
    tenantId,
    `${preferenceKey}:sort-direction`,
    "asc",
  );
  useEffect(() => {
    setPage(1);
  }, [meQuery.data?.id, tenantId, preferenceKey, search, types, eventTypes, intents, deadlines]);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingConference, setEditingConference] =
    useState<ApiConference | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const availableColumns = dashboardView
    ? CONFERENCE_COLUMNS
    : [...CONFERENCE_COLUMNS, ACTIONS_COLUMN];
  const columns = useColumnVisibility(
    availableColumns.map((column) => column.id),
    "conferences",
  );
  const validSort =
    isSortColumn(savedSortColumn) &&
    columns.isColumnVisible(savedSortColumn) &&
    (savedSortDirection === "asc" || savedSortDirection === "desc");
  const sortColumn = validSort ? savedSortColumn : DEFAULT_SORT_COLUMN;
  const sortDirection = validSort ? savedSortDirection : "asc";

  function handleSort(column: SortColumn) {
    setSortColumn(column);
    setSortDirection(column === sortColumn && sortDirection === "asc" ? "desc" : "asc");
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (conferences ?? [])
      .flatMap((conference) => deadlineRows(conference, dashboardView))
      .filter((row) => {
        const conference = row.conference;
        if (!showPast && (!dashboardView || row.submission) && row.daysRemaining !== null && row.daysRemaining < 0)
          return false;
        if (types.size > 0 && !types.has(row.submissionType ?? "")) return false;
        if (!matchesEventFilter(conference.eventType, eventTypes)) return false;
        if (!matchesIntentFilter(conference.intents, intents)) return false;
        if (!matchesDeadline(row.daysRemaining, deadlines)) return false;
        return (
          !query ||
          conference.name.toLowerCase().includes(query) ||
          conference.acronym?.toLowerCase().includes(query) ||
          conference.location?.toLowerCase().includes(query) ||
          row.submission?.name.toLowerCase().includes(query) ||
          conference.projects.some((project) =>
            project.title.toLowerCase().includes(query),
          ) ||
          (conference.papers ?? []).some((paper) =>
            paperDisplayTitle(paper).toLowerCase().includes(query),
          )
        );
      })
      .sort((a, b) =>
        compareColumn(a, b, sortColumn, sortDirection) ||
        compareValues(a.due, b.due, "asc", textOrder.compare) ||
        textOrder.compare(a.conference.name, b.conference.name) ||
        a.key.localeCompare(b.key),
      );
  }, [conferences, deadlines, eventTypes, intents, search, showPast, dashboardView, sortColumn, sortDirection, types]);

  const hasActiveFilters =
    search !== "" || types.size > 0 || eventTypes.size > 0 || intents.size > 0 || deadlines.size > 0;

  async function create(input: ConferenceSubmissionInput) {
    await createConference.mutateAsync(input);
    trackEvent({ name: "conference_created" });
  }

  async function update(input: ConferenceSubmissionInput) {
    if (!editingConference) return;
    await updateConference.mutateAsync({
      conferenceId: editingConference.id,
      input,
    });
    setEditingConference(null);
  }

  async function remove(conference: ApiConference) {
    if (
      !window.confirm(
        `Delete "${conference.name}"? This action cannot be undone.`,
      )
    )
      return;
    setActionError(null);
    try {
      await deleteConference.mutateAsync(conference.id);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "The conference could not be deleted.",
      );
    }
  }

  const isLoading =
    workspace.isPending || conferencesQuery.isPending || meQuery.isPending;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b border-primary/10 bg-gradient-to-r from-accent/60 via-card/80 to-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Presentation className="h-4 w-4 text-cyan-600" />
              {showPast
                ? "Submission Deadlines"
                : dashboardView ? "Upcoming Conferences & Deadlines" : "Upcoming Submission Deadlines"}
            </CardTitle>
            <CardDescription>
              {dashboardView && !showPast ? "Events in the next 12 months stay here until they end, even after submissions close. " : null}
              Deadlines for conferences, workshops, seminars, special issue
              calls and more, including each submission&apos;s own deadline.
            </CardDescription>
          </div>
          {dashboardView || hideCreateButton ? null : (
            <Button onClick={() => setIsCreateOpen(true)} disabled={isLoading}>
              <Plus /> Add Event
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
            clearLabel="Clear conference search"
            placeholder="Search conference, project, or location…"
            className="sm:max-w-xs"
          />
          <MultiSelectFilter {...filters.event} label="Event type" pluralLabel="events" triggerClassName="sm:min-w-48" />
          <MultiSelectFilter {...filters.type} label="Type" pluralLabel="types" triggerClassName="sm:min-w-40" />
          <MultiSelectFilter {...filters.intent} label="Intent" pluralLabel="intents" triggerClassName="sm:min-w-40" />
          <MultiSelectFilter {...filters.deadline} label="Deadline" pluralLabel="deadlines" triggerClassName="sm:min-w-40" />
          <ColumnVisibilityMenu
            columns={availableColumns}
            visibleColumns={columns.visibleColumns}
            onToggle={columns.toggleColumn}
          />
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                filters.type.onClear();
                filters.event.onClear();
                filters.intent.onClear();
                filters.deadline.onClear();
              }}
              className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Clear filters
            </button>
          ) : null}
        </div>
        {actionError ? (
          <p role="alert" className="text-sm text-destructive">
            {actionError}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="pt-[var(--card-padding)]">
        <Table>
          <TableHeader>
            <TableRow>
              {CONFERENCE_COLUMNS.filter(({ id }) => columns.isColumnVisible(id)).map(({ id, label }) => (
                <TableHead
                  key={id}
                  aria-label={label}
                  aria-sort={id === sortColumn
                    ? sortDirection === "asc" ? "ascending" : "descending"
                    : "none"}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <SortableHeader
                      column={id}
                      label={label}
                      sortColumn={sortColumn}
                      sortDirection={sortDirection}
                      onSort={handleSort}
                    />
                    {id === sortColumn && (
                      id === "intent" ? (
                        <IntentSortHint direction={sortDirection} />
                      ) : (
                        <span className={SORT_HINT_CLASS}>{SORT_HINTS[id][sortDirection]}</span>
                      )
                    )}
                  </div>
                </TableHead>
              ))}
              {columns.isColumnVisible("actions") ? (
                <TableHead className="text-right">Actions</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell
                  colSpan={columns.visibleColumns.size}
                  className="h-24 text-center text-muted-foreground"
                >
                  Loading deadlines…
                </TableCell>
              </TableRow>
            ) : conferencesQuery.isError ? (
              <TableRow>
                <TableCell
                  colSpan={columns.visibleColumns.size}
                  className="h-24 text-center text-destructive"
                >
                  {conferencesQuery.error.message}
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.visibleColumns.size}
                  className="h-24 text-center text-muted-foreground"
                >
                  No deadlines match the current filters.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((deadlineRow) => {
                const row = deadlineRow.conference;
                const submission = deadlineRow.submission;
                const canManage = row.ownerUserId === meQuery.data?.id;
                const eventType = row.eventType ?? "Conference";
                const href = submission ? submissionHref(submission) : null;
                return (
                  <TableRow key={deadlineRow.key}>
                    {columns.isColumnVisible("conference") ? (
                      <TableCell>
                        <div className="flex items-center gap-3">
                          {row.acronym ? (
                            <span className="flex h-9 min-w-9 items-center justify-center rounded-md bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
                              {row.acronym}
                            </span>
                          ) : null}
                          <div className="flex min-w-0 flex-col">
                            <Link
                              to={`/conferences/${row.id}`}
                              className="font-semibold hover:text-primary hover:underline"
                            >
                              {row.name}
                            </Link>
                            {submission ? (
                              <span className="text-xs font-medium text-foreground">
                                <span aria-hidden="true">↳ </span>
                                <span className="sr-only">Submission: </span>
                                {submission.name}
                              </span>
                            ) : null}
                            <span className="text-xs text-muted-foreground">
                              {[
                                eventType === "Conference" ? null : eventType,
                                row.location,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </span>
                            <ConferenceNotesPreview notes={row.notes} />
                          </div>
                        </div>
                      </TableCell>
                    ) : null}
                    {columns.isColumnVisible("submissionDue") ? (
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">
                            {formatDate(deadlineRow.due)}
                          </span>
                          <span
                            className={cn(
                              "text-xs",
                              urgencyClass(
                                deadlineRow.daysRemaining,
                                deadlineRow.pending,
                              ),
                            )}
                          >
                            {urgencyLabel(
                              deadlineRow.daysRemaining,
                              deadlineRow.pending,
                            )}
                          </span>
                        </div>
                      </TableCell>
                    ) : null}
                    {columns.isColumnVisible("conferenceDates") ? (
                      <TableCell className="text-muted-foreground">
                        {formatConferenceDates(row.startDate, row.endDate)}
                        <EventCountdown startDate={row.startDate} />
                        {row.preparationDate ? (
                          <p className="mt-1 text-xs">Preparation: {formatDate(row.preparationDate)}</p>
                        ) : null}
                      </TableCell>
                    ) : null}
                    {columns.isColumnVisible("type") ? (
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={typeBadgeClass(deadlineRow.submissionType)}
                        >
                          {deadlineRow.submissionType ?? "—"}
                        </Badge>
                      </TableCell>
                    ) : null}
                    {columns.isColumnVisible("intent") ? (
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {deadlineRow.intents.length > 0 ? (
                            deadlineRow.intents.map((intent) => (
                              <Badge key={intent} variant="secondary">
                                {intent}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </div>
                      </TableCell>
                    ) : null}
                    {columns.isColumnVisible("linkedProjects") ? (
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {submission ? (
                            href ? (
                              <Link
                                to={href}
                                className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary ring-1 ring-inset ring-primary/15 hover:bg-primary/15 hover:underline"
                              >
                                {submission.displayId ?? submission.name}
                              </Link>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                —
                              </span>
                            )
                          ) : row.projects.length === 0 &&
                          (row.papers ?? []).length === 0 ? (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          ) : (
                            <>
                              {row.projects.map((project) => (
                                <Link
                                  key={`project:${project.id}`}
                                  to={`/projects/${project.id}`}
                                  className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary ring-1 ring-inset ring-primary/15 hover:bg-primary/15 hover:underline"
                                >
                                  {project.displayId ?? project.title}
                                </Link>
                              ))}
                              {(row.papers ?? []).map((paper) => (
                                <Link
                                  key={`paper:${paper.id}`}
                                  to={`/modules/${paper.id}`}
                                  className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary ring-1 ring-inset ring-primary/15 hover:bg-primary/15 hover:underline"
                                >
                                  {paper.displayId ?? paperDisplayTitle(paper)}
                                </Link>
                              ))}
                            </>
                          )}
                        </div>
                      </TableCell>
                    ) : null}
                    {columns.isColumnVisible("actions") ? (
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          {submission ? null : canManage ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Edit ${row.name}`}
                                onClick={() => setEditingConference(row)}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="text-destructive hover:text-destructive"
                                aria-label={`Delete ${row.name}`}
                                onClick={() => void remove(row)}
                              >
                                <Trash2 />
                              </Button>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              View only
                            </span>
                          )}
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        {!dashboardView && paginationMeta ? (
          <div className="mt-4">
            <PaginationControls
              page={paginationMeta.page}
              pageSize={paginationMeta.pageSize}
              totalItems={paginationMeta.totalItems}
              totalPages={paginationMeta.totalPages}
              isPending={conferencesQuery.isFetching}
              onPageChange={setPage}
            />
          </div>
        ) : null}
      </CardContent>
      <ConferenceSubmissionDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        tenantId={tenantId}
        onSave={create}
      />
      <ConferenceSubmissionDialog
        open={editingConference !== null}
        onOpenChange={(open) => {
          if (!open) setEditingConference(null);
        }}
        tenantId={tenantId}
        conference={editingConference}
        onSave={update}
      />
    </Card>
  );
}
