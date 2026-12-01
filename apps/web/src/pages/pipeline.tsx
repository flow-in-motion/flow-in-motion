import { paperReferenceInput } from "@/lib/paper-references";
import { useEffect, useMemo, useState, type DragEvent } from "react";
import { GripVertical, Pencil, Workflow } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useSessionListState } from "@/hooks/use-session-list-state";
import { MultiSelectFilter } from "@/components/dashboard/multi-select-filter";

import {
  useCreateModule,
  useCurrentWorkspace,
  useMe,
  useMembers,
  useModulePipelineStagePool,
  useModules,
  useProjects,
  useTasks,
  useTrackEvent,
  useUpdateModule,
  type ApiPipelineStage,
} from "@/api/hooks";
import {
  ModuleDialog,
  type ModuleFormInput,
} from "@/components/modules/module-dialog";
import {
  enteredSubmittedUnderReview,
  PaperStageCelebration,
} from "@/components/modules/paper-stage-celebration";
import { useMoveToSubmitted } from "@/components/modules/move-to-submitted";
import { SubmissionDialog } from "@/components/modules/submission-dialog";
import { hasActiveSubmissionStage } from "@/components/modules/submission-stage";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";
import { TopScrollArea } from "@/components/shared/top-scroll-area";
import { PageHeading } from "@/components/typography/heading";
import { paperDisplayTitle } from "@/lib/paper-title";
import { paperCurrentlyWithLabel } from "@/lib/paper-currently-with";
import { buildPaperProgressByStage } from "@/lib/paper-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { statusBadgeClass } from "@/lib/tones";

const VIEW_OPTIONS = ["List", "Columns"] as const;
type ViewOption = (typeof VIEW_OPTIONS)[number];

const STATUS_FILTERS = [
  "Active",
  "Stalled",
  "Complete",
] as const;
const NO_PROJECT = "None";
const NO_CURRENT_HOLDER = "Not set";

function usePipelineFilter(
  userId: string | undefined,
  tenantId: string,
  key: string,
  options: readonly string[] | undefined,
) {
  const [stored, setStored] = useSessionListState<Set<string>>(
    userId, tenantId, key, () => new Set(),
  );
  const selected = useMemo(
    () => options ? new Set([...stored].filter((value) => options.includes(value))) : stored,
    [options, stored],
  );
  useEffect(() => {
    if (selected.size !== stored.size) setStored(selected);
  }, [selected, setStored, stored]);

  function onToggle(value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setStored(next);
  }

  return { selected, onToggle, onClear: () => setStored(new Set()) };
}

const STAGE_TITLE_CLASS = "text-sm font-bold text-foreground";
const ITEM_ID_CLASS = "font-mono text-[11px] text-muted-foreground";
const ITEM_TITLE_CLASS = "text-sm font-medium text-foreground";
const COMPLETION_CLASS = "text-sm font-semibold text-primary";
const OUTSTANDING_CLASS = "text-xs font-medium";

interface PipelineRow {
  id: string;
  displayId: string | null;
  title: string;
  status: string | null;
  assignee: string | null;
  projectId: string | null;
  completion: number;
  outstanding: number;
  stageIndex: number | undefined;
  /**
   * The active journal for papers under review or in revisions. An empty
   * string prompts an under-review paper to log a submission; null hides it.
   */
  submittedTo: string | null;
}

/** Selected = solid blue. Inactive = white pill, light-grey border. */
function controlPillClass(selected: boolean) {
  return cn(
    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
    selected
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground",
  );
}

function groupByStage(rows: PipelineRow[], stageCount: number) {
  const groups: PipelineRow[][] = Array.from({ length: stageCount }, () => []);
  for (const row of rows) {
    if (row.stageIndex === undefined) continue;
    groups[row.stageIndex]?.push(row);
  }
  return groups;
}

function SubmittedToLine({ journal }: { journal: string }) {
  return (
    <span className="text-xs text-muted-foreground">
      {journal ? (
        <>
          Submitted to{" "}
          <span className="font-medium text-foreground">{journal}</span>
        </>
      ) : (
        "No active submission logged"
      )}
    </span>
  );
}

interface PipelineItemRowProps {
  row: PipelineRow;
  compact?: boolean;
  isDragging: boolean;
  onDragStart: (event: DragEvent<HTMLDivElement>, row: PipelineRow) => void;
  onDragEnd: () => void;
  onStageChange: (id: string, stageIndex: number) => void;
  stages: readonly ApiPipelineStage[];
}

