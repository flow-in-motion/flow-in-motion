import { WorkTimerControls } from "@/components/time-tracking/work-timer-controls";
import { useListSearch } from "@/hooks/use-list-search";
import { useEffect, useMemo, useState } from "react";
import { NotebookPen, Pencil, Pin, Trash2, UserPlus } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useSessionListState } from "@/hooks/use-session-list-state";

import {
  useCreateNote,
  useCurrentWorkspace,
  useDeleteNote,
  useMe,
  useMembers,
  useModules,
  useNotes,
  useProjects,
  useTrackEvent,
  useUpdateNote,
  type ApiNote,
} from "@/api/hooks";
import { ColumnVisibilityMenu } from "@/components/dashboard/column-visibility-menu";
import { NoteDialog, type NoteFormInput } from "@/components/notes/note-dialog";
import { NoteMembersManager } from "@/components/notes/note-members";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";
import { SearchInput } from "@/components/shared/search-input";
import { PageHeading } from "@/components/typography/heading";
import { SortableHeader } from "@/components/shared/sortable-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { formatListDate, isOverdue } from "@/lib/list-format";
import { paperDisplayTitle } from "@/lib/paper-title";
import { cn } from "@/lib/utils";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { TASK_NOTE_SHARING_ENABLED } from "@/lib/feature-flags";
import { getSortHint } from "@/lib/sort-hints";

const VISIBILITY_FILTERS = ["All", "Private", "Shared"] as const;
type VisibilityFilter = (typeof VISIBILITY_FILTERS)[number];

type SortColumn =
  "note" | "content" | "linkedTo" | "visibility" | "followUp" | "created";
type SortDirection = "asc" | "desc";

const NOTE_COLUMNS = [
  { id: "note", label: "Note", width: "minmax(220px,1.5fr)", hintKind: "text" },
  { id: "linkedTo", label: "Linked to", width: "170px", hintKind: "text" },
  { id: "content", label: "Content", width: "minmax(260px,2fr)", hintKind: "text" },
  { id: "visibility", label: "Visibility", width: "110px", hintKind: "text" },
  { id: "followUp", label: "Follow-up", width: "120px", hintKind: "due" },
  { id: "created", label: "Created", width: "150px", hintKind: "created" },
] as const;
const availableNoteColumns = NOTE_COLUMNS.filter(
  (column) => TASK_NOTE_SHARING_ENABLED || column.id !== "visibility",
);

function noteTitle(note: ApiNote) {
  return note.title || "Untitled note";
}

function notePreview(content: string | null) {
  const words = content?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (words.length === 0) return "—";
  return words.slice(0, 10).join(" ") + (words.length > 10 ? "…" : "");
}

function visibilityPillClass(visibility: string | null) {
  return visibility === "Shared"
    ? "border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-400"
    : "border-border text-muted-foreground";
}

