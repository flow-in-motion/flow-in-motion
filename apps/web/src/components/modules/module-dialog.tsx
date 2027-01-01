import { useUnsavedDialogClose } from "@/hooks/use-unsaved-changes-warning";
import {
  PaperFormSection,
  PaperMoreDetails,
} from "@/components/modules/paper-form-section";
import { PAPER_FORM_DESCRIPTIONS } from "@/components/modules/paper-form-descriptions";
import { PaperReferenceFields, PaperPlanningFields, PaperFileFields, JournalPublisherFields } from "@/components/modules/paper-reference-fields";
import { savedJournalPublishers, type PaperReferenceForm } from "@/lib/paper-references";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { QueryClientContext } from "@tanstack/react-query";

import {
  apiKeys,
  createDraftInvitation,
  useModulePipelineStagePool,
  useNotes,
  usePaperVenueSuggestions,
  useTasks,
  useUpdateNote,
  useUpdateTask,
  type ApiModule,
  type ApiProject,
  type DraftCollaboratorInput,
  type Membership,
  type PaperCurrentlyWithType,
  useMe,
  useCreatePaperSubmission,
} from "@/api/hooks";
import { PaperCurrentlyWithSelect } from "@/components/modules/paper-currently-with-select";
import { OptionalCollaboratorEntries } from "@/components/sharing/optional-collaborator-entries";
import {
  LinkExistingField,
  type LinkExistingOption,
} from "@/components/shared/link-existing-field";
import { TagInput } from "@/components/shared/tag-input";
import { Button } from "@/components/ui/button";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  enteredSubmittedUnderReview,
  PaperStageCelebration,
  SUBMITTED_UNDER_REVIEW_STAGE,
} from "@/components/modules/paper-stage-celebration";
import { newSubmissionInput } from "@/components/modules/move-to-submitted";
import {
  SubmissionDialog,
  type SubmissionFormInput,
} from "@/components/modules/submission-dialog";
import { PAPER_STATUSES } from "@/lib/paper-status";

const PAPER_PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;

/** Picker option for a paper that doesn't belong to any project. */
const INDEPENDENT_PAPER_OPTION: LinkExistingOption = {
  id: "independent-paper",
  label: "Independent paper",
  sublabel: "No project",
};

export interface ModuleFormInput extends PaperReferenceForm {
  shortTitle: string;
  title: string;
  description: string;
  abstract: string;
  targetJournal: string;
  backupJournal: string;
  targetConference: string;
  backupConference: string;
  /** null for an independent paper with no project. */
  projectId: string | null;
  status: string;
  priority: string;
  pipelineStage: string;
  dueDate: string;
  assignedToUserId: string | null;
  assignedToInvitationId: string | null;
  currentlyWithType: PaperCurrentlyWithType | null;
}

interface ModuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  projects: ApiProject[];
  projectOptionsFeedback?: ReactNode;
  members: Membership[];
  module?: ApiModule | null;
  generalProject?: ApiProject | null;
  /** Pre-links a new module to this project when the dialog is opened for creation. */
  initialProjectId?: string;
  /** Returns the saved module so newly-created papers can link existing tasks/notes to it. */
  onSave: (input: ModuleFormInput) => Promise<ApiModule | void>;
}

const INITIAL_FORM: ModuleFormInput = {
  shortTitle: "",
  title: "",
  description: "",
  abstract: "",
  targetJournal: "",
  backupJournal: "",
  targetConference: "",
  backupConference: "",
  projectId: "",
  status: "Active",
  priority: "Medium",
  pipelineStage: "",
  dueDate: "",
  workingDate: "",
  plannedHours: "",
  manuscriptUrl: "",
  dataUrl: "",
  otherFilesUrl: "",
  journalPublishers: [],
  assignedToUserId: null,
  assignedToInvitationId: null,
  currentlyWithType: "me",
};

function FormField({
  label,
  htmlFor,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
        {required ? <span className="ml-1 text-destructive">*</span> : null}
      </label>
      {children}
    </div>
  );
}