function ItemEditLink({ row }: { row: PipelineRow }) {
  return (
    <Link
      to={`/modules/${row.id}?edit=true&from=pipeline`}
      aria-label={`Edit ${row.title}`}
      title="Edit paper"
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Pencil className="h-3.5 w-3.5" />
    </Link>
  );
}

function StageSelect({
  row,
  stages,
  onStageChange,
}: {
  row: PipelineRow;
  stages: readonly ApiPipelineStage[];
  onStageChange: (id: string, stageIndex: number) => void;
}) {
  return (
    <select
      value={row.stageIndex ?? ""}
      onChange={(event) => onStageChange(row.id, Number(event.target.value))}
      onMouseDown={(event) => event.stopPropagation()}
      aria-label={`Move ${row.title} to stage`}
      title="Change pipeline stage"
      className="h-7 max-w-44 rounded-md border border-input bg-background px-2 text-xs text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
    >
      <option value="" disabled>
        Select a stage
      </option>
      {stages.map((stage, index) => (
        <option key={stage.id} value={index}>
          {stage.value}
        </option>
      ))}
    </select>
  );
}

function PipelineItemRow({
  row,
  compact,
  isDragging,
  onDragStart,
  onDragEnd,
  onStageChange,
  stages,
}: PipelineItemRowProps) {
  const outstandingClass =
    row.outstanding === 0
      ? "text-muted-foreground"
      : "text-amber-700 dark:text-amber-400";
  const cardTone = "border-border bg-card";
  const cardToneRow = "border-border bg-card";

  if (compact) {
    return (
      <div
        draggable
        onDragStart={(event) => onDragStart(event, row)}
        onDragEnd={onDragEnd}
        className={cn(
          "flex cursor-grab flex-col gap-1.5 rounded-lg border px-3 py-2.5 transition-colors hover:border-primary/30 hover:bg-muted/25 active:cursor-grabbing",
          cardTone,
          isDragging && "opacity-45",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="flex items-center gap-1">
            <GripVertical
              className="h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span className={ITEM_ID_CLASS}>{row.displayId ?? row.id}</span>
          </span>
          <div className="flex items-center gap-1">
            <ItemEditLink row={row} />
          </div>
        </div>
        <span className={cn(ITEM_TITLE_CLASS, "leading-snug")}>
          {row.title}
        </span>
        {row.submittedTo !== null ? (
          <SubmittedToLine journal={row.submittedTo} />
        ) : null}
        <div className="flex flex-wrap items-center gap-1.5">
          {row.assignee ? (
            <Badge variant="outline">{row.assignee}</Badge>
          ) : null}
          <Badge variant="outline" className={statusBadgeClass(row.status)}>
            {row.status ?? "—"}
          </Badge>
        </div>
        <div className="flex items-center justify-between">
          <span className={COMPLETION_CLASS}>{row.completion}%</span>
          <span className={cn(OUTSTANDING_CLASS, outstandingClass)}>
            {row.outstanding} outstanding
          </span>
        </div>
        <StageSelect row={row} stages={stages} onStageChange={onStageChange} />
      </div>
    );
  }

  return (
    <div
      draggable
      onDragStart={(event) => onDragStart(event, row)}
      onDragEnd={onDragEnd}
      className={cn(
        "flex cursor-grab flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 transition-colors hover:border-primary/30 hover:bg-muted/25 active:cursor-grabbing",
        cardToneRow,
        isDragging && "opacity-45",
      )}
    >
      <span className="flex items-center gap-1">
        <GripVertical
          className="h-4 w-4 text-muted-foreground"
          aria-hidden="true"
        />
        <span className={ITEM_ID_CLASS}>{row.displayId ?? row.id}</span>
      </span>
      <span className={ITEM_TITLE_CLASS}>{row.title}</span>
      <ItemEditLink row={row} />
      {row.submittedTo !== null ? (
        <SubmittedToLine journal={row.submittedTo} />
      ) : null}
      <div className="ml-auto flex flex-wrap items-center gap-3">
        {row.assignee ? <Badge variant="outline">{row.assignee}</Badge> : null}
        <Badge variant="outline" className={statusBadgeClass(row.status)}>
          {row.status ?? "—"}
        </Badge>
        <span className={COMPLETION_CLASS}>{row.completion}%</span>
        <span className={cn(OUTSTANDING_CLASS, outstandingClass)}>
          {row.outstanding} outstanding
        </span>
        <StageSelect row={row} stages={stages} onStageChange={onStageChange} />
      </div>
    </div>
  );
}

export default function PipelinePage() {
  const location = useLocation();
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";

  const projectsQuery = useProjects(tenantId, 1, true, { pageSize: "all" });
  const projects = projectsQuery.data?.data ?? [];
  const generalProject = projectsQuery.data?.generalProject ?? null;
  const modulesQuery = useModules(tenantId, undefined, 1, true, {
    pageSize: "all",
  });
  const modules = modulesQuery.data?.data ?? [];
  const tasksQuery = useTasks(tenantId);
  const tasks = tasksQuery.data?.data ?? [];
  const membersQuery = useMembers(tenantId);
  const members = membersQuery.data?.data ?? [];
  const me = useMe();

  const stagesQuery = useModulePipelineStagePool(tenantId);
  const updateModule = useUpdateModule(tenantId);
  const { requestMove, moveDialogProps } = useMoveToSubmitted(
    tenantId,
    (moduleId, input) => updateModule.mutateAsync({ moduleId, input }),
  );
  const createModule = useCreateModule(tenantId);
  const trackEvent = useTrackEvent(tenantId);

  const [view, setView] = useSessionListState<ViewOption>(
    me.data?.id,
    tenantId,
    "pipeline:view",
    "List",
  );

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverStageIndex, setDragOverStageIndex] = useState<number | null>(
    null,
  );
  const [isNewPaperOpen, setIsNewPaperOpen] = useState(false);
  const [isPaperCelebrationOpen, setIsPaperCelebrationOpen] = useState(false);
  const [celebrationPaperTitle, setCelebrationPaperTitle] = useState("");

  const stages = useMemo(
    () =>
      [...(stagesQuery.data ?? [])]
        .filter((stage) => !stage.hidden)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [stagesQuery.data],
  );
  const stageIndexByValue = useMemo(() => {
    const map = new Map<string, number>();
    stages.forEach((stage, index) => map.set(stage.value, index));
    return map;
  }, [stages]);
  const progressByStage = useMemo(
    () => buildPaperProgressByStage(stages),
    [stages],
  );

  const taskCountByModule = useMemo(() => {
    const counts = new Map<string, { completed: number; total: number }>();
    for (const task of tasks) {
      if (!task.moduleId) continue;
      const entry = counts.get(task.moduleId) ?? { completed: 0, total: 0 };
      entry.total += 1;
      if (task.status === "Complete") entry.completed += 1;
      counts.set(task.moduleId, entry);
    }
    return counts;
  }, [tasks]);

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const member of members) {
      if (member.displayName) map.set(member.userId, member.displayName);
    }
    return map;
  }, [members]);

  const assigneeOptions = useMemo(() => {
    const labels = new Set(
      modules
        .map((module) =>
          paperCurrentlyWithLabel(module, me.data?.id, memberNameById),
        )
        .filter((label) => label !== NO_CURRENT_HOLDER),
    );
    return [NO_CURRENT_HOLDER, ...Array.from(labels).sort((a, b) => a.localeCompare(b))];
  }, [modules, memberNameById, me.data?.id]);

  const projectLabels = useMemo(() => {
    const entries = (projectsQuery.data?.data ?? [])
      .map((project) => [project.id, project.title] as const)
      .sort((a, b) => a[1].localeCompare(b[1]));
    return new Map([[NO_PROJECT, "No project"], ...entries]);
  }, [projectsQuery.data?.data]);
  const projectOptions = useMemo(() => [...projectLabels.keys()], [projectLabels]);

  // A loading or failed query cannot tell us whether a saved choice is stale.
  const projectsLoaded = projectsQuery.data && !projectsQuery.isFetching && !projectsQuery.isError;
  const holdersLoaded =
    modulesQuery.data && !modulesQuery.isFetching && !modulesQuery.isError &&
    membersQuery.data && !membersQuery.isFetching && !membersQuery.isError &&
    me.data;
  const projectFilter = usePipelineFilter(
    me.data?.id, tenantId, "pipeline:projects", projectsLoaded ? projectOptions : undefined,
  );
  const statusFilter = usePipelineFilter(
    me.data?.id, tenantId, "pipeline:statuses", STATUS_FILTERS,
  );
  const holderFilter = usePipelineFilter(
    me.data?.id, tenantId, "pipeline:assignees", holdersLoaded ? assigneeOptions : undefined,
  );
  const selectedProjects = projectFilter.selected;
  const selectedStatuses = statusFilter.selected;
  const selectedHolders = holderFilter.selected;
  const hasActiveFilters = selectedProjects.size > 0 || selectedStatuses.size > 0 || selectedHolders.size > 0;

  const moduleRows: PipelineRow[] = useMemo(
    () =>
      modules.map((module) => {
        const counts = taskCountByModule.get(module.id) ?? {
          completed: 0,
          total: 0,
        };
        const currentlyWith = paperCurrentlyWithLabel(
          module,
          me.data?.id,
          memberNameById,
        );
        return {
          id: module.id,
          displayId: module.displayId,
          title: paperDisplayTitle(module),
          status: module.status,
          assignee: currentlyWith === NO_CURRENT_HOLDER ? null : currentlyWith,
          projectId: module.projectId,
          completion: progressByStage.get(module.pipelineStage ?? "") ?? 0,
          outstanding: counts.total - counts.completed,
          stageIndex: module.pipelineStage
            ? stageIndexByValue.get(module.pipelineStage)
            : undefined,
          submittedTo: hasActiveSubmissionStage(module.pipelineStage)
            ? module.submittedToJournal?.trim() ||
              (module.pipelineStage === "Revisions" ? null : "")
            : null,
        };
      }),
    [
      modules,
      taskCountByModule,
      progressByStage,
      stageIndexByValue,
      memberNameById,
      me.data?.id,
    ],
  );

  const unassignedCount = moduleRows.filter(
    (row) => row.stageIndex === undefined,
  ).length;

  const filteredRows = useMemo(() => {
    return moduleRows.filter((row) => {
      if (selectedStatuses.size > 0 && !selectedStatuses.has(row.status ?? "")) return false;
      if (selectedHolders.size > 0 && !selectedHolders.has(row.assignee ?? NO_CURRENT_HOLDER)) return false;
      if (selectedProjects.size > 0 && !selectedProjects.has(row.projectId ?? NO_PROJECT)) return false;
      return true;
    });
  }, [moduleRows, selectedStatuses, selectedHolders, selectedProjects]);

  const grouped = useMemo(
    () => groupByStage(filteredRows, stages.length),
    [filteredRows, stages.length],
  );
  const unassignedRows = filteredRows.filter(
    (row) => row.stageIndex === undefined,
  );

  async function handleCreateModule(input: ModuleFormInput) {
    const module = await createModule.mutateAsync({
      shortTitle: input.shortTitle,
      title: input.title || undefined,
      description: input.description || undefined,
      abstract: input.abstract || undefined,
      ...paperReferenceInput(input),
      targetJournal: input.targetJournal || undefined,
      backupJournal: input.backupJournal || undefined,
      targetConference: input.targetConference || undefined,
      backupConference: input.backupConference || undefined,
      projectId: input.projectId ?? undefined,
      status: input.status,
      priority: input.priority || undefined,
      pipelineStage: input.pipelineStage,
      dueDate: input.dueDate || undefined,
      assignedToUserId: input.assignedToUserId ?? undefined,
      currentlyWithType: input.currentlyWithType ?? undefined,
    });
    trackEvent({ name: "module_created" });
    return module;
  }

  function moveItem(id: string, stageIndex: number) {
    const row = moduleRows.find((item) => item.id === id);
    const nextStage = stages[stageIndex]?.value;
    const previousStage =
      row?.stageIndex === undefined ? undefined : stages[row.stageIndex]?.value;

    if (!row || !nextStage || previousStage === nextStage) return;

    if (enteredSubmittedUnderReview(previousStage, nextStage)) {
      // Asks for the submission first; cancelling it leaves the paper where
      // it was.
      const module = modules.find((item) => item.id === id);
      void requestMove({
        id,
        title: module?.title || module?.shortTitle || row.title,
        pipelineStage: previousStage,
        journalPublishers: module?.journalPublishers,
      }).then((moved) => {
        if (moved) {
          setCelebrationPaperTitle(row.title);
          setIsPaperCelebrationOpen(true);
        }
      });
      return;
    }

    void updateModule.mutateAsync({
      moduleId: id,
      input: { pipelineStage: nextStage },
    });
  }

  function handleDragStart(event: DragEvent<HTMLDivElement>, row: PipelineRow) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.id);
    setDraggedId(row.id);
  }

  function handleDragOver(
    event: DragEvent<HTMLDivElement>,
    stageIndex: number,
  ) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragOverStageIndex(stageIndex);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>, stageIndex: number) {
    event.preventDefault();
    const id = draggedId ?? event.dataTransfer.getData("text/plain");
    if (id) moveItem(id, stageIndex);
    setDraggedId(null);
    setDragOverStageIndex(null);
  }

  function handleDragEnd() {
    setDraggedId(null);
    setDragOverStageIndex(null);
  }

  const isPipelineLoading =
    workspace.isPending ||
    projectsQuery.isPending ||
    modulesQuery.isPending ||
    stagesQuery.isPending;

  useEffect(() => {
    if (location.hash !== "#submitted-under-review" || isPipelineLoading) {
      return;
    }

    document.getElementById("submitted-under-review")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
      inline: "nearest",
    });
  }, [location.hash, isPipelineLoading, view, stages]);

  if (isPipelineLoading) {
    return <LoadingState title="Loading pipeline" layout="list" />;
  }
  if (modulesQuery.isError) {
    return (
      <ErrorState
        title="Pipeline could not be loaded"
        description={modulesQuery.error.message}
        onRetry={() => void modulesQuery.refetch()}
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeading
        icon={Workflow}
        tone="emerald"
        eyebrow="Workflows"
        title="Paper pipeline"
        description="Papers grouped by their current stage in the shared workspace pipeline."
        actions={
          <Button onClick={() => setIsNewPaperOpen(true)}>New Paper</Button>
        }
      />

      <ModuleDialog
        open={isNewPaperOpen}
        onOpenChange={setIsNewPaperOpen}
        tenantId={tenantId}
        projects={projects}
        generalProject={generalProject}
        members={members}
        onSave={handleCreateModule}
      />
      <PaperStageCelebration
        open={isPaperCelebrationOpen}
        onOpenChange={setIsPaperCelebrationOpen}
        paperTitle={celebrationPaperTitle}
      />
      <SubmissionDialog {...moveDialogProps} />

      <div className="surface-toolbar flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            View
          </span>
          {VIEW_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setView(option)}
              aria-pressed={option === view}
              className={controlPillClass(option === view)}
            >
              {option}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <MultiSelectFilter
            {...projectFilter}
            options={projectOptions}
            getOptionLabel={(value) => projectLabels.get(value) ?? "Unavailable project"}
            label="Project"
            pluralLabel="projects"
            triggerClassName="sm:min-w-48"
          />
          <MultiSelectFilter
            {...statusFilter}
            options={STATUS_FILTERS}
            label="Status"
            pluralLabel="statuses"
            triggerClassName="sm:min-w-40"
          />
          <MultiSelectFilter
            {...holderFilter}
            options={assigneeOptions}
            label="Currently with"
            pluralLabel="current holders"
            triggerClassName="sm:min-w-44"
          />
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                projectFilter.onClear();
                statusFilter.onClear();
                holderFilter.onClear();
              }}
              className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground"
            >
              Clear filters
            </button>
          ) : null}
          <Button asChild variant="outline">
            <Link to="/settings#paper-pipeline-stages">Manage stages</Link>
          </Button>
        </div>
        {unassignedCount > 0 ? (
          <p className="text-xs text-muted-foreground">
            {unassignedCount} paper{unassignedCount === 1 ? "" : "s"} without a
            pipeline stage {unassignedCount === 1 ? "is" : "are"} shown in
            Unassigned.
          </p>
        ) : null}
      </div>

      {view === "List" ? (
        <div className="flex flex-col">
          {unassignedRows.length > 0 ? (
            <div className="mb-6 flex gap-4">
              <div className="flex w-4 shrink-0 flex-col items-center">
                <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-amber-400 bg-amber-100 dark:bg-amber-950" />
                <span className="w-px flex-1 bg-border" />
              </div>
              <div className="min-h-24 flex-1 rounded-xl border border-amber-200 bg-amber-50/45 p-3 dark:border-amber-900/50 dark:bg-amber-950/15">
                <div className="flex items-center gap-2">
                  <h3 className={STAGE_TITLE_CLASS}>Unassigned</h3>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    {unassignedRows.length}
                  </span>
                </div>
                <div className="mt-3 flex flex-col gap-2">
                  {unassignedRows.map((row) => (
                    <PipelineItemRow
                      key={row.id}
                      row={row}
                      isDragging={draggedId === row.id}
                      onDragStart={handleDragStart}
                      onDragEnd={handleDragEnd}
                      onStageChange={moveItem}
                      stages={stages}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : null}
          {stages.map((stage, index) => {
            const rows = grouped[index] ?? [];
            const hasItems = rows.length > 0;
            const isLast = index === stages.length - 1;

            return (
              <div key={stage.id} className="flex gap-4">
                <div className="flex w-4 shrink-0 flex-col items-center">
                  <span
                    className={cn(
                      "mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full border-2",
                      hasItems
                        ? "border-primary bg-primary"
                        : "border-border bg-background",
                    )}
                  />
                  {!isLast ? <span className="w-px flex-1 bg-border" /> : null}
                </div>

                <div
                  id={
                    stage.value === "Submitted, Under Review"
                      ? "submitted-under-review"
                      : undefined
                  }
                  role="group"
                  aria-label={`${stage.value} stage drop zone`}
                  onDragOver={(event) => handleDragOver(event, index)}
                  onDrop={(event) => handleDrop(event, index)}
                  className={cn(
                    "min-h-24 flex-1 scroll-mt-24 rounded-lg border border-transparent bg-card/35 p-3 transition-colors",
                    !isLast && "mb-6",
                    draggedId && "border border-dashed border-primary/30",
                    dragOverStageIndex === index &&
                      "border-primary bg-primary/5 ring-2 ring-primary/30",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={cn(
                        STAGE_TITLE_CLASS,
                        !hasItems && "text-muted-foreground",
                      )}
                    >
                      {stage.value}
                    </h3>
                    {hasItems ? (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                        {rows.length}
                      </span>
                    ) : null}
                  </div>

                  {hasItems ? (
                    <div className="mt-3 flex flex-col gap-2">
                      {rows.map((row) => (
                        <PipelineItemRow
                          key={row.id}
                          row={row}
                          isDragging={draggedId === row.id}
                          onDragStart={handleDragStart}
                          onDragEnd={handleDragEnd}
                          onStageChange={moveItem}
                          stages={stages}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <TopScrollArea sticky>
          <div
            className="flex gap-4"
            style={{
              minWidth: `${(stages.length + (unassignedRows.length ? 1 : 0)) * 260}px`,
            }}
          >
            {unassignedRows.length > 0 ? (
              <div className="flex min-h-48 w-64 shrink-0 flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50/30 p-3 dark:border-amber-900/50 dark:bg-amber-950/15">
                <div className="flex items-center gap-2">
                  <h3 className={STAGE_TITLE_CLASS}>Unassigned</h3>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    {unassignedRows.length}
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {unassignedRows.map((row) => (
                    <PipelineItemRow
                      key={row.id}
                      row={row}
                      compact
                      isDragging={draggedId === row.id}
                      onDragStart={handleDragStart}
                      onDragEnd={handleDragEnd}
                      onStageChange={moveItem}
                      stages={stages}
                    />
                  ))}
                </div>
              </div>
            ) : null}
            {stages.map((stage, index) => {
              const rows = grouped[index] ?? [];
              const hasItems = rows.length > 0;

              return (
                <div
                  key={stage.id}
                  id={
                    stage.value === "Submitted, Under Review"
                      ? "submitted-under-review"
                      : undefined
                  }
                  role="group"
                  aria-label={`${stage.value} stage drop zone`}
                  onDragOver={(event) => handleDragOver(event, index)}
                  onDrop={(event) => handleDrop(event, index)}
                  className={cn(
                    "flex min-h-48 w-64 shrink-0 scroll-mt-24 flex-col gap-3 rounded-lg border bg-card p-3 transition-colors",
                    draggedId && "border-dashed border-primary/30",
                    dragOverStageIndex === index &&
                      "border-primary bg-primary/5 ring-2 ring-primary/30",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <h3
                      className={cn(
                        STAGE_TITLE_CLASS,
                        !hasItems && "text-muted-foreground",
                      )}
                    >
                      {stage.value}
                    </h3>
                    {hasItems ? (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                        {rows.length}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-2">
                    {hasItems ? (
                      rows.map((row) => (
                        <PipelineItemRow
                          key={row.id}
                          row={row}
                          compact
                          isDragging={draggedId === row.id}
                          onDragStart={handleDragStart}
                          onDragEnd={handleDragEnd}
                          onStageChange={moveItem}
                          stages={stages}
                        />
                      ))
                    ) : (
                      <p className="text-sm text-muted-foreground">No papers</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </TopScrollArea>
      )}
    </div>
  );
}
