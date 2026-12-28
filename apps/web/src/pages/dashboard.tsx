import {
  DASHBOARD_KPIS,
  isDashboardKpiId,
  type DashboardKpiId,
} from "@/lib/dashboard-kpis";
import { useHdrCounts } from "@/api/hdr";
import { paperReferenceInput } from "@/lib/paper-references";
// import { ActivityOverviewChart } from "@/components/dashboard/activity-overview-chart";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  FilePenLine,
  FileStack,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  ListTodo,
  NotebookPen,
  SlidersHorizontal,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { Link } from "react-router-dom";

import {
  useCreateConference,
  useCreateModule,
  useCreateNote,
  useCreateProject,
  useCreateTask,
  useCurrentWorkspace,
  useMembers,
  useModules,
  useProjects,
  useTasks,
  useTrackEvent,
} from "@/api/hooks";
import { ConferenceSubmissionDialog, type ConferenceSubmissionInput } from "@/components/dashboard/conference-submission-dialog";
import { ConferenceSubmissionsTable } from "@/components/dashboard/conference-submissions-table";
import {
  StalledPapersCard,
  PriorityWorkloadCard,
  TaskHealthCard,
} from "@/components/dashboard/dashboard-insights";
import {
  CustomizeDashboardDialog,
  type DashboardWidgetOption,
} from "@/components/dashboard/customize-dashboard-dialog";
import { PipelineOverviewTable } from "@/components/dashboard/pipeline-overview-table";
import { PriorityTasksTable } from "@/components/dashboard/priority-tasks-table";
import { ModuleDialog, type ModuleFormInput } from "@/components/modules/module-dialog";
import { NoteDialog, type NoteFormInput } from "@/components/notes/note-dialog";
import { NewProjectDialog, type NewProjectInput } from "@/components/projects/new-project-dialog";
import { GlobalSearch } from "@/components/search/global-search";
// import { WorkOnThisNextBanner } from "@/components/dashboard/work-on-this-next-banner";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";
import { PageHeading } from "@/components/typography/heading";
import { Button } from "@/components/ui/button";
import { TaskDialog, type TaskFormInput } from "@/components/tasks/task-dialog";
import { usePreferences } from "@/preferences/preferences-context";
import { cn } from "@/lib/utils";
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
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  fillRowGaps,
  getDashboardWidgetWidths,
  normalizeDashboardWidths,
} from "@/lib/dashboard-layout";
import { DashboardResizeHandle } from "@/components/dashboard/dashboard-resize-handle";
import kpiStyles from "./dashboard-kpis.module.css";

const ResearchAgenda = lazy(() => import("@/pages/calendar"));

function buildSummary(counts: {
  activeProjects: number;
  openTasks: number;
  reviewStage: number;
  rrPapers: number;
  activeModules: number;
  currentStudents: number | null | undefined;
  potentialStudents: number | null | undefined;
}) {
  return [
    {
      id: "kpi:active-projects" as const,
      label: "Active Projects",
      description: "Projects currently active",
      value: String(counts.activeProjects),
      icon: FolderKanban,
      to: "/projects",
    },
    {
      id: "kpi:active-papers" as const,
      label: "Active Papers",
      description: "Papers currently active",
      value: String(counts.activeModules),
      icon: FileStack,
      to: "/modules",
    },
    {
      id: "kpi:open-tasks" as const,
      label: "Open Tasks",
      description: "Tasks still to complete",
      value: String(counts.openTasks),
      icon: ListTodo,
      to: "/tasks",
    },
    {
      id: "kpi:review-stage" as const,
      label: "In Review Stage",
      description: "Papers in the Submitted, Under Review stage",
      value: String(counts.reviewStage),
      icon: FilePenLine,
      to: "/pipeline#submitted-under-review",
    },
    {
      id: "kpi:rr-papers" as const,
      label: "Papers in R&R",
      description: "Papers whose latest journal submission is Revision requested",
      value: String(counts.rrPapers),
      icon: FilePenLine,
      to: "/modules",
    },
    ...(["current", "potential"] as const).map((kind) => {
      const count =
        kind === "current" ? counts.currentStudents : counts.potentialStudents;
      return {
        id:
          kind === "current"
            ? ("kpi:current-students" as const)
            : ("kpi:potential-students" as const),
        label: kind === "current" ? "Current Students" : "Potential Students",
        description:
          count === null
            ? "Student counts could not be loaded"
            : kind === "current"
              ? "Current HDR students"
              : "Potential HDR students",
        value: count === null ? "—" : count === undefined ? "…" : String(count),
        icon: GraduationCap,
        to: "/future/hdr-students",
      };
    }),
  ];
}

