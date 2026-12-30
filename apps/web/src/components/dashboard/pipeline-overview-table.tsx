import {
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Maximize2,
  Table2,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useSessionListState } from "@/hooks/use-session-list-state";
import { MultiSelectFilter } from "@/components/dashboard/multi-select-filter";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";

import {
  useCurrentWorkspace,
  useMe,
  useModulePipelineStagePool,
  useModules,
  type ModuleSortField,
  type SortDirection,
  usePaperCurrentlyWithCollaborators,
} from "@/api/hooks";
import {
  PipelineBar,
  PipelineStageRuler,
} from "@/components/dashboard/pipeline-bar";
import { ColumnVisibilityMenu } from "@/components/dashboard/column-visibility-menu";
import { SearchInput } from "@/components/shared/search-input";
import { SORT_HINT_CLASS } from "@/components/shared/sortable-header";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { paperDisplayTitle } from "@/lib/paper-title";
import { buildPaperProgressByStage } from "@/lib/paper-progress";
import { getSortHint, type SortHintKind } from "@/lib/sort-hints";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { CurrentlyWithFilter } from "@/components/modules/currently-with-filter";
import { PaperTimerButton } from "@/components/time-tracking/paper-timer-button";

const PIPELINE_COLUMNS = [
  { id: "timer", label: "Timer" },
  { id: "paper", label: "Paper" },
  { id: "pipeline", label: "Stage Bar" },
  { id: "completion", label: "Progress" },
] as const;

const PAPER_SORT_OPTIONS: readonly { value: ModuleSortField; label: string; hintKind: SortHintKind }[] =
  [
    { value: "dateAdded", label: "Date added", hintKind: "created" },
    { value: "alphabetical", label: "Alphabetical", hintKind: "text" },
    { value: "progress", label: "Progress", hintKind: "number" },
  ];

const PAPER_STATUS_FILTERS = [
  "Active",
  "Stalled",
  "Complete",
] as const;

