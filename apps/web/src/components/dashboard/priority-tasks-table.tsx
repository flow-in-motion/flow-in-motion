import { useMemo } from "react";
import {
  useReviewDeadlines,
  reviewRecordPath,
  type ReviewKind,
  type ReviewDeadline,
} from "@/api/reviews";
import { WorkTimerControls } from "@/components/time-tracking/work-timer-controls";
import {
  ClipboardCheck,
  FileStack,
  FolderKanban,
  GraduationCap,
  ListTodo,
  Pencil,
} from "lucide-react";
import { Link } from "react-router-dom";

import {
  useCurrentWorkspace,
  useMe,
  useModules,
  useProjects,
  useTasks,
} from "@/api/hooks";
import { ColumnVisibilityMenu } from "@/components/dashboard/column-visibility-menu";
import { MultiSelectFilter } from "@/components/dashboard/multi-select-filter";
import { priorityBadgeClass } from "@/components/dashboard/priority-badge-styles";
import { SearchInput } from "@/components/shared/search-input";
import { SortableHeader } from "@/components/shared/sortable-header";
import { LoggedTime } from "@/components/time-tracking/logged-time";
import { formatEstimate } from "@/lib/time-format";
import { TaskTimerButton } from "@/components/time-tracking/task-timer-button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { paperDisplayTitle } from "@/lib/paper-title";
import { cn } from "@/lib/utils";
import { getSortHint } from "@/lib/sort-hints";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { useSessionListState } from "@/hooks/use-session-list-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ENTRY_TYPES = {
  task: { label: "Task", icon: ListTodo },
  journal: { label: "Journal review", icon: ClipboardCheck },
  examination: { label: "HDR examination", icon: GraduationCap },
  paper: { label: "Paper", icon: FileStack },
  project: { label: "Project", icon: FolderKanban },
} as const;

