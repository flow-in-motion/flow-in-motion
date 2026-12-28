import { formatEstimate } from "@/lib/time-format";
import { useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  CalendarDays,
  Boxes,
  Banknote,
  BriefcaseBusiness,
  ShieldCheck,
  Users,
  CheckSquare2,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  NotebookPen,
  ClipboardList,
  GraduationCap,
  Presentation,
} from "lucide-react";
import { Link } from "react-router-dom";

import { useCalendarRecords } from "@/api/calendar-records";
import {
  useCalendarMilestones,
  useCreateCalendarEvent,
  useCurrentWorkspace,
  useConferenceCalendar,
  useDeleteCalendarEvent,
  useMe,
  useUpdateCalendarEvent,
  type ApiCalendarEvent,
  type CalendarMilestones,
  type ApiFunding,
  type ApiModule,
  type ApiProject,
  type ApiTask,
} from "@/api/hooks";
import {
  CalendarEventDialog,
  type CalendarEventFormInput,
} from "@/components/calendar/calendar-event-dialog";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";
import { PageHeading } from "@/components/typography/heading";
import { Button } from "@/components/ui/button";
import { paperDisplayTitle } from "@/lib/paper-title";
import { cn } from "@/lib/utils";
import { useSessionListState } from "@/hooks/use-session-list-state";

import { reviewRecordPath, useReviewDeadlines } from "@/api/reviews";

const FILTERS = {
  project: ["Projects", FolderKanban, "border-blue-600 bg-blue-600"],
  module: ["Papers", Boxes, "border-violet-600 bg-violet-600"],
  task: ["Tasks", CheckSquare2, "border-amber-700 bg-amber-700"],
  conference: ["Conferences", Presentation, "border-rose-600 bg-rose-600"],
  event: ["Events", CalendarDays, "border-cyan-700 bg-cyan-700"],
  note: ["Notes", NotebookPen, "border-emerald-700 bg-emerald-700"],
  review: ["Reviews", ClipboardList, "border-amber-700 bg-amber-700"],
  examination: [
    "HDR examinations",
    GraduationCap,
    "border-amber-700 bg-amber-700",
  ],
  funding: ["Funding", Banknote, "border-teal-700 bg-teal-700"],
  supervision: ["Supervision", Users, "border-indigo-600 bg-indigo-600"],
  ethics: ["Ethics", ShieldCheck, "border-fuchsia-700 bg-fuchsia-700"],
  service: ["Service", BriefcaseBusiness, "border-slate-600 bg-slate-600"],
} as const;

const emptyRecords: readonly never[] = [];

type CalendarEvent = {
  id: string;
  kind: keyof typeof FILTERS;
  title: string;
  dueDate: string;
  href: string | null;
  meta: string | null;
};

type CalendarFilter = CalendarEvent["kind"];

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const monthFormatter = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});

function dateKey(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function todayKey() {
  const today = new Date();
  return dateKey(today.getFullYear(), today.getMonth(), today.getDate());
}

function startOfCalendarGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const mondayOffset = (first.getDay() + 6) % 7;
  return new Date(first.getFullYear(), first.getMonth(), 1 - mondayOffset);
}

function buildCalendarDays(month: Date) {
  const start = startOfCalendarGrid(month);
  return Array.from(
    { length: 42 },
    (_, index) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + index),
  );
}

function taskProjectName(task: ApiTask, projectById: Map<string, ApiProject>) {
  if (!task.projectId) return null;
  return projectById.get(task.projectId)?.title ?? null;
}

function kindLabel(kind: CalendarEvent["kind"]) {
  switch (kind) {
    case "funding":
    case "supervision":
    case "ethics":
    case "service":
      return FILTERS[kind][0];
    case "project":
      return "Project";
    case "module":
      return "Paper";
    case "conference":
      return "Conference";
    case "event":
      return "Event";
    case "note":
      return "Note";
    case "review":
      return "Review";
    case "examination":
      return "HDR examination";
    default:
      return "Task";
  }
}