/** All summary cards share the workspace accent colour — colour isn't used to tell them apart. */
const summaryCardStyle = {
  rail: "bg-primary",
  icon: "border-primary/15 bg-primary/10 text-primary",
};

type DashboardWidgetId =
  | "stalled-papers"
  | "task-health"
  | "priority-workload"
  | "tasks"
  | "pipeline"
  | "conferences";

interface DashboardWidgetDefinition extends DashboardWidgetOption<DashboardWidgetId> {
  component: ComponentType;
  /** Preferred width in columns of the wide (xl) layout grid. */
  span: number;
}

const DASHBOARD_GRID_COLUMNS = 5;
// Literal class names so Tailwind generates them.
const XL_COLUMN_SPAN_CLASS: Record<number, string> = {
  1: "xl:col-span-1",
  2: "xl:col-span-2",
  3: "xl:col-span-3",
  4: "xl:col-span-4",
  5: "xl:col-span-5",
};

const DASHBOARD_WIDGETS: readonly DashboardWidgetDefinition[] = [
  {
    id: "stalled-papers",
    label: "Longest in current stage",
    description: "Papers that haven't moved stage in the longest time.",
    group: "Insights",
    component: StalledPapersCard,
    span: 3,
  },
  {
    id: "task-health",
    label: "Task health",
    description: "Completion, deadlines, and delivery risk.",
    group: "Insights",
    component: TaskHealthCard,
    span: 2,
  },
  {
    id: "priority-workload",
    label: "Priority workload",
    description: "Open work grouped by urgency.",
    group: "Insights",
    component: PriorityWorkloadCard,
    span: 2,
  },
  {
    id: "tasks",
    label: "Tasks & deadlines",
    description: "Priority work across projects.",
    group: "Tables",
    component: PriorityTasksTable,
    span: 5,
  },
  {
    id: "pipeline",
    label: "Pipeline project overview",
    description: "Projects arranged by pipeline stage.",
    group: "Tables",
    component: PipelineOverviewTable,
    span: 5,
  },
  {
    id: "conferences",
    label: "Upcoming conferences & deadlines",
    description: "Conferences, seminars, special issue calls and more.",
    group: "Tables",
    component: () => <ConferenceSubmissionsTable dashboardView />,
    span: 5,
  },
] as const;

const DEFAULT_WIDGET_ORDER = DASHBOARD_WIDGETS.map((widget) => widget.id);
/** Widgets a first-time (or never-customized) dashboard starts with hidden — available to add back via Customise dashboard. */
const DEFAULT_HIDDEN_WIDGETS: readonly DashboardWidgetId[] = [
  "stalled-papers",
  "task-health",
  "priority-workload",
  "tasks",
];
const DASHBOARD_LAYOUT_KEY = "research-in-motion.dashboard-layout.v1";

interface StoredDashboardLayout {
  order: DashboardWidgetId[];
  hidden: (DashboardWidgetId | DashboardKpiId)[];
  widths?: Record<string, number>;
}

function isDashboardWidgetId(value: unknown): value is DashboardWidgetId {
  return DEFAULT_WIDGET_ORDER.includes(value as DashboardWidgetId);
}