function EntryTypeIcon({ kind }: { kind: keyof typeof ENTRY_TYPES }) {
  const { label, icon: Icon } = ENTRY_TYPES[kind];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex shrink-0 text-muted-foreground"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

/** Several can be ticked at once; none ticked shows every priority. */
const EMPTY_REVIEW_DEADLINES: ReviewDeadline[] = [];
const PRIORITY_OPTIONS = ["Critical", "High", "Medium", "Low"] as const;
const DUE_HORIZON_OPTIONS = [
  { value: "all", label: "All open items" },
  { value: "overdue", label: "Overdue" },
  { value: "7", label: "Next 7 days" },
  { value: "14", label: "Next 14 days" },
  { value: "30", label: "Next 30 days" },
  { value: "no-date", label: "No due date" },
] as const;

type DueHorizon = (typeof DUE_HORIZON_OPTIONS)[number]["value"];

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
const TASK_COLUMNS = [
  { id: "task", label: "Item", hintKind: "text" },
  { id: "project", label: "Project/paper", hintKind: "text" },
  { id: "est", label: "Est. hours", hintKind: "number" },
  { id: "logged", label: "Logged", hintKind: "number" },
  { id: "due", label: "Due", hintKind: "due" },
  { id: "priority", label: "Priority", hintKind: "priorityCriticalFirst" },
] as const;
const PRIORITY_ORDER: Record<string, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

type SortColumn = (typeof TASK_COLUMNS)[number]["id"];
type SortDirection = "asc" | "desc";

function formatDueDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function PriorityTasksTable() {
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const me = useMe();
  const tasksQuery = useTasks(tenantId, undefined, 1, true, {
    pageSize: "all",
  });
  const tasks = tasksQuery.data?.data ?? [];
  const reviewsQuery = useReviewDeadlines(tenantId);
  const reviewDeadlines = reviewsQuery.data?.data ?? EMPTY_REVIEW_DEADLINES;
  const projectsQuery = useProjects(tenantId);
  const projects = projectsQuery.data?.data ?? [];
  const generalProject = projectsQuery.data?.generalProject ?? null;
  const modulesQuery = useModules(tenantId);
  const modules = modulesQuery.data?.data ?? [];

  const [search, setSearch] = useSessionListState<string>(
    me.data?.id,
    tenantId,
    "dashboard-tasks:search",
    "",
  );

  const [priorities, setPriorities] = useSessionListState<Set<string>>(
    me.data?.id,
    tenantId,
    "dashboard-tasks:priorities",
    () => new Set(),
  );

  const [dueHorizon, setDueHorizon] = useSessionListState<DueHorizon>(
    me.data?.id,
    tenantId,
    "dashboard-tasks:due-horizon",
    "all",
  );
  const dueHorizonLabel = DUE_HORIZON_OPTIONS.find((option) => option.value === dueHorizon)?.label;

  const [sortColumn, setSortColumn] = useSessionListState<SortColumn>(
    me.data?.id,
    tenantId,
    "dashboard-tasks:sort-column",
    "due",
  );

  const [sortDirection, setSortDirection] = useSessionListState<SortDirection>(
    me.data?.id,
    tenantId,
    "dashboard-tasks:sort-direction",
    "asc",
  );
  const columns = useColumnVisibility(
    TASK_COLUMNS.map((column) => column.id),
    "dashboard-priority-tasks",
  );

  const projectById = useMemo(() => {
    const map = new Map<string, string>();

    for (const project of projects) {
      map.set(project.id, project.title);
    }

    if (generalProject) {
      map.set(generalProject.id, generalProject.title);
    }

    return map;
  }, [projects, generalProject]);

  const paperById = useMemo(() => {
    const map = new Map<string, { displayTitle: string; title: string | null }>();
    for (const module of modules) {
      map.set(module.id, {
        displayTitle: paperDisplayTitle(module),
        title: module.title,
      });
    }
    return map;
  }, [modules]);

  const now = new Date();
  const today = localDateKey(now);
  const horizonEnd =
    dueHorizon === "7" || dueHorizon === "14" || dueHorizon === "30"
      ? localDateKey(
          new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate() + Number(dueHorizon) - 1,
          ),
        )
      : null;

  const rows = useMemo(() => {
    const taskRows = tasks
      .filter((task) => task.status !== "Complete")
      .map((task) => {
        const paper = task.moduleId ? paperById.get(task.moduleId) : null;
        return {
          id: task.id,
          reviewKind: undefined as ReviewKind | undefined,
          projectId: task.projectId ?? generalProject?.id ?? null,
          moduleId: task.moduleId,
          project: task.moduleId
            ? (paper?.displayTitle ?? "Unknown module")
            : task.projectId
              ? (projectById.get(task.projectId) ?? "Unknown project")
              : "General",
          task: task.title,
          searchText: [
            task.title,
            task.projectId ? projectById.get(task.projectId) : null,
            paper?.displayTitle,
            paper?.title,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase(),
          estimatedHours: task.estimatedHours
            ? Number(task.estimatedHours)
            : null,
          loggedSeconds: task.loggedSeconds ?? 0,
          dueDate: task.dueDate,
          due: formatDueDate(task.dueDate),
          overdue: Boolean(task.dueDate && task.dueDate < today),
          priority: task.priority,
        };
      });
    const reviewRows = reviewDeadlines
      .filter((record) => record.status !== "Complete" && record.dueOn)
      .map((record) => {
        const title =
          (record.kind === "journal"
            ? record.manuscriptTitle
            : record.studentName) || "Untitled";
        const category =
          record.kind === "journal" ? "Journal review" : "HDR examination";
        return {
          id: record.id,
          reviewKind: record.kind as ReviewKind | undefined,
          projectId: null,
          moduleId: null,
          project: category,
          task: title,
          searchText: [title, category, record.journalName, record.thesisTitle]
            .filter(Boolean)
            .join(" ")
            .toLowerCase(),
          estimatedHours: null,
          loggedSeconds: 0,
          dueDate: record.dueOn,
          due: formatDueDate(record.dueOn),
          overdue: Boolean(record.dueOn && record.dueOn < today),
          priority: null,
        };
      });
    return [...taskRows, ...reviewRows];
  }, [tasks, reviewDeadlines, projectById, paperById, generalProject, today]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matchingRows = rows.filter((row) => {
      if (
        dueHorizon === "overdue" &&
        (!row.dueDate || row.dueDate >= today)
      ) {
        return false;
      }

      if (dueHorizon === "no-date" && row.dueDate) {
        return false;
      }

      if (
        horizonEnd &&
        (!row.dueDate || row.dueDate < today || row.dueDate > horizonEnd)
      ) {
        return false;
      }

      if (priorities.size > 0 && !priorities.has(row.priority ?? "")) {
        return false;
      }
      if (
        query &&
        !row.searchText.includes(query)
      ) {
        return false;
      }
      return true;
    });

    return [...matchingRows].sort((a, b) => {
      let comparison = 0;
      switch (sortColumn) {
        case "task":
          comparison = a.task.localeCompare(b.task);
          break;
        case "project":
          comparison = a.project.localeCompare(b.project);
          break;
        case "est":
          // Tasks without an estimate always sink to the bottom.
          if (a.estimatedHours === null && b.estimatedHours === null) {
            comparison = 0;
          } else if (a.estimatedHours === null) {
            return 1;
          } else if (b.estimatedHours === null) {
            return -1;
          } else {
            comparison = a.estimatedHours - b.estimatedHours;
          }
          break;
        case "logged":
          comparison = a.loggedSeconds - b.loggedSeconds;
          break;
        case "due":
          if (!a.dueDate && !b.dueDate) {
            comparison = 0;
          } else if (!a.dueDate) {
            return 1;
          } else if (!b.dueDate) {
            return -1;
          } else {
            comparison = a.dueDate.localeCompare(b.dueDate);
          }

          if (comparison === 0) {
            const priorityComparison =
              (PRIORITY_ORDER[a.priority ?? ""] ?? 99) -
              (PRIORITY_ORDER[b.priority ?? ""] ?? 99);

            return priorityComparison || a.task.localeCompare(b.task);
          }
          break;
        case "priority":
          if (!a.priority && !b.priority) comparison = 0;
          else if (!a.priority) return 1;
          else if (!b.priority) return -1;
          else
            comparison =
              (PRIORITY_ORDER[a.priority] ?? 99) -
              (PRIORITY_ORDER[b.priority] ?? 99);
          break;
      }

      const directed = comparison * (sortDirection === "asc" ? 1 : -1);
      return directed || a.task.localeCompare(b.task);
    });
  }, [rows, search, priorities, dueHorizon, today, horizonEnd, sortColumn, sortDirection]);

  const hasActiveFilters =
  search.trim() !== "" || priorities.size > 0 || dueHorizon !== "all";

function clearFilters() {
  setSearch("");
  setPriorities(new Set());
  setDueHorizon("all");
}

  function togglePriority(value: string) {
    setPriorities((current) => {
      const next = new Set(current);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function handleSort(column: SortColumn) {
    if (column === sortColumn) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortColumn(column);
    setSortDirection("asc");
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b border-primary/10 bg-gradient-to-r from-accent/60 via-card/80 to-card">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <ListTodo className="h-4 w-4 text-primary" />
            Tasks & deadlines
            <Badge variant="secondary">
              {hasActiveFilters
                ? `${filtered.length} of ${rows.length} to do`
                : `${rows.length} to do`}
            </Badge>
          </CardTitle>
          <CardDescription>
            Tasks, journal reviews and HDR examinations that need attention.
          </CardDescription>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SearchInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
            clearLabel="Clear task search"
            placeholder="Search tasks, papers or review deadlines…"
            className="sm:max-w-xs"
          />
          <Select
            value={dueHorizon}
            onValueChange={(value) => setDueHorizon(value as DueHorizon)}
          >
            <SelectTrigger
              className="sm:w-44"
              aria-label="Filter by due date"
            >
              <SelectValue>
                {dueHorizonLabel && dueHorizon !== "all" ? `Due: ${dueHorizonLabel}` : dueHorizonLabel}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DUE_HORIZON_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <MultiSelectFilter
            options={PRIORITY_OPTIONS}
            selected={priorities}
            label="Priority"
            pluralLabel="priorities"
            triggerClassName="sm:min-w-40"
            onToggle={togglePriority}
            onClear={() => setPriorities(new Set())}
          />
          <ColumnVisibilityMenu
            columns={TASK_COLUMNS}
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
      </CardHeader>
      <CardContent className="pt-[var(--card-padding)]">
        {reviewsQuery.isError ? (
          <p role="alert" className="mb-3 text-sm text-destructive">
            Review deadlines could not be loaded.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => void reviewsQuery.refetch()}
            >
              Retry
            </button>
          </p>
        ) : null}
        <Table>
          <TableHeader>
            <TableRow>
              {TASK_COLUMNS.filter((column) =>
                columns.isColumnVisible(column.id),
              ).map((column) => (
                <TableHead key={column.id}>
                  <SortableHeader
                    label={column.label}
                    column={column.id}
                    sortColumn={sortColumn}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    hint={getSortHint(column.hintKind, sortDirection)}
                  />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.visibleColumns.size}
                  className="h-24 text-center text-muted-foreground"
                >
                  No items match the current filters.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow key={`${row.reviewKind ?? "task"}:${row.id}`}>
                  {columns.isColumnVisible("task") ? (
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-1.5">
                        {row.reviewKind ? (
                          <WorkTimerControls
                            kind={
                              row.reviewKind === "journal"
                                ? "review"
                                : "examination"
                            }
                            targetId={row.id}
                            title={row.task}
                          />
                        ) : (
                          <TaskTimerButton
                            taskId={row.id}
                            taskTitle={row.task}
                          />
                        )}
                        <EntryTypeIcon kind={row.reviewKind ?? "task"} />
                        <Link
                          to={
                            row.reviewKind
                              ? reviewRecordPath(row.reviewKind, row.id)
                              : `/tasks/${row.id}`
                          }
                          className="text-foreground hover:text-primary hover:underline"
                        >
                          {row.task}
                        </Link>
                        <Link
                          to={row.reviewKind
                            ? `${reviewRecordPath(row.reviewKind, row.id)}&edit=true`
                            : `/tasks/${row.id}?edit=true`}
                          aria-label={`Edit ${row.task}`}
                          title={`Edit ${row.task}`}
                          className="inline-flex shrink-0 items-center justify-center rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Pencil className="h-4 w-4" />
                        </Link>
                      </span>
                    </TableCell>
                  ) : null}
                  {columns.isColumnVisible("project") ? (
                    <TableCell className="text-muted-foreground">
                      {row.moduleId ? (
                        <Link
                          to={`/modules/${row.moduleId}`}
                          className="inline-flex items-center gap-1.5 text-primary hover:underline"
                        >
                          <EntryTypeIcon kind="paper" />
                          {row.project}
                        </Link>
                      ) : row.projectId ? (
                        <Link
                          to={`/projects/${row.projectId}`}
                          className="inline-flex items-center gap-1.5 text-primary hover:underline"
                        >
                          <EntryTypeIcon kind="project" />
                          {row.project}
                        </Link>
                      ) : (
                        row.project
                      )}
                    </TableCell>
                  ) : null}
                  {columns.isColumnVisible("est") ? (
                    <TableCell className="tabular-nums text-muted-foreground">
                      {formatEstimate(row.estimatedHours)}
                    </TableCell>
                  ) : null}
                  {columns.isColumnVisible("logged") ? (
                    <TableCell className="tabular-nums text-muted-foreground">
                      {row.reviewKind ? (
                        "—"
                      ) : (
                        <LoggedTime
                          task={{
                            id: row.id,
                            loggedSeconds: row.loggedSeconds,
                          }}
                        />
                      )}
                    </TableCell>
                  ) : null}
                  {columns.isColumnVisible("due") ? (
                    <TableCell
                      className={cn(
                        "whitespace-nowrap",
                        row.overdue && "font-medium text-destructive",
                      )}
                    >
                      {row.due}
                    </TableCell>
                  ) : null}
                  {columns.isColumnVisible("priority") ? (
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={priorityBadgeClass(row.priority)}
                      >
                        {row.priority ?? "—"}
                      </Badge>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
