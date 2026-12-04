import { WorkTimerControls } from "@/components/time-tracking/work-timer-controls";
import { PAPER_STATUSES } from "@/lib/paper-status";
import { useEffect, useMemo, useState } from "react";
import { FolderKanban, Pencil, Trash2, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";

import {
  useArchiveProject,
  useProjectArchiveImpact,
  useCurrentWorkspace,
  useMe,
  useMembers,
  useModules,
  useProjects,
  useNotes,
  useCreateProject,
  useUpdateProjectCollaboratorRole,
  useUpdateProject,
  useTrackEvent,
  type ApiProject,
} from "@/api/hooks";
import { ColumnVisibilityMenu } from "@/components/dashboard/column-visibility-menu";
import { MultiSelectFilter } from "@/components/dashboard/multi-select-filter";
import { LoadingState } from "@/components/shared/loading-state";
import { ErrorState } from "@/components/shared/error-state";
import { InlineFieldSelect } from "@/components/shared/inline-field-select";
import { PageHeading } from "@/components/typography/heading";
import {
  NewProjectDialog,
  type NewProjectInput,
} from "@/components/projects/new-project-dialog";
import { ProjectCollaborators } from "@/components/projects/project-collaborators";
import { ArchiveProjectDialog } from "@/components/projects/archive-project-dialog";
import { SearchInput } from "@/components/shared/search-input";
import { SortableHeader } from "@/components/shared/sortable-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatListDate, isOverdue } from "@/lib/list-format";
import { cn } from "@/lib/utils";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { useSessionListState } from "@/hooks/use-session-list-state";
import { rolePillClass, statusPillClass } from "@/lib/tones";
import { getSortHint } from "@/lib/sort-hints";

const STATUS_OPTIONS = PAPER_STATUSES;
const ROLE_OPTIONS = ["Owner", "Collaborator", "Supervisor", "Lead"] as const;

function toggleFilterValue(selected: Set<string>, value: string) {
  const next = new Set(selected);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

const PROJECT_COLUMNS = [
  { id: "project", label: "Project", width: "minmax(240px,360px)", hintKind: "text" },
  { id: "role", label: "My Role", width: "110px", hintKind: "text" },
  { id: "status", label: "Status", width: "110px", hintKind: "order" },
  { id: "papers", label: "Papers", width: "80px", hintKind: "count" },
  { id: "notes", label: "Notes", width: "80px", hintKind: "count" },
  { id: "scheduled", label: "Scheduled For", width: "130px", hintKind: "due" },
  { id: "due", label: "Due Date", width: "110px", hintKind: "due" },
] as const;

type SortColumn = (typeof PROJECT_COLUMNS)[number]["id"];
type SortDirection = "asc" | "desc";

const PROJECT_STATUS_ORDER: Record<string, number> = Object.fromEntries(
  PAPER_STATUSES.map((status, index) => [status, index]),
);
export default function ProjectsPage() {
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const [page, setPage] = useState(1);

  const projectsQuery = useProjects(tenantId, page);
  const generalProject = projectsQuery.data?.generalProject ?? null;
  const paginationMeta = projectsQuery.data?.meta;
  const modulesQuery = useModules(tenantId);
  const modules = modulesQuery.data?.data ?? [];
  const notesQuery = useNotes(tenantId);
  const notes = notesQuery.data?.data ?? [];
  const me = useMe();

  const createProject = useCreateProject(tenantId);
  const updateProject = useUpdateProject(tenantId);
  const updateProjectRole = useUpdateProjectCollaboratorRole(tenantId);
  const archiveProject = useArchiveProject(tenantId);
  const trackEvent = useTrackEvent(tenantId);

  const [isNewProjectOpen, setIsNewProjectOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [archivingProject, setArchivingProject] = useState<ApiProject | null>(
    null,
  );
  const [sharingProject, setSharingProject] = useState<ApiProject | null>(null);
  const archiveImpact = useProjectArchiveImpact(
    tenantId,
    archivingProject?.id ?? "",
    archivingProject !== null,
  );
  const membersQuery = useMembers(tenantId, 1, sharingProject !== null);
  const members = membersQuery.data?.data ?? [];
  const [search, setSearch] = useSessionListState<string>(
    me.data?.id,
    tenantId,
    "projects:search",
    "",
  );
  const [storedStatuses, setStatuses] = useSessionListState<Set<string>>(
    me.data?.id,
    tenantId,
    "projects:statuses",
    () => new Set(),
  );
  const [storedRoles, setRoles] = useSessionListState<Set<string>>(
    me.data?.id,
    tenantId,
    "projects:roles",
    () => new Set(),
  );
  const statuses = useMemo(
    () => new Set<string>(STATUS_OPTIONS.filter((option) => storedStatuses.has(option))),
    [storedStatuses],
  );
  const roles = useMemo(
    () => new Set<string>(ROLE_OPTIONS.filter((option) => storedRoles.has(option))),
    [storedRoles],
  );
  useEffect(() => {
    if (statuses.size !== storedStatuses.size) setStatuses(statuses);
    if (roles.size !== storedRoles.size) setRoles(roles);
  }, [roles, setRoles, setStatuses, statuses, storedRoles, storedStatuses]);
  const [sortColumn, setSortColumn] = useSessionListState<SortColumn>(
    me.data?.id,
    tenantId,
    "projects:sort-column",
    "due",
  );
  const [sortDirection, setSortDirection] = useSessionListState<SortDirection>(
    me.data?.id,
    tenantId,
    "projects:sort-direction",
    "asc",
  );
  useEffect(() => {
    setPage(1);
  }, [me.data?.id, tenantId, search, statuses, roles, sortColumn, sortDirection]);
  const columns = useColumnVisibility(
    PROJECT_COLUMNS.map((column) => column.id),
    "projects",
  );
  const gridTemplate = PROJECT_COLUMNS.filter((column) =>
    columns.visibleColumns.has(column.id),
  )
    .map((column) => column.width)
    .join(" ");

  const noteCountByProject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of notes) {
      if (!note.projectId) continue;
      counts.set(note.projectId, (counts.get(note.projectId) ?? 0) + 1);
    }
    return counts;
  }, [notes]);

  const moduleCountByProject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const module of modules) {
      if (!module.projectId) continue;
      counts.set(module.projectId, (counts.get(module.projectId) ?? 0) + 1);
    }
    return counts;
  }, [modules]);

  function handleSort(column: SortColumn) {
    if (column === sortColumn) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  }

  function compareProjects(a: ApiProject, b: ApiProject, column: SortColumn) {
    switch (column) {
      case "project":
        return a.title.localeCompare(b.title);
      case "role":
        return (a.role ?? "").localeCompare(b.role ?? "");
      case "status":
        return (
          (PROJECT_STATUS_ORDER[a.status ?? ""] ?? 99) -
          (PROJECT_STATUS_ORDER[b.status ?? ""] ?? 99)
        );
      case "papers":
        return (
          (moduleCountByProject.get(a.id) ?? 0) -
          (moduleCountByProject.get(b.id) ?? 0)
        );
      case "notes":
        return (
          (noteCountByProject.get(a.id) ?? 0) -
          (noteCountByProject.get(b.id) ?? 0)
        );
      case "scheduled":
        return (a.scheduledFor ?? "").localeCompare(b.scheduledFor ?? "");
      case "due":
        return (a.dueDate ?? "").localeCompare(b.dueDate ?? "");
    }
  }

  const visibleProjects = useMemo(() => {
    const rows = [
      ...(generalProject ? [generalProject] : []),
      ...(projectsQuery.data?.data ?? []),
    ];
    const query = search.trim().toLowerCase();
    const filtered = rows.filter((project) => {
      if (statuses.size > 0 && !statuses.has(project.status ?? "")) return false;
      if (roles.size > 0 && !roles.has(project.role ?? "")) return false;
      if (
        query &&
        !project.title.toLowerCase().includes(query) &&
        !(project.researchArea?.toLowerCase().includes(query) ?? false)
      ) {
        return false;
      }
      return true;
    });
    return [...filtered].sort(
      (a, b) =>
        compareProjects(a, b, sortColumn) * (sortDirection === "asc" ? 1 : -1),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    projectsQuery.data,
    generalProject,
    search,
    statuses,
    roles,
    sortColumn,
    sortDirection,
    moduleCountByProject,
    noteCountByProject,
  ]);

  const hasActiveFilters =
    search !== "" || statuses.size > 0 || roles.size > 0;

  function clearFilters() {
    setSearch("");
    setStatuses(new Set());
    setRoles(new Set());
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

  function handleDeleteProject(project: ApiProject) {
    setArchivingProject(project);
  }

  if (workspace.isPending || projectsQuery.isPending) {
    return <LoadingState title="Loading projects" layout="list" />;
  }
  if (projectsQuery.isError) {
    return (
      <ErrorState
        title="Projects could not be loaded"
        description={projectsQuery.error.message}
        onRetry={() => void projectsQuery.refetch()}
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeading
        icon={FolderKanban}
        tone="blue"
        eyebrow="Workflows"
        title="Projects"
        description="Track research work by stage, dates, collaborators and outstanding tasks."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => setIsNewProjectOpen(true)}>
              New Project
            </Button>
          </div>
        }
      />

      <NewProjectDialog
        open={isNewProjectOpen}
        onOpenChange={setIsNewProjectOpen}
        tenantId={tenantId}
        onCreate={handleCreateProject}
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
      <ArchiveProjectDialog
        open={archivingProject !== null}
        onOpenChange={(open) => {
          if (!open) setArchivingProject(null);
        }}
        project={archivingProject}
        impact={archiveImpact.data}
        impactPending={archiveImpact.isPending}
        onArchive={(input) => archiveProject.mutateAsync(input)}
        isPending={archiveProject.isPending}
      />
      <Dialog
        open={sharingProject !== null}
        onOpenChange={(open) => {
          if (!open) setSharingProject(null);
        }}
      >
        <DialogContent className="overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Project collaborators</DialogTitle>
            <DialogDescription>
              Invite collaborators to {sharingProject?.title ?? "this project"}{" "}
              by email and manage pending access.
            </DialogDescription>
          </DialogHeader>
          {sharingProject ? (
            <ProjectCollaborators
              tenantId={tenantId}
              projectId={sharingProject.id}
              ownerUserId={sharingProject.userId}
              members={members}
              entityTitle={sharingProject.title}
              canManage={me.data?.id === sharingProject.userId}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <div className="surface-toolbar flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <SearchInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
            clearLabel="Clear project search"
            placeholder="Search projects…"
            className="sm:max-w-xs"
          />
          <MultiSelectFilter
            options={STATUS_OPTIONS}
            selected={statuses}
            label="Status"
            pluralLabel="statuses"
            triggerClassName="sm:min-w-40"
            onToggle={(value) => setStatuses(toggleFilterValue(statuses, value))}
            onClear={() => setStatuses(new Set())}
          />
          <MultiSelectFilter
            options={ROLE_OPTIONS}
            selected={roles}
            label="Role"
            pluralLabel="roles"
            triggerClassName="sm:min-w-40"
            onToggle={(value) => setRoles(toggleFilterValue(roles, value))}
            onClear={() => setRoles(new Set())}
          />
          <ColumnVisibilityMenu
            columns={PROJECT_COLUMNS}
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
      </div>

      {paginationMeta ? (
        <PaginationControls
          page={paginationMeta.page}
          pageSize={paginationMeta.pageSize}
          totalItems={paginationMeta.totalItems}
          totalPages={paginationMeta.totalPages}
          isPending={projectsQuery.isFetching}
          onPageChange={setPage}
        />
      ) : null}

      <div className="overflow-x-auto rounded-lg border bg-card p-2 sm:p-3">
        <div className="min-w-[900px]">
          <div
            className="mb-1 grid gap-4 rounded-md bg-muted/65 px-4 py-3 text-[0.6875rem] font-semibold uppercase tracking-[0.07em] text-muted-foreground"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            {PROJECT_COLUMNS.filter((column) =>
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
            {visibleProjects.length === 0 ? (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                No projects match the current filters.
              </div>
            ) : (
              visibleProjects.map((project) => (
                <div
                  key={project.id}
                  className="grid items-center gap-4 rounded-md border border-transparent bg-card px-4 py-3.5 transition-colors hover:bg-muted/45"
                  style={{ gridTemplateColumns: gridTemplate }}
                >
                  {columns.isColumnVisible("project") ? (
                    <div className="flex flex-col gap-0.5">
                      {project.displayId ? (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {project.displayId}
                        </span>
                      ) : null}
                      <div className="flex items-start gap-2">
                        <Link
                          to={`/projects/${project.id}`}
                          className="font-semibold leading-tight text-foreground transition-colors hover:text-primary hover:underline"
                        >
                          {project.title}
                        </Link>
                        {project.tenantId === tenantId ? (
                          <button
                            type="button"
                            onClick={() => setSharingProject(project)}
                            aria-label={`Manage collaborators for ${project.title}`}
                            title="Manage collaborators"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        <WorkTimerControls kind="project" targetId={project.id} title={project.title} />
                        <Link
                          to={`/projects/${project.id}?edit=true`}
                          aria-label={`Edit ${project.title}`}
                          title="Edit project"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDeleteProject(project)}
                          aria-label={`Delete ${project.title}`}
                          title="Delete project"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <span className="line-clamp-3 max-w-md break-words text-xs leading-4 text-muted-foreground">
                        {project.description ||
                          project.researchArea ||
                          "No description"}
                      </span>
                    </div>
                  ) : null}

                  {columns.isColumnVisible("role") ? (
                    <InlineFieldSelect
                      value={project.role}
                      options={ROLE_OPTIONS}
                      fieldLabel="role"
                      itemLabel={project.title}
                      valueClassName={rolePillClass}
                      disabled={!me.data?.id || project.role === null}
                      onChange={async (nextRole) => {
                        setActionError(null);
                        if (!me.data?.id) {
                          throw new Error(
                            "Your account could not be identified.",
                          );
                        }
                        await updateProjectRole.mutateAsync({
                          projectId: project.id,
                          userId: me.data.id,
                          role: nextRole,
                        });
                      }}
                      onError={(message) =>
                        setActionError(
                          `Could not update your role for “${project.title}”. ${message}`,
                        )
                      }
                    />
                  ) : null}

                  {columns.isColumnVisible("status") ? (
                    <InlineFieldSelect
                      value={project.status}
                      options={STATUS_OPTIONS}
                      fieldLabel="status"
                      itemLabel={project.title}
                      valueClassName={statusPillClass}
                      onChange={async (nextStatus) => {
                        setActionError(null);
                        await updateProject.mutateAsync({
                          projectId: project.id,
                          input: { status: nextStatus },
                        });
                      }}
                      onError={(message) =>
                        setActionError(
                          `Could not update the status for “${project.title}”. ${message}`,
                        )
                      }
                    />
                  ) : null}

                  {columns.isColumnVisible("papers") ? (
                    <span className="text-sm text-muted-foreground">
                      {moduleCountByProject.get(project.id) ?? 0}
                    </span>
                  ) : null}

                  {columns.isColumnVisible("notes") ? (
                    <span className="text-sm text-muted-foreground">
                      {noteCountByProject.get(project.id) ?? 0}
                    </span>
                  ) : null}

                  {columns.isColumnVisible("scheduled") ? (
                    <span className="text-sm tabular-nums text-muted-foreground">
                      {formatListDate(project.scheduledFor)}
                    </span>
                  ) : null}

                  {columns.isColumnVisible("due") ? (
                    <span
                      className={cn(
                        "text-sm tabular-nums",
                        isOverdue(
                          project.dueDate,
                          project.status === "Complete",
                        )
                          ? "font-semibold text-destructive"
                          : "text-muted-foreground",
                      )}
                    >
                      {formatListDate(project.dueDate)}
                    </span>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
