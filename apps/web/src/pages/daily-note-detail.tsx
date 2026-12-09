import { useUnsavedChangesWarning } from "@/hooks/use-unsaved-changes-warning";
import { WorkTimeCard } from "@/components/time-tracking/work-time-card";
import { WorkTimerControls } from "@/components/time-tracking/work-timer-controls";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { CalendarClock, ChevronDown, ChevronUp, NotebookPen, Pencil, Save, Trash2, Unlink } from "lucide-react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { TASK_NOTE_SHARING_ENABLED } from "@/lib/feature-flags";
import {
  useCurrentWorkspace,
  useDeleteMyNote,
  useMembers,
  useModules,
  useMyNote,
  useMyProject,
  useMyModule,
  useProjects,
  useUpdateMyNote,
  type ApiNote,
  useAddMyNoteEntry,
  useUpdateMyNoteEntry,
  type ApiNoteEntry,
  type ApiNoteDetail,
  useDeleteMyNoteEntry,
} from "@/api/hooks";
import { NoteMembersManager } from "@/components/notes/note-members";
import { BackButton } from "@/components/shared/back-button";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";
import { PageHeading } from "@/components/typography/heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { resolveLinkTargetType, type LinkTargetType } from "@/lib/link-target";
import { paperDisplayTitle } from "@/lib/paper-title";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const VISIBILITY_OPTIONS = ["Private", "Shared"];
const LINK_TARGETS: Array<{ value: LinkTargetType; label: string }> = [
  { value: "project", label: "Project" },
  { value: "module", label: "Paper" },
  { value: "none", label: "General" },
];
interface EditableNoteEntry {
  id: string;
  createdAt: string;
  originalContent: string;
  content: string;
}

interface NoteEditForm {
  title: string;
  linkTarget: LinkTargetType;
  projectId: string;
  moduleId: string;
  visibility: string;
  followUpDate: string;
  newEntryDate: string;
  newContent: string;
  entries: EditableNoteEntry[];
}
function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
function formatPlainDate(iso: string) {
  const [year, month, day] = iso.split("-");
  return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
function formValues(note: ApiNoteDetail): NoteEditForm {
  return {
    title: note.title ?? "",
    linkTarget: resolveLinkTargetType(note),
    projectId: note.projectId ?? "",
    moduleId: note.moduleId ?? "",
    visibility: note.visibility ?? "Private",
    followUpDate: note.followUpDate ?? "",
    newEntryDate: new Date().toISOString(),
    newContent: "",
    entries: [...(note.entries ?? [])]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
            new Date(a.createdAt).getTime() ||
          b.id.localeCompare(a.id),
      )
      .map((entry) => ({
        id: entry.id,
        createdAt: entry.createdAt,
        originalContent: entry.content,
        content: entry.content,
      })),
  };
}
function formatEntryDate(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));
}

function groupEditableNoteEntries(entries: EditableNoteEntry[]) {
  const groups = new Map<
    string,
    { date: string; entries: EditableNoteEntry[] }
  >();

  for (const entry of entries) {
    const date = formatEntryDate(entry.createdAt);
    const group = groups.get(date);

    if (group) {
      group.entries.push(entry);
    } else {
      groups.set(date, { date, entries: [entry] });
    }
  }

  return [...groups.values()];
}

