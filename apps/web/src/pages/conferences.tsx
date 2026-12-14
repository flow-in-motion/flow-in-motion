import { useState } from "react";
import { Pencil, Presentation, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useSessionListState } from "@/hooks/use-session-list-state";
import { useConferenceFilters } from "@/hooks/use-conference-filters";
import { useListSearch } from "@/hooks/use-list-search";

import {
  useConferences,
  useCreateConference,
  useCurrentWorkspace,
  useDeleteConference,
  useMe,
  useUpdateConference,
  useTrackEvent,
  type ApiConference,
} from "@/api/hooks";
import { ColumnVisibilityMenu } from "@/components/dashboard/column-visibility-menu";
import { MultiSelectFilter } from "@/components/dashboard/multi-select-filter";
import {
  ConferenceSubmissionDialog,
  type ConferenceSubmissionInput,
} from "@/components/dashboard/conference-submission-dialog";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { SearchInput } from "@/components/shared/search-input";
import { SortableHeader } from "@/components/shared/sortable-header";
import { PageHeading } from "@/components/typography/heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import {
  conferenceTypeBadgeClass,
  conferenceUrgencyClass,
  conferenceUrgencyLabel,
  formatConferenceDate,
  formatConferenceDateRange,
  UNSET_CONFERENCE_INTENT,
} from "@/lib/conference-format";
import { cn } from "@/lib/utils";
import { paperDisplayTitle } from "@/lib/paper-title";
import { getSortHint } from "@/lib/sort-hints";
import { ConferenceNotesPreview } from "@/components/dashboard/conference-notes-preview";
import { EventCountdown } from "@/components/conferences/event-countdown";
import { localDateKey } from "@/lib/task-due-filter";

const CONFERENCE_COLUMNS = [
  { id: "conference", label: "Conference", width: "minmax(260px,2fr)", hintKind: "text" },
  { id: "eventType", label: "Event", width: "150px", hintKind: "text" },
  { id: "submissionDue", label: "Submission Due", width: "150px", hintKind: "due" },
  { id: "conferenceDates", label: "Event Dates", width: "180px", hintKind: "due" },
  { id: "type", label: "Type", width: "120px", hintKind: "text" },
  { id: "intent", label: "Intent", width: "150px", hintKind: "order" },
  {
    id: "linkedProjects",
    label: "Linked Projects/Papers",
    width: "minmax(200px,1.3fr)",
    hintKind: "count",
  },
] as const;

type SortColumn = (typeof CONFERENCE_COLUMNS)[number]["id"];
type SortDirection = "asc" | "desc";

const DEADLINE_PARAMS = {
  "This week": "week",
  "This month": "month",
  Later: "later",
  Past: "past",
} as const;
const PAGE_SEARCH_LIMIT = 200;