function isDashboardHiddenId(
  value: unknown,
): value is DashboardWidgetId | DashboardKpiId {
  return isDashboardWidgetId(value) || isDashboardKpiId(value);
}

function loadDashboardLayout(
  storageKey = DASHBOARD_LAYOUT_KEY,
): StoredDashboardLayout {
  if (typeof window === "undefined") {
    return {
      order: [...DEFAULT_WIDGET_ORDER],
      hidden: [...DEFAULT_HIDDEN_WIDGETS],
    };
  }

  try {
    const serialized =
      window.localStorage.getItem(storageKey) ??
      (storageKey === DASHBOARD_LAYOUT_KEY
        ? null
        : window.localStorage.getItem(DASHBOARD_LAYOUT_KEY));

    const stored = JSON.parse(serialized ?? "null") as {
      order?: unknown;
      hidden?: unknown;
      widths?: unknown;
    } | null;

    const savedOrder = Array.isArray(stored?.order)
      ? stored.order.filter(isDashboardWidgetId)
      : [];

    const order = [
      ...new Set(savedOrder),
      ...DEFAULT_WIDGET_ORDER.filter((id) => !savedOrder.includes(id)),
    ];

    const hidden = Array.isArray(stored?.hidden)
      ? [...new Set(stored.hidden.filter(isDashboardHiddenId))]
      : [...DEFAULT_HIDDEN_WIDGETS];

    return {
      order,
      hidden,
      ...(stored?.widths !== undefined
        ? {
            widths: normalizeDashboardWidths(
              stored.widths,
              DEFAULT_WIDGET_ORDER,
            ),
          }
        : {}),
    };
  } catch {
    return {
      order: [...DEFAULT_WIDGET_ORDER],
      hidden: [...DEFAULT_HIDDEN_WIDGETS],
    };
  }
}

