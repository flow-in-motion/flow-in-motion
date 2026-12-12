import {
  PaperFormSection,
  PaperMoreDetails,
} from "@/components/modules/paper-form-section";
import { PAPER_FORM_DESCRIPTIONS } from "@/components/modules/paper-form-descriptions";
import { formatEstimate } from "@/lib/time-format";
import { PaperFileFields, PaperPlanningFields, JournalPublisherFields } from "@/components/modules/paper-reference-fields";
import { paperReferenceInput, journalPublisherFor, safePaperUrl, type PaperReferenceForm } from "@/lib/paper-references";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  FileStack,
  Link2,
  Pencil,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import {
  useCreateModuleSubmission,
  useCreateTask,
  useCurrentWorkspace,
  useDeleteModuleSubmission,
  useMembers,
  useModuleCollaboratorContacts,
  useModulePipelineStagePool,
  useModuleSubmissions,
  useMyModule,
  useNotes,
  usePaperVenueSuggestions,
  useMyProject,
  useProjects,
  useTasks,
  useTrackEvent,
  useUpdateModuleSubmission,
  useUpdateMyModule,
  useUpdateNote,
  useUpdateTask,
  type ApiModuleSubmission,
  type ApiNote,
  type ApiModule,
  type ApiTask,
  type PaperCurrentlyWithType,
  useMe,
} from "@/api/hooks";
import {
  ModuleCollaboratorsManager,
  ModuleCollaboratorsSummary,
} from "@/components/modules/module-collaborators";
import { PaperCurrentlyWithSelect } from "@/components/modules/paper-currently-with-select";
import {
  enteredSubmittedUnderReview,
  PaperStageCelebration,
  SUBMITTED_UNDER_REVIEW_STAGE,
} from "@/components/modules/paper-stage-celebration";
import {
  newSubmissionInput,
  useMoveToSubmitted,
} from "@/components/modules/move-to-submitted";
import { stageForSubmissionStatus } from "@/components/modules/submission-stage";
import {
  SubmissionDialog,
  type SubmissionFormInput,
  type SubmissionSaveInput,
} from "@/components/modules/submission-dialog";
import { BackButton } from "@/components/shared/back-button";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { LinkExistingDialog } from "@/components/shared/link-existing-dialog";
import {
  LinkExistingField,
  type LinkExistingOption,
} from "@/components/shared/link-existing-field";
import { LoadingState } from "@/components/shared/loading-state";
import { StatusBadge } from "@/components/shared/status-badge";
import {
  LinkedNotesPanel,
  LinkedTasksPanel,
  PanelToggleButton,
  PANEL_PREVIEW_COUNT,
  ShowMoreButton,
} from "@/components/shared/linked-items-panels";
import { TaskTimeSummary } from "@/components/time-tracking/task-time-summary";
import { TaskTimerButton } from "@/components/time-tracking/task-timer-button";
import { TagInput } from "@/components/shared/tag-input";
import { paperDisplayTitle } from "@/lib/paper-title";
import { paperCurrentlyWithLabel } from "@/lib/paper-currently-with";
import { splitTagList } from "@/lib/tag-list";
import { TaskDialog, type TaskFormInput } from "@/components/tasks/task-dialog";
import { PageHeading } from "@/components/typography/heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { InlineFieldSelect } from "@/components/shared/inline-field-select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ArchiveModuleDialog } from "@/components/modules/archive-module-dialog";
import { ConferencePresentationHistory } from "@/components/modules/conference-presentation-history";
import { PaperConferenceSubmissions } from "@/components/modules/paper-conference-submissions";
import { PaperTimerButton } from "@/components/time-tracking/paper-timer-button";
import { PaperTimeCard } from "@/components/time-tracking/paper-time-card";
import { PAPER_STATUSES } from "@/lib/paper-status";

const PaperSectionEditor = lazy(
  () => import("@/components/modules/paper-section-editor"),
);
import type { PaperEditSection } from "@/components/modules/paper-section-editor";

const PAPER_PRIORITIES = ["Low", "Medium", "High", "Critical"];

interface EditableModule extends PaperReferenceForm {
  shortTitle: string;
  title: string;
  description: string;
  abstract: string;
  targetJournal: string;
  backupJournal: string;
  targetConference: string;
  backupConference: string;
  status: string;
  priority: string;
  pipelineStage: string;
  dueDate: string;
  assignedToUserId: string;
  assignedToInvitationId: string;
  currentlyWithType: PaperCurrentlyWithType | null;
  projectId: string;
}

function editableValues(
  module: ApiModule,
  currentUserId?: string,
): EditableModule {
  return {
    shortTitle: module.shortTitle ?? "",
    title: module.title ?? "",
    description: module.description ?? "",
    abstract: module.abstract ?? "",
    targetJournal: module.targetJournal ?? "",
    backupJournal: module.backupJournal ?? "",
    targetConference: module.targetConference ?? "",
    backupConference: module.backupConference ?? "",
    status: module.status ?? "Active",
    priority: module.priority ?? "",
    pipelineStage: module.pipelineStage ?? "",
    dueDate: module.dueDate ?? "",
    workingDate: module.workingDate ?? "",
    plannedHours: module.plannedHours ?? "",
    manuscriptUrl: module.manuscriptUrl ?? "",
    dataUrl: module.dataUrl ?? "",
    otherFilesUrl: module.otherFilesUrl ?? "",
    journalPublishers: module.journalPublishers ?? [],
    assignedToUserId: module.assignedToUserId ?? "",
    assignedToInvitationId: module.assignedToInvitationId ?? "",
    currentlyWithType:
      module.currentlyWithType ??
      (module.assignedToUserId
        ? module.assignedToUserId === currentUserId
          ? "me"
          : "collaborator"
        : null),
    projectId: module.projectId ?? "",
  };
}

function optionalEditValue(value: string, savedValue: string) {
  return value.trim() || (savedValue.trim() ? null : undefined);
}

const DISCARD_PAPER_CHANGES =
  "You have unsaved changes to this paper. Discard them?";

function formatDate(iso: string | null) {
  if (!iso) return "—";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function HeaderStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/70 px-2.5 py-1 text-xs">
      <span className="font-medium text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground">{value}</span>
    </span>
  );
}

function DetailEditButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={`Edit ${label}`}
      title={`Edit ${label}`}
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
    >
      <Pencil className="h-3 w-3" />
    </button>
  );
}