export function PipelineOverviewTable() {
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const me = useMe();
  const [sortBy, setSortBy] = useSessionListState<ModuleSortField>(
    me.data?.id,
    tenantId,
    "dashboard-papers:sort-by",
    "dateAdded",
  );

  const [sortDirection, setSortDirection] = useSessionListState<SortDirection>(
    me.data?.id,
    tenantId,
    "dashboard-papers:sort-direction",
    "desc",
  );
  const modulesQuery = useModules(tenantId, undefined, 1, true, {
    pageSize: "all",
  });
  const pipelineStagesQuery = useModulePipelineStagePool(tenantId);

  const [search, setSearch] = useSessionListState<string>(
    me.data?.id,
    tenantId,
    "dashboard-papers:search",
    "",
  );

  const [selectedStages, setSelectedStages] = useSessionListState<Set<string>>(
    me.data?.id,
    tenantId,
    "dashboard-papers:stages",
    () => new Set(),
  );

  const [selectedStatuses, setSelectedStatuses] = useSessionListState<
    Set<string>
  >(me.data?.id, tenantId, "dashboard-papers:statuses", () => new Set());
  const columns = useColumnVisibility(
    PIPELINE_COLUMNS.map((column) => column.id),
    "dashboard-pipeline",
  );
  const [selectedCurrentlyWith, setSelectedCurrentlyWith] =
  useSessionListState<Set<string>>(
    me.data?.id,
    tenantId,
    "dashboard-papers:currently-with",
    () => new Set(),
  );

const [selectedCurrentlyWithContacts, setSelectedCurrentlyWithContacts] =
  useSessionListState<Set<string>>(
    me.data?.id,
    tenantId,
    "dashboard-papers:currently-with-contacts",
    () => new Set(),
  );

const [currentlyWithFilterOpen, setCurrentlyWithFilterOpen] = useState(false);

const currentlyWithCollaboratorsQuery = usePaperCurrentlyWithCollaborators(
  tenantId,
  currentlyWithFilterOpen || selectedCurrentlyWithContacts.size > 0,
);

const currentlyWithCollaborators = currentlyWithCollaboratorsQuery.data ?? [];

  const stages = useMemo(
    () =>
      [...(pipelineStagesQuery.data ?? [])]
        .filter((s) => !s.hidden)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [pipelineStagesQuery.data],
  );
  const stageNames = stages.map((s) => s.value);
  const stageFilterOptions = ["All", "Unassigned", ...stageNames];
  const stageIndexByValue = useMemo(() => {
    const map = new Map<string, number>();
    stages.forEach((s, index) => map.set(s.value, index));
    return map;
  }, [stages]);
  const pipelineWidth = `${Math.max(1280, stageNames.length * 128)}px`;

  const progressByStage = useMemo(
    () => buildPaperProgressByStage(stages),
    [stages],
  );

  const paperRows = useMemo(
    () =>
      (modulesQuery.data?.data ?? []).map((paper) => {
        const stageIndex = paper.pipelineStage
          ? stageIndexByValue.get(paper.pipelineStage)
          : undefined;
        return {
          id: paper.id,
          name: paperDisplayTitle(paper),
          createdAt: paper.createdAt ?? "",
          status: paper.status ?? "",
          currentlyWithType: paper.currentlyWithType ?? "",
          assignedToUserId: paper.assignedToUserId ?? null,
          assignedToInvitationId: paper.assignedToInvitationId ?? null,
          stageIndex,
          completion: progressByStage.get(paper.pipelineStage ?? "") ?? 0,
        };
      }),
    [modulesQuery.data?.data, progressByStage, stageIndexByValue],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const selectedCollaborators = (currentlyWithCollaboratorsQuery.data ?? []).filter((contact) =>
      selectedCurrentlyWithContacts.has(contact.id),
    );
    const selectedUserIds = new Set(selectedCollaborators.flatMap((contact) => contact.userIds));
    const selectedInvitationIds = new Set(selectedCollaborators.flatMap((contact) => contact.invitationIds));
    const matching = paperRows.filter((row) => {
      const rowStage =
        row.stageIndex === undefined
          ? "Unassigned"
          : stages[row.stageIndex].value;
      if (selectedStages.size > 0 && !selectedStages.has(rowStage))
        return false;
      if (selectedStatuses.size > 0 && !selectedStatuses.has(row.status))
        return false;
      if (
        (selectedCurrentlyWith.size > 0 ||
          selectedCurrentlyWithContacts.size > 0) &&
        !selectedCurrentlyWith.has(row.currentlyWithType) &&
        !(
          row.currentlyWithType === "collaborator" &&
          ((row.assignedToUserId !== null &&
            selectedUserIds.has(row.assignedToUserId)) ||
            (row.assignedToInvitationId !== null &&
              selectedInvitationIds.has(
                row.assignedToInvitationId,
              )))
        )
      ) {
        return false;
      }
      if (query && !row.name.toLowerCase().includes(query)) return false;
      return true;
    });
    const multiplier = sortDirection === "asc" ? 1 : -1;
    return [...matching].sort((a, b) => {
      const comparison =
        sortBy === "alphabetical"
          ? a.name.localeCompare(b.name, undefined, {
              sensitivity: "base",
              numeric: true,
            })
          : sortBy === "progress"
            ? a.completion - b.completion
            : a.createdAt.localeCompare(b.createdAt);
      return comparison !== 0
        ? comparison * multiplier
        : a.id.localeCompare(b.id) * multiplier;
    });
  }, [
    paperRows,
    search,
    selectedStages,
    selectedStatuses,
    sortBy,
    sortDirection,
    stages,
    selectedCurrentlyWith,
    selectedCurrentlyWithContacts,
    currentlyWithCollaboratorsQuery.data,
  ]);

  const hasActiveFilters =
  search !== "" ||
  selectedStages.size > 0 ||
  selectedStatuses.size > 0 ||
  selectedCurrentlyWith.size > 0 ||
  selectedCurrentlyWithContacts.size > 0;

  function clearFilters() {
    setSearch("");
    setSelectedStages(new Set());
    setSelectedStatuses(new Set());
    setSelectedCurrentlyWith(new Set());
    setSelectedCurrentlyWithContacts(new Set());
  }

  function toggleSelected(
    setter: Dispatch<SetStateAction<Set<string>>>,
    value: string,
  ) {
    setter((current) => {
      const next = new Set(current);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function changeSort(nextSort: ModuleSortField) {
    setSortBy(nextSort);
    setSortDirection(nextSort === "alphabetical" ? "asc" : "desc");
  }

  // Both views reuse these filters and the already-loaded data.
  function renderFilterControls(showExpand = false) {
    const hintKind = PAPER_SORT_OPTIONS.find((option) => option.value === sortBy)?.hintKind ?? "created";
    return (
      <>
        <SearchInput
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={() => setSearch("")}
          clearLabel="Clear pipeline search"
          placeholder="Search paper…"
          className="sm:max-w-xs"
        />
        <MultiSelectFilter
          options={PAPER_STATUS_FILTERS}
          selected={selectedStatuses}
          label="Status"
          pluralLabel="statuses"
          triggerClassName="sm:min-w-40"
          onToggle={(value) => toggleSelected(setSelectedStatuses, value)}
          onClear={() => setSelectedStatuses(new Set())}
        />
        <MultiSelectFilter
          options={stageFilterOptions.slice(1)}
          selected={selectedStages}
          label="Stage"
          pluralLabel="stages"
          triggerClassName="sm:min-w-44"
          onToggle={(value) => toggleSelected(setSelectedStages, value)}
          onClear={() => setSelectedStages(new Set())}
        />
                <CurrentlyWithFilter
          selectedTypes={selectedCurrentlyWith}
          selectedContactIds={selectedCurrentlyWithContacts}
          collaborators={currentlyWithCollaborators}
          isLoading={currentlyWithCollaboratorsQuery.isLoading}
          onOpenChange={setCurrentlyWithFilterOpen}
          onToggleType={(value) => {
            if (value === "collaborator") {
              setSelectedCurrentlyWithContacts(new Set());
            }
            toggleSelected(setSelectedCurrentlyWith, value);
          }}
          onToggleCollaborator={(contactId) => {
            setSelectedCurrentlyWith((current) => {
              const next = new Set(current);
              next.delete("collaborator");
              return next;
            });
            toggleSelected(setSelectedCurrentlyWithContacts, contactId);
          }}
          onClear={() => {
            setSelectedCurrentlyWith(new Set());
            setSelectedCurrentlyWithContacts(new Set());
          }}
        />
        <Select
          value={sortBy}
          onValueChange={(value) => changeSort(value as ModuleSortField)}
        >
          <SelectTrigger className="sm:w-40" aria-label="Sort papers by">
            <SelectValue placeholder="Sort by" />
          </SelectTrigger>
          <SelectContent>
            {PAPER_SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setSortDirection((current) => (current === "asc" ? "desc" : "asc"))
            }
            aria-label={`Reverse sort order (currently ${sortDirection === "asc" ? "ascending" : "descending"})`}
            title="Reverse sort order"
          >
            {sortDirection === "asc" ? (
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
          <span className={SORT_HINT_CLASS}>{getSortHint(hintKind, sortDirection)}</span>
        </div>
        {showExpand ? (
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Enlarge pipeline"
              title="Enlarge pipeline"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DialogTrigger>
        ) : null}
        <ColumnVisibilityMenu
          columns={PIPELINE_COLUMNS}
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
      </>
    );
  }

  function renderPipelineTable(enlarged = false) {
    const failedQueries = [
      modulesQuery,
      pipelineStagesQuery,
      ...(selectedCurrentlyWithContacts.size > 0 ? [currentlyWithCollaboratorsQuery] : []),
    ]
      .filter((query) => query.isError);
    if (failedQueries.length > 0) {
      return <ErrorState
        title="Pipeline could not be loaded"
        onRetry={() => {
          for (const query of failedQueries) void query.refetch();
        }}
      />;
    }
    if (modulesQuery.isPending || pipelineStagesQuery.isPending ||
      (selectedCurrentlyWithContacts.size > 0 && currentlyWithCollaboratorsQuery.isLoading)) {
      return <LoadingState title="Loading pipeline" />;
    }
    return (
      <Table className={enlarged ? "table-fixed" : undefined}>
        <TableHeader>
          <TableRow>
            {columns.isColumnVisible("timer") ? (
              <TableHead
                className="w-16"
                style={enlarged ? { width: "4rem" } : undefined}
              >
                Timer
              </TableHead>
            ) : null}
            {columns.isColumnVisible("paper") ? (
              <TableHead style={enlarged ? { width: "16%" } : undefined}>
                Paper
              </TableHead>
            ) : null}
            {columns.isColumnVisible("pipeline") ? (
              <TableHead
                style={enlarged ? undefined : { minWidth: pipelineWidth }}
              >
                {enlarged ? (
                  <div
                    className="grid py-3 font-medium uppercase text-primary/70"
                    style={{
                      gridTemplateColumns: `repeat(${Math.max(stageNames.length, 1)}, minmax(0, 1fr))`,
                    }}
                  >
                    {stageNames.map((name) => (
                      <div
                        key={name}
                        className="flex min-w-0 items-end justify-center px-0 xl:px-1"
                      >
                        <span className="min-w-0 max-w-full break-words text-center text-[11px] leading-tight tracking-tight max-xl:[writing-mode:vertical-rl] max-xl:rotate-180">
                          {name}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <PipelineStageRuler stages={stageNames} />
                )}
              </TableHead>
            ) : null}
            {columns.isColumnVisible("completion") ? (
              <TableHead style={enlarged ? { width: "8%" } : undefined}>
                Progress
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>

        <TableBody>
          {filtered.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.visibleColumns.size}
                className="h-24 text-center text-muted-foreground"
              >
                No papers match the current filters.
              </TableCell>
            </TableRow>
          ) : (
            filtered.map((row) => (
              <TableRow key={row.id}>
                {columns.isColumnVisible("timer") ? (
                  <TableCell>
                    <PaperTimerButton moduleId={row.id} paperTitle={row.name} />
                  </TableCell>
                ) : null}
                {columns.isColumnVisible("paper") ? (
                  <TableCell
                    className="max-w-[220px] font-medium"
                    title={row.name}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Link
                        to={`/modules/${row.id}`}
                        className="min-w-0 truncate text-primary hover:underline"
                      >
                        {row.name}
                      </Link>
                    </div>
                  </TableCell>
                ) : null}

                {columns.isColumnVisible("pipeline") ? (
                  <TableCell
                    style={enlarged ? undefined : { minWidth: pipelineWidth }}
                  >
                    {row.stageIndex === undefined ? (
                      <Badge
                        variant="outline"
                        className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
                      >
                        Unassigned — choose a stage in Papers
                      </Badge>
                    ) : (
                      <div
                        style={
                          enlarged
                            ? {
                                marginInline: `${50 / Math.max(stageNames.length, 1)}%`,
                              }
                            : undefined
                        }
                      >
                        <PipelineBar
                          stageIndex={row.stageIndex}
                          stageCount={stageNames.length}
                        />
                      </div>
                    )}
                  </TableCell>
                ) : null}

                {columns.isColumnVisible("completion") ? (
                  <TableCell className="tabular-nums text-muted-foreground">
                    {row.completion}%
                  </TableCell>
                ) : null}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    );
  }

  return (
    <Dialog>
      <Card className="overflow-hidden">
        <CardHeader className="gap-4 border-b border-primary/10 bg-gradient-to-r from-accent/60 via-card/80 to-card">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Table2 className="h-4 w-4 text-primary" />
              Pipeline Paper Overview
            </CardTitle>
            <CardDescription>
              Every paper&rsquo;s individual position on the pipeline,
              searchable and filterable by status, stage and current holder.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {renderFilterControls(true)}
          </div>
        </CardHeader>
        <CardContent className="pt-[var(--card-padding)]">
          {renderPipelineTable()}
        </CardContent>
      </Card>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col overflow-hidden rounded-none p-4 sm:p-6">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>Pipeline Paper Overview</DialogTitle>
          <DialogDescription>
            Every paper&rsquo;s individual position on the pipeline, searchable
            and filterable by stage.
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {renderFilterControls()}
        </div>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {renderPipelineTable(true)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