export default function DailyNotesPage() {
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const me = useMe();
  const [searchParams, setSearchParams] = useSearchParams();

  const { page, setPage, search, setSearch, requestSearch } = useListSearch({
    userId: me.data?.id,
    workspaceId: tenantId,
    preferenceKey: "notes",
  });

  const [pageSize, setPageSize] = useSessionListState<number | "all">(
    me.data?.id,
    tenantId,
    "notes:page-size",
    20,
  );

  const notesQuery = useNotes(tenantId, undefined, page, true, {
    includeShared: true,
    pageSize,
    search: requestSearch,
  });
  const notes = notesQuery.data?.data ?? [];
  const paginationMeta = notesQuery.data?.meta;
  const projectsQuery = useProjects(tenantId);
  const projects = projectsQuery.data?.data ?? [];
  const generalProject = projectsQuery.data?.generalProject ?? null;
  const modulesQuery = useModules(tenantId);
  const modules = modulesQuery.data?.data ?? [];

  const [isNewNoteOpen, setIsNewNoteOpen] = useState(false);
  const [newNoteInitialProjectId, setNewNoteInitialProjectId] = useState<
    string | undefined
  >();
  const [newNoteInitialModuleId, setNewNoteInitialModuleId] = useState<
    string | undefined
  >();
  const [sharingNote, setSharingNote] = useState<ApiNote | null>(null);
  const membersQuery = useMembers(tenantId, 1, sharingNote !== null);
  const members = membersQuery.data?.data ?? [];

  const createNote = useCreateNote(tenantId);
  const deleteNote = useDeleteNote(tenantId);
  const updateNote = useUpdateNote(tenantId);
  const [pinningNoteId, setPinningNoteId] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const trackEvent = useTrackEvent(tenantId);

  const [visibility, setVisibility] = useSessionListState<VisibilityFilter>(
    me.data?.id,
    tenantId,
    "notes:visibility",
    "All",
  );
  const [sortColumn, setSortColumn] = useSessionListState<SortColumn>(
    me.data?.id,
    tenantId,
    "notes:sort-column",
    "created",
  );
  const [sortDirection, setSortDirection] = useSessionListState<SortDirection>(
    me.data?.id,
    tenantId,
    "notes:sort-direction",
    "desc",
  );
  const effectiveVisibility = TASK_NOTE_SHARING_ENABLED ? visibility : "All";

  const hiddenVisibilitySort =
    !TASK_NOTE_SHARING_ENABLED && sortColumn === "visibility";

  const effectiveSortColumn: SortColumn =
    hiddenVisibilitySort ? "created" : sortColumn;

  const effectiveSortDirection: SortDirection =
    hiddenVisibilitySort ? "desc" : sortDirection;
  useEffect(() => {
      setPage(1);
    }, [
      setPage,
      tenantId,
      effectiveVisibility,
      effectiveSortColumn,
      effectiveSortDirection,
    ]);

  useEffect(() => {
    if (searchParams.get("new") !== "true") return;
    const linkedProjectId = searchParams.get("projectId") ?? "";
    const linkedModuleId = searchParams.get("moduleId") ?? "";
    setNewNoteInitialModuleId(linkedModuleId || undefined);
    setNewNoteInitialProjectId(
      linkedModuleId ? undefined : linkedProjectId || undefined,
    );
    setIsNewNoteOpen(true);
    setSearchParams(
      (params) => {
        params.delete("new");
        params.delete("projectId");
        params.delete("moduleId");
        return params;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);

  const columns = useColumnVisibility(
    NOTE_COLUMNS.map((column) => column.id),
    "daily-notes",
  );
  const gridTemplate = availableNoteColumns
  .filter((column) => columns.visibleColumns.has(column.id))
  .map((column) => column.width)
  .join(" ");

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

  const moduleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const module of modules) map.set(module.id, paperDisplayTitle(module));
    return map;
  }, [modules]);

  // Someone else's pin does not reorder this person's list.
  const isPinned = (note: ApiNote) =>
    Boolean(note.pinned) && note.tenantId === tenantId;

  function linkTargetLabel(note: ApiNote) {
    // The parent belongs to another workspace and was not shared.
    if (note.tenantId !== tenantId) return "Shared with you";
    if (note.moduleId) return moduleById.get(note.moduleId) ?? "Unknown paper";
    if (note.projectId)
      return projectById.get(note.projectId) ?? "Unknown project";
    return "General";
  }

  function handleSort(column: SortColumn) {
    if (column === sortColumn) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  }

  function compareNotes(a: ApiNote, b: ApiNote, column: SortColumn) {
    switch (column) {
      case "note":
        return (a.title ?? "").localeCompare(b.title ?? "");
      case "content":
        return (a.content ?? "").localeCompare(b.content ?? "");
      case "linkedTo":
        return linkTargetLabel(a).localeCompare(linkTargetLabel(b));
      case "visibility":
        return (a.visibility ?? "").localeCompare(b.visibility ?? "");
      case "followUp":
        return (a.followUpDate ?? "").localeCompare(b.followUpDate ?? "");
      case "created":
        return (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
    }
  }

  const visibleNotes = useMemo(() => {
    const filtered = notes.filter((note) => {
      if (
        effectiveVisibility !== "All" &&
        (note.visibility ?? "Private") !== effectiveVisibility
      ) {
        return false;
      }
      return true;
    });
    // Pinned notes always stay at the top, whatever the sort column.
    return [...filtered].sort(
      (a, b) =>
        Number(isPinned(b)) - Number(isPinned(a)) ||
        compareNotes(a, b, effectiveSortColumn) *
          (effectiveSortDirection === "asc" ? 1 : -1),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    notes,
    search,
    effectiveVisibility,
    effectiveSortColumn,
    effectiveSortDirection,
    projectById,
    moduleById,
  ]);

  const hasActiveFilters =
    search !== "" || effectiveVisibility !== "All";

  function clearFilters() {
    setSearch("");
    setVisibility("All");
  }

  function startAdding() {
    setNewNoteInitialProjectId(undefined);
    setNewNoteInitialModuleId(undefined);
    setIsNewNoteOpen(true);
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

  async function handleTogglePin(note: ApiNote) {
    if (pinningNoteId) return;
    setPinningNoteId(note.id);
    setPinError(null);
    try {
      await updateNote.mutateAsync({
        noteId: note.id,
        input: { pinned: !note.pinned },
      });
    } catch (error) {
      setPinError(
        error instanceof Error
          ? error.message
          : "The note pin could not be updated.",
      );
    } finally {
      setPinningNoteId(null);
    }
  }

  async function handleDeleteNote(note: ApiNote) {
    if (!window.confirm(`Delete "${noteTitle(note)}"? This cannot be undone.`))
      return;
    await deleteNote.mutateAsync(note.id);
  }

  if (workspace.isPending || notesQuery.isPending) {
    return <LoadingState title="Loading notes" layout="list" />;
  }
  if (notesQuery.isError) {
    return (
      <ErrorState
        title="Notes could not be loaded"
        description={notesQuery.error.message}
        onRetry={() =>
          pageSize === "all" ? setPageSize(20) : void notesQuery.refetch()
        }
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeading
        icon={NotebookPen}
        tone="violet"
        eyebrow="Research journal"
        title="Notes"
        description="Capture research updates, decisions and observations, then connect them to projects or papers."
        actions={<Button onClick={startAdding}>New Note</Button>}
      />

      <NoteDialog
        open={isNewNoteOpen}
        onOpenChange={setIsNewNoteOpen}
        tenantId={tenantId}
        projects={projects}
        modules={modules}
        initialProjectId={newNoteInitialProjectId}
        initialModuleId={newNoteInitialModuleId}
        onSave={handleCreateNote}
      />
      <Dialog
        open={sharingNote !== null}
        onOpenChange={(open) => {
          if (!open) setSharingNote(null);
        }}
      >
        <DialogContent className="overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Note collaborators</DialogTitle>
            <DialogDescription>
              Invite collaborators to{" "}
              {sharingNote ? noteTitle(sharingNote) : "this note"} by email and
              manage pending access.
            </DialogDescription>
          </DialogHeader>
          {sharingNote ? (
            <NoteMembersManager
              tenantId={tenantId}
              noteId={sharingNote.id}
              noteTitle={noteTitle(sharingNote)}
              ownerUserId={sharingNote.createdBy}
              members={members}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <div className="surface-toolbar flex flex-wrap items-center gap-3">
        <SearchInput
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={() => setSearch("")}
          clearLabel="Clear note search"
          placeholder="Search notes…"
          className="sm:max-w-xs"
        />
        {TASK_NOTE_SHARING_ENABLED ? (
          <Select
            value={visibility}
            onValueChange={(value) => setVisibility(value as VisibilityFilter)}
          >
            <SelectTrigger className="sm:w-40">
              <SelectValue placeholder="Visibility" />
            </SelectTrigger>
            <SelectContent>
              {VISIBILITY_FILTERS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option === "All" ? "All visibilities" : option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <ColumnVisibilityMenu
          columns={availableNoteColumns}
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

      {paginationMeta ? (
        <PaginationControls
          page={paginationMeta.page}
          pageSize={paginationMeta.pageSize}
          selectedPageSize={pageSize}
          totalItems={paginationMeta.totalItems}
          totalPages={paginationMeta.totalPages}
          isPending={notesQuery.isFetching}
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => {
            setPageSize(nextPageSize);
            setPage(1);
          }}
        />
      ) : null}

      {pinError ? (
        <p role="alert" className="text-sm text-destructive">
          {pinError}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-lg border bg-card p-2 sm:p-3">
        <div className="min-w-[1050px]">
          <div
            className="mb-1 grid gap-4 rounded-md bg-muted/65 px-4 py-3 text-[0.6875rem] font-semibold uppercase tracking-[0.07em] text-muted-foreground"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            {availableNoteColumns.filter((column) =>
              columns.visibleColumns.has(column.id),
            ).map((column) => (
              <SortableHeader
                key={column.id}
                label={column.label}
                column={column.id}
                sortColumn={effectiveSortColumn}
                sortDirection={effectiveSortDirection}
                onSort={handleSort}
                hint={getSortHint(column.hintKind, effectiveSortDirection)}
              />
            ))}
          </div>

          <div className="flex flex-col gap-1">
            {visibleNotes.length === 0 ? (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                No notes match the current filters.
              </div>
            ) : (
              visibleNotes.map((note) => (
                <div
                  key={note.id}
                  className={cn(
                    "grid items-center gap-4 rounded-md border border-transparent bg-card px-4 py-3.5 transition-colors hover:bg-muted/45",
                    isPinned(note) && "border-primary/20 bg-primary/5",
                  )}
                  style={{ gridTemplateColumns: gridTemplate }}
                >
                  {columns.isColumnVisible("note") ? (
                    <div className="flex flex-col gap-0.5">
                      {note.displayId ? (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {note.displayId}
                        </span>
                      ) : null}
                      <div className="flex items-start gap-2">
                        <Link
                          to={`/daily-notes/${note.id}`}
                          className="font-semibold leading-tight text-foreground transition-colors hover:text-primary hover:underline"
                        >
                          {noteTitle(note)}
                        </Link>
                        {/* The timer API needs the linked work, which another
                            workspace's invitee usually cannot read. */}
                        {note.tenantId === tenantId ||
                        !(note.projectId || note.moduleId) ? (
                          <WorkTimerControls kind="note" targetId={note.id} title={noteTitle(note)} />
                        ) : null}
                        {note.visibility === "Shared" &&
                        note.createdBy === me.data?.id ? (
                          <button
                            type="button"
                            onClick={() => setSharingNote(note)}
                            aria-label={`Manage collaborators for ${noteTitle(note)}`}
                            title="Manage collaborators"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {/* A pin is shared by everyone, so it stays with the owning workspace. */}
                        {note.tenantId === tenantId ? (
                          <button
                            type="button"
                            onClick={() => void handleTogglePin(note)}
                            disabled={pinningNoteId !== null}
                            aria-label={`${note.pinned ? "Unpin" : "Pin"} ${noteTitle(note)}`}
                            aria-pressed={Boolean(note.pinned)}
                            title={note.pinned ? "Unpin from top" : "Pin to top"}
                            className={cn(
                              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                              note.pinned
                                ? "text-primary"
                                : "text-muted-foreground hover:text-primary",
                            )}
                          >
                            <Pin
                              className="h-3.5 w-3.5"
                              fill={note.pinned ? "currentColor" : "none"}
                              aria-hidden="true"
                            />
                          </button>
                        ) : null}
                        <Link
                          to={`/daily-notes/${note.id}?edit=true`}
                          aria-label={`Edit ${noteTitle(note)}`}
                          title="Edit note"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Link>
                        {/* Only the creator can delete. */}
                        {note.tenantId === tenantId ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteNote(note)}
                            aria-label={`Delete ${noteTitle(note)}`}
                            title="Delete note"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                  {columns.isColumnVisible("linkedTo") ? (
                    note.tenantId !== tenantId ? (
                      <span className="text-sm text-muted-foreground">
                        {linkTargetLabel(note)}
                      </span>
                    ) : note.moduleId || note.projectId || generalProject ? (
                      <Link
                        to={
                          note.moduleId
                            ? `/modules/${note.moduleId}`
                            : `/projects/${note.projectId ?? generalProject!.id}`
                        }
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {linkTargetLabel(note)}
                      </Link>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        General
                      </span>
                    )
                  ) : null}
                  {columns.isColumnVisible("content") ? (
                    <span className="min-w-0 truncate text-sm leading-5 text-muted-foreground">
                      {notePreview(note.content)}
                    </span>
                  ) : null}
                  {TASK_NOTE_SHARING_ENABLED && columns.isColumnVisible("visibility") ? (
                    <Badge
                      variant="outline"
                      className={visibilityPillClass(note.visibility)}
                    >
                      {note.visibility ?? "Private"}
                    </Badge>
                  ) : null}
                  {columns.isColumnVisible("followUp") ? (
                    <span
                      className={cn(
                        "text-sm tabular-nums",
                        isOverdue(note.followUpDate, false)
                          ? "font-semibold text-destructive"
                          : "text-muted-foreground",
                      )}
                    >
                      {formatListDate(note.followUpDate)}
                    </span>
                  ) : null}
                  {columns.isColumnVisible("created") ? (
                    <span className="text-sm tabular-nums text-muted-foreground">
                      {formatListDate(note.createdAt)}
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