export default function ConferencesPage() {
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const meQuery = useMe();
  const createConference = useCreateConference(tenantId);
  const updateConference = useUpdateConference(tenantId);
  const deleteConference = useDeleteConference(tenantId);
  const trackEvent = useTrackEvent(tenantId);

  const { page, setPage, search, setSearch, clearSearch, requestSearch } =
    useListSearch({
      userId: meQuery.data?.id,
      workspaceId: tenantId,
      preferenceKey: "conferences",
    });
  const [pageSize, setPageSize] = useSessionListState<number | "all">(
    meQuery.data?.id,
    tenantId,
    "conferences:page-size",
    20,
  );
  const filters = useConferenceFilters(
    meQuery.data?.id,
    tenantId,
    "conferences",
  );
  const {
    event: { selected: eventTypes },
    type: { selected: types },
    intent: { selected: intents },
    deadline: { selected: deadlines },
  } = filters;
  const [sortColumn, setSortColumn] = useSessionListState<SortColumn>(
    meQuery.data?.id,
    tenantId,
    "conferences:sort-column",
    "submissionDue",
  );
  const [sortDirection, setSortDirection] = useSessionListState<SortDirection>(
    meQuery.data?.id,
    tenantId,
    "conferences:sort-direction",
    "asc",
  );
  const conferencesQuery = useConferences(tenantId, page, !meQuery.isPending, {
    sortBy: sortColumn,
    sortDirection,
    today: localDateKey(new Date()),
    eventTypes: [...eventTypes],
    types: [...types],
    intents: [...intents].map((intent) =>
      intent === UNSET_CONFERENCE_INTENT ? "none" : intent,
    ),
    deadlines: Object.entries(DEADLINE_PARAMS)
      .filter(([label]) => deadlines.has(label))
      .map(([, value]) => value),
    pageSearch: requestSearch.slice(0, PAGE_SEARCH_LIMIT),
    pageSize,
  });
  const conferences = conferencesQuery.data?.data ?? [];
  const paginationMeta = conferencesQuery.data?.meta;

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingConference, setEditingConference] =
    useState<ApiConference | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const columns = useColumnVisibility(
    CONFERENCE_COLUMNS.map((column) => column.id),
    "conferences",
  );
  const gridTemplate = CONFERENCE_COLUMNS.filter((column) =>
    columns.visibleColumns.has(column.id),
  )
    .map((column) => column.width)
    .join(" ");

  function handleSort(column: SortColumn) {
    setPage(1);
    if (column === sortColumn) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  }

  const hasActiveFilters =
    search !== "" ||
    types.size > 0 ||
    eventTypes.size > 0 ||
    intents.size > 0 ||
    deadlines.size > 0;

  function clearFilters() {
    clearSearch();
    filters.type.onClear();
    filters.event.onClear();
    filters.intent.onClear();
    filters.deadline.onClear();
  }

  function resetPageOnChange<Args extends unknown[]>(
    change: (...args: Args) => void,
  ) {
    return (...args: Args) => {
      setPage(1);
      change(...args);
    };
  }

  async function handleCreateConference(input: ConferenceSubmissionInput) {
    await createConference.mutateAsync(input);
    trackEvent({ name: "conference_created" });
  }

  async function handleUpdateConference(input: ConferenceSubmissionInput) {
    if (!editingConference) return;
    await updateConference.mutateAsync({
      conferenceId: editingConference.id,
      input,
    });
    setEditingConference(null);
  }

  async function handleDeleteConference(conference: ApiConference) {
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

  if (workspace.isPending || meQuery.isPending) {
    return <LoadingState title="Loading conferences" layout="list" />;
  }

  return (
    <div className="page-stack">
      <PageHeading
        icon={Presentation}
        tone="rose"
        eyebrow="Dissemination"
        title="Conferences/Events"
        description="Manage conference deadlines, event dates, submission types, and linked research projects."
        actions={
          <Button onClick={() => setIsCreateOpen(true)}>Add Event</Button>
        }
      />

      <ConferenceSubmissionDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        tenantId={tenantId}
        onSave={handleCreateConference}
      />
      <ConferenceSubmissionDialog
        open={editingConference !== null}
        onOpenChange={(open) => {
          if (!open) setEditingConference(null);
        }}
        tenantId={tenantId}
        conference={editingConference}
        onSave={handleUpdateConference}
      />

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>{actionError}</span>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => setActionError(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="surface-toolbar flex flex-wrap items-center gap-3">
        <SearchInput
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={clearSearch}
          maxLength={PAGE_SEARCH_LIMIT}
          clearLabel="Clear conference search"
          placeholder="Search conference, project, or location…"
          className="sm:max-w-xs"
        />
        <MultiSelectFilter
          {...filters.event}
          onToggle={resetPageOnChange(filters.event.onToggle)}
          onClear={resetPageOnChange(filters.event.onClear)}
          label="Event type"
          pluralLabel="events"
          triggerClassName="sm:min-w-48"
        />
        <MultiSelectFilter
          {...filters.type}
          onToggle={resetPageOnChange(filters.type.onToggle)}
          onClear={resetPageOnChange(filters.type.onClear)}
          label="Type"
          pluralLabel="types"
          triggerClassName="sm:min-w-40"
        />
        <MultiSelectFilter
          {...filters.intent}
          onToggle={resetPageOnChange(filters.intent.onToggle)}
          onClear={resetPageOnChange(filters.intent.onClear)}
          label="Intent"
          pluralLabel="intents"
          triggerClassName="sm:min-w-40"
        />
        <MultiSelectFilter
          {...filters.deadline}
          onToggle={resetPageOnChange(filters.deadline.onToggle)}
          onClear={resetPageOnChange(filters.deadline.onClear)}
          label="Deadline"
          pluralLabel="deadlines"
          triggerClassName="sm:min-w-40"
        />
        <ColumnVisibilityMenu
          columns={CONFERENCE_COLUMNS}
          visibleColumns={columns.visibleColumns}
          onToggle={columns.toggleColumn}
        />
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={clearFilters}
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Clear filters
          </button>
        ) : null}
      </div>

      <div className="overflow-x-auto rounded-lg border bg-card p-2 sm:p-3">
        <div className="min-w-[900px]">
          <div
            className="mb-1 grid gap-4 rounded-md bg-muted/65 px-4 py-3 text-[0.6875rem] font-semibold uppercase tracking-[0.07em] text-muted-foreground"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            {CONFERENCE_COLUMNS.filter((column) =>
              columns.visibleColumns.has(column.id),
            ).map((column) => (
              <SortableHeader
                key={column.id}
                label={column.label}
                column={column.id}
                sortColumn={sortColumn}
                sortDirection={sortDirection}
                onSort={handleSort}
                hint={getSortHint(column.hintKind, sortDirection)}
              />
            ))}
          </div>

          <div className="flex flex-col gap-1">
            {conferencesQuery.isPending ? (
              <p
                role="status"
                className="p-8 text-center text-sm text-muted-foreground"
              >
                Loading conferences…
              </p>
            ) : conferencesQuery.isError ? (
              <ErrorState
                title="Conferences/Events could not be loaded"
                description={conferencesQuery.error.message}
                onRetry={() => void conferencesQuery.refetch()}
              />
            ) : conferences.length === 0 ? (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                No conferences match the current filters.
              </div>
            ) : (
              conferences.map((conference) => {
                const canManage = conference.ownerUserId === meQuery.data?.id;
                return (
                  <div
                    key={conference.id}
                    className="grid items-center gap-4 rounded-md border border-transparent bg-card px-4 py-3.5 transition-colors hover:bg-muted/45"
                    style={{ gridTemplateColumns: gridTemplate }}
                  >
                    {columns.isColumnVisible("conference") ? (
                      <div className="flex items-start gap-3">
                        {conference.acronym ? (
                          <span className="flex h-9 min-w-9 items-center justify-center rounded-md bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
                            {conference.acronym}
                          </span>
                        ) : null}
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <div className="flex items-start gap-2">
                            <Link
                              to={`/conferences/${conference.id}`}
                              className="font-semibold leading-tight text-foreground transition-colors hover:text-primary hover:underline"
                            >
                              {conference.name}
                            </Link>
                            {canManage ? (
                              <>
                                <button
                                  type="button"
                                  aria-label={`Edit ${conference.name}`}
                                  title="Edit conference"
                                  onClick={() =>
                                    setEditingConference(conference)
                                  }
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${conference.name}`}
                                  title="Delete conference"
                                  onClick={() =>
                                    void handleDeleteConference(conference)
                                  }
                                  disabled={deleteConference.isPending}
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : null}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {conference.location ?? "—"}
                          </span>
                          <ConferenceNotesPreview notes={conference.notes} />
                        </div>
                      </div>
                    ) : null}
                    {columns.isColumnVisible("eventType") ? (
                      <span className="text-sm text-muted-foreground">
                        {conference.eventType ?? "Conference"}
                      </span>
                    ) : null}
                    {columns.isColumnVisible("submissionDue") ? (
                      <div className="flex flex-col">
                        <span className="text-sm font-medium">
                          {formatConferenceDate(conference.submissionDue)}
                        </span>
                        <span
                          className={cn(
                            "text-xs",
                            conferenceUrgencyClass(
                              conference.daysRemaining,
                              conference.submissionDeadlinePending,
                            ),
                          )}
                        >
                          {conferenceUrgencyLabel(
                            conference.daysRemaining,
                            conference.submissionDeadlinePending,
                          )}
                        </span>
                      </div>
                    ) : null}
                    {columns.isColumnVisible("conferenceDates") ? (
                      <span className="text-sm text-muted-foreground">
                        {formatConferenceDateRange(
                          conference.startDate,
                          conference.endDate,
                        )}
                        <EventCountdown startDate={conference.startDate} />
                      </span>
                    ) : null}
                    {columns.isColumnVisible("type") ? (
                      <Badge
                        variant="outline"
                        className={conferenceTypeBadgeClass(
                          conference.submissionType,
                        )}
                      >
                        {conference.submissionType ?? "—"}
                      </Badge>
                    ) : null}
                    {columns.isColumnVisible("intent") ? (
                      <div className="flex flex-wrap gap-1">
                        {conference.intents.length > 0 ? (
                          conference.intents.map((intent) => (
                            <Badge key={intent} variant="secondary">
                              {intent}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-sm text-muted-foreground">
                            —
                          </span>
                        )}
                      </div>
                    ) : null}
                    {columns.isColumnVisible("linkedProjects") ? (
                      <div className="flex flex-wrap gap-1">
                        {conference.projects.length === 0 &&
                        (conference.papers ?? []).length === 0 ? (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        ) : (
                          <>
                            {conference.projects.map((project) => (
                              <Link
                                key={`project:${project.id}`}
                                to={`/projects/${project.id}`}
                                className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary ring-1 ring-inset ring-primary/15 hover:bg-primary/15 hover:underline"
                              >
                                {project.displayId ?? project.title}
                              </Link>
                            ))}
                            {(conference.papers ?? []).map((paper) => (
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
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
          <PaginationControls
            page={paginationMeta?.page ?? page}
            pageSize={paginationMeta?.pageSize ?? 20}
            totalItems={paginationMeta?.totalItems ?? 0}
            totalPages={paginationMeta?.totalPages ?? 1}
            isPending={conferencesQuery.isFetching}
            onPageChange={setPage}
            selectedPageSize={pageSize}
            onPageSizeChange={(value) => {
              setPage(1);
              setPageSize(value);
            }}
            showPageSizeWhenEmpty
          />
        </div>
      </div>
    </div>
  );
}