export default function DashboardPage() {
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const projectsQuery = useProjects(tenantId, 1, true, { pageSize: "all" });
  const projects = projectsQuery.data?.data ?? [];
  const tasksQuery = useTasks(tenantId);
  const modulesQuery = useModules(tenantId);
  const modules = modulesQuery.data?.data ?? [];
  const createProject = useCreateProject(tenantId);
  const createTask = useCreateTask(tenantId);
  const createModule = useCreateModule(tenantId);
  const createNote = useCreateNote(tenantId);
  const createConference = useCreateConference(tenantId);
  const trackEvent = useTrackEvent(tenantId);
  const [showAgenda, setShowAgenda] = useState(false);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [isNewProjectOpen, setIsNewProjectOpen] = useState(false);
  const [isNewTaskOpen, setIsNewTaskOpen] = useState(false);
  const [isNewModuleOpen, setIsNewModuleOpen] = useState(false);
  const [isNewNoteOpen, setIsNewNoteOpen] = useState(false);
  const [isNewConferenceOpen, setIsNewConferenceOpen] = useState(false);
  const membersQuery = useMembers(tenantId, 1, isNewModuleOpen);
  const members = membersQuery.data?.data ?? [];
  const [layout, setLayout] = useState(loadDashboardLayout);
  const preferences = usePreferences();
  const hydratedWorkspace = useRef("");
  const lastSavedLayout = useRef("");
  const isHydratingLayout = useRef(false);
  const saveLayoutTimeout = useRef<ReturnType<typeof setTimeout>>();
  const [isResizingWidgets, setIsResizingWidgets] = useState(false);
  const [widthPreview, setWidthPreview] = useState<{
    id: DashboardWidgetId;
    width: number;
  } | null>(null);

  const studentKpisVisible = [
    "kpi:current-students",
    "kpi:potential-students",
  ].some((id) => !layout.hidden.includes(id as DashboardKpiId));
  const studentCounts = useHdrCounts(
    tenantId,
    studentKpisVisible &&
      (!preferences || preferences.workspacePreferences !== undefined),
  );
  const summary = useMemo(
    () =>
      buildSummary({
        activeProjects: projects.filter((project) => project.status === "Active")
          .length,
        openTasks: tasksQuery.data?.summary?.open ?? 0,
        reviewStage: modulesQuery.data?.summary?.review ?? 0,
        rrPapers: modulesQuery.data?.summary?.rr ?? 0,
        activeModules: modulesQuery.data?.summary?.active ?? 0,
        currentStudents:
          studentCounts.data?.currentStudents ??
          (studentCounts.isError ? null : undefined),
        potentialStudents:
          studentCounts.data?.potentialStudents ??
          (studentCounts.isError ? null : undefined),
      }).filter((item) => !layout.hidden.includes(item.id)),
    [
      projects,
      tasksQuery.data,
      modulesQuery.data,
      studentCounts.data,
      studentCounts.isError,
      layout.hidden,
    ],
  );
  const visibleWidgets = new Set(
    layout.order.filter((id) => !layout.hidden.includes(id)),
  );
  const visibleOrderedWidgets = layout.order
    .filter((id) => visibleWidgets.has(id))
    .map((id) => DASHBOARD_WIDGETS.find((widget) => widget.id === id)!);
  const widgetSpans = fillRowGaps(
    visibleOrderedWidgets.map((widget) => widget.span),
    DASHBOARD_GRID_COLUMNS,
  );
  const savedWidths = normalizeDashboardWidths(
    layout.widths,
    DEFAULT_WIDGET_ORDER,
  );

  const dynamicLayout =
    isResizingWidgets || Object.keys(savedWidths).length > 0;

  const widgetWidths = getDashboardWidgetWidths(
    visibleOrderedWidgets,
    {
      ...savedWidths,
      ...(widthPreview
        ? { [widthPreview.id]: widthPreview.width }
        : {}),
    },
  );

  useEffect(() => {
    if (
      !preferences?.workspaceId ||
      preferences.workspacePreferences === undefined ||
      hydratedWorkspace.current === preferences.workspaceId
    ) return;

    isHydratingLayout.current = true;
    hydratedWorkspace.current = preferences.workspaceId;
    const remote = preferences.workspacePreferences?.dashboardLayout;
    if (remote) {
      const savedOrder = remote.order.filter(isDashboardWidgetId);
      const next = {
        order: [
          ...new Set(savedOrder),
          ...DEFAULT_WIDGET_ORDER.filter((id) => !savedOrder.includes(id)),
        ],
        hidden: [...new Set(remote.hidden.filter(isDashboardHiddenId))],
        ...(remote.widths !== undefined
          ? {
              widths: normalizeDashboardWidths(
                remote.widths,
                DEFAULT_WIDGET_ORDER,
              ),
            }
          : {}),
      };
      lastSavedLayout.current = JSON.stringify(next);
      setLayout(next);
    } else {
      const local = loadDashboardLayout(
        `${DASHBOARD_LAYOUT_KEY}:${preferences.workspaceId}`,
      );
      setLayout(local);
    }
  }, [preferences]);
  useEffect(() => {
    setWidthPreview(null);
    setIsResizingWidgets(false);
  }, [tenantId]);

  useEffect(() => {
    const storageKey = preferences?.workspaceId
      ? `${DASHBOARD_LAYOUT_KEY}:${preferences.workspaceId}`
      : DASHBOARD_LAYOUT_KEY;
    const serialized = JSON.stringify(layout);
    window.localStorage.setItem(storageKey, serialized);
    // Skip the stale render that still holds the pre-hydration layout — the
    // hydration effect above already scheduled the real value via setLayout.
    if (isHydratingLayout.current) {
      isHydratingLayout.current = false;
      return;
    }
    if (!preferences || hydratedWorkspace.current !== preferences.workspaceId) return;
    if (serialized === lastSavedLayout.current) return;
    lastSavedLayout.current = serialized;
    // Debounced so a burst of reorder clicks (or a drag) sends one save for
    // the final layout instead of one request per intermediate step — fewer
    // concurrent requests means less chance of an older one settling last.
    clearTimeout(saveLayoutTimeout.current);
    saveLayoutTimeout.current = setTimeout(() => {
      preferences.updateDashboardLayout(layout);
    }, 500);
  }, [layout, preferences]);

  useEffect(() => () => clearTimeout(saveLayoutTimeout.current), []);

  function toggleWidget(widgetId: DashboardWidgetId) {
    setLayout((current) => ({
      ...current,
      hidden: current.hidden.includes(widgetId)
        ? current.hidden.filter((id) => id !== widgetId)
        : [...current.hidden, widgetId],
    }));
  }
  function toggleKpi(id: string) {
    if (!isDashboardKpiId(id)) return;
    setLayout((current) => ({
      ...current,
      hidden: current.hidden.includes(id)
        ? current.hidden.filter((hidden) => hidden !== id)
        : [...current.hidden, id],
    }));
  }

  function resizeWidget(widgetId: DashboardWidgetId, width: number) {
    setLayout((current) => ({
      ...current,
      widths: {
        ...current.widths,
        [widgetId]: width,
      },
    }));
    setWidthPreview(null);
  }

  function moveWidget(widgetId: DashboardWidgetId, direction: "up" | "down") {
    setLayout((current) => {
      const index = current.order.indexOf(widgetId);
      const nextIndex = direction === "up" ? index - 1 : index + 1;
      if (nextIndex < 0 || nextIndex >= current.order.length) return current;
      const order = [...current.order];
      [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
      return { ...current, order };
    });
  }

  function reorderWidgets(draggedId: DashboardWidgetId, targetId: DashboardWidgetId) {
    setLayout((current) => {
      const fromIndex = current.order.indexOf(draggedId);
      const toIndex = current.order.indexOf(targetId);
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return current;
      const order = [...current.order];
      order.splice(fromIndex, 1);
      order.splice(toIndex, 0, draggedId);
      return { ...current, order };
    });
  }

  function resetLayout() {
    setWidthPreview(null);
    setIsResizingWidgets(false);
    setLayout({
      order: [...DEFAULT_WIDGET_ORDER],
      hidden: [...DEFAULT_HIDDEN_WIDGETS],
      widths: {},
    });
  }

  async function handleCreateProject(input: NewProjectInput) {
    const project = await createProject.mutateAsync({
      title: input.title,
      description: input.description || undefined,
      researchArea: input.researchArea || undefined,
      status: input.status,
      scheduledFor: input.scheduledFor || undefined,
      dueDate: input.dueDate || undefined,
      totalBudget: input.totalBudget || undefined,
      targetJournals: input.targetJournals || undefined,
    });
    trackEvent({ name: "project_created" });
    return project;
  }

  async function handleCreateTask(input: TaskFormInput) {
    await createTask.mutateAsync({
      title: input.title,
      description: input.description || undefined,
      projectId: input.linkTarget === "project" ? input.projectId : undefined,
      moduleId: input.linkTarget === "module" ? input.moduleId : undefined,
      status: input.status,
      priority: input.priority,
      visibility: input.visibility,
      estimatedHours: input.estimatedHours || undefined,
      dueDate: input.dueDate || undefined,
    });
    trackEvent({ name: "task_created" });
  }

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

  async function handleCreateNote(input: NoteFormInput) {
    await createNote.mutateAsync({
      title: input.title || "Untitled note",
      content: input.content || undefined,
      projectId: input.linkTarget === "project" ? input.projectId : undefined,
      moduleId: input.linkTarget === "module" ? input.moduleId : undefined,
      visibility: input.visibility,
      followUpDate: input.followUpDate || undefined,
    });
    trackEvent({ name: "note_created" });
  }

  async function handleCreateConference(input: ConferenceSubmissionInput) {
    await createConference.mutateAsync(input);
    trackEvent({ name: "conference_created" });
  }

  if (
    workspace.isPending ||
    projectsQuery.isPending ||
    tasksQuery.isPending ||
    modulesQuery.isPending
  ) {
    return <LoadingState title="Loading dashboard" layout="dashboard" />;
  }

  if (projectsQuery.isError || tasksQuery.isError || modulesQuery.isError) {
    const error = projectsQuery.error ?? tasksQuery.error ?? modulesQuery.error;
    return (
      <ErrorState
        title="Dashboard could not be loaded"
        description={error?.message ?? "Please try again."}
        onRetry={() =>
          void Promise.all([
            projectsQuery.refetch(),
            tasksQuery.refetch(),
            modulesQuery.refetch(),
          ])
        }
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeading
        icon={LayoutDashboard}
        tone="violet"
        eyebrow="Overview"
        title="Dashboard"
        description="A snapshot of research activity across projects, tasks, daily notes, and project files."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  Create
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => setIsNewProjectOpen(true)}>
                  <FolderKanban />
                  Project
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setIsNewTaskOpen(true)}>
                  <ListTodo />
                  Task
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setIsNewModuleOpen(true)}>
                  <FileStack />
                  Paper
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setIsNewNoteOpen(true)}>
                  <NotebookPen />
                  Note
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setIsNewConferenceOpen(true)}>
                  <FilePenLine />
                  Event
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="outline"
              aria-expanded={showAgenda}
              aria-controls="dashboard-agenda"
              onClick={() => setShowAgenda((current) => !current)}
            >
              <CalendarDays />
              Research agenda
            </Button>
            <Button variant="ghost" onClick={() => setIsCustomizeOpen(true)}>
              <SlidersHorizontal />
              Customise dashboard
            </Button>
          </div>
        }
      />

      <GlobalSearch tenantId={tenantId} />

      <div id="dashboard-agenda" hidden={!showAgenda}>
        {showAgenda && (
          <Suspense fallback={<LoadingState title="Loading agenda" layout="canvas" />}>
            <ResearchAgenda agenda />
          </Suspense>
        )}
      </div>

      <NewProjectDialog
        open={isNewProjectOpen}
        onOpenChange={setIsNewProjectOpen}
        tenantId={tenantId}
        onCreate={handleCreateProject}
      />
      <TaskDialog
        open={isNewTaskOpen}
        onOpenChange={setIsNewTaskOpen}
        tenantId={tenantId}
        projects={projects}
        modules={modules}
        onSave={handleCreateTask}
      />
      <ModuleDialog
        open={isNewModuleOpen}
        onOpenChange={setIsNewModuleOpen}
        tenantId={tenantId}
        projects={projects}
        members={members}
        onSave={handleCreateModule}
      />
      <NoteDialog
        open={isNewNoteOpen}
        onOpenChange={setIsNewNoteOpen}
        tenantId={tenantId}
        projects={projects}
        modules={modules}
        onSave={handleCreateNote}
      />
      <ConferenceSubmissionDialog
        open={isNewConferenceOpen}
        onOpenChange={setIsNewConferenceOpen}
        tenantId={tenantId}
        onSave={handleCreateConference}
      />

      {summary.length > 0 ? (
        <div className={kpiStyles.row}>
          {summary.map((item) => {
            const tone = summaryCardStyle;
            const card = (
              <Card className={cn(kpiStyles.card, "group relative h-full overflow-hidden transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-primary/25 hover:shadow-[var(--shadow-md)]")}>
                <span
                  className={cn("absolute inset-x-0 top-0 h-1", tone.rail)}
                  aria-hidden="true"
                />
                <CardHeader className={cn(kpiStyles.header, "min-h-[11.25rem] justify-between gap-4 p-5 pt-6")}>
                  <div className={cn(kpiStyles.icons, "flex items-start justify-between gap-3")}>
                    <span
                      className={cn(
                        kpiStyles.icon,
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                        tone.icon,
                      )}
                    >
                      <item.icon className="h-[1.125rem] w-[1.125rem]" />
                    </span>
                    <span className={cn(kpiStyles.arrow, "flex h-7 w-7 items-center justify-center rounded-full bg-accent/70 text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary")}>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div>
                    <CardDescription className={cn(kpiStyles.label, "font-medium text-foreground/80")}>
                      {item.label}
                    </CardDescription>
                    <CardTitle className={cn(kpiStyles.value, "mt-1.5 text-[1.875rem] font-semibold tabular-nums tracking-[-0.04em] text-foreground")}>
                      {item.value}
                    </CardTitle>
                    <p className={cn(kpiStyles.description, "mt-1 text-xs leading-5 text-muted-foreground")}>
                      {item.description}
                    </p>
                  </div>
                </CardHeader>
              </Card>
            );

            return item.to ? (
              <Link
                key={item.label}
                to={item.to}
                className="block h-full min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2"
              >
                {card}
              </Link>
            ) : (
              <div key={item.label}>{card}</div>
            );
          })}
        </div>
      ) : null}
      {/* <WorkOnThisNextBanner /> */}
      {isResizingWidgets ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
          <p className="text-sm">
            Drag a card’s right-edge handle to resize it. Changes save
            automatically when you release. Resizing is available on wide
            screens.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setWidthPreview(null);
              setIsResizingWidgets(false);
            }}
          >
            Finish resizing
          </Button>
        </div>
      ) : null}

      {visibleOrderedWidgets.length > 0 ? (
        <div
          className={
            dynamicLayout
              ? "flex flex-col gap-4 xl:flex-row xl:flex-wrap"
              : "grid grid-cols-1 gap-4 xl:grid-cols-5"
          }
        >
          {visibleOrderedWidgets.map((widget, index) => (
            <div
              key={widget.id}
              data-testid={`dashboard-widget-${widget.id}`}
              className={cn(
                "relative min-w-0 [&>div]:h-full",
                dynamicLayout
                  ? "w-full xl:w-[var(--dashboard-widget-width)]"
                  : XL_COLUMN_SPAN_CLASS[widgetSpans[index]],
              )}
              style={
                dynamicLayout
                  ? ({
                      "--dashboard-widget-width": `calc(${widgetWidths[index]}% - ${(100 - widgetWidths[index]) / 100}rem)`,
                    } as CSSProperties)
                  : undefined
              }
            >
              <div className="min-w-0 overflow-x-auto [&>*]:h-full">
                <widget.component />
              </div>

              {isResizingWidgets ? (
                <DashboardResizeHandle
                  label={widget.label}
                  width={widgetWidths[index]}
                  onPreview={(width) =>
                    setWidthPreview(
                      width === null ? null : { id: widget.id, width },
                    )
                  }
                  onCommit={(width) => resizeWidget(widget.id, width)}
                />
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              All dashboard widgets are hidden.
            </p>
            <Button
              variant="outline"
              onClick={() => setIsCustomizeOpen(true)}
            >
              Customise dashboard
            </Button>
          </CardContent>
        </Card>
      )}
      {/* <ActivityOverviewChart /> */}
      <CustomizeDashboardDialog
        open={isCustomizeOpen}
        onOpenChange={setIsCustomizeOpen}
        kpis={DASHBOARD_KPIS}
        visibleKpis={
          new Set(
            DASHBOARD_KPIS.filter((kpi) => !layout.hidden.includes(kpi.id)).map(
              (kpi) => kpi.id,
            ),
          )
        }
        onToggleKpi={toggleKpi}
        widgets={layout.order.map((id) => DASHBOARD_WIDGETS.find((widget) => widget.id === id)!)}
        visibleWidgets={visibleWidgets}
        onToggle={toggleWidget}
        onMove={moveWidget}
        onReorder={reorderWidgets}
        onReset={resetLayout}
        onResize={() => {
          setWidthPreview(null);
          setIsResizingWidgets(true);
        }}
      />
    </div>
  );
}