function FormField({
  label,
  htmlFor,
  children,
  className = "",
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`grid gap-1.5 ${className}`}>
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

function ModuleTasksDetails({
  tasks,
  visible,
  onToggleVisible,
  onAddTask,
  onLinkExisting,
  onUnlinkTask,
}: {
  tasks: ApiTask[];
  visible: boolean;
  onToggleVisible: () => void;
  onAddTask?: () => void;
  onLinkExisting?: () => void;
  onUnlinkTask?: (task: ApiTask) => void;
}) {
  return (
    <LinkedTasksPanel
      tasks={tasks}
      entityLabel="paper"
      contentId="module-tasks-content"
      visible={visible}
      onToggleVisible={onToggleVisible}
      onUnlink={onUnlinkTask}
      editHref={
        onUnlinkTask ? (task) => `/tasks/${task.id}?edit=true` : undefined
      }
      summary={
        <TaskTimeSummary
          tasks={tasks}
          label="Time logged on this paper against the estimates"
        />
      }
      renderTaskAction={(task) => (
        <TaskTimerButton taskId={task.id} taskTitle={task.title} />
      )}
      unlinkLabel={(task) => `Unlink ${task.title} from this module`}
      actions={
        <>
          {onLinkExisting ? (
            <Button variant="outline" size="sm" onClick={onLinkExisting}>
              <Link2 />
              Link existing
            </Button>
          ) : null}
          {onAddTask ? (
            <Button variant="outline" size="sm" onClick={onAddTask}>
              <Plus />
              Add task
            </Button>
          ) : null}
        </>
      }
    />
  );
}

function ModuleNotesDetails({
  notes,
  visible,
  onToggleVisible,
  addNoteHref,
  onLinkExisting,
  onUnlinkNote,
  onTogglePin,
  pinDisabled,
}: {
  notes: ApiNote[];
  visible: boolean;
  onToggleVisible: () => void;
  addNoteHref?: string;
  onLinkExisting?: () => void;
  onUnlinkNote?: (note: ApiNote) => void;
  onTogglePin?: (note: ApiNote) => void;
  pinDisabled?: boolean;
}) {
  return (
    <LinkedNotesPanel
    pinnedFirst
    onTogglePin={onTogglePin}
    pinDisabled={pinDisabled}
      notes={notes}
      entityLabel="paper"
      contentId="module-notes-content"
      visible={visible}
      onToggleVisible={onToggleVisible}
      onUnlink={onUnlinkNote}
      editHref={
        onUnlinkNote ? (note) => `/daily-notes/${note.id}?edit=true` : undefined
      }
      unlinkLabel={(note) => `Unlink ${note.title} from this module`}
      actions={
        <>
          {onLinkExisting ? (
            <Button variant="outline" size="sm" onClick={onLinkExisting}>
              <Link2 />
              Link existing
            </Button>
          ) : null}
          {addNoteHref ? (
            <Button asChild variant="outline" size="sm">
              <Link to={addNoteHref}>
                <Plus />
                Add note
              </Link>
            </Button>
          ) : null}
        </>
      }
    />
  );
}

function SubmissionNotes({ submissionId, notes }: { submissionId: string; notes: string }) {
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const contentRef = useRef<HTMLParagraphElement>(null);
  const contentId = `submission-notes-${submissionId}`;

  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const measure = () => {
      const threeLines = Number.parseFloat(window.getComputedStyle(element).lineHeight) * 3;
      setCanExpand(element.scrollHeight > (Number.isFinite(threeLines) ? threeLines : element.clientHeight) + 1);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [notes]);

  return (
    <>
      <p
        ref={contentRef}
        id={contentId}
        className={`mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground${expanded ? "" : " line-clamp-3"}`}
      >
        {notes}
      </p>
      {canExpand || expanded ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show less" : "Read more"}
        </Button>
      ) : null}
    </>
  );
}