function kindPillClass(kind: CalendarEvent["kind"]) {
  switch (kind) {
    case "funding":
      return "border-l-teal-600 bg-teal-100 text-teal-950 dark:bg-teal-950/60 dark:text-teal-200";
    case "supervision":
      return "border-l-indigo-600 bg-indigo-100 text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-200";
    case "ethics":
      return "border-l-fuchsia-600 bg-fuchsia-100 text-fuchsia-950 dark:bg-fuchsia-950/60 dark:text-fuchsia-200";
    case "service":
      return "border-l-slate-600 bg-slate-100 text-slate-950 dark:bg-slate-950/60 dark:text-slate-200";
    case "project":
      return "border-l-blue-600 bg-blue-100 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200";
    case "module":
      return "border-l-violet-600 bg-violet-100 text-violet-950 dark:bg-violet-950/60 dark:text-violet-200";
    case "conference":
      return "border-l-rose-600 bg-rose-100 text-rose-950 dark:bg-rose-950/60 dark:text-rose-200";
    case "event":
      return "border-l-cyan-600 bg-cyan-100 text-cyan-950 dark:bg-cyan-950/60 dark:text-cyan-200";
    case "note":
      return "border-l-emerald-600 bg-emerald-100 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-200";
    default:
      return "border-l-amber-500 bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-200";
  }
}

function kindMobileBorderClass(kind: CalendarEvent["kind"]) {
  switch (kind) {
    case "funding":
      return "border-teal-200 dark:border-teal-900";
    case "supervision":
      return "border-indigo-200 dark:border-indigo-900";
    case "ethics":
      return "border-fuchsia-200 dark:border-fuchsia-900";
    case "service":
      return "border-slate-200 dark:border-slate-900";
    case "project":
      return "border-blue-200 dark:border-blue-900";
    case "module":
      return "border-violet-200 dark:border-violet-900";
    case "conference":
      return "border-rose-200 dark:border-rose-900";
    case "event":
      return "border-cyan-200 dark:border-cyan-900";
    case "note":
      return "border-emerald-200 dark:border-emerald-900";
    default:
      return "border-amber-200 dark:border-amber-900";
  }
}

function milestoneEvents(
  milestones: CalendarMilestones | undefined,
  funding: readonly ApiFunding[],
  modules: readonly ApiModule[],
) {
  const rows: CalendarEvent[] = [];
  function add(
    kind: CalendarFilter,
    id: string,
    title: string,
    href: string,
    dates: [string, string | null | undefined][],
  ) {
    dates.forEach(([label, date], index) => {
      if (!date) return;
      rows.push({
        id: `milestone:${id}:${index}`,
        kind,
        title: `${title} — ${label}`,
        dueDate: date,
        href,
        meta: null,
      });
    });
  }

  for (const item of funding) {
    const title = [item.fundingBody, item.scheme].filter(Boolean).join(" · ");
    add("funding", item.id, title, `/funding/${item.id}`, [
      ["application deadline", item.applicationDeadline],
      ["follow-up", item.followUpDate],
    ]);
  }
  if (!milestones) return rows;

  for (const person of milestones.supervision) {
    add("supervision", person.id, person.name, "/future/hdr-students", [
      ["supervision starts", person.startDate],
      ["submission due", person.submissionDueDate],
    ]);
  }
  for (const record of milestones.registers) {
    if (record.kind === "service") {
      add("service", record.id, record.name, "/service", [
        ["starts", record.startDate],
        ["ends", record.endDate],
      ]);
    } else {
      add("ethics", record.id, record.name, "/ethics", [
        ["application", record.applicationDate],
        ["approval expires", record.expiryDate],
        ...record.amendments.map((item): [string, string] => [
          `amendment · ${item.name}`,
          item.date,
        ]),
      ]);
    }
  }
  for (const request of milestones.requests) {
    const kind = request.kind === "journal" ? "review" : "examination";
    add(
      kind,
      request.id,
      request.title,
      reviewRecordPath(request.kind, request.id),
      [["requested", request.requestedOn]],
    );
  }
  const paperById = new Map(modules.map((paper) => [paper.id, paper]));
  for (const entry of milestones.journals) {
    const paper = paperById.get(entry.moduleId);
    if (!paper) continue;
    add("module", entry.id, paperDisplayTitle(paper), `/modules/${paper.id}`, [
      [`submitted to ${entry.journal}`, entry.submittedDate],
      [`decision from ${entry.journal}`, entry.decisionDate],
    ]);
  }
  for (const entry of milestones.submissions) {
    add(
      "conference",
      entry.id,
      entry.title,
      `/conferences/${entry.conferenceId}`,
      [
        [`submission due · ${entry.conference}`, entry.submissionDue],
        [`presentation · ${entry.conference}`, entry.presentedDate],
      ],
    );
  }
  return rows;
}