function NoteSectionInput({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    function resize() {
      if (!element) return;

      element.style.height = "0px";
      element.style.height = `${element.scrollHeight}px`;
    }

    resize();

    let previousWidth = element.getBoundingClientRect().width;

    const observer = new ResizeObserver(() => {
      const width = element.getBoundingClientRect().width;

      if (width !== previousWidth) {
        previousWidth = width;
        resize();
      }
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, [value]);

  return (
    <Textarea
      ref={ref}
      id={id}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      rows={1}
      className="min-h-0 resize-none overflow-hidden rounded-none border-0 bg-transparent px-0 py-1 leading-7 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
    />
  );
}
function FormField({ label, htmlFor, children, className = "" }: { label: string; htmlFor: string; children: ReactNode; className?: string }) {
  return <div className={`grid gap-1.5 ${className}`}><label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>{children}</div>;
}
function linkTargetPillClass(selected: boolean) {
  return selected
    ? "rounded-full border border-primary bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
    : "rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground";
}
function LinkedWorkCard({
  note,
  tenantId,
  isSaving,
  onChangeLink,
}: {
  note: ApiNote;
  tenantId: string;
  isSaving: boolean;
  onChangeLink: (linkTarget: LinkTargetType, projectId: string, moduleId: string) => Promise<void>;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const projectsQuery = useProjects(tenantId, 1, isEditing);
  const projects = projectsQuery.data?.data ?? [];
  const modulesQuery = useModules(tenantId, undefined, 1, isEditing);
  const modules = modulesQuery.data?.data ?? [];
  const linkedProjectQuery = useMyProject(note.projectId ?? "");
  const linkedModuleQuery = useMyModule(note.moduleId ?? "");
  const linkedProjectTitle = linkedProjectQuery.data?.title;
  const linkedProjectError = linkedProjectQuery.isError;
  const linkedModuleTitle = linkedModuleQuery.data
    ? paperDisplayTitle(linkedModuleQuery.data)
    : undefined;
  const [linkTarget, setLinkTarget] = useState<LinkTargetType>(resolveLinkTargetType(note));
  const [projectId, setProjectId] = useState(note.projectId ?? "");
  const [moduleId, setModuleId] = useState(note.moduleId ?? "");
  function startEditing() {
    setLinkTarget(resolveLinkTargetType(note));
    setProjectId(note.projectId ?? "");
    setModuleId(note.moduleId ?? "");
    setIsEditing(true);
  }
  async function handleSave() {
    if (isSaving) return;
    await onChangeLink(linkTarget, projectId, moduleId);
    setIsEditing(false);
  }
  async function handleUnlink() {
    if (!window.confirm("Unlink this note from its project or paper? It will become a general note.")) {
      return;
    }
    await onChangeLink("none", "", "");
  }
  const hasLink = Boolean(note.projectId || note.moduleId);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle>Linked work</CardTitle>
        {!isEditing ? (
          <div className="flex items-center gap-2">
            {hasLink ? (
              <Button variant="ghost" size="sm" onClick={() => void handleUnlink()} disabled={isSaving}>
                <Unlink />
                Unlink
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={startEditing}>
            <Pencil />
              Change link
            </Button>
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        {isEditing ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {LINK_TARGETS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={linkTarget === option.value}
                  onClick={() => setLinkTarget(option.value)}
                  className={linkTargetPillClass(linkTarget === option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {linkTarget === "project" ? (
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger aria-label="Project"><SelectValue placeholder="Select a project" /></SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>{project.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {linkTarget === "module" ? (
              <Select value={moduleId} onValueChange={setModuleId}>
              <SelectTrigger aria-label="Paper"><SelectValue placeholder="Select a paper" /></SelectTrigger>
              <SelectContent>
                {modules.map((module) => (
                  <SelectItem key={module.id} value={module.id}>{paperDisplayTitle(module)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsEditing(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={isSaving || (linkTarget === "project" && !projectId) || (linkTarget === "module" && !moduleId)}
            >
              {isSaving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      ) : note.moduleId ? (
        <div className="flex flex-col gap-2">
          <Link to={`/modules/${note.moduleId}`} className="block rounded-md border border-border p-4 transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Paper</span>
            <span className="mt-1 block font-semibold text-primary">{linkedModuleTitle ?? (linkedModuleQuery.isError ? "Unknown paper" : "Loading…")}</span>
          </Link>
          {note.projectId ? (
            <Link to={`/projects/${note.projectId}`} className="block rounded-md border border-border p-4 transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Parent project</span>
            <span className="mt-1 block font-semibold text-primary">
              {linkedProjectTitle ?? (linkedProjectError ? "Unknown project" : "Loading…")}
            </span>
          </Link>
        ) : null}
      </div>
    ) : note.projectId ? (
      <Link to={`/projects/${note.projectId}`} className="block rounded-md border border-border p-4 transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Project</span>
        <span className="mt-1 block font-semibold text-primary">
          {linkedProjectTitle ?? (linkedProjectError ? "Unknown project" : "Loading…")}
        </span>
      </Link>
    ) : (
      <p className="text-sm text-muted-foreground">This is a general note with no linked project or paper.</p>
    )}
  </CardContent>
</Card>
);
}
function HeaderStat({ label, value }: { label: string; value: ReactNode }) {
return (
<span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/70 px-2.5 py-1 text-xs">
  <span className="font-medium text-muted-foreground">{label}</span>
  <span className="font-semibold text-foreground">{value}</span>
</span>
);
}

function groupNoteEntries(entries: ApiNoteEntry[]) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const groups = new Map<
    string,
    { date: string; entries: ApiNoteEntry[] }
  >();

  const sorted = [...entries].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() -
        new Date(a.createdAt).getTime() ||
      b.id.localeCompare(a.id),
  );

  for (const entry of sorted) {
    const date = formatter.format(new Date(entry.createdAt));
    const group = groups.get(date);

    if (group) {
      group.entries.push(entry);
    } else {
      groups.set(date, { date, entries: [entry] });
    }
  }

  return [...groups.values()];
}
export default function DailyNoteDetailPage() {
  const { noteId = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const noteQuery = useMyNote(noteId);
  const updateNote = useUpdateMyNote();
  const deleteNote = useDeleteMyNote();
  const note = noteQuery.data;
  const sameTenant = Boolean(note && tenantId && note.tenantId === tenantId);
  const membersQuery = useMembers(tenantId, 1, sameTenant);
  const members = membersQuery.data?.data ?? [];
  const [form, setForm] = useState<NoteEditForm | null>(null);
  const initialForm = useRef<{ id: string; values: NoteEditForm } | null>(null);
  const startEditing = useCallback((note: ApiNoteDetail) => {
    const values = formValues(note);
    initialForm.current = { id: noteId, values };
    setForm(values);
  }, [noteId]);
  const confirmDiscardChanges = useUnsavedChangesWarning(
    form !== null &&
      JSON.stringify(form) !== JSON.stringify(initialForm.current?.values),
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [openedRequestedEdit, setOpenedRequestedEdit] = useState(false);
  const [isLinkedWorkVisible, setIsLinkedWorkVisible] = useState(true);
  const [isMembersVisible, setIsMembersVisible] = useState(true);
  const addEntry = useAddMyNoteEntry();
  const updateEntry = useUpdateMyNoteEntry();
  const deleteEntry = useDeleteMyNoteEntry();
  const [isSavingChanges, setIsSavingChanges] = useState(false);
  const [isFollowUpOpen, setIsFollowUpOpen] = useState(false);
  const [isFollowUpSaving, setIsFollowUpSaving] = useState(false);
  const [followUpReset, setFollowUpReset] = useState(0);

  const isNoteSaving =
    isSavingChanges ||
    isFollowUpSaving ||
    updateNote.isPending ||
    addEntry.isPending ||
    updateEntry.isPending ||
    deleteEntry.isPending;
  useEffect(() => {
    if (!openedRequestedEdit && searchParams.get("edit") === "true" && note) {
      startEditing(note);
      setOpenedRequestedEdit(true);
    }
  }, [openedRequestedEdit, searchParams, note, startEditing]);

  useEffect(() => {
    if (initialForm.current && initialForm.current.id !== noteId) {
      initialForm.current = null;
      setForm(null);
      setOpenedRequestedEdit(false);
    }
  }, [noteId]);
  if (workspace.isPending || noteQuery.isPending) {
    return <LoadingState title="Loading note" layout="detail" />;
  }
  if (noteQuery.isError) {
    return (
      <ErrorState
        title="Note could not be loaded"
        description={noteQuery.error.message}
        onRetry={() => void noteQuery.refetch()}
      />
    );
  }
  if (!note) {
    return (
      <EmptyState
        title="Note not found"
        description="This note doesn't exist, or you don't have access to it."
        action={
          <Button asChild variant="outline">
            <Link to="/daily-notes">Back to Notes</Link>
          </Button>
        }
      />
    );
  }

  async function saveFollowUpDate(value: string) {
    if (!note || isNoteSaving) return;

    const followUpDate = value || null;

    if (followUpDate === (note.followUpDate ?? null)) return;

    setIsFollowUpSaving(true);
    setActionError(null);

    try {
      await updateNote.mutateAsync({
        noteId,
        input: { followUpDate },
      });

      setIsFollowUpOpen(false);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "The follow-up date could not be updated.",
      );

      // Restore the saved date in the typed input.
      setFollowUpReset((value) => value + 1);
    } finally {
      setIsFollowUpSaving(false);
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form || isSavingChanges) return;

    const updates = form.entries.filter(
      (entry) =>
        entry.content.trim() !== "" &&
        entry.content.trim() !== entry.originalContent.trim(),
    );

    const deletions = form.entries.filter(
      (entry) => entry.content.trim() === "",
    );

    const addition = form.newContent.trim();

    setIsSavingChanges(true);
    setActionError(null);

    try {
      await updateNote.mutateAsync({
        noteId,
        input: {
          title: form.title.trim() || "Untitled note",
          visibility: form.visibility,
          followUpDate: form.followUpDate || undefined,
        },
      });

      for (const entry of updates) {
        const content = entry.content.trim();

        await updateEntry.mutateAsync({
          noteId,
          entryId: entry.id,
          content,
        });

        // Remember completed writes if a later request fails.
        setForm((current) =>
          current
            ? {
                ...current,
                entries: current.entries.map((item) =>
                  item.id === entry.id
                    ? {
                        ...item,
                        content,
                        originalContent: content,
                      }
                    : item,
                ),
              }
            : current,
        );
      }

      for (const entry of deletions) {
        await deleteEntry.mutateAsync({
          noteId,
          entryId: entry.id,
        });

        setForm((current) =>
          current
            ? {
                ...current,
                entries: current.entries.filter(
                  (item) => item.id !== entry.id,
                ),
              }
            : current,
        );
      }

      if (addition) {
        await addEntry.mutateAsync({
          noteId,
          content: addition,
        });
      }

      setForm(null);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "The note could not be saved.",
      );
    } finally {
      setIsSavingChanges(false);
    }
  }
  async function handleChangeLink(linkTarget: LinkTargetType, newProjectId: string, newModuleId: string) {
    const input =
      linkTarget === "project"
        ? { projectId: newProjectId, moduleId: null }
        : linkTarget === "module"
          ? { moduleId: newModuleId, projectId: null }
          : { projectId: null, moduleId: null };
    await updateNote.mutateAsync({ noteId, input });
  }

  async function handleDeleteNote() {
    if (!note) return;
    if (
      !window.confirm(`Delete "${note.title || "Untitled note"}"? This cannot be undone.`)
    ) {
      return;
    }
    setActionError(null);
    try {
      await deleteNote.mutateAsync(noteId);
      navigate("/daily-notes");
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "The note could not be deleted.",
      );
    }
  }

  function cancelEditing() {
    if (!confirmDiscardChanges()) return;
    setForm(null);
    if (searchParams.get("edit") === "true") {
      if (location.key === "default") {
        navigate(`/daily-notes/${noteId}`, { replace: true });
      } else {
        navigate(-1);
      }
    }
  }
  const entryGroups = groupNoteEntries(note.entries ?? []);
  const modifiedAt = (note.entries ?? []).reduce(
    (latest: string | null, entry) => {
      const timestamp = entry.updatedAt ?? entry.createdAt;

      return !latest ||
        new Date(timestamp).getTime() > new Date(latest).getTime()
        ? timestamp
        : latest;
    },
    null,
  );
  const editorGroups = groupEditableNoteEntries(form?.entries ?? []);

const hasTodayEntry = Boolean(
  form &&
    editorGroups.some(
      (group) => group.date === formatEntryDate(form.newEntryDate),
    ),
);
  return (
    <div className="page-stack">
      <BackButton fallback="/daily-notes" label="Back" confirmNavigation={confirmDiscardChanges} />
      <Dialog
        open={isFollowUpOpen}
        onOpenChange={(open) => {
          if (!isNoteSaving) {
            setIsFollowUpOpen(open);

            if (!open) {
              setActionError(null);
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Follow-up date</DialogTitle>
            <DialogDescription>
              Type a date or choose one from the calendar. Changes save
              automatically.
            </DialogDescription>
          </DialogHeader>

          <fieldset
            disabled={isNoteSaving}
            className="grid min-w-0 gap-3"
          >
            <label
              htmlFor="header-note-follow-up"
              className="text-sm font-medium"
            >
              Follow-up date
            </label>

            <DatePickerInput
              key={followUpReset}
              id="header-note-follow-up"
              label="Follow-up date"
              value={note.followUpDate ?? ""}
              allowTyped
              onChange={(value) => void saveFollowUpDate(value)}
            />

            {actionError ? (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            ) : null}

            {isFollowUpSaving ? (
              <p role="status" className="text-sm text-muted-foreground">
                Saving…
              </p>
            ) : null}
          </fieldset>
        </DialogContent>
      </Dialog>

      {actionError && !isFollowUpOpen ? (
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

      <PageHeading
        tone="violet"
        icon={NotebookPen}
        eyebrow={note.displayId ?? note.id}
        title={note.title || "Untitled note"}
        description="Review and update this research update, decision or observation."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <WorkTimerControls kind="note" targetId={note.id} title={note.title || "Untitled note"} variant="button" />
            {TASK_NOTE_SHARING_ENABLED ? (
              <Badge variant="outline">{note.visibility ?? "Private"}</Badge>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleDeleteNote()}
              disabled={deleteNote.isPending}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 /> Delete Note
            </Button>
            {form ? (<><Button
                  type="button"
                  variant="outline"
                  onClick={cancelEditing}
                  disabled={isSavingChanges}
                >
                  Cancel
                </Button>

                <Button type="submit" disabled={isSavingChanges} form="edit-note-details-form">
                  <Save />
                  {isSavingChanges ? "Saving…" : "Save Changes"}
                </Button></>) : null}
            {form ? null : (
               <Button
                 type="button"
                 disabled={isNoteSaving}
                 onClick={() => {
                   startEditing(note);
                 }}
               >
                 <Pencil />
                 Edit Note
               </Button>)}
          </div>
        }
        >
        {!form ? (
          <div className="flex flex-wrap gap-2">
            <HeaderStat
              label="Created"
              value={formatDate(note.createdAt)}
            />
            <HeaderStat
              label="Modified"
              value={formatDate(modifiedAt)}
            />
            <HeaderStat
              label="Follow-up date"
              value={
                <span className="inline-flex items-center gap-1">
                  {note.followUpDate ? (
                    <Link
                      to="/calendar"
                      className="inline-flex items-center gap-1.5 text-primary hover:underline"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      {formatPlainDate(note.followUpDate)}
                    </Link>
                  ) : (
                    <span>—</span>
                  )}

                  <button
                    type="button"
                    aria-label="Change follow-up date"
                    aria-haspopup="dialog"
                    disabled={isNoteSaving}
                    onClick={() => {
                      setActionError(null);
                      setIsFollowUpOpen(true);
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </span>
              }
            />

        </div>
      ) : null}
    </PageHeading>

    {!form ? (
      <section aria-labelledby="note-content-heading">
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border/60 bg-muted/20">
            <CardTitle
              id="note-content-heading"
              className="text-base"
            >
              Content
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6 p-5 sm:p-6">
            {entryGroups.length > 0 ? (
              <div className="space-y-6">
                {entryGroups.map((group) => (
                  <div key={group.date} className="space-y-2">
                    <time
                      dateTime={group.date.split("/").reverse().join("-")}
                      className="block text-xs font-medium text-muted-foreground"
                      >
                      {group.date}
                    </time>
                    <div className="space-y-3">
                      {group.entries.map((entry) => (
                        <p
                        key={entry.id}
                        className="whitespace-pre-wrap text-sm leading-7 text-foreground [overflow-wrap:anywhere]"
                      >
                        {entry.content}
                      </p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No content added yet.
              </p>
            )}
          </CardContent>
        </Card>
      </section>
    ) : null}
    {form ? (
      <Card>
        <CardHeader>
          <CardTitle>Edit Note</CardTitle>
        </CardHeader>

        <CardContent>
          <form id="edit-note-details-form"
            onSubmit={(event) => void handleSave(event)}
            className="grid gap-6"
          >
            <fieldset
              disabled={isSavingChanges}
              className="grid min-w-0 gap-6"
            >
              <FormField label="Note title" htmlFor="edit-note-title">
                <Input
                  id="edit-note-title"
                  value={form.title}
                  onChange={(event) =>
                    setForm({ ...form, title: event.target.value })
                  }
                  required
                  autoFocus
                />
              </FormField>

              <FormField label="Note" htmlFor="edit-note-content">
                <div
                  role="group"
                  aria-label="Dated note content"
                  className="h-[400px] min-h-[240px] resize-y overflow-auto rounded-md border border-input bg-card px-4 py-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/15"
                >
                  {!hasTodayEntry ? (
                    <section aria-label="New note content">
                      <time
                        dateTime={form.newEntryDate}
                        className="block select-none text-xs font-medium text-muted-foreground"
                      >
                        {formatEntryDate(form.newEntryDate)}
                      </time>

                      <NoteSectionInput
                        id="edit-note-content"
                        label="New note content"
                        value={form.newContent}
                        placeholder="Write your note…"
                        onChange={(newContent) =>
                          setForm((current) =>
                            current ? { ...current, newContent } : current,
                          )
                        }
                      />
                    </section>
                  ) : null}

                  {editorGroups.map((group, groupIndex) => (
                    <section
                      key={group.date}
                      aria-label={`Entry dated ${group.date}`}
                      className={
                        !hasTodayEntry || groupIndex > 0
                          ? "mt-2 border-t border-dashed border-border pt-2"
                          : ""
                      }
                    >
                      <time
                        dateTime={group.entries[0].createdAt}
                        className="block select-none text-xs font-medium text-muted-foreground"
                      >
                        {group.date}
                      </time>

                      {group.entries.map((entry, entryIndex) => (
                        <NoteSectionInput
                          key={entry.id}
                          id={
                            hasTodayEntry && groupIndex === 0 && entryIndex === 0
                              ? "edit-note-content"
                              : undefined
                          }
                          label={`Note content from ${group.date}`}
                          value={entry.content}
                          onChange={(content) =>
                            setForm((current) =>
                              current
                                ? {
                                    ...current,
                                    entries: current.entries.map((item) =>
                                      item.id === entry.id
                                        ? { ...item, content }
                                        : item,
                                    ),
                                  }
                                : current,
                            )
                          }
                        />
                      ))}
                    </section>
                  ))}
                </div>
              </FormField>

              <div className="grid gap-5 sm:grid-cols-2">
                {TASK_NOTE_SHARING_ENABLED ? (
                  <FormField
                    label="Visibility"
                    htmlFor="edit-note-visibility"
                  >
                    <Select
                      value={form.visibility}
                      onValueChange={(value) =>
                        setForm({ ...form, visibility: value })
                      }
                    >
                      <SelectTrigger id="edit-note-visibility">
                        <SelectValue />
                      </SelectTrigger>

                      <SelectContent>
                        {VISIBILITY_OPTIONS.map((value) => (
                          <SelectItem key={value} value={value}>
                            {value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                ) : null}

                <FormField
                  label="Follow-up date"
                  htmlFor="edit-note-follow-up"
                >
                  <DatePickerInput
                    id="edit-note-follow-up"
                    label="Follow-up date"
                    value={form.followUpDate}
                    onChange={(value) =>
                      setForm({ ...form, followUpDate: value })
                    }
                  />
                </FormField>
              </div>


            </fieldset>
          </form>
        </CardContent>
      </Card>
    ) : null}
      {!form ? <WorkTimeCard key={note.id} kind="note" targetId={note.id} /> : null}
      <div className="flex flex-col gap-6">
        <section aria-labelledby="note-linked-work-heading">
        <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="note-linked-work-heading" className="text-lg font-semibold">Linked work</h2>
            <Button variant="outline" size="sm" aria-expanded={isLinkedWorkVisible} aria-controls="note-linked-work-content" onClick={() => setIsLinkedWorkVisible((visible) => !visible)}>
              {isLinkedWorkVisible ? <ChevronUp /> : <ChevronDown />}
              {isLinkedWorkVisible ? "Hide linked work" : "Show linked work"}
            </Button>
          </div>
          {isLinkedWorkVisible ? (
            <div id="note-linked-work-content">
              <LinkedWorkCard
                note={note}
                tenantId={tenantId}
                isSaving={isNoteSaving}
                onChangeLink={handleChangeLink}
              />
            </div>
          ) : null}
        </section>
        {TASK_NOTE_SHARING_ENABLED ? (
        <section aria-labelledby="note-members-heading">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="note-members-heading" className="text-lg font-semibold">Shared with</h2>
            <Button variant="outline" size="sm" aria-expanded={isMembersVisible} aria-controls="note-members-content" onClick={() => setIsMembersVisible((visible) => !visible)}>
              {isMembersVisible ? <ChevronUp /> : <ChevronDown />}
              {isMembersVisible ? "Hide shared with" : "Show shared with"}
            </Button>
          </div>
          {isMembersVisible ? (
            <Card id="note-members-content">
            <CardHeader>
              <CardTitle>Manage who has access</CardTitle>
            </CardHeader>
            <CardContent>
              {note.visibility === "Shared" && sameTenant ? (
                <NoteMembersManager
                  tenantId={tenantId}
                  noteId={note.id}
                  noteTitle={note.title || "Untitled note"}
                  ownerUserId={note.createdBy}
                  members={members}
                />
              ) : note.visibility === "Shared" ? (
                <p className="text-sm text-muted-foreground">
                  This note was shared with you from another workspace. Only members of that
                  workspace can manage who has access.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This note is private — only you can see it. Switch its visibility to Shared to
                  add members.
                </p>
              )}
            </CardContent>
          </Card>
        ) : null}
      </section>
      ) : null}
    </div>
  </div>
);
}