function SubmissionHistoryCard({
  submissions,
  canManage,
  visible,
  onToggleVisible,
  onAdd,
  onEdit,
  onDelete,
}: {
  submissions: ApiModuleSubmission[];
  canManage: boolean;
  visible: boolean;
  onToggleVisible: () => void;
  onAdd: () => void;
  onEdit: (submission: ApiModuleSubmission) => void;
  onDelete: (submission: ApiModuleSubmission) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const shownSubmissions = expanded
    ? submissions
    : submissions.slice(0, PANEL_PREVIEW_COUNT);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle>Journal submission history ({submissions.length})</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {canManage ? (
            <Button variant="outline" size="sm" onClick={onAdd}>
              <Plus />
              Log submission
            </Button>
          ) : null}
          <PanelToggleButton
            visible={visible}
            onToggle={onToggleVisible}
            label="journal submission history"
            controls="module-submission-history-content"
          />
        </div>
      </CardHeader>
      {visible ? (
        <CardContent id="module-submission-history-content">
          {submissions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No submissions logged yet for this paper.
            </p>
          ) : (
            <div className="grid gap-2">
              {shownSubmissions.map((submission) => (
                <div
                  key={submission.id}
                  className="flex items-start gap-1 rounded-md border border-border bg-card p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="block text-sm font-semibold">
                        {submission.journalName}
                      </span>
                      <StatusBadge status={submission.status} />
                    </div>
                    {submission.journalPublisher ? <p className="mt-1 text-xs text-muted-foreground">Publisher: {submission.journalPublisher}</p> : null}
                    {submission.paperTitle ? (
                      <p className="mt-1 text-sm italic text-foreground/80">
                        “{submission.paperTitle}”
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Submitted {formatDate(submission.submittedDate)}
                      </span>
                      {submission.decisionDate ? (
                        <span>
                          {submission.status === "Rejected" ? "Rejected" : "Decision"}{" "}
                          {formatDate(submission.decisionDate)}
                        </span>
                      ) : submission.status === "Rejected" ? (
                        <span>Rejected date not recorded</span>
                      ) : null}
                      {submission.revisionRounds !== null ? (
                        <span>
                          {submission.revisionRounds}{" "}
                          {submission.revisionRounds === 1
                            ? "revision round"
                            : "revision rounds"}
                        </span>
                      ) : null}
                    </div>
                    {submission.notes ? (
                      <SubmissionNotes submissionId={submission.id} notes={submission.notes} />
                    ) : null}
                  </div>
                  {canManage ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEdit(submission)}
                        aria-label={`Edit submission to ${submission.journalName}`}
                        title="Edit"
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(submission)}
                        aria-label={`Delete submission to ${submission.journalName}`}
                        title="Delete"
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          <ShowMoreButton
            expanded={expanded}
            total={submissions.length}
            noun="submissions"
            onToggle={() => setExpanded((value) => !value)}
          />
        </CardContent>
      ) : null}
    </Card>
  );
}

/** Picker option that removes the paper from its project. */
const INDEPENDENT_PAPER_OPTION = {
  id: "independent-paper",
  label: "Independent paper",
  sublabel: "No project",
};

export default function ModuleDetailPage() {
  const { moduleId = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const me = useMe();

  // Papers can open across workspaces through explicit paper membership
  // or ownership of their parent project.
  const moduleQuery = useMyModule(moduleId);
  const tasksQuery = useTasks(tenantId, undefined, 1, true, {
    moduleId,
    pageSize: "all",
  });
  const tasks = tasksQuery.data?.data ?? [];
  const notesQuery = useNotes(tenantId, undefined, 1, true, {
    moduleId,
    pageSize: "all",
  });
  const notes = notesQuery.data?.data ?? [];
  const membersQuery = useMembers(tenantId);
  const members = membersQuery.data?.data ?? [];
  const updateModule = useUpdateMyModule();
  const { requestMove, moveDialogProps } = useMoveToSubmitted(
    tenantId,
    (moduleId, input) => updateModule.mutateAsync({ moduleId, input }),
  );
  const createTask = useCreateTask(tenantId);
  const updateTask = useUpdateTask(tenantId);
  const updateNote = useUpdateNote(tenantId);
  const trackEvent = useTrackEvent(tenantId);

  const module = moduleQuery.data;
  const sameTenant = Boolean(
    module && tenantId && module.tenantId === tenantId,
  );
  const linkedProjectQuery = useMyProject(module?.projectId ?? "");
  const collaboratorsQuery = useModuleCollaboratorContacts(
    tenantId,
    module?.id ?? "",
    sameTenant,
  );
  const paperCollaborators = collaboratorsQuery.data ?? [];
  // Relinking is only offered when the module lives in the caller's active
  // workspace — a module shared from another tenant can't list that
  // tenant's projects without full membership there (same boundary as the
  // collaborators section below).
  const projectsQuery = useProjects(tenantId, 1, sameTenant);
  const generalProject = projectsQuery.data?.generalProject ?? null;

  const availableProjects = (projectsQuery.data?.data ?? []).filter(
    (project) => project.userId === me.data?.id,
  );
  const stagesQuery = useModulePipelineStagePool(
    module?.tenantId ?? tenantId,
    Boolean(module),
  );
  const submissionsQuery = useModuleSubmissions(
    tenantId,
    module?.id ?? "",
    sameTenant,
  );
  const submissions = submissionsQuery.data ?? [];
  const createSubmission = useCreateModuleSubmission(
    tenantId,
    module?.id ?? "",
  );
  const updateSubmission = useUpdateModuleSubmission(
    tenantId,
    module?.id ?? "",
  );
  const deleteSubmission = useDeleteModuleSubmission(
    tenantId,
    module?.id ?? "",
  );
  const [editingSection, setEditingSection] = useState<PaperEditSection | null>(
    null,
  );
  const [form, setForm] = useState<EditableModule | null>(null);
  const initialForm = useRef<{ paperId: string; values: EditableModule } | null>(
    null,
  );
  const startEditing = useCallback(
    (paper: ApiModule) => {
      const values = editableValues(paper, me.data?.id);
      initialForm.current = { paperId: paper.id, values };
      setForm(values);
    },
    [me.data?.id],
  );
  const hasUnsavedChanges =
    form !== null &&
    JSON.stringify(form) !== JSON.stringify(initialForm.current?.values);
  const confirmDiscardChanges = useCallback(
    () => !hasUnsavedChanges || window.confirm(DISCARD_PAPER_CHANGES),
    [hasUnsavedChanges],
  );

  useEffect(() => {
    if (!hasUnsavedChanges) return;

    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }

    function onLinkClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      ) {
        return;
      }

      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !link ||
        link.hasAttribute("download") ||
        (link.target && link.target.toLowerCase() !== "_self") ||
        link.origin !== window.location.origin ||
        (link.pathname === location.pathname && link.search === location.search)
      ) {
        return;
      }

      if (!confirmDiscardChanges()) event.preventDefault();
    }

    window.addEventListener("beforeunload", onBeforeUnload);
    // Capture links in the surrounding app as well as links on the paper page.
    document.addEventListener("click", onLinkClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onLinkClick, true);
    };
  }, [
    hasUnsavedChanges,
    confirmDiscardChanges,
    location.pathname,
    location.search,
  ]);

  // Submission details given when the edit form's stage is set to
  // "Submitted, Under Review"; logged once the paper is saved.
  const [pendingSubmission, setPendingSubmission] =
    useState<SubmissionFormInput | null>(null);
  const [isStageSubmissionOpen, setIsStageSubmissionOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [isPinSaving, setIsPinSaving] = useState(false);
  const [isHeaderSaving, setIsHeaderSaving] = useState(false);
  const [isCollaboratorsOpen, setIsCollaboratorsOpen] = useState(false);
  const [isProjectPickerOpen, setIsProjectPickerOpen] = useState(false);
  const venueSuggestions = usePaperVenueSuggestions(
    tenantId,
    sameTenant && Boolean(form),
  );
  const [isPaperCelebrationOpen, setIsPaperCelebrationOpen] = useState(false);
  const [openedRequestedEdit, setOpenedRequestedEdit] = useState(false);
  const [isTasksVisible, setIsTasksVisible] = useState(true);
  const [isNotesVisible, setIsNotesVisible] = useState(true);
  const [isSubmissionHistoryVisible, setIsSubmissionHistoryVisible] =
    useState(true);
  const [isAbstractVisible, setIsAbstractVisible] = useState(false);
  const [isPublishingTargetsVisible, setIsPublishingTargetsVisible] =
    useState(false);
  const [isAddTaskOpen, setIsAddTaskOpen] = useState(false);
  const [isLinkTasksOpen, setIsLinkTasksOpen] = useState(false);
  const [isLinkNotesOpen, setIsLinkNotesOpen] = useState(false);
  const allTasksQuery = useTasks(
    tenantId, undefined, 1, sameTenant && isLinkTasksOpen, { pageSize: "all" },
  );
  const allNotesQuery = useNotes(
    tenantId, undefined, 1, sameTenant && isLinkNotesOpen, { pageSize: "all" },
  );
  const [isSubmissionDialogOpen, setIsSubmissionDialogOpen] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [editingSubmission, setEditingSubmission] =
    useState<ApiModuleSubmission | null>(null);
  const editProjectsQuery = useProjects(
      tenantId,
      1,
      sameTenant && (Boolean(form) || isProjectPickerOpen),
      {
        pageSize: "all",
      },
    );
  const editGeneralProject =
    editProjectsQuery.data?.generalProject ?? generalProject;
  const editProjectOptions: LinkExistingOption[] = [
    ...(editGeneralProject && editGeneralProject.userId === me.data?.id
      ? [
          {
            id: editGeneralProject.id,
            label: editGeneralProject.title,
            sublabel: "General project",
          },
        ]
      : []),
    ...(editProjectsQuery.data?.data ?? [])
      .filter(
        (project) =>
          project.userId === me.data?.id &&
          project.id !== editGeneralProject?.id,
      )
      .map((project) => ({
        id: project.id,
        label: project.title,
        sublabel: "Project",
      })),
  ];

  useEffect(() => {
    if (!openedRequestedEdit && searchParams.get("edit") === "true" && module) {
      startEditing(module);
      setOpenedRequestedEdit(true);
    }
  }, [module, openedRequestedEdit, searchParams, startEditing]);

  useEffect(() => {
    if (initialForm.current && initialForm.current.paperId !== moduleId) {
      // The router can reuse this page when opening a different paper.
      initialForm.current = null;
      setForm(null);
      setPendingSubmission(null);
    }
    setIsAbstractVisible(false);
    setIsPublishingTargetsVisible(false);
  }, [moduleId]);

  if (workspace.isPending || moduleQuery.isPending) {
    return <LoadingState title="Loading module" layout="detail" />;
  }

  if (moduleQuery.isError) {
    return (
      <ErrorState
        title="Module could not be loaded"
        description={moduleQuery.error.message}
        onRetry={() => void moduleQuery.refetch()}
      />
    );
  }

  if (!module) {
    return (
      <EmptyState
        title="Module not found"
        description="This module doesn't exist, or you don't have access to it."
        action={
          <Button asChild variant="outline">
            <Link to="/modules">Back to Modules</Link>
          </Button>
        }
      />
    );
  }

  type HeaderUpdateInput = Parameters<
  typeof updateModule.mutateAsync
>[0]["input"];

// Moving into "Submitted, Under Review" asks for the submission first;
// resolving false (cancelled) puts the old stage back in the header.
async function moveHeaderIntoSubmitted() {
  if (!module) return false;
  setActionError(null);
  const moved = await requestMove({
    id: module.id,
    title: module.title || module.shortTitle || "",
    pipelineStage: module.pipelineStage,
    journalPublishers: module.journalPublishers,
  });
  if (moved) setIsPaperCelebrationOpen(true);
  return moved;
}

async function saveHeaderField(input: HeaderUpdateInput) {
  if (!module || isHeaderSaving || updateModule.isPending) return;

  const shouldCelebrate =
    input.pipelineStage !== undefined &&
    enteredSubmittedUnderReview(
      module.pipelineStage,
      input.pipelineStage,
    );

  setIsHeaderSaving(true);
  setActionError(null);

  try {
    await updateModule.mutateAsync({ moduleId, input });

    if (shouldCelebrate) {
      setIsPaperCelebrationOpen(true);
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The paper could not be updated.";

    setActionError(message);

    // InlineFieldSelect uses this rejection to restore its previous value.
    throw error;
  } finally {
    setIsHeaderSaving(false);
  }
}
  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const original = initialForm.current?.values;
    if (!form || !module || !original) return;

    const shouldCelebrate = enteredSubmittedUnderReview(
      module.pipelineStage,
      form.pipelineStage,
    );
    const currentlyWithChanged =
      form.currentlyWithType !== original.currentlyWithType ||
      form.assignedToUserId !== original.assignedToUserId ||
      form.assignedToInvitationId !== original.assignedToInvitationId;

    await updateModule.mutateAsync({
      moduleId,
      input: {
        shortTitle: form.shortTitle.trim(),
        title: optionalEditValue(form.title, original.title),
        description: optionalEditValue(form.description, original.description),
        abstract: optionalEditValue(form.abstract, original.abstract),
        // Always sent, so removing the last entry clears the list.
        ...paperReferenceInput(form),
        targetJournal: form.targetJournal.trim(),
        backupJournal: form.backupJournal.trim(),
        targetConference: form.targetConference.trim(),
        backupConference: form.backupConference.trim(),
        status: form.status,
        priority: form.priority || undefined,
        pipelineStage: form.pipelineStage,
        dueDate: optionalEditValue(form.dueDate, original.dueDate),
        ...(currentlyWithChanged && {
          assignedToUserId: form.assignedToUserId || null,
          assignedToInvitationId: form.assignedToInvitationId || null,
          currentlyWithType: form.currentlyWithType ?? undefined,
        }),
        // An empty project means an independent paper (no project).
        projectId:
          (form.projectId || null) !== (module.projectId ?? null)
            ? form.projectId || null
            : undefined,
      },
    });

    const submissionToLog =
      pendingSubmission && form.pipelineStage === SUBMITTED_UNDER_REVIEW_STAGE
        ? pendingSubmission
        : null;
    setPendingSubmission(null);
    setForm(null);

    if (submissionToLog) {
      try {
        await createSubmission.mutateAsync(newSubmissionInput(submissionToLog));
      } catch (error) {
        setActionError(
          `The paper was saved, but its submission couldn't be logged${
            error instanceof Error ? ` (${error.message})` : ""
          }. You can log it from Journal submission history.`,
        );
      }
    }

    if (shouldCelebrate) {
      setIsPaperCelebrationOpen(true);
    }
  }

  async function handleToggleNotePin(note: ApiNote) {
    if (
      !sameTenant ||
      note.moduleId !== moduleId ||
      isPinSaving ||
      updateNote.isPending
    ) {
      return;
    }

    setIsPinSaving(true);
    setActionError(null);

    try {
      await updateNote.mutateAsync({
        noteId: note.id,
        input: {
          modulePinned: !note.modulePinned,
        },
      });
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "The note pin could not be updated.",
      );
    } finally {
      setIsPinSaving(false);
    }
  }

  async function handleUnlinkTask(task: ApiTask) {
    if (
      !window.confirm(
        `Unlink "${task.title}" from this module? The task itself won't be deleted.`,
      )
    ) {
      return;
    }
    await updateTask.mutateAsync({
      taskId: task.id,
      input: { moduleId: null },
    });
  }

  async function handleUnlinkNote(note: ApiNote) {
    if (
      !window.confirm(
        `Unlink "${note.title}" from this module? The note itself won't be deleted.`,
      )
    ) {
      return;
    }
    await updateNote.mutateAsync({
      noteId: note.id,
      input: { moduleId: null },
    });
  }

  async function handleLinkTasks(taskIds: string[]) {
    await Promise.all(
      taskIds.map((taskId) =>
        updateTask.mutateAsync({ taskId, input: { moduleId: module!.id } }),
      ),
    );
  }

  async function handleLinkNotes(noteIds: string[]) {
    await Promise.all(
      noteIds.map((noteId) =>
        updateNote.mutateAsync({ noteId, input: { moduleId: module!.id } }),
      ),
    );
  }

  function openAddSubmission() {
    setEditingSubmission(null);
    setIsSubmissionDialogOpen(true);
  }

  function openEditSubmission(submission: ApiModuleSubmission) {
    setEditingSubmission(submission);
    setIsSubmissionDialogOpen(true);
  }

  async function handleSaveSubmission(input: SubmissionSaveInput) {
    const payload = {
      submittedDate: input.submittedDate,
      journalName: input.journalName,
      journalPublisher: input.journalPublisher?.trim() || (editingSubmission ? null : undefined),
      // Send null when editing so a cleared title is removed.
      paperTitle: input.paperTitle || (editingSubmission ? null : undefined),
      status: input.status,
      revisionRounds: input.revisionRounds
        ? Number(input.revisionRounds)
        : undefined,
      decisionDate: input.decisionDate || undefined,
      notes: input.notes || undefined,
    };
    const previousStage = module?.pipelineStage ?? null;
    if (editingSubmission) {
      await updateSubmission.mutateAsync({
        submissionId: editingSubmission.id,
        input: payload,
      });
      if (
        editingSubmission.status !== input.status &&
        enteredSubmittedUnderReview(previousStage, stageForSubmissionStatus(input.status))
      ) {
        setIsPaperCelebrationOpen(true);
      }
      return;
    }

    await createSubmission.mutateAsync(payload);
    if (enteredSubmittedUnderReview(previousStage, stageForSubmissionStatus(input.status))) {
      setIsPaperCelebrationOpen(true);
    }
  }

  async function handleDeleteSubmission(submission: ApiModuleSubmission) {
    if (
      !window.confirm(
        `Delete the submission to "${submission.journalName}"? This can't be undone.`,
      )
    ) {
      return;
    }
    await deleteSubmission.mutateAsync(submission.id);
  }

  function handleDeleteModule() {
    setIsArchiveOpen(true);
  }

  function cancelEditing() {
    if (!confirmDiscardChanges()) return;

    setForm(null);
    setPendingSubmission(null);
    if (searchParams.get("edit") === "true") {
      if (location.key === "default") {
        navigate(`/modules/${moduleId}`, { replace: true });
      } else {
        navigate(-1);
      }
    }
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

  const currentlyWithNameById = new Map<string, string>();
  for (const member of members) {
    currentlyWithNameById.set(member.userId, member.displayName);
  }
  for (const collaborator of paperCollaborators) {
    if (collaborator.displayName) {
      if (collaborator.userId) {
        currentlyWithNameById.set(
          collaborator.userId,
          collaborator.displayName,
        );
      }
      if (collaborator.invitationId) {
        currentlyWithNameById.set(
          collaborator.invitationId,
          collaborator.displayName,
        );
      }
    }
  }
  const currentlyWith = paperCurrentlyWithLabel(
    module,
    me.data?.id,
    currentlyWithNameById,
  );
  const moduleTasks = tasks.filter((task) => task.moduleId === module.id);
  const moduleNotes = notes.filter((note) => note.moduleId === module.id);

  const linkableTaskOptions = (allTasksQuery.data?.data ?? [])
    .filter((task) => task.moduleId !== module.id)
    .map((task) => ({
      id: task.id,
      label: task.title,
      sublabel: task.moduleId ? "Linked to another paper" : "Unlinked",
    }));

  const linkableNoteOptions = (allNotesQuery.data?.data ?? [])
    .filter((note) => note.moduleId !== module.id)
    .map((note) => ({
      id: note.id,
      label: note.title,
      sublabel: note.moduleId ? "Linked to another paper" : "Unlinked",
    }));

  const linkedWorkPanels = (
    <>
      <ModuleTasksDetails
        tasks={moduleTasks}
        visible={isTasksVisible}
        onToggleVisible={() => setIsTasksVisible((visible) => !visible)}
        onAddTask={sameTenant ? () => setIsAddTaskOpen(true) : undefined}
        onLinkExisting={
          sameTenant ? () => setIsLinkTasksOpen(true) : undefined
        }
        onUnlinkTask={
          sameTenant ? (task) => void handleUnlinkTask(task) : undefined
        }
      />

      <ModuleNotesDetails
        notes={moduleNotes}
        visible={isNotesVisible}
        onToggleVisible={() => setIsNotesVisible((visible) => !visible)}
        addNoteHref={
          sameTenant
            ? `/daily-notes?moduleId=${module.id}&new=true`
            : undefined
        }
        onLinkExisting={
          sameTenant ? () => setIsLinkNotesOpen(true) : undefined
        }
        onUnlinkNote={
          sameTenant ? (note) => void handleUnlinkNote(note) : undefined
        }
        onTogglePin={
          sameTenant
            ? (note) => void handleToggleNotePin(note)
            : undefined
        }
        pinDisabled={isPinSaving || updateNote.isPending}
      />
    </>
  );

  return (
    <div className="page-stack">
      <BackButton
        fallback="/modules"
        label="Back"
        confirmNavigation={confirmDiscardChanges}
      />
      {isArchiveOpen ? (
        <ArchiveModuleDialog
          key={module.id}
          open
          paper={module}
          onOpenChange={setIsArchiveOpen}
          onArchived={() => navigate("/modules")}
        />
      ) : null}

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

      <PageHeading
        tone="violet"
        icon={FileStack}
        eyebrow={module.displayId ?? module.id}
        title={paperDisplayTitle(module)}
        description={
          module.description ||
          "Review and update the paper's status and planning details."
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <PaperTimerButton
              moduleId={module.id}
              paperTitle={paperDisplayTitle(module)}
              variant="button"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleDeleteModule()}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            >

              <Trash2 />
              Delete Paper
            </Button>
            {form ? (<><Button type="button" variant="outline" onClick={cancelEditing}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="edit-module-details-form"
                disabled={updateModule.isPending}
              >
                <Save /> {updateModule.isPending ? "Saving…" : "Save Changes"}
              </Button></>) : null}
            {!form ? (
              <Button
                type="button"
                onClick={() => startEditing(module)}
                disabled={isHeaderSaving || updateModule.isPending}
              >
                <Pencil /> Edit Paper
              </Button>
            ) : null}
          </div>
        }
      >

        {!form ? (
          <div className="flex flex-wrap gap-2">
            {module.title ? (
              <HeaderStat
                label="Formal title"
                value={
                  <span className="inline-flex items-center gap-1">
                    {module.title}
                    <DetailEditButton
                      label="paper title and description"
                      disabled={isHeaderSaving || updateModule.isPending}
                      onClick={() => setEditingSection("details")}
                    />
                  </span>
                }
              />
            ) : null}
            <HeaderStat
              label="Status"
              value={
                <InlineFieldSelect
                  value={module.status}
                  options={PAPER_STATUSES}
                  fieldLabel="status"
                  itemLabel={paperDisplayTitle(module)}
                  triggerClassName="h-auto w-auto gap-1 rounded-sm border-0 bg-transparent p-0 shadow-none hover:bg-transparent"
                  disabled={isHeaderSaving || updateModule.isPending}
                  onChange={(status) => saveHeaderField({ status })}
                  onError={setActionError}
                />
              }
            />

            <HeaderStat
              label="Priority"
              value={
                <InlineFieldSelect
                  value={module.priority}
                  options={PAPER_PRIORITIES}
                  fieldLabel="priority"
                  itemLabel={paperDisplayTitle(module)}
                  triggerClassName="h-auto w-auto gap-1 rounded-sm border-0 bg-transparent p-0 shadow-none hover:bg-transparent"
                  disabled={isHeaderSaving || updateModule.isPending}
                  onChange={(priority) => saveHeaderField({ priority })}
                  onError={setActionError}
                />
              }
            />

            <HeaderStat
              label="Pipeline stage"
              value={
                <InlineFieldSelect
                  value={module.pipelineStage}
                  options={(stagesQuery.data ?? [])
                    .filter((stage) => !stage.hidden)
                    .map((stage) => stage.value)}
                  fieldLabel="pipeline stage"
                  itemLabel={paperDisplayTitle(module)}
                  triggerClassName="h-auto w-auto gap-1 rounded-sm border-0 bg-transparent p-0 shadow-none hover:bg-transparent"
                  placeholder="Unassigned"
                  disabled={
                    isHeaderSaving ||
                    updateModule.isPending ||
                    stagesQuery.isPending ||
                    stagesQuery.isError
                  }
                  onChange={(pipelineStage) =>
                    sameTenant &&
                    enteredSubmittedUnderReview(
                      module.pipelineStage,
                      pipelineStage,
                    )
                      ? moveHeaderIntoSubmitted()
                      : saveHeaderField({ pipelineStage })
                  }
                  onError={setActionError}
                />
              }
            />
            <HeaderStat
              label="Next Due Date"
              value={
                <button
                  type="button"
                  aria-label="Change next due date"
                  aria-haspopup="dialog"
                  disabled={isHeaderSaving || updateModule.isPending}
                  onClick={() => {
                    setActionError(null);
                    setIsDatePickerOpen(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-md px-1 py-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {formatDate(module.dueDate)}
                  <Pencil className="h-3 w-3" />
                </button>
              }
            />
            <HeaderStat
              label="Currently With"
              value={
                <PaperCurrentlyWithSelect
                  id="header-module-currently-with"
                  ariaLabel={`Change currently with for ${paperDisplayTitle(module)}`}
                  currentlyWithType={
                    editableValues(module, me.data?.id).currentlyWithType
                  }
                  assignedToUserId={module.assignedToUserId ?? null}
                  assignedToInvitationId={module.assignedToInvitationId ?? null}
                  assignedToDisplayName={currentlyWith}
                  currentUserId={me.data?.id}
                  collaborators={paperCollaborators}
                  collaboratorsPending={collaboratorsQuery.isPending}
                  disabled={isHeaderSaving || updateModule.isPending}
                  triggerClassName="h-auto w-auto min-w-0 gap-1 rounded-sm border-0 bg-transparent p-0 text-xs font-medium shadow-none hover:bg-transparent"
                  onChange={(
                    currentlyWithType,
                    assignedToUserId,
                    assignedToInvitationId,
                  ) => {
                    void saveHeaderField({
                      currentlyWithType,
                      assignedToUserId,
                      assignedToInvitationId,
                    }).catch(() => {
                      // The save handler displays the error.
                    });
                  }}
                />
              }
            />
            <HeaderStat
              label="Linked project"
              value={
                <span className="inline-flex items-center gap-1">
                  {module.projectId ? (
                    <Link
                      to={`/projects/${module.projectId}`}
                      className="hover:underline"
                    >
                      {linkedProjectQuery.data?.title ?? "Loading…"}
                    </Link>
                  ) : (
                    <span>Independent paper</span>
                  )}

                  {sameTenant ? (
                    <button
                      type="button"
                      aria-label="Change linked project"
                      aria-haspopup="dialog"
                      disabled={isHeaderSaving || updateModule.isPending}
                      onClick={() => {
                        setActionError(null);
                        setIsProjectPickerOpen(true);
                      }}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  ) : null}
                </span>
              }
            />
            {module.workingDate ? (
              <HeaderStat
                label="Working date"
                value={
                  <span className="inline-flex items-center gap-1">
                    {formatDate(module.workingDate)}
                    <DetailEditButton
                      label="working date"
                      onClick={() => setEditingSection("references")}
                    />
                  </span>
                }
              />
            ) : null}
            {module.plannedHours ? (
              <HeaderStat
                label="Planned duration"
                value={
                  <span className="inline-flex items-center gap-1">
                    {formatEstimate(module.plannedHours)}
                    <DetailEditButton
                      label="planned duration"
                      onClick={() => setEditingSection("references")}
                    />
                  </span>
                }
              />
            ) : null}
            {(
              [
                ["Manuscript", module.manuscriptUrl],
                ["Data", module.dataUrl],
                ["Other files", module.otherFilesUrl],
              ] as const
            ).map(([label, value]) => {
              const href = safePaperUrl(value);
              return href ? (
                <HeaderStat
                  key={label}
                  label={label}
                  value={
                    <span className="inline-flex items-center gap-1">
                      <a
                        href={href}
                        aria-label={`Open ${label.toLowerCase()}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                      >
                        Open link
                      </a>
                      <DetailEditButton
                        label={`${label.toLowerCase()} link`}
                        onClick={() => setEditingSection("references")}
                      />
                    </span>
                  }
                />
              ) : null;
            })}
            <Dialog
              open={isDatePickerOpen}
              onOpenChange={(open) => {
                if (!isHeaderSaving) {
                  setIsDatePickerOpen(open);
                }
              }}
            >
              <DialogContent className="sm:max-w-sm">
                <DialogHeader>
                  <DialogTitle>Next Due Date</DialogTitle>
                  <DialogDescription>
                    Choose the paper’s next due date. Changes save automatically.
                  </DialogDescription>
                </DialogHeader>

                <fieldset
                  disabled={isHeaderSaving || updateModule.isPending}
                  className="grid min-w-0 gap-3"
                >
                  <label
                    htmlFor="header-module-due"
                    className="text-sm font-medium"
                  >
                    Next Due Date
                  </label>

                  <DatePickerInput
                    id="header-module-due"
                    label="Next Due Date"
                    value={module.dueDate ?? ""}
                    allowTyped
                    onChange={(value) => {
                      const dueDate = value || null;

                      if (dueDate === (module.dueDate ?? null)) {
                        return;
                      }

                      void saveHeaderField({ dueDate })
                        .then(() => setIsDatePickerOpen(false))
                        .catch(() => {
                          // Keep the picker open so the user can retry.
                        });
                    }}
                  />

                  {actionError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {actionError}
                    </p>
                  ) : null}

                  {isHeaderSaving ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      Saving…
                    </p>
                  ) : null}
                </fieldset>
              </DialogContent>
            </Dialog>
            <Dialog
              open={isProjectPickerOpen}
              onOpenChange={(open) => {
                if (!isHeaderSaving) {
                  setIsProjectPickerOpen(open);
                }
              }}
            >
              <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Change linked project</DialogTitle>
                  <DialogDescription>
                    Choose a project for this paper, or make it an independent
                    paper with no project.
                  </DialogDescription>
                </DialogHeader>

                <fieldset
                  disabled={isHeaderSaving || updateModule.isPending}
                  className="grid min-w-0 gap-3"
                >
                  <label
                    htmlFor="header-module-project"
                    className="text-sm font-medium"
                  >
                    Linked project
                  </label>

                  <LinkExistingField
                    id="header-module-project"
                    inlineResults
                    placeholder="Search projects by title"
                    options={
                      module.projectId
                        ? [INDEPENDENT_PAPER_OPTION, ...editProjectOptions]
                        : editProjectOptions
                    }
                    selected={[]}
                    onAdd={(project) => {
                      if (project.id === module.projectId) {
                        setIsProjectPickerOpen(false);
                        return;
                      }

                      void saveHeaderField({
                        projectId:
                          project.id === INDEPENDENT_PAPER_OPTION.id
                            ? null
                            : project.id,
                      })
                        .then(() => setIsProjectPickerOpen(false))
                        .catch(() => {
                          // Keep the picker open so the user can retry.
                        });
                    }}
                    onRemove={() => {}}
                    emptyMessage={
                      editProjectsQuery.isError
                        ? "Projects could not be loaded."
                        : editProjectsQuery.isPending
                          ? "Loading projects…"
                          : "No matching projects."
                    }
                  />

                  {actionError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {actionError}
                    </p>
                  ) : null}

                  {isHeaderSaving ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      Saving…
                    </p>
                  ) : null}
                </fieldset>
              </DialogContent>
            </Dialog>
            <HeaderStat
              label="Collaborators"
              value={
                sameTenant ? (
                  <button
                    type="button"
                    aria-label="Manage paper collaborators"
                    aria-haspopup="dialog"
                    onClick={() => setIsCollaboratorsOpen(true)}
                    className="inline-flex items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ModuleCollaboratorsSummary
                      tenantId={tenantId}
                      moduleId={module.id}
                    />
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                  </button>
                ) : (
                  "Shared from another workspace"
                )
              }
            />
          </div>
        ) : null}
      </PageHeading>
      {editingSection ? (
        <Suspense
          fallback={
            <p role="status" className="text-sm text-muted-foreground">
              Loading editor…
            </p>
          }
        >
          <PaperSectionEditor
            key={`${module.id}:${editingSection}`}
            paper={module}
            tenantId={tenantId}
            section={editingSection}
            onSave={async (input) => {
              if (isHeaderSaving || updateModule.isPending)
                throw new Error("Please wait for the current save to finish.");
              return saveHeaderField(input);
            }}
            onClose={() => setEditingSection(null)}
          />
        </Suspense>
      ) : null}

      {form ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit paper details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            <form
              id="edit-module-details-form"
              onSubmit={(event) => void handleSave(event)}
            >
              <div className="grid gap-6">
                <PaperFormSection
                  number={1}
                  title="Paper details"
                  collapsible
                  initiallyOpen
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    label="Short title"
                    htmlFor="edit-module-short-title"
                  >
                    <Input
                      id="edit-module-short-title"
                      value={form.shortTitle}
                      onChange={(event) =>
                        setForm({ ...form, shortTitle: event.target.value })
                      }
                      placeholder="The working name you'll refer to this paper by"
                      required
                      autoFocus
                    />
                  </FormField>
                  <FormField label="Formal title" htmlFor="edit-module-title">
                    <Input
                      id="edit-module-title"
                      value={form.title}
                      onChange={(event) =>
                        setForm({ ...form, title: event.target.value })
                      }
                      placeholder="Add once the paper has a formal title"
                    />
                  </FormField>
                  </div>
                  <PaperMoreDetails
                    description={PAPER_FORM_DESCRIPTIONS.moreDetails}
                    initiallyOpen={Boolean(module.description || module.abstract)}
                  >
                  <FormField
                    label="Description"
                    htmlFor="edit-module-description"
                  >
                    <Textarea
                      id="edit-module-description"
                      value={form.description}
                      onChange={(event) =>
                        setForm({ ...form, description: event.target.value })
                      }
                      rows={3}
                    />
                  </FormField>
                  <FormField label="Abstract" htmlFor="edit-module-abstract">
                    <Textarea
                      id="edit-module-abstract"
                      value={form.abstract}
                      onChange={(event) =>
                        setForm({ ...form, abstract: event.target.value })
                      }
                      placeholder="Add the paper's academic abstract"
                      rows={3}
                    />
                  </FormField>
                  </PaperMoreDetails>
                </PaperFormSection>
                <PaperFormSection
                  number={2}
                  title="Status and planning"
                  description={PAPER_FORM_DESCRIPTIONS.statusAndPlanning}
                  collapsible
                  initiallyOpen
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField
                      label="Pipeline stage"
                      htmlFor="edit-module-stage"
                    >
                      <Select
                        value={form.pipelineStage}
                        onValueChange={(value) => {
                          if (
                            sameTenant &&
                            !pendingSubmission &&
                            enteredSubmittedUnderReview(
                              module.pipelineStage,
                              value,
                            )
                          ) {
                            // Ask for the submission first; the stage only
                            // changes once it's filled in.
                            setIsStageSubmissionOpen(true);
                            return;
                          }
                          if (value !== SUBMITTED_UNDER_REVIEW_STAGE) {
                            setPendingSubmission(null);
                          }
                          setForm({ ...form, pipelineStage: value });
                        }}
                      >
                        <SelectTrigger id="edit-module-stage">
                          <SelectValue placeholder="Select a stage" />
                        </SelectTrigger>
                        <SelectContent>
                          {(stagesQuery.data ?? [])
                            .filter((stage) => !stage.hidden)
                            .map((stage: { id: string; value: string }) => (
                              <SelectItem key={stage.id} value={stage.value}>
                                {stage.value}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                    <FormField label="Status" htmlFor="edit-module-status">
                      <Select
                        value={form.status}
                        onValueChange={(value) =>
                          setForm({ ...form, status: value })
                        }
                      >
                        <SelectTrigger id="edit-module-status">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PAPER_STATUSES.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                    <FormField
                      label="Currently With"
                      htmlFor="edit-module-currently-with"
                    >
                      <PaperCurrentlyWithSelect
                        id="edit-module-currently-with"
                        currentlyWithType={form.currentlyWithType}
                        assignedToUserId={form.assignedToUserId || null}
                        assignedToInvitationId={
                          form.assignedToInvitationId || null
                        }
                        currentUserId={me.data?.id}
                        collaborators={paperCollaborators}
                        onChange={(
                          currentlyWithType,
                          assignedToUserId,
                          assignedToInvitationId,
                        ) =>
                          setForm({
                            ...form,
                            currentlyWithType,
                            assignedToUserId: assignedToUserId ?? "",
                            assignedToInvitationId:
                              assignedToInvitationId ?? "",
                          })
                        }
                      />
                    </FormField>
                    <FormField label="Priority" htmlFor="edit-module-priority">
                      <Select
                        value={form.priority}
                        onValueChange={(value) =>
                          setForm({ ...form, priority: value })
                        }
                      >
                        <SelectTrigger id="edit-module-priority">
                          <SelectValue placeholder="Select a priority" />
                        </SelectTrigger>
                        <SelectContent>
                          {PAPER_PRIORITIES.map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                    <FormField
                      label="Next Action Date"
                      htmlFor="edit-module-due"
                    >
                      <DatePickerInput
                        id="edit-module-due"
                        label="Next Action Date"
                        value={form.dueDate}
                        onChange={(value) =>
                          setForm({ ...form, dueDate: value })
                        }
                      />
                    </FormField>
                    <PaperPlanningFields
                      id="edit-module"
                      value={form}
                      onChange={(patch) => setForm({ ...form, ...patch })}
                    />
                  </div>
                </PaperFormSection>
                <PaperFormSection
                  number={3}
                  title="Publication targets"
                  description={PAPER_FORM_DESCRIPTIONS.publicationTargets}
                  collapsible
                  optional
                >
                  <div className="grid gap-6 sm:grid-cols-2">
                    <div className="grid content-start gap-4">
                      <h4 className="text-sm font-semibold">Journals</h4>
                      <FormField
                        label="Target journals"
                        htmlFor="edit-module-target-journal"
                      >
                        <TagInput
                          id="edit-module-target-journal"
                          value={form.targetJournal}
                          onChange={(value) =>
                            setForm({ ...form, targetJournal: value })
                          }
                          placeholder="e.g. Nature Communications"
                          suggestions={venueSuggestions.data?.journals}
                        />
                      </FormField>
                      <FormField
                        label="Backup journals"
                        htmlFor="edit-module-backup-journal"
                      >
                        <TagInput
                          id="edit-module-backup-journal"
                          value={form.backupJournal}
                          onChange={(value) =>
                            setForm({ ...form, backupJournal: value })
                          }
                          placeholder="e.g. Scientific Reports"
                          suggestions={venueSuggestions.data?.journals}
                        />
                      </FormField>
                      <JournalPublisherFields
                        id="edit-module-journal-publisher"
                        target={form.targetJournal}
                        backup={form.backupJournal}
                        value={form.journalPublishers}
                        onChange={(journalPublishers) =>
                          setForm({ ...form, journalPublishers })
                        }
                      />
                    </div>
                    <div className="grid content-start gap-4">
                      <h4 className="text-sm font-semibold">Conferences</h4>
                      <FormField
                        label="Target conferences"
                        htmlFor="edit-module-target-conference"
                      >
                        <TagInput
                          id="edit-module-target-conference"
                          value={form.targetConference}
                          onChange={(value) =>
                            setForm({ ...form, targetConference: value })
                          }
                          placeholder="e.g. NeurIPS"
                          suggestions={venueSuggestions.data?.conferences}
                        />
                      </FormField>
                      <FormField
                        label="Backup conferences"
                        htmlFor="edit-module-backup-conference"
                      >
                        <TagInput
                          id="edit-module-backup-conference"
                          value={form.backupConference}
                          onChange={(value) =>
                            setForm({ ...form, backupConference: value })
                          }
                          placeholder="e.g. ICLR Workshop"
                          suggestions={venueSuggestions.data?.conferences}
                        />
                      </FormField>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Type a name and press Enter to add it — you can add multiple
                    journals or conferences.
                  </p>
                </PaperFormSection>
                <PaperFormSection
                  number={4}
                  title="Collaborators"
                  description={PAPER_FORM_DESCRIPTIONS.collaborators}
                  collapsible
                  optional
                >
                  {" "}
                  {sameTenant ? (
                    <ModuleCollaboratorsManager
                      tenantId={tenantId}
                      moduleId={module.id}
                      embedded
                      moduleTitle={paperDisplayTitle(module)}
                      members={members}
                      projectOwnerUserId={linkedProjectQuery.data?.userId}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      This paper was shared from another workspace. Collaborator
                      management here is available in its workspace to the paper
                      owner or project owner.
                    </p>
                  )}
                </PaperFormSection>
                <PaperFormSection
                  number={5}
                  title="Links and files"
                  description={PAPER_FORM_DESCRIPTIONS.linksAndFiles}
                  collapsible
                  optional
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <PaperFileFields
                      id="edit-module"
                      value={form}
                      onChange={(patch) => setForm({ ...form, ...patch })}
                    />
                  </div>
                </PaperFormSection>
              </div>
              {updateModule.isError ? (
                <p role="alert" className="mt-6 text-sm text-destructive">
                  {updateModule.error.message}
                </p>
              ) : null}
            </form>
            <PaperFormSection
              number={6}
              title="Connect to existing work"
              description={PAPER_FORM_DESCRIPTIONS.connectToExistingWork}
              collapsible
              optional
            >
              <FormField
                label="Linked project"
                htmlFor="edit-module-project"
              >
                <LinkExistingField
                  id="edit-module-project"
                  placeholder="Search projects by title"
                  options={editProjectOptions}
                  selected={
                    form.projectId
                      ? [
                          editProjectOptions.find(
                            (project) => project.id === form.projectId,
                          ) ?? {
                            id: form.projectId,
                            label:
                              linkedProjectQuery.data?.title ??
                              "Linked project",
                          },
                        ]
                      : []
                  }
                  onAdd={(project) =>
                    setForm({ ...form, projectId: project.id })
                  }
                  onRemove={() => setForm({ ...form, projectId: "" })}
                  emptyMessage={
                    editProjectsQuery.isPending
                      ? "Loading projects…"
                      : "No matching projects."
                  }
                />
                <p className="text-xs text-muted-foreground">
                  Optional. Leave empty for an independent paper with no
                  project.
                </p>
              </FormField>
              {/* Outside the form, so the panels' buttons never submit it. */}
              <div className="flex flex-col gap-6">{linkedWorkPanels}</div>
            </PaperFormSection>
          </CardContent>
        </Card>
      ) : null}

      {!form && module.abstract ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle>Abstract</CardTitle>
            <div className="flex items-center gap-2">
              <DetailEditButton
                label="abstract"
                onClick={() => setEditingSection("abstract")}
              />
              <Button
                variant="outline"
                size="sm"
                aria-expanded={isAbstractVisible}
                aria-controls="module-abstract-content"
                onClick={() => setIsAbstractVisible((visible) => !visible)}
              >
                {isAbstractVisible ? <ChevronUp /> : <ChevronDown />}
                {isAbstractVisible ? "Hide abstract" : "Show abstract"}
              </Button>
            </div>
          </CardHeader>
          {isAbstractVisible ? (
            <CardContent id="module-abstract-content">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                {module.abstract}
              </p>
            </CardContent>
          ) : null}
        </Card>
      ) : null}

      {!form &&
      (module.targetJournal ||
        module.backupJournal ||
        module.targetConference ||
        module.backupConference) ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle>Journals &amp; conferences</CardTitle>
            <div className="flex items-center gap-2">
              <DetailEditButton
                label="journals and conferences"
                onClick={() => setEditingSection("publishing")}
              />
              <Button
                variant="outline"
                size="sm"
                aria-expanded={isPublishingTargetsVisible}
                aria-controls="module-publishing-targets-content"
                onClick={() =>
                  setIsPublishingTargetsVisible((visible) => !visible)
                }
              >
                {isPublishingTargetsVisible ? <ChevronUp /> : <ChevronDown />}
                {isPublishingTargetsVisible
                  ? "Hide journals & conferences"
                  : "Show journals & conferences"}
              </Button>
            </div>
          </CardHeader>
          {isPublishingTargetsVisible ? (
            <CardContent
              id="module-publishing-targets-content"
              className="grid gap-3 sm:grid-cols-2"
            >
              {[
                { label: "Target journals", value: module.targetJournal },
                { label: "Backup journals", value: module.backupJournal },
                { label: "Target conferences", value: module.targetConference },
                { label: "Backup conferences", value: module.backupConference },
              ].map(({ label, value }) => {
                const entries = splitTagList(value);
                return (
                  <div key={label}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {label}
                    </p>
                    {entries.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {entries.map((entry) => (
                          <Badge key={entry} variant="secondary">
                            {entry}
                            {label.endsWith("journals") && journalPublisherFor(module.journalPublishers, entry) ? ` — ${journalPublisherFor(module.journalPublishers, entry)}` : ""}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        None added
                      </p>
                    )}
                  </div>
                );
              })}
            </CardContent>
          ) : null}
        </Card>
      ) : null}

      <div className="flex flex-col gap-6">
        {!form ? linkedWorkPanels : null}

        <PaperTimeCard key={module.id} paper={{ id: module.id }} />

        {sameTenant ? (
          <SubmissionHistoryCard
            submissions={submissions}
            canManage={sameTenant}
            visible={isSubmissionHistoryVisible}
            onToggleVisible={() =>
              setIsSubmissionHistoryVisible((visible) => !visible)
            }
            onAdd={openAddSubmission}
            onEdit={openEditSubmission}
            onDelete={(submission) => void handleDeleteSubmission(submission)}
          />
        ) : null}
        {sameTenant ? (
          <PaperConferenceSubmissions tenantId={tenantId} moduleId={module.id} paperTitle={paperDisplayTitle(module)} />
        ) : null}
        {sameTenant ? (
          <ConferencePresentationHistory
            key={`${tenantId}:${module.id}`}
            tenantId={tenantId}
            moduleId={module.id}
            defaultPaperTitle={module.title || module.shortTitle || ""}
          />
        ) : null}

        <SubmissionDialog
          journalPublishers={form?.journalPublishers}
          open={isStageSubmissionOpen}
          onOpenChange={setIsStageSubmissionOpen}
          defaultPaperTitle={form?.title || form?.shortTitle || ""}
          forStageChange
          logWhenPaperSaved
          onSave={(input) => {
            setPendingSubmission(input);
            setForm((current) =>
              current
                ? {
                    ...current,
                    pipelineStage: SUBMITTED_UNDER_REVIEW_STAGE,
                    currentlyWithType: "journal",
                    assignedToUserId: "",
                    assignedToInvitationId: "",
                  }
                : current,
            );
          }}
        />

        <SubmissionDialog
          open={isSubmissionDialogOpen}
          onOpenChange={setIsSubmissionDialogOpen}
          submission={editingSubmission}
          journalPublishers={module.journalPublishers}
          defaultPaperTitle={module.title || module.shortTitle || ""}
          onSave={handleSaveSubmission}
        />

        <TaskDialog
          open={isAddTaskOpen}
          onOpenChange={setIsAddTaskOpen}
          tenantId={tenantId}
          projects={availableProjects}
          modules={[module]}
          initialModuleId={module.id}
          onSave={handleCreateTask}
        />

        <LinkExistingDialog
          open={isLinkTasksOpen}
          onOpenChange={setIsLinkTasksOpen}
          title="Link existing tasks"
          description="Search for tasks that already exist and link them to this paper."
          fieldId="link-existing-module-tasks"
          placeholder="Search tasks by title"
          options={linkableTaskOptions}
          emptyMessage={
            allTasksQuery.isPending ? "Loading tasks…" : "No matching tasks."
          }
          confirmLabel="Link tasks"
          onConfirm={handleLinkTasks}
        />

        <LinkExistingDialog
          open={isLinkNotesOpen}
          onOpenChange={setIsLinkNotesOpen}
          title="Link existing notes"
          description="Search for notes that already exist and link them to this paper."
          fieldId="link-existing-module-notes"
          placeholder="Search notes by title"
          options={linkableNoteOptions}
          emptyMessage={
            allNotesQuery.isPending ? "Loading notes…" : "No matching notes."
          }
          confirmLabel="Link notes"
          onConfirm={handleLinkNotes}
        />
        <Dialog
          open={isCollaboratorsOpen}
          onOpenChange={setIsCollaboratorsOpen}
        >
          <DialogContent className="overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Paper collaborators</DialogTitle>
              <DialogDescription>
                View and manage collaborators for {paperDisplayTitle(module)}.
              </DialogDescription>
            </DialogHeader>

            {sameTenant ? (
              <ModuleCollaboratorsManager
                tenantId={tenantId}
                moduleId={module.id}
                moduleTitle={paperDisplayTitle(module)}
                members={members}
                projectOwnerUserId={linkedProjectQuery.data?.userId}
              />
            ) : null}
          </DialogContent>
        </Dialog>
        <PaperStageCelebration
          open={isPaperCelebrationOpen}
          onOpenChange={setIsPaperCelebrationOpen}
          paperTitle={paperDisplayTitle(module)}
        />
        <SubmissionDialog {...moveDialogProps} />
      </div>
    </div>
  );
}