export function ModuleDialog({
  open,
  onOpenChange,
  tenantId,
  projects,
  projectOptionsFeedback,
  generalProject,
  module,
  initialProjectId,
  onSave,
}: ModuleDialogProps) {
  const stagesQuery = useModulePipelineStagePool(tenantId, open);
  const [form, setForm] = useState<ModuleFormInput>(INITIAL_FORM);
  const initialForm = useRef(INITIAL_FORM);
  const [selectedProject, setSelectedProject] =
    useState<LinkExistingOption | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [linkedTasks, setLinkedTasks] = useState<LinkExistingOption[]>([]);
  const [linkedNotes, setLinkedNotes] = useState<LinkExistingOption[]>([]);
  const [draftCollaborators, setDraftCollaborators] = useState<
    DraftCollaboratorInput[]
  >([]);
  const [isPaperCelebrationOpen, setIsPaperCelebrationOpen] = useState(false);
  const [celebrationPaperTitle, setCelebrationPaperTitle] = useState("");
  // Submission details given when the stage is set to "Submitted, Under
  // Review"; logged once the paper is saved.
  const [pendingSubmission, setPendingSubmission] =
    useState<SubmissionFormInput | null>(null);
  const [isStageSubmissionOpen, setIsStageSubmissionOpen] = useState(false);
  // The saved paper, kept if logging its submission fails, so Save then only
  // retries the submission instead of saving the paper again.
  const savedForSubmissionRef = useRef<ApiModule | null>(null);
  const createPaperSubmission = useCreatePaperSubmission(tenantId);
  const isEditing = Boolean(module);
  const isCreateStageLoading = !isEditing && stagesQuery.isPending;
  const me = useMe();
  const venueSuggestions = usePaperVenueSuggestions(tenantId, open);

  // The existing General project stays available as an ordinary project,
  // but independent papers no longer need it.
  const generalProjectOption =
    generalProject && generalProject.userId === me.data?.id
      ? {
          id: generalProject.id,
          label: generalProject.title,
          sublabel: "General project",
        }
      : null;

  const tasksQuery = useTasks(tenantId, undefined, 1, open && !isEditing);
  const notesQuery = useNotes(tenantId, undefined, 1, open && !isEditing);
  const updateTask = useUpdateTask(tenantId);
  // Read the client without throwing so the dialog still renders in tests
  // that mock the API layer and have no QueryClientProvider.
  const queryClient = useContext(QueryClientContext);
  const updateNote = useUpdateNote(tenantId);

  const taskOptions = (tasksQuery.data?.data ?? []).map((task) => ({
    id: task.id,
    label: task.title,
    sublabel: task.moduleId ? "Linked to another paper" : "Unlinked",
  }));
  const noteOptions = (notesQuery.data?.data ?? []).map((note) => ({
    id: note.id,
    label: note.title,
    sublabel: note.moduleId ? "Linked to another paper" : "Unlinked",
  }));
  const projectOptions = [
    INDEPENDENT_PAPER_OPTION,
    ...(generalProjectOption ? [generalProjectOption] : []),
    ...projects
      .filter((project) => project.userId === me.data?.id)
      .map((project) => ({
        id: project.id,
        label: project.title,
        sublabel: "Project",
      })),
  ];

  const visibleStages = useMemo(
    () =>
      [...(stagesQuery.data ?? [])]
        .filter((stage) => !stage.hidden)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [stagesQuery.data],
  );

  useEffect(() => {
    if (!open) return;
    setSaveError(null);
    setPendingSubmission(null);
    savedForSubmissionRef.current = null;
    setLinkedTasks([]);
    setLinkedNotes([]);
    setDraftCollaborators([]);
    let values: ModuleFormInput;
    if (module) {
      values = {
        shortTitle: module.shortTitle ?? "",
        title: module.title ?? "",
        description: module.description ?? "",
        abstract: module.abstract ?? "",
        workingDate: module.workingDate ?? "",
        plannedHours: module.plannedHours ?? "",
        manuscriptUrl: module.manuscriptUrl ?? "",
        dataUrl: module.dataUrl ?? "",
        otherFilesUrl: module.otherFilesUrl ?? "",
        journalPublishers: module.journalPublishers ?? [],
        targetJournal: module.targetJournal ?? "",
        backupJournal: module.backupJournal ?? "",
        targetConference: module.targetConference ?? "",
        backupConference: module.backupConference ?? "",
        projectId: module.projectId ?? "",
        status: module.status ?? "Active",
        priority: module.priority ?? "",
        pipelineStage: module.pipelineStage ?? "",
        dueDate: module.dueDate ?? "",
        assignedToUserId: module.assignedToUserId,
        assignedToInvitationId: module.assignedToInvitationId ?? null,
        currentlyWithType:
          module.currentlyWithType ??
          (module.assignedToUserId
            ? module.assignedToUserId === me.data?.id
              ? "me"
              : "collaborator"
            : null),
      };
      setSelectedProject(
        module.projectId
          ? projects.find((project) => project.id === module.projectId)
            ? {
                id: module.projectId,
                label: projects.find(
                  (project) => project.id === module.projectId,
                )!.title,
              }
            : { id: module.projectId, label: "Unknown project" }
          : INDEPENDENT_PAPER_OPTION,
      );
    } else if (initialProjectId) {
      values = { ...INITIAL_FORM, projectId: initialProjectId };
      const initialProject = projects.find(
        (project) => project.id === initialProjectId,
      );
      setSelectedProject(
        initialProject
          ? { id: initialProject.id, label: initialProject.title }
          : { id: initialProjectId, label: "Unknown project" },
      );
    } else {
      values = { ...INITIAL_FORM, projectId: null };
      setSelectedProject(INDEPENDENT_PAPER_OPTION);
    }
    initialForm.current = values;
    setForm(values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, module, initialProjectId]);

  useEffect(() => {
    if (!open || module || form.pipelineStage || !visibleStages.length) return;
    const pipelineStage = visibleStages[0]!.value;
    initialForm.current = { ...initialForm.current, pipelineStage };
    setForm((current) => ({ ...current, pipelineStage }));
  }, [open, module, form.pipelineStage, visibleStages]);

  const projectId =
    selectedProject && selectedProject.id !== INDEPENDENT_PAPER_OPTION.id
      ? selectedProject.id
      : null;
  const isDirty =
    JSON.stringify({ ...form, projectId }) !==
      JSON.stringify({ ...initialForm.current, projectId: initialForm.current.projectId || null }) ||
    linkedTasks.length > 0 ||
    linkedNotes.length > 0 ||
    draftCollaborators.length > 0 ||
    pendingSubmission !== null;
  const handleOpenChange = useUnsavedDialogClose(isDirty, isSaving, onOpenChange);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isCreateStageLoading) return;

    const pipelineStage =
      form.pipelineStage || (isEditing ? "" : (visibleStages[0]?.value ?? ""));
    setIsSaving(true);
    setSaveError(null);
    const shouldCelebrate = enteredSubmittedUnderReview(
      module?.pipelineStage,
      pipelineStage,
    );

    const submittedPaperTitle =
      form.shortTitle.trim() || form.title.trim() || "Paper";
    const submissionToLog =
      pendingSubmission && pipelineStage === SUBMITTED_UNDER_REVIEW_STAGE
        ? pendingSubmission
        : null;
    try {
      const alreadySaved = savedForSubmissionRef.current;
      const savedModule = alreadySaved ?? await onSave({
        ...form,
        pipelineStage,
        status: form.status,
        shortTitle: form.shortTitle.trim(),
        description: form.description.trim(),
        abstract: form.abstract.trim(),
        journalPublishers: savedJournalPublishers(form.journalPublishers, form.targetJournal, form.backupJournal),
        targetJournal: form.targetJournal.trim(),
        backupJournal: form.backupJournal.trim(),
        targetConference: form.targetConference.trim(),
        backupConference: form.backupConference.trim(),
        // No project selected, or "Independent paper": no project.
        projectId,
      });
      if (!isEditing && savedModule && !alreadySaved) {
        await Promise.all([
          ...draftCollaborators.map((collaborator) =>
            createDraftInvitation(
              "module",
              tenantId,
              savedModule.id,
              collaborator,
            ),
          ),
          ...linkedTasks.map((task) =>
            updateTask.mutateAsync({
              taskId: task.id,
              input: { moduleId: savedModule.id },
            }),
          ),
          ...linkedNotes.map((note) =>
            updateNote.mutateAsync({
              noteId: note.id,
              input: { moduleId: savedModule.id },
            }),
          ),
        ]);
        if (queryClient && draftCollaborators.length > 0) {
          await Promise.all([
            queryClient.invalidateQueries({
              queryKey: apiKeys.moduleInvitations(tenantId, savedModule.id),
            }),
            queryClient.invalidateQueries({
              queryKey: apiKeys.moduleCollaboratorContacts(
                tenantId,
                savedModule.id,
              ),
            }),
            queryClient.invalidateQueries({
              queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
            }),
          ]);
        }
      }
      if (submissionToLog && savedModule) {
        savedForSubmissionRef.current = savedModule;
        try {
          await createPaperSubmission.mutateAsync({
            moduleId: savedModule.id,
            input: newSubmissionInput(submissionToLog),
          });
        } catch (error) {
          throw new Error(
            `The paper was saved, but its submission couldn't be logged${
              error instanceof Error ? ` (${error.message})` : ""
            }. Save again to retry, or Cancel and log it from the paper's page.`,
          );
        }
      }
      if (shouldCelebrate) {
        setCelebrationPaperTitle(submittedPaperTitle);
        setIsPaperCelebrationOpen(true);
      }

      onOpenChange(false);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "The module could not be saved.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  const statusField = (
    <FormField label="Status" htmlFor="module-status">
      <Select
        value={form.status}
        onValueChange={(value) =>
          setForm((current) => ({ ...current, status: value }))
        }
      >
        <SelectTrigger id="module-status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PAPER_STATUSES.map((status) => (
            <SelectItem key={status} value={status}>
              {status}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );

  const priorityField = (
    <FormField label="Priority" htmlFor="module-priority">
      <Select
        value={form.priority}
        onValueChange={(value) =>
          setForm((current) => ({ ...current, priority: value }))
        }
      >
        <SelectTrigger id="module-priority">
          <SelectValue placeholder="Select a priority" />
        </SelectTrigger>
        <SelectContent>
          {PAPER_PRIORITIES.map((priority) => (
            <SelectItem key={priority} value={priority}>
              {priority}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );

  const nextActionDateField = (
    <FormField label="Next Action Date" htmlFor="module-due-date">
      <DatePickerInput
        id="module-due-date"
        label="Next Action Date"
        value={form.dueDate}
        onChange={(value) =>
          setForm((current) => ({ ...current, dueDate: value }))
        }
      />
    </FormField>
  );

  const pipelineStageField = (
    <FormField label="Pipeline stage" htmlFor="module-pipeline-stage">
      <Select
        value={form.pipelineStage}
        onValueChange={(value) => {
          if (
            !pendingSubmission &&
            enteredSubmittedUnderReview(module?.pipelineStage, value)
          ) {
            // Ask for the submission first; the stage only
            // changes once it's filled in.
            setIsStageSubmissionOpen(true);
            return;
          }
          if (value !== SUBMITTED_UNDER_REVIEW_STAGE) {
            setPendingSubmission(null);
          }
          setForm((current) => ({ ...current, pipelineStage: value }));
        }}
      >
        <SelectTrigger id="module-pipeline-stage">
          <SelectValue placeholder="Select a stage" />
        </SelectTrigger>
        <SelectContent>
          {visibleStages.map((stage) => (
            <SelectItem key={stage.id} value={stage.value}>
              {stage.value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );

  const currentlyWithField = (
    <FormField label="Currently With" htmlFor="module-currently-with">
      <PaperCurrentlyWithSelect
        id="module-currently-with"
        currentlyWithType={form.currentlyWithType}
        assignedToUserId={form.assignedToUserId}
        assignedToInvitationId={form.assignedToInvitationId}
        currentUserId={me.data?.id}
        collaborators={[]}
        onChange={(
          currentlyWithType,
          assignedToUserId,
          assignedToInvitationId,
        ) =>
          setForm((current) => ({
            ...current,
            currentlyWithType,
            assignedToUserId,
            assignedToInvitationId,
          }))
        }
      />
    </FormField>
  );

  const targetJournalField = (
    <FormField label="Target journals" htmlFor="module-target-journal">
      <TagInput
        id="module-target-journal"
        value={form.targetJournal}
        onChange={(value) =>
          setForm((current) => ({ ...current, targetJournal: value }))
        }
        placeholder="e.g. Nature Communications"
        suggestions={venueSuggestions.data?.journals}
      />
    </FormField>
  );

  const backupJournalField = (
    <FormField label="Backup journals" htmlFor="module-backup-journal">
      <TagInput
        id="module-backup-journal"
        value={form.backupJournal}
        onChange={(value) =>
          setForm((current) => ({ ...current, backupJournal: value }))
        }
        placeholder="e.g. Scientific Reports"
        suggestions={venueSuggestions.data?.journals}
      />
    </FormField>
  );

  const targetConferenceField = (
    <FormField label="Target conferences" htmlFor="module-target-conference">
      <TagInput
        id="module-target-conference"
        value={form.targetConference}
        onChange={(value) =>
          setForm((current) => ({
            ...current,
            targetConference: value,
          }))
        }
        placeholder="e.g. NeurIPS"
        suggestions={venueSuggestions.data?.conferences}
      />
    </FormField>
  );

  const backupConferenceField = (
    <FormField label="Backup conferences" htmlFor="module-backup-conference">
      <TagInput
        id="module-backup-conference"
        value={form.backupConference}
        onChange={(value) =>
          setForm((current) => ({
            ...current,
            backupConference: value,
          }))
        }
        placeholder="e.g. ICLR Workshop"
        suggestions={venueSuggestions.data?.conferences}
      />
    </FormField>
  );

  const journalPublishers = (
    <JournalPublisherFields
      id="module-journal-publisher"
      target={form.targetJournal}
      backup={form.backupJournal}
      value={form.journalPublishers}
      onChange={(journalPublishers) =>
        setForm((current) => ({ ...current, journalPublishers }))
      }
    />
  );

  const paperDetails = (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
      <FormField label="Short title" htmlFor="module-short-title" required>
        <Input
          id="module-short-title"
          value={form.shortTitle}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              shortTitle: event.target.value,
            }))
          }
          placeholder="The working name you'll refer to this paper by"
          autoFocus
          required
        />
      </FormField>
      <FormField label="Formal title" htmlFor="module-title">
        <Input
          id="module-title"
          value={form.title}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              title: event.target.value,
            }))
          }
          placeholder="Add once the paper has a formal title"
        />
      </FormField>
      </div>
      <PaperMoreDetails
        description={PAPER_FORM_DESCRIPTIONS.moreDetails}
        initiallyOpen={Boolean(module?.description || module?.abstract)}
      >
      <FormField label="Description" htmlFor="module-description">
        <Textarea
          id="module-description"
          value={form.description}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              description: event.target.value,
            }))
          }
          placeholder="Add an optional description"
          rows={3}
        />
      </FormField>
      <FormField label="Abstract" htmlFor="module-abstract">
        <Textarea
          id="module-abstract"
          value={form.abstract}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              abstract: event.target.value,
            }))
          }
          placeholder="Add the paper's abstract"
          rows={isEditing ? 5 : 3}
        />
      </FormField>
      </PaperMoreDetails>
    </>
  );

  const publicationHint = (
    <p className="text-xs text-muted-foreground">
      Type a name and press Enter to add it — you can add multiple journals or
      conferences.
    </p>
  );

  const workflowFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      {statusField}
      {priorityField}
      {nextActionDateField}
      {pipelineStageField}
      {currentlyWithField}
    </div>
  );

  const formActions = (
    <DialogFooter className={isEditing ? "border-b pb-4" : "border-t pt-4"}>
      <DialogClose asChild>
        <Button type="button" variant="outline" disabled={isSaving}>
          Cancel
        </Button>
      </DialogClose>
      <Button type="submit" disabled={isSaving || isCreateStageLoading}>
        {isSaving ? "Saving…" : isEditing ? "Save Changes" : "Create Paper"}
      </Button>
    </DialogFooter>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className={isEditing ? "max-w-4xl" : "max-w-6xl"}>
          <DialogHeader>
            <DialogTitle>
              {isEditing ? "Edit paper" : "Create a new paper"}
            </DialogTitle>
            <DialogDescription>
              Add an independent paper or connect it to an existing project.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(event) => void handleSubmit(event)}
            className={isEditing ? "grid gap-5" : "grid grid-cols-1 gap-6"}
          >
            {isEditing ? formActions : null}

            {isEditing ? (
              <>
                {paperDetails}
                <PaperReferenceFields
                  id="module"
                  value={form}
                  onChange={(patch) =>
                    setForm((current) => ({ ...current, ...patch }))
                  }
                />
                {publicationHint}
                <div className="grid gap-4 sm:grid-cols-2">
                  {targetJournalField}
                  {backupJournalField}
                  {journalPublishers}
                  {targetConferenceField}
                  {backupConferenceField}
                </div>
                {workflowFields}
              </>
            ) : (
              <>
                <PaperFormSection number={1} title="Paper details">
                  {paperDetails}
                </PaperFormSection>
                <PaperFormSection
                  number={2}
                  title="Status and planning"
                  description={PAPER_FORM_DESCRIPTIONS.statusAndPlanning}
                  collapsible
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {pipelineStageField}
                    {statusField}
                    {currentlyWithField}
                    {priorityField}
                    {nextActionDateField}
                    <PaperPlanningFields
                      id="module"
                      value={form}
                      onChange={(patch) =>
                        setForm((current) => ({ ...current, ...patch }))
                      }
                      useDatePicker
                    />
                  </div>
                </PaperFormSection>
                <PaperFormSection
                  number={3}
                  title="Publication targets"
                  description={PAPER_FORM_DESCRIPTIONS.publicationTargets}
                  optional
                >
                  <div className="grid gap-6 sm:grid-cols-2">
                    <div className="grid content-start gap-4">
                      <h4 className="text-sm font-semibold">Journals</h4>
                      {targetJournalField}
                      {backupJournalField}
                      {journalPublishers}
                    </div>
                    <div className="grid content-start gap-4">
                      <h4 className="text-sm font-semibold">Conferences</h4>
                      {targetConferenceField}
                      {backupConferenceField}
                    </div>
                  </div>
                  {publicationHint}
                </PaperFormSection>
                <PaperFormSection
                  number={4}
                  title="Collaborators"
                  description={PAPER_FORM_DESCRIPTIONS.collaborators}
                  optional
                >
                  <OptionalCollaboratorEntries
                    value={draftCollaborators}
                    onChange={setDraftCollaborators}
                    ownerUserId={me.data?.id}
                    ownerEmail={me.data?.email}
                    entityLabel="paper"
                    embedded
                  />
                </PaperFormSection>
                <PaperFormSection
                  number={5}
                  title="Links and files"
                  description={PAPER_FORM_DESCRIPTIONS.linksAndFiles}
                  optional
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <PaperFileFields
                      id="module"
                      value={form}
                      onChange={(patch) =>
                        setForm((current) => ({ ...current, ...patch }))
                      }
                    />
                  </div>
                </PaperFormSection>
                <PaperFormSection
                  number={6}
                  title="Connect to existing work"
                  description={PAPER_FORM_DESCRIPTIONS.connectToExistingWork}
                  optional
                >
                  <FormField label="Project" htmlFor="module-project">
                    <LinkExistingField
                      id="module-project"
                      placeholder="Search projects by title"
                      options={projectOptions}
                      selected={selectedProject ? [selectedProject] : []}
                      onAdd={(option) => setSelectedProject(option)}
                      onRemove={() => setSelectedProject(null)}
                      emptyMessage="No matching projects."
                    />
                    {projectOptionsFeedback}
                    <p className="text-xs text-muted-foreground">
                      Optional. Papers don't need a project — leave it as
                      Independent paper, or choose one of your projects.
                    </p>
                  </FormField>
                  <FormField label="Tasks" htmlFor="new-module-link-tasks">
                    <LinkExistingField
                      id="new-module-link-tasks"
                      placeholder="Search tasks by title"
                      options={taskOptions}
                      selected={linkedTasks}
                      onAdd={(option) =>
                        setLinkedTasks((current) => [...current, option])
                      }
                      onRemove={(id) =>
                        setLinkedTasks((current) =>
                          current.filter((item) => item.id !== id),
                        )
                      }
                      emptyMessage={
                        tasksQuery.isPending
                          ? "Loading tasks…"
                          : "No matching tasks."
                      }
                    />
                  </FormField>
                  <FormField label="Notes" htmlFor="new-module-link-notes">
                    <LinkExistingField
                      id="new-module-link-notes"
                      placeholder="Search notes by title"
                      options={noteOptions}
                      selected={linkedNotes}
                      onAdd={(option) =>
                        setLinkedNotes((current) => [...current, option])
                      }
                      onRemove={(id) =>
                        setLinkedNotes((current) =>
                          current.filter((item) => item.id !== id),
                        )
                      }
                      emptyMessage={
                        notesQuery.isPending
                          ? "Loading notes…"
                          : "No matching notes."
                      }
                    />
                  </FormField>
                </PaperFormSection>
              </>
            )}

            {saveError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                {saveError}
              </p>
            ) : null}

            {!isEditing ? formActions : null}
          </form>
          <SubmissionDialog
            journalPublishers={form.journalPublishers}
            open={isStageSubmissionOpen}
            onOpenChange={setIsStageSubmissionOpen}
            defaultPaperTitle={form.title.trim() || form.shortTitle.trim()}
            forStageChange
            logWhenPaperSaved
            onSave={(input) => {
              setPendingSubmission(input);
              setForm((current) => ({
                ...current,
                pipelineStage: SUBMITTED_UNDER_REVIEW_STAGE,
                currentlyWithType: "journal",
                assignedToUserId: null,
                assignedToInvitationId: null,
              }));
            }}
          />
        </DialogContent>
      </Dialog>
      <PaperStageCelebration
        open={isPaperCelebrationOpen}
        onOpenChange={setIsPaperCelebrationOpen}
        paperTitle={celebrationPaperTitle}
      />
    </>
  );
}