export default function CalendarPage({ agenda = false }: { agenda?: boolean }) {
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const me = useMe();
  const userId = me.data?.id;
  const projectsQuery = useCalendarRecords(tenantId, userId, "projects");
  const projects = projectsQuery.data ?? emptyRecords;
  const modulesQuery = useCalendarRecords(tenantId, userId, "modules");
  const modules = modulesQuery.data ?? emptyRecords;
  const tasksQuery = useCalendarRecords(tenantId, userId, "tasks");
  const tasks = tasksQuery.data ?? emptyRecords;
  const conferencesQuery = useConferenceCalendar(tenantId);
  const conferences = conferencesQuery.data?.data ?? emptyRecords;
  const calendarEventsQuery = useCalendarRecords(
    tenantId,
    userId,
    "calendar-events",
  );
  const calendarEvents = calendarEventsQuery.data ?? emptyRecords;
  const notesQuery = useCalendarRecords(tenantId, userId, "notes");
  const notes = notesQuery.data ?? emptyRecords;
  const reviewsQuery = useReviewDeadlines(tenantId, "all");
  const reviewDeadlines = reviewsQuery.data?.data;
  const fundingQuery = useCalendarRecords(tenantId, userId, "fundings");
  const milestonesQuery = useCalendarMilestones(tenantId, userId);
  const createCalendarEvent = useCreateCalendarEvent(tenantId);
  const updateCalendarEvent = useUpdateCalendarEvent(tenantId);
  const deleteCalendarEvent = useDeleteCalendarEvent(tenantId);
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [activeFilter, setActiveFilter] =
    useSessionListState<CalendarFilter | null>(
      me.data?.id,
      tenantId,
      agenda ? "dashboard:agenda-filter" : "calendar:filter",
      null,
    );
  const [isNewEventOpen, setIsNewEventOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ApiCalendarEvent | null>(
    null,
  );

  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  );

  const calendarEventById = useMemo(
    () => new Map(calendarEvents.map((event) => [event.id, event])),
    [calendarEvents],
  );

  const days = useMemo(() => buildCalendarDays(visibleMonth), [visibleMonth]);

  const events = useMemo(() => {
    const rows = milestoneEvents(
      milestonesQuery.data,
      fundingQuery.data ?? emptyRecords,
      modules,
    ).filter((row) => activeFilter === null || row.kind === activeFilter);
    if (activeFilter === null || activeFilter === "project") {
      for (const project of projects) {
        if (project.scheduledFor) {
          rows.push({
            id: `scheduled:${project.id}`,
            kind: "project",
            title: `${project.title} — scheduled`,
            dueDate: project.scheduledFor,
            href: `/projects/${project.id}`,
            meta: project.status,
          });
        }
        if (!project.dueDate) continue;
        rows.push({
          id: project.id,
          kind: "project",
          title: project.title,
          dueDate: project.dueDate,
          href: `/projects/${project.id}`,
          meta: project.status,
        });
      }
    }
    if (activeFilter === null || activeFilter === "module") {
      for (const module of modules) {
        if (module.workingDate) {
          rows.push({
            id: `paper-work:${module.id}`,
            kind: "module",
            title: `Work on ${paperDisplayTitle(module)}${module.plannedHours ? ` (${formatEstimate(module.plannedHours)})` : ""}`,
            dueDate: module.workingDate,
            href: `/modules/${module.id}`,
            meta: "Planned work",
          });
        }
        if (!module.dueDate) continue;
        rows.push({
          id: module.id,
          kind: "module",
          title: paperDisplayTitle(module),
          dueDate: module.dueDate,
          href: `/modules/${module.id}`,
          meta: module.projectId
            ? (projectById.get(module.projectId)?.title ?? null)
            : "Independent paper",
        });
      }
    }
    if (activeFilter === null || activeFilter === "task") {
      for (const task of tasks) {
        if (!task.dueDate) continue;
        rows.push({
          id: task.id,
          kind: "task",
          title: task.title,
          dueDate: task.dueDate,
          href: `/tasks/${task.id}`,
          meta: taskProjectName(task, projectById),
        });
      }
    }
    if (activeFilter === null || activeFilter === "conference") {
      for (const conference of conferences) {
        if (conference.preparationDate) {
          rows.push({
            id: `${conference.id}-preparation`,
            kind: "conference",
            title: `${conference.name} — preparation`,
            dueDate: conference.preparationDate,
            href: `/conferences/${conference.id}`,
            meta: "Preparation reminder",
          });
        }
        if (conference.submissionDue) {
          rows.push({
            id: `${conference.id}-submission`,
            kind: "conference",
            title: `${conference.name} — submission deadline`,
            dueDate: conference.submissionDue,
            href: `/conferences/${conference.id}`,
            meta: "Submission deadline",
          });
        }

        const eventStart = conference.startDate ?? conference.endDate;
        const eventEnd = conference.endDate ?? conference.startDate;
        if (eventStart && eventEnd) {
          for (const date of days) {
            const key = dateKey(
              date.getFullYear(),
              date.getMonth(),
              date.getDate(),
            );
            if (key < eventStart || key > eventEnd) continue;
            rows.push({
              id: `${conference.id}-event-${key}`,
              kind: "conference",
              title: conference.name,
              dueDate: key,
              href: `/conferences/${conference.id}`,
              meta: conference.location,
            });
          }
        }
      }
    }
    if (activeFilter === null || activeFilter === "event") {
      for (const calendarEvent of calendarEvents) {
        rows.push({
          id: calendarEvent.id,
          kind: "event",
          title: calendarEvent.title,
          dueDate: calendarEvent.eventDate,
          href: null,
          meta: null,
        });
      }
    }
    if (activeFilter === null || activeFilter === "note") {
      for (const note of notes) {
        if (!note.followUpDate) continue;
        rows.push({
          id: note.id,
          kind: "note",
          title: note.title,
          dueDate: note.followUpDate,
          href: `/daily-notes/${note.id}`,
          meta: "Follow up",
        });
      }
    }
    for (const record of reviewDeadlines ?? []) {
      const kind = record.kind === "journal" ? "review" : "examination";
      if (!record.dueOn || (activeFilter !== null && activeFilter !== kind))
        continue;
      rows.push({
        id: `${kind}:${record.id}`,
        kind,
        title:
          (kind === "review" ? record.manuscriptTitle : record.studentName) ||
          kindLabel(kind),
        dueDate: record.dueOn,
        href: reviewRecordPath(record.kind, record.id),
        meta: record.status ?? null,
      });
    }
    return rows.sort((a, b) => a.title.localeCompare(b.title));
  }, [
    activeFilter,
    days,
    milestonesQuery.data,
    fundingQuery.data,
    reviewDeadlines,
    calendarEvents,
    conferences,
    modules,
    notes,
    projectById,
    projects,
    tasks,
  ]);

  const eventsByDate = useMemo(() => {
    const grouped = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const entries = grouped.get(event.dueDate);
      if (entries) entries.push(event);
      else grouped.set(event.dueDate, [event]);
    }
    return grouped;
  }, [events]);

  const currentTodayKey = todayKey();

  function changeMonth(offset: number) {
    setVisibleMonth(
      (current) =>
        new Date(current.getFullYear(), current.getMonth() + offset, 1),
    );
  }

  function goToToday() {
    const today = new Date();
    setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1));
  }

  function toggleFilter(filter: CalendarFilter) {
    setActiveFilter((current) => (current === filter ? null : filter));
  }

  async function handleCreateEvent(input: CalendarEventFormInput) {
    await createCalendarEvent.mutateAsync(input);
  }

  async function handleUpdateEvent(input: CalendarEventFormInput) {
    if (!editingEvent) return;
    await updateCalendarEvent.mutateAsync({ eventId: editingEvent.id, input });
  }

  async function handleDeleteEvent() {
    if (!editingEvent) return;
    await deleteCalendarEvent.mutateAsync(editingEvent.id);
  }

  const sources = [
    workspace,
    me,
    projectsQuery,
    modulesQuery,
    tasksQuery,
    conferencesQuery,
    calendarEventsQuery,
    notesQuery,
    reviewsQuery,
    fundingQuery,
    milestonesQuery,
  ];
  const failed = sources.filter((source) => source.isError);
  if (failed.length) {
    return (
      <ErrorState
        title={
          agenda ? "Research agenda could not be loaded" : "Calendar could not be loaded"
        }
        description={failed[0].error?.message ?? "Please try again."}
        onRetry={() =>
          void Promise.all(failed.map((source) => source.refetch()))
        }
      />
    );
  }
  if (sources.some((source) => source.isPending)) {
    return (
      <LoadingState
        title={agenda ? "Loading research agenda" : "Loading calendar"}
        layout="canvas"
      />
    );
  }

  return (
    <div className="page-stack">
      {!agenda && (
        <PageHeading
          icon={CalendarIcon}
          tone="cyan"
          eyebrow="Planning"
          title="Calendar"
          description="View scheduled work, deadlines, submissions and follow-ups across your research."
          actions={
            <Button onClick={() => setIsNewEventOpen(true)}>New Event</Button>
          }
        />
      )}

      <CalendarEventDialog
        open={isNewEventOpen}
        onOpenChange={setIsNewEventOpen}
        onSave={handleCreateEvent}
      />
      <CalendarEventDialog
        open={editingEvent !== null}
        onOpenChange={(open) => {
          if (!open) setEditingEvent(null);
        }}
        event={editingEvent}
        onSave={handleUpdateEvent}
        onDelete={handleDeleteEvent}
      />

      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-col gap-4 border-b border-primary/10 bg-gradient-to-r from-accent/60 via-card/80 to-card p-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={goToToday}>
              Today
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => changeMonth(-1)}
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => changeMonth(1)}
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <h2
              className="ml-1 text-lg font-semibold sm:text-xl"
              aria-live="polite"
            >
              {monthFormatter.format(visibleMonth)}
            </h2>
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            aria-label="Calendar filters"
          >
            <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Show
            </span>
            {(Object.keys(FILTERS) as CalendarFilter[]).map((kind) => {
              const [label, Icon, selected] = FILTERS[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={activeFilter === kind}
                  onClick={() => toggleFilter(kind)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                    activeFilter === kind
                      ? `${selected} text-white`
                      : "border-border bg-background text-muted-foreground hover:bg-accent",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {!agenda && (
          <>
            <div className="hidden grid-cols-7 border-b border-primary/10 bg-accent/45 md:grid">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  {day.slice(0, 3)}
                </div>
              ))}
            </div>

            <div className="hidden grid-cols-7 md:grid">
              {days.map((day) => {
                const key = dateKey(
                  day.getFullYear(),
                  day.getMonth(),
                  day.getDate(),
                );
                const dayEvents = eventsByDate.get(key) ?? [];
                const inMonth = day.getMonth() === visibleMonth.getMonth();
                const isToday = key === currentTodayKey;
                return (
                  <div
                    key={key}
                    className={cn(
                      "min-h-32 border-b border-r border-border p-2 last:border-r-0 lg:min-h-36",
                      !inMonth && "bg-muted/20",
                    )}
                  >
                    <div className="mb-1 flex justify-end">
                      <span
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-full text-sm",
                          isToday &&
                            "bg-primary font-semibold text-primary-foreground",
                          !inMonth && !isToday && "text-muted-foreground/60",
                        )}
                      >
                        {day.getDate()}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {dayEvents.map((event) => {
                        const Icon = FILTERS[event.kind][1];
                        const title = `${kindLabel(event.kind)}: ${event.title}`;
                        const pillClassName = cn(
                          "flex w-full items-center gap-1 rounded-md border-l-4 px-2 py-1 text-left text-xs font-medium transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          kindPillClass(event.kind),
                        );
                        const key = `${event.kind}-${event.id}`;
                        const body = (
                          <>
                            <Icon aria-hidden="true" className="size-3 shrink-0" />
                            <span className="min-w-0 truncate">{event.title}</span>
                          </>
                        );

                        if (event.href) {
                          return (
                            <Link
                              key={key}
                              to={event.href}
                              title={title}
                              className={pillClassName}
                            >
                              {body}
                            </Link>
                          );
                        }

                        const canEdit =
                          calendarEventById.get(event.id)?.createdBy ===
                          me.data?.id;
                        if (!canEdit) {
                          return (
                            <span
                              key={key}
                              title={title}
                              className={cn(pillClassName, "cursor-default")}
                            >
                              {body}
                            </span>
                          );
                        }

                        return (
                          <button
                            key={key}
                            type="button"
                            title={title}
                            onClick={() =>
                              setEditingEvent(
                                calendarEventById.get(event.id) ?? null,
                              )
                            }
                            className={pillClassName}
                          >
                            {body}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
        <div
          className={cn(
            "divide-y divide-border",
            agenda ? "max-h-[32rem] overflow-y-auto" : "md:hidden",
          )}
          key={visibleMonth.getTime()}
        >
          {days
            .filter((day) => day.getMonth() === visibleMonth.getMonth())
            .map((day) => {
              const key = dateKey(
                day.getFullYear(),
                day.getMonth(),
                day.getDate(),
              );
              const dayEvents = eventsByDate.get(key) ?? [];
              if (dayEvents.length === 0) return null;
              return (
                <div
                  key={key}
                  className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 p-4"
                >
                  <div>
                    <div className="text-xs font-semibold uppercase text-muted-foreground">
                      {WEEKDAYS[(day.getDay() + 6) % 7].slice(0, 3)}
                    </div>
                    <div className="text-sm font-semibold">
                      {shortDateFormatter.format(day)}
                    </div>
                  </div>
                  <div className="space-y-2">
                    {dayEvents.map((event) => {
                      const Icon = FILTERS[event.kind][1];
                      const rowClassName = cn(
                        "block w-full rounded-lg border p-2.5 text-left text-sm transition-colors hover:bg-accent",
                        kindMobileBorderClass(event.kind),
                      );
                      const key = `${event.kind}-${event.id}`;
                      const body = (
                        <>
                          <span className="break-words font-medium">
                            {event.title}
                          </span>
                          <span className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground">
                            <Icon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                            <span>
                              {kindLabel(event.kind)}
                              {event.meta ? ` · ${event.meta}` : ""}
                            </span>
                          </span>
                        </>
                      );

                      if (event.href) {
                        return (
                          <Link
                            key={key}
                            to={event.href}
                            className={rowClassName}
                          >
                            {body}
                          </Link>
                        );
                      }

                      const canEdit =
                        calendarEventById.get(event.id)?.createdBy ===
                        me.data?.id;
                      if (!canEdit) {
                        return (
                          <div
                            key={key}
                            className={cn(
                              rowClassName,
                              "cursor-default hover:bg-transparent",
                            )}
                          >
                            {body}
                          </div>
                        );
                      }

                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            setEditingEvent(
                              calendarEventById.get(event.id) ?? null,
                            )
                          }
                          className={rowClassName}
                        >
                          {body}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          {events.filter((event) =>
            event.dueDate.startsWith(
              dateKey(
                visibleMonth.getFullYear(),
                visibleMonth.getMonth(),
                1,
              ).slice(0, 7),
            ),
          ).length === 0 ? (
            <div className="p-10 text-center text-sm text-muted-foreground">
              No matching activities this month.
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
