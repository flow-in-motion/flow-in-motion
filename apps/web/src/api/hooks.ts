import {
  hashKey,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import {
  ApiError,
  apiClient,
  apiJson,
  authenticatedJson,
  responseData,
} from "@/api/client";
import {
  currentUsageSessionId,
  trialAnalyticsEnabled,
  withUsageContext,
} from "@/lib/usage-analytics";
import type { ConferenceEventType } from "@/lib/conference-event-types";

/**
 * None of the API's controllers annotate their response bodies with
 * @ApiResponse({ type }) (nest-cli.json also has no swagger plugin
 * configured to infer them), so the generated OpenAPI schema has no typed
 * response shape for any endpoint (`content?: never`) — these interfaces
 * are hand-written to match what each service actually returns.
 */
export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
  summary?: {
    active?: number;
    review?: number;
    rr?: number;
    open?: number;
    overdue?: number;
    dueSoon?: number;
    critical?: number;
    high?: number;
    medium?: number;
    low?: number;
  };
}

export interface Me {
  id: string;
  email: string;
  displayName: string;
  jobTitle: string | null;
  institution: string | null;
  department: string | null;
  phone: string | null;
  researchInterests: string | null;
  status: string;
  profileComplete: boolean;
  missingProfileFields: ("jobTitle" | "institution" | "department")[];
}
export interface UpdateProfile {
  displayName?: string;
  jobTitle?: string;
  institution?: string;
  department?: string;
  phone?: string;
  researchInterests?: string;
}
export interface AccountPreferences {
  projectActivityNudges?: {
    enabled: boolean;
    inactiveDays: 3 | 7 | 14;
  };
  appearanceTheme?: "light" | "dark";
  designTheme?: "modern" | "minimal" | "executive";
  colorTheme?: "ocean" | "violet" | "emerald" | "rose";
  textSize?: "small" | "default" | "large";
  /** Reminders to take a break while a task timer runs. */
  breakReminders?: {
    enabled: boolean;
    workMinutes: number;
    breakMinutes: number;
    notifications: boolean;
    sound?: boolean;
  };
  /** Due-date reminders in the bell. */
  dueReminders?: {
    leadDays: number[];
    overdue: boolean;
    types: string[];
  };
}
export interface DashboardLayoutPreference {
  order: string[];
  hidden: string[];
  /** Widget widths as percentages, from 25 to 100. */
  widths?: Record<string, number>;
}
export type CalendarFilterView = "calendar" | "agenda";
export interface WorkspacePreferences {
  /** Categories ticked in each view. An empty list shows everything. */
  calendarFilters?: Partial<Record<CalendarFilterView, string[]>>;
  dashboardLayout?: DashboardLayoutPreference;
  tableColumns?: Record<string, string[]>;
  pipelineHiddenStages?: Record<string, string[]>;
}
export interface WorkspacePreferencesPatch {
  calendarFilters?: Partial<Record<CalendarFilterView, string[]>>;
  dashboardLayout?: DashboardLayoutPreference;
  tableColumns?: Record<string, string[]>;
  pipelineHiddenStages?: Record<string, string[]>;
}
export interface Workspace {
  id: string;
  name: string;
  slug: string;
  status: string;
  ownerUserId: string;
  membershipRole: "owner" | "limited_member";
  createdAt: string;
  updatedAt: string;
}
export interface Membership {
  id: string;
  tenantId: string;
  userId: string;
  email: string;
  displayName: string;
  role: "owner" | "limited_member";
  status: "active" | "revoked";
  invitedAt: string;
  joinedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  affiliation?: string | null;
}

// See apps/api/src/modules/{projects,project-modules,tasks,notes} for the source of truth.
export interface ApiProject {
  id: string;
  displayId: string | null;
  userId: string;
  tenantId: string;
  title: string;
  description: string | null;
  researchArea: string | null;
  status: string | null;
  importance: string | null;
  scheduledFor: string | null;
  dueDate: string | null;
  totalBudget: string | null;
  targetJournals: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** The calling user's collaborator role on this project, if any. */
  role: string | null;
  /** Papers and notes the caller can open. Sorted lists only. */
  paperCount?: number;
  noteCount?: number;
}

export type ProjectArchiveMode = "archive_contents" | "move_contents";

export interface ProjectArchiveImpact {
  papers: number;
  tasks: number;
  notes: number;
}

export interface ApiCollaborator {
  id: string;
  tenantId: string;
  userId: string;
  roleId?: string | null;
  role: string | null;
  displayName?: string | null;
  email?: string | null;
  affiliation?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiModule {
  id: string;
  displayId: string | null;
  tenantId: string;
  projectId: string | null;
  /** The working name used day-to-day, often before a formal title exists. Prefer this for display. */
  shortTitle: string | null;
  /** The formal title, often added later in the process. */
  title: string | null;
  description: string | null;
  abstract: string | null;
  targetJournal: string | null;
  backupJournal: string | null;
  targetConference: string | null;
  backupConference: string | null;
  status: string | null;
  priority: string | null;
    /** Current journal derived from the latest active submission. */
  submittedToJournal?: string | null;
  pipelineStage: string | null;
  pipelineStageChangedAt: string | null;
  /** Percentage by the paper's own workspace's stages; sent with shared lists. */
  stageProgress?: number;
  dueDate: string | null;
  workingDate?: string | null;
  plannedHours?: string | null;
  manuscriptUrl?: string | null;
  dataUrl?: string | null;
  otherFilesUrl?: string | null;
  journalPublishers?: { journalName: string; publisher: string }[];
  assignedToUserId: string | null;
  assignedToInvitationId?: string | null;
  assignedToDisplayName?: string | null;
  currentlyWithType?: PaperCurrentlyWithType | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Project name supplied by the workspace papers list. Null on a paper from
   * another workspace when the caller has no parent project title to see.
   */
  projectLabel?: string | null;
  /** Saved time logged directly on this paper, excluding linked tasks. */
  loggedSeconds?: number;
  myLoggedSeconds?: number;
}

export type PaperCurrentlyWithType =
  "me" | "collaborator" | "journal" | "friendly_reviewer" | "others";

export interface ApiTask {
  id: string;
  displayId: string | null;
  tenantId: string;
  projectId: string | null;
  moduleId: string | null;
  createdBy: string;
  title: string;
  description: string | null;
  status: string | null;
  priority: string | null;
  visibility: string | null;
  workingWith: string | null;
  estimatedHours: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Time logged on the task by everyone, and by the caller. A timer stretch
   * that is running right now isn't included (see useLiveTimer).
   */
  loggedSeconds?: number;
  myLoggedSeconds?: number;
  /** Display label supplied by the workspace task list. */
  linkedToLabel?: string;
  linkedPaperTitle?: string;
  linkedProjectTitle?: string;
}

export interface ApiTaskDescriptionEntry {
  id: string;
  taskId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiTaskDetail extends ApiTask {
  descriptionEntries: ApiTaskDescriptionEntry[];
}

export interface ApiNote {
  id: string;
  displayId: string | null;
  tenantId: string;
  projectId: string | null;
  moduleId: string | null;
  createdBy: string;
  title: string;
  content: string | null;
  visibility: string | null;
  /** A follow-up date shown on the Calendar page as a reminder for this note. */
  followUpDate: string | null;
  createdAt: string;
  updatedAt: string;
  /** Pin this note within its linked paper's Notes panel. */
  modulePinned?: boolean;
  /** Pin this note to the top of the Notes page (separate from the paper pin). */
  pinned?: boolean;

}
export interface ApiNoteEntry {
  id: string;
  noteId: string;
  content: string;
  createdAt: string;
  /** Equals createdAt until the entry is edited. */
  updatedAt: string;
}

export interface ApiNoteDetail extends ApiNote {
  entries: ApiNoteEntry[];
}
export interface ApiConferenceProject {
  id: string;
  displayId: string | null;
  title: string;
}

export interface ApiConferencePaper {
  id: string;
  displayId: string | null;
  shortTitle: string | null;
  title: string | null;
  projectId: string | null;
}

export interface ApiConferenceLinkOption {
  kind: "project" | "paper";
  id: string;
  /** null for an independent paper with no project. */
  projectId: string | null;
  displayId: string | null;
  label: string;
  projectTitle: string | null;
}

export const CONFERENCE_INTENTS = [
  "Considering",
  "Submitting",
  "Attending",
  "Presented",
] as const;

export type ConferenceIntent = (typeof CONFERENCE_INTENTS)[number];

export {
  CONFERENCE_EVENT_TYPES,
  type ConferenceEventType,
} from "@/lib/conference-event-types";

/** What kind of thing is being sent to a conference. */
export const CONFERENCE_SUBMISSION_TYPES = [
  "Full paper",
  "Abstract",
  "Poster",
  "PDW",
  "Symposium / Panel",
  "Presentation",
  "By invitation",
  "Other",
] as const;
export type ConferenceSubmissionType =
  (typeof CONFERENCE_SUBMISSION_TYPES)[number];

/** Where a conference submission is up to. */
export const CONFERENCE_SUBMISSION_STATUSES = [
  "Planning",
  "Submitted",
  "Accepted",
  "Rejected",
  "Withdrawn",
  "Presented",
] as const;
export type ConferenceSubmissionStatus =
  (typeof CONFERENCE_SUBMISSION_STATUSES)[number];

/**
 * One thing sent to a conference: a paper, a project, or just a title (for
 * example a PDW). For a paper this is the same record the paper's conference
 * presentation history uses.
 */
export interface ApiConferenceSubmission {
  id: string;
  kind: "paper" | "project" | "other";
  moduleId: string | null;
  projectId: string | null;
  displayId: string | null;
  /** The paper's or project's name, or the typed title. */
  name: string;
  titleAsSubmitted: string | null;
  submissionType: string | null;
  status: string | null;
  /** This submission's own deadline; null means the conference's deadline. */
  submissionDue: string | null;
  presentedDate: string | null;
  notes: string | null;
}

export interface ConferenceSubmissionInput {
  moduleId?: string;
  projectId?: string;
  title?: string | null;
  submissionType?: ConferenceSubmissionType | null;
  status?: ConferenceSubmissionStatus | null;
  submissionDue?: string | null;
  notes?: string | null;
}

export interface ApiConference {
  id: string;
  tenantId: string;
  ownerUserId: string;
  acronym: string | null;
  name: string;
  location: string | null;
  websiteUrl?: string | null;
  notes?: string | null;
  submissionDue: string | null;
  preparationDate?: string | null;
  startDate: string | null;
  endDate: string | null;
  submissionType: string | null;
  intents: ConferenceIntent[];
  daysRemaining: number | null;
  /** Whether any submission still uses the event-level deadline. */
  submissionDeadlinePending?: boolean;
  projects: ApiConferenceProject[];
  papers: ApiConferencePaper[];
  /** Included when a single conference is fetched or changed. */
  submissions?: ApiConferenceSubmission[];
  /** Conference, Workshop, Research seminar, Journal special issue or Other. */
  eventType?: ConferenceEventType;
  /**
   * In lists: submissions with their own deadline that are still to be sent
   * in (no status yet, or Planning).
   */
  upcomingSubmissions?: (ApiConferenceSubmission & {
    daysRemaining: number | null;
  })[];
  createdAt: string;
  updatedAt: string;
}

export interface ConferenceInput {
  eventType?: ConferenceEventType;
  name: string;
  acronym?: string | null;
  location?: string | null;
  websiteUrl?: string | null;
  notes?: string | null;
  submissionDue?: string | null;
  preparationDate?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  submissionType?: string | null;
  intents: ConferenceIntent[];
  projectIds: string[];
  moduleIds: string[];
}

export type FundingStatus =
  "Considering" | "Preparing" | "Submitted" | "Awarded" | "Unsuccessful";

export interface ApiFundingProject {
  id: string;
  displayId: string | null;
  title: string;
}

export interface ApiFundingPaper {
  id: string;
  displayId: string | null;
  shortTitle: string | null;
  title: string | null;
  projectId: string | null;
}

export interface ApiFundingNote {
  id: string;
  displayId: string | null;
  title: string;
  content: string | null;
  followUpDate: string | null;
  createdAt: string;
  updatedAt?: string;
  fundingPinned: boolean;
}

export interface ApiFundingTask {
  id: string;
  displayId: string | null;
  title: string;
  description: string | null;
  dueDate: string | null;
  status?: string | null;
  priority?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type FundingSortField =
  | "fundingBody"
  | "scheme"
  | "partners"
  | "amount"
  | "applicationDeadline"
  | "followUpDate"
  | "status"
  | "links";

export interface ApiFunding {
  id: string;
  tenantId: string;
  ownerUserId: string;
  fundingBody: string;
  scheme: string | null;
  partners: string | null;
  amount: string | null;
  currency: string | null;
  applicationDeadline: string | null;
  followUpDate?: string | null;
  status: FundingStatus | null;
  description?: string | null;
  notes?: string | null;
  projects: ApiFundingProject[];
  papers: ApiFundingPaper[];
  linkedNotes?: ApiFundingNote[];
  tasks?: ApiFundingTask[];
  createdAt: string;
  updatedAt: string;
}

export interface FundingInput {
  fundingBody: string;
  scheme?: string | null;
  partners?: string | null;
  amount?: string | null;
  currency?: string | null;
  applicationDeadline?: string | null;
  followUpDate?: string | null;
  status?: FundingStatus | null;
  description?: string | null;
  projectIds: string[];
  moduleIds: string[];
}

export interface ApiCalendarEvent {
  id: string;
  tenantId: string;
  createdBy: string;
  title: string;
  eventDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEventInput {
  title: string;
  eventDate: string;
}

export interface ApiMember {
  id: string;
  tenantId: string;
  userId: string;
  displayName?: string | null;
  email?: string | null;
  affiliation?: string | null;
  createdAt: string;
}

export type InvitationTarget = "project" | "module" | "task" | "note";

export interface ApiInvitation {
  id: string;
  projectId?: string;
  moduleId?: string;
  taskId?: string;
  noteId?: string;
  /** Null for collaborators recorded by name only. */
  email: string | null;
  name?: string | null;
  affiliation?: string | null;
  role?: string;
  invitedBy: string;
  status: string;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedInvitation {
  invitation: ApiInvitation;
  acceptanceToken: string;
}

export interface InvitationPreview extends ApiInvitation {
  type: InvitationTarget;
  projectTitle?: string | null;
  moduleTitle?: string | null;
  taskTitle?: string | null;
  noteTitle?: string | null;
}

export const apiKeys = {
  me: ["api", "me"] as const,
  workspaces: ["api", "workspaces"] as const,
  workspacesPage: (page = 1) => ["api", "workspaces", page] as const,
  currentWorkspace: ["api", "workspace", "current"] as const,
  members: (tenantId: string, page = 1) =>
    ["api", "tenant", tenantId, "members", page] as const,
  projects: (tenantId: string) =>
    ["api", "tenant", tenantId, "projects"] as const,
  projectsPage: (
    tenantId: string,
    page = 1,
    pageSize: number | "all" = 20,
    search = "",
  ) => ["api", "tenant", tenantId, "projects", page, pageSize, search] as const,
  project: (tenantId: string, projectId: string) =>
    ["api", "tenant", tenantId, "projects", projectId] as const,
  archive: (tenantId: string) =>
    ["api", "tenant", tenantId, "archive"] as const,
  projectArchiveImpact: (tenantId: string, projectId: string) =>
    [
      "api",
      "tenant",
      tenantId,
      "projects",
      projectId,
      "archive-impact",
    ] as const,
  projectCollaborators: (tenantId: string, projectId: string) =>
    [
      "api",
      "tenant",
      tenantId,
      "projects",
      projectId,
      "collaborators",
    ] as const,
  projectInvitations: (tenantId: string, projectId: string) =>
    ["api", "tenant", tenantId, "projects", projectId, "invitations"] as const,
  modules: (
    tenantId: string,
    projectId?: string,
    page = 1,
    pageSize: number | "all" = 20,
    search = "",
    sortBy: ModuleSortField = "dateAdded",
    sortDirection: SortDirection = "desc",
    statuses: readonly string[] = [],
    stages: readonly string[] = [],
    currentlyWithTypes: readonly PaperCurrentlyWithType[] = [],
    currentlyWithUserIds: readonly string[] = [],
    currentlyWithInvitationIds: readonly string[] = [],
  ) =>
    [
      "api",
      "tenant",
      tenantId,
      "modules",
      projectId ?? "all",
      page,
      pageSize,
      search,
      sortBy,
      sortDirection,
      statuses,
      stages,
      currentlyWithTypes,
      currentlyWithUserIds,
      currentlyWithInvitationIds,
    ] as const,
  module: (tenantId: string, moduleId: string) =>
    ["api", "tenant", tenantId, "modules", "detail", moduleId] as const,
  paperVenueSuggestions: (tenantId: string) =>
    ["api", "tenant", tenantId, "modules", "venue-suggestions"] as const,
  paperCurrentlyWithCollaborators: (tenantId: string) =>
    [
      "api",
      "tenant",
      tenantId,
      "modules",
      "currently-with-collaborators",
    ] as const,
  moduleCollaborators: (tenantId: string, moduleId: string) =>
    ["api", "tenant", tenantId, "modules", moduleId, "collaborators"] as const,
  moduleCollaboratorContacts: (tenantId: string, moduleId: string) =>
    [
      "api",
      "tenant",
      tenantId,
      "modules",
      moduleId,
      "collaborator-contacts",
    ] as const,
  moduleInvitations: (tenantId: string, moduleId: string) =>
    ["api", "tenant", tenantId, "modules", moduleId, "invitations"] as const,
  modulePipelineStages: (tenantId: string) =>
    ["api", "tenant", tenantId, "module-pipeline-stages"] as const,
  invitation: (token: string) => ["api", "invitations", token] as const,
  tasks: (
    tenantId: string,
    projectId?: string,
    page = 1,
    pageSize: number | "all" = 20,
    search = "",
  ) =>
    [
      "api",
      "tenant",
      tenantId,
      "tasks",
      projectId ?? "all",
      page,
      pageSize,
      search,
    ] as const,
  task: (tenantId: string, taskId: string) =>
    ["api", "tenant", tenantId, "tasks", "detail", taskId] as const,
  taskMembers: (tenantId: string, taskId: string) =>
    ["api", "tenant", tenantId, "tasks", taskId, "members"] as const,
  taskInvitations: (tenantId: string, taskId: string) =>
    ["api", "tenant", tenantId, "tasks", taskId, "invitations"] as const,
  notes: (
    tenantId: string,
    projectId?: string,
    page = 1,
    pageSize: number | "all" = 20,
    search = "",
  ) =>
    [
      "api",
      "tenant",
      tenantId,
      "notes",
      projectId ?? "all",
      page,
      pageSize,
      search,
    ] as const,
  note: (tenantId: string, noteId: string) =>
    ["api", "tenant", tenantId, "notes", "detail", noteId] as const,
  noteMembers: (tenantId: string, noteId: string) =>
    ["api", "tenant", tenantId, "notes", noteId, "members"] as const,
  noteInvitations: (tenantId: string, noteId: string) =>
    ["api", "tenant", tenantId, "notes", noteId, "invitations"] as const,
  conferences: (tenantId: string, page = 1) =>
    ["api", "tenant", tenantId, "conferences", page] as const,
  conference: (tenantId: string, conferenceId: string) =>
    ["api", "tenant", tenantId, "conferences", conferenceId] as const,
  conferenceLinkOptions: (tenantId: string, search: string) =>
    ["api", "tenant", tenantId, "conferences", "link-options", search] as const,
  fundings: (
    tenantId: string,
    page = 1,
    pageSize: number | "all" = 20,
    search = "",
  ) => ["api", "tenant", tenantId, "fundings", page, pageSize, search] as const,
  funding: (tenantId: string, fundingId: string) =>
    ["api", "tenant", tenantId, "fundings", "detail", fundingId] as const,
  calendarEvents: (tenantId: string, page = 1) =>
    ["api", "tenant", tenantId, "calendar-events", page] as const,
  accountPreferences: ["api", "me", "preferences"] as const,
  workspacePreferences: (tenantId: string) =>
    ["api", "tenant", tenantId, "me", "preferences"] as const,
};

export function useMe(enabled = true) {
  return useQuery({
    queryKey: apiKeys.me,
    enabled,
    queryFn: async () => responseData<Me>(await apiClient.GET("/api/v1/me")),
  });
}

export function useUpdateMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (profile: UpdateProfile) =>
      responseData<Me>(
        await apiClient.PATCH("/api/v1/me", {
          body: profile,
        }),
      ),
    onSuccess(profile) {
      queryClient.setQueryData(apiKeys.me, profile);
    },
  });
}

export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      authenticatedJson<void>("/api/v1/me", { method: "DELETE" }),
    onSuccess() {
      queryClient.clear();
    },
  });
}

export function useAccountPreferences(enabled = true) {
  return useQuery({
    queryKey: apiKeys.accountPreferences,
    enabled,
    queryFn: async () =>
      (
        await authenticatedJson<{ preferences: AccountPreferences | null }>(
          "/api/v1/me/preferences",
        )
      ).preferences,
  });
}

export function useUpdateAccountPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (preferences: AccountPreferences) =>
      (
        await authenticatedJson<{ preferences: AccountPreferences }>(
          "/api/v1/me/preferences",
          { method: "PATCH", body: JSON.stringify(preferences) },
        )
      ).preferences,
    retry: 2,
    async onMutate(patch) {
      await queryClient.cancelQueries({ queryKey: apiKeys.accountPreferences });
      const previous = queryClient.getQueryData<AccountPreferences>(
        apiKeys.accountPreferences,
      );
      queryClient.setQueryData<AccountPreferences>(apiKeys.accountPreferences, {
        ...(previous ?? {}),
        ...patch,
      });
      return { previous };
    },
    onError(_error, _patch, context) {
      queryClient.setQueryData(apiKeys.accountPreferences, context?.previous);
    },
    onSuccess(preferences, patch) {
      queryClient.setQueryData<AccountPreferences>(
        apiKeys.accountPreferences,
        (current) => ({
          ...(current ?? preferences),
          ...patch,
        }),
      );
    },
  });
}

export function useWorkspacePreferences(tenantId: string, enabled = true) {
  return useQuery({
    queryKey: apiKeys.workspacePreferences(tenantId),
    enabled: Boolean(tenantId) && enabled,
    queryFn: async () =>
      (
        await authenticatedJson<{ preferences: WorkspacePreferences | null }>(
          `/api/v1/tenant/${tenantId}/me/preferences`,
        )
      ).preferences,
  });
}

export function useUpdateWorkspacePreferences(tenantId: string) {
  const queryClient = useQueryClient();
  const queryKey = apiKeys.workspacePreferences(tenantId);

  const mergePatch = (
    current: WorkspacePreferences | null | undefined,
    patch: WorkspacePreferencesPatch,
  ): WorkspacePreferences => ({
    ...(current ?? {}),
    ...(patch.dashboardLayout
      ? { dashboardLayout: patch.dashboardLayout }
      : {}),
    calendarFilters: {
      ...(current?.calendarFilters ?? {}),
      ...(patch.calendarFilters ?? {}),
    },
    tableColumns: {
      ...(current?.tableColumns ?? {}),
      ...(patch.tableColumns ?? {}),
    },
    pipelineHiddenStages: {
      ...(current?.pipelineHiddenStages ?? {}),
      ...(patch.pipelineHiddenStages ?? {}),
    },
  });

  return useMutation({
    // Saves run one at a time, so an older one cannot land after a newer one.
    scope: { id: `workspace-preferences:${tenantId}` },
    mutationFn: async (patch: WorkspacePreferencesPatch) =>
      (
        await authenticatedJson<{ preferences: WorkspacePreferences }>(
          `/api/v1/tenant/${tenantId}/me/preferences`,
          { method: "PATCH", body: JSON.stringify(patch) },
        )
      ).preferences,
    retry: 2,
    async onMutate(patch) {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<WorkspacePreferences | null>(
        queryKey,
      );
      queryClient.setQueryData<WorkspacePreferences>(
        queryKey,
        mergePatch(previous, patch),
      );
      return { previous };
    },
    onError(_error, _patch, context) {
      queryClient.setQueryData(queryKey, context?.previous);
    },
    onSuccess(preferences) {
      // The server already returns the fully merged row — trust it as-is
      // instead of re-deriving from whatever's in the cache right now. That
      // client-side re-merge used to be able to overwrite a newer optimistic
      // update (or the result of a still-in-flight later save) with a stale
      // reconstruction, which is how a rapid sequence of dashboard-layout
      // reorders could settle on the wrong order.
      queryClient.setQueryData<WorkspacePreferences>(queryKey, preferences);
    },
  });
}

export function useCurrentWorkspace(enabled = true) {
  return useQuery({
    queryKey: apiKeys.currentWorkspace,
    enabled,
    queryFn: async () => {
      const result = await apiClient.GET("/api/v1/workspaces/current");
      if (result.response.status === 404) return null;
      return responseData<Workspace>(result);
    },
    retry(failureCount, error) {
      return (
        !(error instanceof ApiError && error.status < 500) && failureCount < 2
      );
    },
  });
}

export function useWorkspaces(page = 1) {
  return useQuery({
    queryKey: apiKeys.workspacesPage(page),
    queryFn: async () =>
      responseData<PaginatedResponse<Workspace>>(
        await apiClient.GET("/api/v1/workspaces", {
          params: {
            query: { page },
          } as never,
        }),
      ),
  });
}

export function useSwitchWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (workspaceId: string) => {
      const result = await apiClient.PUT("/api/v1/workspaces/current", {
        body: { workspaceId },
      });

      if (result.response.status !== 200) {
        await responseData(result);
        throw new ApiError(
          result.response.status,
          `Workspace switch returned unexpected status ${result.response.status}`,
        );
      }

      return responseData<Workspace>(result);
    },
    async onSuccess(workspace) {
      queryClient.setQueryData(apiKeys.currentWorkspace, workspace);
      await queryClient.invalidateQueries({ queryKey: ["api", "tenant"] });
    },
  });
}

export function useCreateWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const result = await apiClient.POST("/api/v1/workspaces", {
        body: { name },
      });

      if (result.response.status !== 201) {
        throw new ApiError(
          result.response.status,
          `Workspace creation returned unexpected status ${result.response.status}`,
        );
      }

      return responseData<Workspace>(result);
    },
    async onSuccess(workspace) {
      queryClient.setQueryData(apiKeys.currentWorkspace, workspace);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKeys.me }),
        queryClient.invalidateQueries({ queryKey: apiKeys.workspaces }),
      ]);
    },
  });
}

export function useDeleteWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (workspaceId: string) => {
      const result = await apiClient.DELETE(
        "/api/v1/workspaces/{workspaceId}",
        {
          params: { path: { workspaceId } },
        },
      );

      if (result.response.status !== 200) {
        await responseData(result);
        throw new ApiError(
          result.response.status,
          `Workspace deletion returned unexpected status ${result.response.status}`,
        );
      }

      return responseData<Workspace>(result);
    },
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKeys.workspaces }),
        queryClient.invalidateQueries({ queryKey: apiKeys.currentWorkspace }),
        queryClient.invalidateQueries({ queryKey: ["api", "tenant"] }),
      ]);
    },
  });
}

export function useMembers(tenantId: string, page = 1, enabled = true) {
  return useQuery({
    queryKey: apiKeys.members(tenantId, page),
    enabled: Boolean(tenantId) && enabled,
    queryFn: async () => {
      const result = await apiClient.GET("/api/v1/tenant/{tenantId}/members", {
        params: {
          path: { tenantId },
          query: { page },
        } as never,
      });

      // The generated MembershipResponseDto mis-describes `joinedAt` as `{}`
      // because the backend DTO lacks an explicit Swagger type hint.
      return responseData<PaginatedResponse<Membership>>(result as never);
    },
  });
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface CreateProjectInput {
  title: string;
  description?: string;
  researchArea?: string;
  status?: string;
  importance?: string;
  scheduledFor?: string;
  dueDate?: string;
  totalBudget?: string;
  targetJournals?: string;
}
export type UpdateProjectInput = Omit<
  Partial<CreateProjectInput>,
  "researchArea" | "scheduledFor" | "dueDate" | "totalBudget"
> & {
  researchArea?: string | null;
  scheduledFor?: string | null;
  dueDate?: string | null;
  totalBudget?: string | null;
};
export interface ProjectsPageResponse extends PaginatedResponse<ApiProject> {
  generalProject: ApiProject | null;
}
export type ProjectSortField =
  | "project"
  | "role"
  | "status"
  | "papers"
  | "notes"
  | "scheduled"
  | "due";

/** With sortBy, General is listed with the rest and rows include counts. */
interface ProjectSortOptions {
  sortBy: ProjectSortField;
  sortDirection?: SortDirection;
  statuses?: readonly string[];
  roles?: readonly string[];
  includeShared?: boolean;
}

export function useProjects(
  tenantId: string,
  page = 1,
  enabled = true,
  options?: { pageSize?: number | "all"; search?: string } & (
    | ProjectSortOptions
    | { sortBy?: undefined }
  ),
) {
  const pageSize = options?.pageSize ?? 20;
  const search = options?.search?.trim() ?? "";
  const sorted = options?.sortBy
    ? {
        sortBy: options.sortBy,
        sortDirection: options.sortDirection ?? "asc",
        statuses: [...(options.statuses ?? [])].sort(),
        roles: [...(options.roles ?? [])].sort(),
        ...(options.includeShared ? { includeShared: true } : {}),
      }
    : undefined;
  return useQuery({
    queryKey: [
      ...apiKeys.projectsPage(tenantId, page, pageSize, search),
      ...(sorted ? [sorted] : []),
    ],
    enabled: Boolean(tenantId) && enabled,
    ...(sorted && {
      // Keep the search field mounted while the next result loads.
      placeholderData: (
        previous: ProjectsPageResponse | undefined,
        query?: { queryKey: readonly unknown[] },
      ) => (query?.queryKey[2] === tenantId ? previous : undefined),
      // Counts change when papers and notes do, which other pages edit.
      refetchOnMount: "always" as const,
    }),
    queryFn: async () =>
      responseData<ProjectsPageResponse>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/projects", {
          params: {
            path: { tenantId },
            query: {
              page,
              pageSize,
              ...(search ? { search } : {}),
              ...sorted,
            } as never,
          },
        }),
      ),
  });
}

export function useProject(
  tenantId: string,
  projectId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.project(tenantId, projectId),
    enabled: Boolean(tenantId) && Boolean(projectId) && enabled,
    queryFn: async () =>
      responseData<ApiProject>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/projects/{projectId}", {
          params: { path: { tenantId, projectId } },
        }),
      ),
  });
}

export function useProjectArchiveImpact(
  tenantId: string,
  projectId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.projectArchiveImpact(tenantId, projectId),
    enabled: Boolean(tenantId) && Boolean(projectId) && enabled,
    queryFn: () =>
      authenticatedJson<ProjectArchiveImpact>(
        `/api/v1/tenant/${tenantId}/projects/${projectId}/archive-impact`,
      ),
  });
}

export function useArchivedProjects(tenantId: string, enabled = true) {
  return useQuery({
    queryKey: [...apiKeys.archive(tenantId), "projects"],
    enabled: Boolean(tenantId) && enabled,
    queryFn: () =>
      authenticatedJson<ApiProject[]>(
        `/api/v1/tenant/${tenantId}/projects/archived`,
      ),
  });
}

export function useCreateProject(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateProjectInput) =>
      responseData<ApiProject>(
        await apiClient.POST("/api/v1/tenant/{tenantId}/projects", {
          params: { path: { tenantId } },
          body: input,
        }),
      ),
    async onSuccess(project) {
      // The tenant-scoped list is paginated (`{ data, meta }`), so a new
      // project's page/position depends on server-side sort order — just
      // invalidate and let it refetch instead of guessing where to splice it
      // in. The "my projects" list is a plain array, so it can be patched
      // directly.
      queryClient.setQueryData<ApiProject[]>(
        ["api", "me", "projects"],
        (current) => {
          if (!current) return [project];
          return current.some((item) => item.id === project.id)
            ? current
            : [project, ...current];
        },
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKeys.projects(tenantId) }),
        queryClient.invalidateQueries({ queryKey: ["api", "me", "projects"] }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperVenueSuggestions(tenantId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
        }),
      ]);
    },
  });
}

export function useUpdateProject(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      input,
    }: {
      projectId: string;
      input: UpdateProjectInput;
    }) =>
      responseData<ApiProject>(
        await apiClient.PATCH(
          "/api/v1/tenant/{tenantId}/projects/{projectId}",
          {
            params: { path: { tenantId, projectId } },
            // The generated client does not yet describe nullable update fields.
            body: input as Partial<CreateProjectInput>,
          },
        ),
      ),
    async onSuccess(project, { input }) {
      if (input.title !== undefined) {
        void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      }
      queryClient.setQueryData(apiKeys.project(tenantId, project.id), project);
      queryClient.setQueryData(myProjectKey(project.id), project);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: apiKeys.projects(tenantId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperVenueSuggestions(tenantId),
        }),
      ]);
    },
  });
}

export function useArchiveProject(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      projectId: string;
      mode: ProjectArchiveMode;
      destinationProjectId?: string;
    }) =>
      authenticatedJson<{ project: ApiProject; warning: string }>(
        `/api/v1/tenant/${tenantId}/projects/${input.projectId}/archive`,
        {
          method: "POST",
          body: JSON.stringify({
            mode: input.mode,
            destinationProjectId: input.destinationProjectId,
          }),
        },
      ),
    async onSuccess() {
      void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKeys.projects(tenantId) }),
        queryClient.invalidateQueries({ queryKey: apiKeys.archive(tenantId) }),
        invalidateResourceEverywhere(queryClient, "modules"),
        invalidateResourceEverywhere(queryClient, "tasks"),
        invalidateResourceEverywhere(queryClient, "notes"),
      ]);
    },
  });
}

export function useRestoreProject(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) =>
      authenticatedJson<ApiProject>(
        `/api/v1/tenant/${tenantId}/projects/${projectId}/restore`,
        { method: "POST" },
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKeys.projects(tenantId) }),
        queryClient.invalidateQueries({ queryKey: apiKeys.archive(tenantId) }),
        invalidateResourceEverywhere(queryClient, "modules"),
        invalidateResourceEverywhere(queryClient, "tasks"),
        invalidateResourceEverywhere(queryClient, "notes"),
      ]);
    },
  });
}

export function usePermanentlyDeleteProject(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) =>
      authenticatedJson<{ id: string }>(
        `/api/v1/tenant/${tenantId}/projects/${projectId}/permanent`,
        { method: "DELETE" },
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.archive(tenantId),
      });
    },
  });
}

const myProjectsKey = ["api", "me", "projects"] as const;

const myProjectsPageKey = (page = 1) => [...myProjectsKey, page] as const;

const myProjectKey = (projectId: string) =>
  ["api", "me", "projects", projectId] as const;

/**
 * "My*" mutations act on a resource without knowing which tenant it
 * belongs to, so they can't target a specific `apiKeys.projects(tenantId)`
 * key. Instead this invalidates every cached query for the resource across
 * all workspaces — otherwise a tenant-scoped list (e.g. the Projects page)
 * keeps showing pre-edit data until the tab is reloaded, since editing via
 * a "My*" endpoint never touches that list's cache entry.
 */
function invalidateResourceEverywhere(
  queryClient: QueryClient,
  resource: string,
) {
  return queryClient.invalidateQueries({
    predicate: (query) => query.queryKey.includes(resource),
  });
}

/**
 * Tenant-agnostic: every project the caller owns or collaborates on,
 * regardless of which workspace it lives in — see MyProjectsController on
 * the backend.
 */
export function useMyProjects(page = 1, enabled = true) {
  return useQuery({
    queryKey: myProjectsPageKey(page),
    enabled,
    queryFn: async () =>
      responseData<PaginatedResponse<ApiProject>>(
        await apiClient.GET("/api/v1/me/projects", {
          params: {
            query: { page },
          } as never,
        }),
      ),
  });
}

function retryRecordLookup(failureCount: number, error: Error) {
  const permanentClientError =
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429;
  return !permanentClientError && failureCount < 3;
}

export function useMyProject(projectId: string, enabled = true) {
  return useQuery({
    queryKey: myProjectKey(projectId),
    retry: retryRecordLookup,
    enabled: Boolean(projectId) && enabled,
    queryFn: async () =>
      responseData<ApiProject>(
        await apiClient.GET("/api/v1/me/projects/{projectId}", {
          params: { path: { projectId } },
        }),
      ),
  });
}

export function useUpdateMyProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      input,
    }: {
      projectId: string;
      input: UpdateProjectInput;
    }) =>
      responseData<ApiProject>(
        await apiClient.PATCH("/api/v1/me/projects/{projectId}", {
          params: { path: { projectId } },
          // The generated client does not yet describe nullable update fields.
          body: input as Partial<CreateProjectInput>,
        }),
      ),
    async onSuccess(project, { input }) {
      if (input.title !== undefined) {
        void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      }
      queryClient.setQueryData(myProjectKey(project.id), project);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: myProjectsKey }),
        invalidateResourceEverywhere(queryClient, "projects"),
      ]);
    },
  });
}

export function useArchiveMyProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      projectId: string;
      mode: ProjectArchiveMode;
      destinationProjectId?: string;
    }) =>
      authenticatedJson<{ project: ApiProject; warning: string }>(
        `/api/v1/me/projects/${input.projectId}/archive`,
        {
          method: "POST",
          body: JSON.stringify({
            mode: input.mode,
            destinationProjectId: input.destinationProjectId,
          }),
        },
      ),
    async onSuccess() {
      void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: myProjectsKey }),
        invalidateResourceEverywhere(queryClient, "projects"),
      ]);
    },
  });
}

export function useMyProjectArchiveImpact(projectId: string, enabled = true) {
  return useQuery({
    queryKey: ["api", "me", "projects", projectId, "archive-impact"],
    enabled: Boolean(projectId) && enabled,
    queryFn: () =>
      authenticatedJson<ProjectArchiveImpact>(
        `/api/v1/me/projects/${projectId}/archive-impact`,
      ),
  });
}

export function useProjectCollaborators(
  tenantId: string,
  projectId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.projectCollaborators(tenantId, projectId),
    enabled: Boolean(tenantId) && Boolean(projectId) && enabled,
    queryFn: async () =>
      responseData<ApiCollaborator[]>(
        await apiClient.GET(
          "/api/v1/tenant/{tenantId}/projects/{projectId}/collaborators",
          { params: { path: { tenantId, projectId } } },
        ),
      ),
  });
}

export function useAddProjectCollaborator(tenantId: string, projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userId: string; role: string }) =>
      responseData<ApiCollaborator>(
        await apiClient.POST(
          "/api/v1/tenant/{tenantId}/projects/{projectId}/collaborators",
          { params: { path: { tenantId, projectId } }, body: input },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.projectCollaborators(tenantId, projectId),
      });
    },
  });
}

export function useUpdateProjectCollaboratorRole(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      userId,
      role,
    }: {
      projectId: string;
      userId: string;
      role: string;
    }) =>
      responseData<ApiCollaborator>(
        await apiClient.PATCH(
          "/api/v1/tenant/{tenantId}/projects/{projectId}/collaborators/{userId}",
          {
            params: { path: { tenantId, projectId, userId } },
            body: { role },
          },
        ),
      ),
    async onSuccess(_collaborator, { projectId }) {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: apiKeys.projectCollaborators(tenantId, projectId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.project(tenantId, projectId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.projects(tenantId),
        }),
        queryClient.invalidateQueries({ queryKey: myProjectsKey }),
      ]);
    },
  });
}

export function useRemoveProjectCollaborator(
  tenantId: string,
  projectId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      responseData(
        await apiClient.DELETE(
          "/api/v1/tenant/{tenantId}/projects/{projectId}/collaborators/{userId}",
          { params: { path: { tenantId, projectId, userId } } },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.projectCollaborators(tenantId, projectId),
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export interface ApiFeedback {
  id: string;
  tenantId: string;
  userId: string;
  message: string;
  rating: number | null;
  screenshotDataUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFeedbackInput {
  message: string;
  rating?: number;
  screenshotDataUrl?: string;
}

export function useCreateFeedback(tenantId: string) {
  return useMutation({
    mutationFn: async (input: CreateFeedbackInput) =>
      responseData<ApiFeedback>(
        await apiClient.POST("/api/v1/tenant/{tenantId}/feedback", {
          params: {
            path: { tenantId },
          },
          body: input,
        }),
      ),
  });
}

// ---------------------------------------------------------------------------
// Modules
// ---------------------------------------------------------------------------

export interface CreateModuleInput {
  shortTitle: string;
  title?: string;
  description?: string;
  abstract?: string;
  targetJournal?: string;
  backupJournal?: string;
  targetConference?: string;
  backupConference?: string;
  /** Omit for an independent paper with no project. */
  projectId?: string;
  status?: string;
  priority?: string;
  pipelineStage?: string;
  dueDate?: string;
  workingDate?: string | null;
  plannedHours?: number | null;
  manuscriptUrl?: string | null;
  dataUrl?: string | null;
  otherFilesUrl?: string | null;
  journalPublishers?: { journalName: string; publisher: string }[];
  assignedToUserId?: string;
  currentlyWithType?: PaperCurrentlyWithType;
}
export type UpdateModuleInput = Omit<
  Partial<CreateModuleInput>,
  "assignedToUserId" | "dueDate" | "projectId" | "title" | "description" | "abstract"
> & {
  /** null removes the paper from its project, making it independent. */
  projectId?: string | null;
  assignedToUserId?: string | null;
  assignedToInvitationId?: string | null;
  dueDate?: string | null;
  title?: string | null;
  description?: string | null;
  abstract?: string | null;
};
type GeneratedModuleUpdateInput = Omit<
  UpdateModuleInput,
  "assignedToUserId" | "assignedToInvitationId" | "dueDate" | "projectId"
  | "title" | "description" | "abstract"
> & {
  projectId?: string;
  assignedToUserId?: string;
  assignedToInvitationId?: string;
  dueDate?: string;
  title?: string;
  description?: string;
  abstract?: string;
};
export type ModuleSortField =
  | "dateAdded"
  | "alphabetical"
  | "progress"
  | "project"
  | "status"
  | "priority"
  | "stage"
  | "submittedTo"
  | "logged"
  | "due"
  | "currentlyWith";
export type SortDirection = "asc" | "desc";

export interface PaperVenueSuggestions {
  journals: string[];
  conferences: string[];
}

export interface PaperCurrentlyWithCollaborator {
  id: string;
  userIds: string[];
  invitationIds: string[];
  displayName: string | null;
  affiliation: string | null;
}

export interface PaperCollaboratorContact {
  id: string;
  userId: string | null;
  invitationId: string | null;
  displayName: string | null;
  affiliation: string | null;
}

export function useModules(
  tenantId: string,
  projectId?: string,
  page = 1,
  enabled = true,
  options?: {
    pageSize?: number | "all";
    search?: string;
    searchJournals?: boolean;
    sortBy?: ModuleSortField;
    sortDirection?: SortDirection;
    statuses?: readonly string[];
    stages?: readonly string[];
    currentlyWithTypes?: readonly PaperCurrentlyWithType[];
    currentlyWithUserIds?: readonly string[];
    currentlyWithInvitationIds?: readonly string[];
    /** Also list papers shared with the caller from other workspaces. */
    includeShared?: boolean;
  },
) {
  const pageSize = options?.pageSize ?? 20;
  const search = options?.search?.trim() ?? "";
  const sortBy = options?.sortBy ?? "dateAdded";
  const sortDirection = options?.sortDirection ?? "desc";
  const statuses = [...(options?.statuses ?? [])].sort();
  const stages = [...(options?.stages ?? [])].sort();
  const currentlyWithTypes = [...(options?.currentlyWithTypes ?? [])].sort();
  const currentlyWithUserIds = [
    ...(options?.currentlyWithUserIds ?? []),
  ].sort();
  const currentlyWithInvitationIds = [
    ...(options?.currentlyWithInvitationIds ?? []),
  ].sort();
  return useQuery({
    queryKey: [
      ...apiKeys.modules(
        tenantId,
        projectId,
        page,
        pageSize,
        search,
        sortBy,
        sortDirection,
        statuses,
        stages,
        currentlyWithTypes,
        currentlyWithUserIds,
        currentlyWithInvitationIds,
      ),
      ...(options?.searchJournals ? ["searchJournals"] : []),
      ...(options?.includeShared ? ["includeShared"] : []),
    ],
    enabled: Boolean(tenantId) && enabled,
    // Keep the search field mounted while a new result page is loading.
    // Never carry data across workspace boundaries.
    placeholderData: (previous, query) =>
      query?.queryKey[2] === tenantId &&
      query.queryKey[4] === (projectId ?? "all")
        ? keepPreviousData(previous)
        : undefined,
    retry: false,
    queryFn: async () =>
      responseData<PaginatedResponse<ApiModule>>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/modules", {
          params: {
            path: { tenantId },
            // The generated type marks projectId as required even though
            // it is optional at runtime.
            query: {
              ...(projectId ? { projectId } : {}),
              page,
              pageSize,
              ...(search ? { search } : {}),
              ...(options?.searchJournals ? { searchJournals: true } : {}),
              ...(options?.includeShared ? { includeShared: true } : {}),
              sortBy,
              sortDirection,
              ...(statuses.length ? { statuses } : {}),
              ...(stages.length ? { stages } : {}),
              ...(currentlyWithTypes.length ? { currentlyWithTypes } : {}),
              ...(currentlyWithUserIds.length ? { currentlyWithUserIds } : {}),
              ...(currentlyWithInvitationIds.length
                ? { currentlyWithInvitationIds }
                : {}),
            } as {
              projectId: string;
              page: number;
              pageSize: number | "all";
              search?: string;
              searchJournals?: boolean;
              includeShared?: boolean;
              sortBy: ModuleSortField;
              sortDirection: SortDirection;
              statuses?: string[];
              stages?: string[];
              currentlyWithTypes?: PaperCurrentlyWithType[];
              currentlyWithUserIds?: string[];
              currentlyWithInvitationIds?: string[];
            },
          },
        }),
      ),
  });
}

export function usePaperCurrentlyWithCollaborators(
  tenantId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
    enabled: Boolean(tenantId) && enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: () =>
      authenticatedJson<PaperCurrentlyWithCollaborator[]>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/modules/currently-with-collaborators`,
      ),
  });
}

export function usePaperVenueSuggestions(tenantId: string, enabled = true) {
  return useQuery({
    queryKey: apiKeys.paperVenueSuggestions(tenantId),
    enabled: Boolean(tenantId) && enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: () =>
      authenticatedJson<PaperVenueSuggestions>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/modules/venue-suggestions`,
      ),
  });
}

export function useModule(tenantId: string, moduleId: string, enabled = true) {
  return useQuery({
    queryKey: apiKeys.module(tenantId, moduleId),
    enabled: Boolean(tenantId) && Boolean(moduleId) && enabled,
    queryFn: async () =>
      responseData<ApiModule>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/modules/{moduleId}", {
          params: { path: { tenantId, moduleId } },
        }),
      ),
  });
}

export function useCreateModule(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateModuleInput) =>
      responseData<ApiModule>(
        await apiClient.POST("/api/v1/tenant/{tenantId}/modules", {
          params: { path: { tenantId } },
          body: input,
        }),
      ),
    async onSuccess(module) {
      // The tenant-scoped list is paginated (`{ data, meta }`), so a new
      // module's page/position depends on server-side sort order — just
      // invalidate and let it refetch instead of guessing where to splice it
      // in. The "my modules" list is a plain array, so it can be patched
      // directly.
      queryClient.setQueryData<ApiModule[]>(
        ["api", "me", "modules"],
        (current) => {
          if (!current) return [module];
          return current.some((item) => item.id === module.id)
            ? current
            : [module, ...current];
        },
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["api", "tenant", tenantId, "modules"],
        }),
        queryClient.invalidateQueries({ queryKey: ["api", "me", "modules"] }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperVenueSuggestions(tenantId),
        }),
      ]);
    },
  });
}

export function useUpdateModule(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      moduleId,
      input,
    }: {
      moduleId: string;
      input: UpdateModuleInput;
    }) =>
      responseData<ApiModule>(
        await apiClient.PATCH("/api/v1/tenant/{tenantId}/modules/{moduleId}", {
          params: { path: { tenantId, moduleId } },
          // The generated schema omits nullable updates supported by the API.
          body: input as GeneratedModuleUpdateInput,
        }),
      ),
    async onSuccess(module) {
      queryClient.setQueryData(apiKeys.module(tenantId, module.id), module);
      // A module can be reached both via this tenant-scoped cache and via
      // the tenant-agnostic "my modules" cache (module-detail.tsx uses
      // useMyModule) — invalidate both, or the module's own detail page
      // keeps showing its pre-link state until a hard refresh.
      await invalidateResourceEverywhere(queryClient, "modules");
      await queryClient.invalidateQueries({
        queryKey: apiKeys.paperVenueSuggestions(tenantId),
      });
      await queryClient.invalidateQueries({
        queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
      });
    },
  });
}

export function useArchiveModule(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (moduleId: string) =>
      responseData<{ module: ApiModule; warning: string }>(
        await apiClient.DELETE("/api/v1/tenant/{tenantId}/modules/{moduleId}", {
          params: { path: { tenantId, moduleId } },
        }),
      ),
    async onSuccess(_result, moduleId) {
      void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      // Both tenant-scoped and cross-workspace module lists are paginated,
      // so invalidate them and let React Query refetch the affected pages.
      queryClient.removeQueries({
        queryKey: apiKeys.module(tenantId, moduleId),
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["api", "tenant", tenantId, "modules"],
        }),
        queryClient.invalidateQueries({ queryKey: myModulesKey }),
      ]);
    },
  });
}

export function useArchivedModules(tenantId: string, enabled = true) {
  return useQuery({
    queryKey: [...apiKeys.archive(tenantId), "modules"],
    enabled: Boolean(tenantId) && enabled,
    queryFn: () =>
      authenticatedJson<ApiModule[]>(
        `/api/v1/tenant/${tenantId}/modules/archived`,
      ),
  });
}

export function useRestoreModule(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (moduleId: string) =>
      authenticatedJson<ApiModule>(
        `/api/v1/tenant/${tenantId}/modules/${moduleId}/restore`,
        { method: "POST" },
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKeys.archive(tenantId) }),
        invalidateResourceEverywhere(queryClient, "modules"),
        invalidateResourceEverywhere(queryClient, "tasks"),
        invalidateResourceEverywhere(queryClient, "notes"),
      ]);
    },
  });
}

export function usePermanentlyDeleteModule(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (moduleId: string) =>
      authenticatedJson<{ id: string }>(
        `/api/v1/tenant/${tenantId}/modules/${moduleId}/permanent`,
        { method: "DELETE" },
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.archive(tenantId),
      });
    },
  });
}

export function useModuleCollaborators(
  tenantId: string,
  moduleId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.moduleCollaborators(tenantId, moduleId),
    enabled: Boolean(tenantId) && Boolean(moduleId) && enabled,
    queryFn: async () =>
      responseData<ApiCollaborator[]>(
        await apiClient.GET(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/collaborators",
          { params: { path: { tenantId, moduleId } } },
        ),
      ),
  });
}

export function useModuleCollaboratorContacts(
  tenantId: string,
  moduleId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.moduleCollaboratorContacts(tenantId, moduleId),
    enabled: Boolean(tenantId) && Boolean(moduleId) && enabled,
    queryFn: () =>
      authenticatedJson<PaperCollaboratorContact[]>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/modules/${encodeURIComponent(moduleId)}/collaborators/contacts`,
      ),
  });
}

export function useAddModuleCollaborator(tenantId: string, moduleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userId: string; role: string }) =>
      responseData<ApiCollaborator>(
        await apiClient.POST(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/collaborators",
          { params: { path: { tenantId, moduleId } }, body: input },
        ),
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: apiKeys.moduleCollaborators(tenantId, moduleId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.moduleCollaboratorContacts(tenantId, moduleId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
        }),
      ]);
    },
  });
}

export function useRemoveModuleCollaborator(
  tenantId: string,
  moduleId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      responseData(
        await apiClient.DELETE(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/collaborators/{userId}",
          { params: { path: { tenantId, moduleId, userId } } },
        ),
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: apiKeys.moduleCollaborators(tenantId, moduleId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.moduleCollaboratorContacts(tenantId, moduleId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
        }),
        invalidateResourceEverywhere(queryClient, "modules"),
      ]);
    },
  });
}

const myModulesKey = ["api", "me", "modules"] as const;

const myModulesPageKey = (page = 1) => [...myModulesKey, page] as const;

const myModuleKey = (moduleId: string) =>
  ["api", "me", "modules", moduleId] as const;

/**
 * Tenant-agnostic: every module the caller can access, regardless of which
 * workspace it lives in — see MyModulesController on the backend.
 */
export function useMyModules(page = 1, enabled = true) {
  return useQuery({
    queryKey: myModulesPageKey(page),
    enabled,
    queryFn: async () =>
      responseData<PaginatedResponse<ApiModule>>(
        await apiClient.GET("/api/v1/me/modules", {
          params: {
            query: { page } as never,
          },
        }),
      ),
  });
}

export function useMyModule(moduleId: string, enabled = true) {
  return useQuery({
    queryKey: myModuleKey(moduleId),
    retry: retryRecordLookup,
    enabled: Boolean(moduleId) && enabled,
    queryFn: async () =>
      responseData<ApiModule>(
        await apiClient.GET("/api/v1/me/modules/{moduleId}", {
          params: { path: { moduleId } },
        }),
      ),
  });
}

export function useUpdateMyModule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      moduleId,
      input,
    }: {
      moduleId: string;
      input: UpdateModuleInput;
    }) =>
      responseData<ApiModule>(
        await apiClient.PATCH("/api/v1/me/modules/{moduleId}", {
          params: { path: { moduleId } },
          // The generated schema omits nullable updates supported by the API.
          body: input as GeneratedModuleUpdateInput,
        }),
      ),
    async onSuccess(module) {
      queryClient.setQueryData(myModuleKey(module.id), module);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: myModulesKey }),
        invalidateResourceEverywhere(queryClient, "modules"),
      ]);
    },
  });
}

export function useArchiveMyModule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (moduleId: string) =>
      responseData<{ module: ApiModule; warning: string }>(
        await apiClient.DELETE("/api/v1/me/modules/{moduleId}", {
          params: { path: { moduleId } },
        }),
      ),
    async onSuccess() {
      void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: myModulesKey }),
        invalidateResourceEverywhere(queryClient, "modules"),
      ]);
    },
  });
}

export type ModuleArchiveMode =
  | "archive_contents"
  | "move_contents";

export interface ModuleArchiveImpact {
  tasks: number;
  notes: number;
}

export interface ModuleArchiveInput {
  moduleId: string;
  mode: ModuleArchiveMode;
  destinationModuleId?: string;
}

export type ModuleArchiveDestination = Pick<
  ApiModule,
  "id" | "shortTitle" | "title" | "displayId"
>;

export function useMyModuleArchiveImpact(
  moduleId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ["api", "me", "modules", moduleId, "archive-impact"],
    enabled: Boolean(moduleId) && enabled,
    retry: false,
    queryFn: () =>
      authenticatedJson<ModuleArchiveImpact>(
        `/api/v1/me/modules/${encodeURIComponent(moduleId)}/archive-impact`,
      ),
  });
}

export function useMyModuleArchiveDestinations(
  moduleId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ["api", "me", "modules", moduleId, "archive-destinations"],
    enabled: Boolean(moduleId) && enabled,
    retry: false,
    queryFn: () =>
      authenticatedJson<ModuleArchiveDestination[]>(
        `/api/v1/me/modules/${encodeURIComponent(moduleId)}/archive-destinations`,
      ),
  });
}

export function useArchiveMyModuleWithOptions() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: ModuleArchiveInput) =>
      authenticatedJson<{ module: ApiModule; warning: string }>(
        `/api/v1/me/modules/${encodeURIComponent(input.moduleId)}/archive`,
        {
          method: "POST",
          body: JSON.stringify({
            mode: input.mode,
            ...(input.mode === "move_contents"
              ? { destinationModuleId: input.destinationModuleId }
              : {}),
          }),
        },
      ),
    async onSuccess(result) {
      void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      await Promise.all([
        invalidateResourceEverywhere(queryClient, "modules"),
        invalidateResourceEverywhere(queryClient, "tasks"),
        invalidateResourceEverywhere(queryClient, "notes"),
        invalidateResourceEverywhere(queryClient, "projects"),
        queryClient.invalidateQueries({
          queryKey: apiKeys.archive(result.module.tenantId),
        }),
      ]);
    },
  });
}

// ---------------------------------------------------------------------------
// Module submissions (a paper's submission history)
// ---------------------------------------------------------------------------

export interface ApiModuleSubmission {
  id: string;
  tenantId: string;
  moduleId: string;
  createdBy: string;
  submittedDate: string;
  journalName: string;
  journalPublisher?: string | null;
  /** The paper title as submitted to this venue. */
  paperTitle: string | null;
  status: string;
  revisionRounds: number | null;
  decisionDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubmissionInput {
  submittedDate: string;
  journalName: string;
  journalPublisher?: string | null;
  /** null clears the title on update. */
  paperTitle?: string | null;
  status: string;
  revisionRounds?: number;
  decisionDate?: string;
  notes?: string;
}

function moduleSubmissionsKey(tenantId: string, moduleId: string) {
  return [
    "api",
    "tenant",
    tenantId,
    "modules",
    moduleId,
    "submissions",
  ] as const;
}

export function useModuleSubmissions(
  tenantId: string,
  moduleId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: moduleSubmissionsKey(tenantId, moduleId),
    enabled: Boolean(tenantId) && Boolean(moduleId) && enabled,
    queryFn: async () =>
      responseData<ApiModuleSubmission[]>(
        await apiClient.GET(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/submissions",
          { params: { path: { tenantId, moduleId } } },
        ),
      ),
  });
}

export function useCreateModuleSubmission(tenantId: string, moduleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SubmissionInput) =>
      responseData<ApiModuleSubmission>(
        await apiClient.POST(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/submissions",
          { params: { path: { tenantId, moduleId } }, body: input },
        ),
      ),
      async onSuccess() {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: moduleSubmissionsKey(tenantId, moduleId),
          }),
          invalidateResourceEverywhere(queryClient, "modules"),
        ]);
      },
  });
}

/** Logs a submission for whichever paper is passed with each call. */
export function useCreatePaperSubmission(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      moduleId,
      input,
    }: {
      moduleId: string;
      input: SubmissionInput;
    }) =>
      responseData<ApiModuleSubmission>(
        await apiClient.POST(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/submissions",
          { params: { path: { tenantId, moduleId } }, body: input },
        ),
      ),
    async onSuccess(_submission, { moduleId }) {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: moduleSubmissionsKey(tenantId, moduleId),
        }),
        invalidateResourceEverywhere(queryClient, "modules"),
      ]);
    },
  });
}

export function useUpdateModuleSubmission(tenantId: string, moduleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      submissionId,
      input,
    }: {
      submissionId: string;
      input: SubmissionInput;
    }) =>
      responseData<ApiModuleSubmission>(
        await apiClient.PATCH(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/submissions/{submissionId}",
          {
            params: { path: { tenantId, moduleId, submissionId } },
            body: input,
          },
        ),
      ),
      async onSuccess() {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: moduleSubmissionsKey(tenantId, moduleId),
          }),
          invalidateResourceEverywhere(queryClient, "modules"),
        ]);
      },
  });
}

export function useDeleteModuleSubmission(tenantId: string, moduleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (submissionId: string) =>
      responseData<{ message: string }>(
        await apiClient.DELETE(
          "/api/v1/tenant/{tenantId}/modules/{moduleId}/submissions/{submissionId}",
          { params: { path: { tenantId, moduleId, submissionId } } },
        ),
      ),
      async onSuccess() {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: moduleSubmissionsKey(tenantId, moduleId),
          }),
          invalidateResourceEverywhere(queryClient, "modules"),
        ]);
      },
  });
}
export interface ApiConferencePresentation {
  id: string;
  conferenceId: string;
  conferenceName: string;
  acronym: string | null;
  location: string | null;
  presentedDate: string | null;
  presentationType: string | null;
  paperTitle: string | null;
  abstract: string | null;
  notes: string | null;
  canManage: boolean;
}

/** A paper's submission to a conference, as listed on the paper page. */
export interface ApiPaperConferenceSubmission {
  id: string;
  canManage?: boolean;
  conferenceId: string;
  conferenceName: string;
  acronym: string | null;
  submissionType: string | null;
  status: string | null;
  /** The submission's own deadline, or else the conference's. */
  submissionDue: string | null;
  presentedDate: string | null;
}

export interface ApiConferencePresentationHistory {
  canLogPresentation: boolean;
  data: ApiConferencePresentation[];
  submissions?: ApiPaperConferenceSubmission[];
}

export interface ApiPresentationConferenceOption {
  id: string;
  name: string;
  acronym: string | null;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
}

export interface ConferencePresentationInput {
  presentedDate: string;
  presentationType?: string | null;
  paperTitle?: string | null;
  abstract?: string | null;
  notes?: string | null;
}

export function moduleConferencePresentationsKey(
  tenantId: string,
  moduleId: string,
) {
  return [
    "api",
    "tenant",
    tenantId,
    "modules",
    moduleId,
    "conference-presentations",
  ] as const;
}

function conferencePresentationsPath(
  tenantId: string,
  moduleId: string,
) {
  return (
    `/api/v1/tenant/${encodeURIComponent(tenantId)}` +
    `/modules/${encodeURIComponent(moduleId)}/conference-presentations`
  );
}

export function useModuleConferencePresentations(
  tenantId: string,
  moduleId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: moduleConferencePresentationsKey(tenantId, moduleId),
    enabled: Boolean(tenantId) && Boolean(moduleId) && enabled,
    queryFn: ({ signal }) =>
      authenticatedJson<ApiConferencePresentationHistory>(
        conferencePresentationsPath(tenantId, moduleId),
        { signal },
      ),
  });
}

export function usePresentationConferenceOptions(
  tenantId: string,
  moduleId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: [
      ...moduleConferencePresentationsKey(tenantId, moduleId),
      "conference-options",
    ],
    enabled: Boolean(tenantId) && Boolean(moduleId) && enabled,
    queryFn: ({ signal }) =>
      authenticatedJson<ApiPresentationConferenceOption[]>(
        `${conferencePresentationsPath(tenantId, moduleId)}/conference-options`,
        { signal },
      ),
  });
}

export function useSaveConferencePresentation(
  tenantId: string,
  moduleId: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      conferenceId,
      input,
      mode,
    }: {
      conferenceId: string;
      input: ConferencePresentationInput;
      mode: "create" | "update";
    }) =>
      authenticatedJson<unknown>(
        `${conferencePresentationsPath(tenantId, moduleId)}/${encodeURIComponent(conferenceId)}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          body: JSON.stringify(input),
        },
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: moduleConferencePresentationsKey(tenantId, moduleId),
        }),
        queryClient.invalidateQueries({
          queryKey: ["api", "tenant", tenantId, "conferences"],
        }),
      ]);
    },
  });
}

export function useDeleteConferencePresentation(
  tenantId: string,
  moduleId: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (conferenceId: string) =>
      authenticatedJson<{ message: string }>(
        `${conferencePresentationsPath(tenantId, moduleId)}/${encodeURIComponent(conferenceId)}`,
        { method: "DELETE" },
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: moduleConferencePresentationsKey(tenantId, moduleId),
        }),
        queryClient.invalidateQueries({
          queryKey: ["api", "tenant", tenantId, "conferences"],
        }),
      ]);
    },
  });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export interface CreateTaskInput {
  title: string;
  description?: string;
  projectId?: string;
  moduleId?: string;
  status?: string;
  priority?: string;
  visibility?: string;
  workingWith?: string;
  estimatedHours?: string;
  dueDate?: string;
}

export type UpdateTaskInput = Omit<
  Partial<CreateTaskInput>,
  "projectId" | "moduleId" | "estimatedHours" | "dueDate"
> & {
  /** null clears the link; omit to leave unchanged. */
  projectId?: string | null;
  moduleId?: string | null;
  estimatedHours?: string | null;
  dueDate?: string | null;
};

export type TaskSortField =
  | "task"
  | "description"
  | "linkedTo"
  | "status"
  | "priority"
  | "due"
  | "est"
  | "logged"
  | "created";

interface TaskSortAndDueOptions {
  sortBy?: TaskSortField;
  sortDirection?: SortDirection;
  due?: "overdue" | "7" | "14" | "30" | "none";
  today?: string;
}

export function useTasks(
  tenantId: string,
  projectId?: string,
  page = 1,
  enabled = true,
  options?: TaskSortAndDueOptions & {
    pageSize?: number | "all";
    search?: string;
    projectOnly?: boolean;
    moduleId?: string;
    statuses?: readonly string[];
    priorities?: readonly string[];
    /** Also list tasks shared with the caller from other workspaces. */
    includeShared?: boolean;
  },
) {
  const pageSize = options?.pageSize ?? 20;
  const search = options?.search?.trim() ?? "";
  const projectOnly = options?.projectOnly ?? false;
  const moduleId = options?.moduleId;
  const includeShared = options?.includeShared ?? false;
  const { sortBy, sortDirection, due, today } = options ?? {};
  const sortAndDue = {
    ...(sortBy ? { sortBy } : {}),
    ...(sortDirection ? { sortDirection } : {}),
    ...(due ? { due } : {}),
    ...(today ? { today } : {}),
  };
  const sortAndDueKey = Object.keys(sortAndDue).length
    ? JSON.stringify(sortAndDue)
    : undefined;

  const statuses = [
    ...new Set(
      (options?.statuses ?? [])
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ].sort().join(",");

  const priorities = [
    ...new Set(
      (options?.priorities ?? [])
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ].sort().join(",");

  return useQuery({
    queryKey: [
      ...apiKeys.tasks(tenantId, projectId, page, pageSize, search),
      projectOnly,
      statuses,
      priorities,
      moduleId ?? null,
      ...(sortAndDueKey === undefined && !includeShared ? [] : [sortAndDueKey]),
      ...(includeShared ? [true] : []),
    ],
    enabled: Boolean(tenantId) && enabled,
    // Keep previous results during page/search changes, but never
    // carry them across workspaces, projects, papers, filters, or sort orders.
    placeholderData: (previousData, previousQuery) => {
      const previousKey = previousQuery?.queryKey;

      if (
        previousKey?.[2] !== tenantId ||
        previousKey?.[4] !== (projectId || "all") ||
        previousKey?.[8] !== projectOnly ||
        previousKey?.[9] !== statuses ||
        previousKey?.[10] !== priorities ||
        previousKey?.[11] !== (moduleId ?? null) ||
        previousKey?.[12] !== sortAndDueKey ||
        (previousKey?.[13] ?? false) !== includeShared
      ) {
        return undefined;
      }

      return previousData;
    },
    retry: false,
    queryFn: async () =>
      responseData<PaginatedResponse<ApiTask>>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/tasks", {
          params: {
            path: { tenantId },
            query: {
              ...(projectId ? { projectId } : {}),
              ...(moduleId ? { moduleId } : {}),
              page,
              pageSize,
              ...(search ? { search } : {}),
              ...(projectOnly ? { projectOnly: true } : {}),
              ...(statuses ? { statuses } : {}),
              ...(priorities ? { priorities } : {}),
              ...sortAndDue,
              ...(includeShared ? { includeShared: true } : {}),
            } as {
              projectId: string;
              moduleId?: string;
              page: number;
              pageSize: number | "all";
              search?: string;
              projectOnly?: boolean;
              statuses?: string;
              priorities?: string;
            } & TaskSortAndDueOptions,
          },
        }),
      ),
  });
}

export function useTask(tenantId: string, taskId: string, enabled = true) {
  return useQuery({
    queryKey: apiKeys.task(tenantId, taskId),
    enabled: Boolean(tenantId) && Boolean(taskId) && enabled,
    queryFn: async () =>
      responseData<ApiTaskDetail>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/tasks/{taskId}", {
          params: { path: { tenantId, taskId } },
        }),
      ),
  });
}

export function useCreateTask(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateTaskInput) =>
      responseData<ApiTaskDetail>(
        await apiClient.POST("/api/v1/tenant/{tenantId}/tasks", {
          params: { path: { tenantId } },
          body: input,
        }),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "tasks"],
      });
    },
  });
}

export function useUpdateTask(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
      input,
    }: {
      taskId: string;
      input: UpdateTaskInput;
    }) =>
      responseData<ApiTaskDetail>(
        await apiClient.PATCH("/api/v1/tenant/{tenantId}/tasks/{taskId}", {
          params: { path: { tenantId, taskId } },
          // The generated type only allows `string | undefined` for
          // projectId/moduleId, but the backend accepts an explicit `null`
          // to clear either link — see TasksService.resolveLinkage.
          // Generated API types do not yet describe nullable update fields.
          body: input as Partial<CreateTaskInput>,
        }),
      ),
    async onSuccess(task) {
      queryClient.setQueryData(apiKeys.task(tenantId, task.id), task);
      // A task can be reached both via this tenant-scoped cache and via the
      // tenant-agnostic "my tasks" cache (task-detail.tsx uses useMyTask) —
      // invalidate both, or the task's own detail page keeps showing its
      // pre-link state until a hard refresh.
      await invalidateResourceEverywhere(queryClient, "tasks");
    },
  });
}

export function useDeleteTask(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (taskId: string) =>
      responseData<ApiTask>(
        await apiClient.DELETE("/api/v1/tenant/{tenantId}/tasks/{taskId}", {
          params: { path: { tenantId, taskId } },
        }),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "tasks"],
      });
    },
  });
}

const myTasksKey = ["api", "me", "tasks"] as const;
const myTaskKey = (taskId: string) => ["api", "me", "tasks", taskId] as const;

/**
 * Tenant-agnostic: every task the caller can access (creator or explicit
 * task member), regardless of which workspace it lives in. Task visibility
 * never depended on workspace membership, so a task shared with someone
 * outside the owning tenant still needs to be reachable — see
 * MyTasksController on the backend.
 */
export function useMyTasks(enabled = true) {
  return useQuery({
    queryKey: myTasksKey,
    enabled,
    queryFn: async () =>
      responseData<ApiTask[]>(await apiClient.GET("/api/v1/me/tasks")),
  });
}

export function useMyTask(taskId: string, enabled = true) {
  return useQuery({
    queryKey: myTaskKey(taskId),
    enabled: Boolean(taskId) && enabled,
    queryFn: async () =>
      responseData<ApiTaskDetail>(
        await apiClient.GET("/api/v1/me/tasks/{taskId}", {
          params: { path: { taskId } },
        }),
      ),
  });
}

export function useUpdateMyTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
      input,
    }: {
      taskId: string;
      input: UpdateTaskInput;
    }) =>
      responseData<ApiTaskDetail>(
        await apiClient.PATCH("/api/v1/me/tasks/{taskId}", {
          params: { path: { taskId } },
          // See the tenant-scoped useUpdateTask above.
          // Generated API types do not yet describe nullable update fields.
          body: input as Partial<CreateTaskInput>,
        }),
      ),
      async onSuccess(task) {
        queryClient.setQueryData(myTaskKey(task.id), task);
        queryClient.setQueryData(
          apiKeys.task(task.tenantId, task.id),
          task,
        );
        await invalidateResourceEverywhere(queryClient, "tasks");
      },
  });
}

export function useAddMyTaskDescriptionEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      taskId,
      content,
    }: {
      taskId: string;
      content: string;
    }) =>
      authenticatedJson<ApiTaskDetail>(
        `/api/v1/me/tasks/${encodeURIComponent(taskId)}/description-entries`,
        {
          method: "POST",
          body: JSON.stringify({ content }),
        },
      ),
    async onSuccess(task) {
      queryClient.setQueryData(myTaskKey(task.id), task);
      queryClient.setQueryData(
        apiKeys.task(task.tenantId, task.id),
        task,
      );
      await invalidateResourceEverywhere(queryClient, "tasks");
    },
  });
}

export function useUpdateMyTaskDescriptionEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      taskId,
      entryId,
      content,
    }: {
      taskId: string;
      entryId: string;
      content: string;
    }) =>
      authenticatedJson<ApiTaskDetail>(
        `/api/v1/me/tasks/${encodeURIComponent(taskId)}/description-entries/${encodeURIComponent(entryId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ content }),
        },
      ),
    async onSuccess(task) {
      queryClient.setQueryData(myTaskKey(task.id), task);
      queryClient.setQueryData(
        apiKeys.task(task.tenantId, task.id),
        task,
      );
      await invalidateResourceEverywhere(queryClient, "tasks");
    },
  });
}

export function useDeleteMyTaskDescriptionEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      taskId,
      entryId,
    }: {
      taskId: string;
      entryId: string;
    }) =>
      authenticatedJson<ApiTaskDetail>(
        `/api/v1/me/tasks/${encodeURIComponent(taskId)}/description-entries/${encodeURIComponent(entryId)}`,
        { method: "DELETE" },
      ),
    async onSuccess(task) {
      queryClient.setQueryData(myTaskKey(task.id), task);
      queryClient.setQueryData(
        apiKeys.task(task.tenantId, task.id),
        task,
      );
      await invalidateResourceEverywhere(queryClient, "tasks");
    },
  });
}

export function useDeleteMyTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (taskId: string) =>
      responseData<ApiTask>(
        await apiClient.DELETE("/api/v1/me/tasks/{taskId}", {
          params: { path: { taskId } },
        }),
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: myTasksKey }),
        invalidateResourceEverywhere(queryClient, "tasks"),
      ]);
    },
  });
}

export function useTaskMembers(
  tenantId: string,
  taskId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.taskMembers(tenantId, taskId),
    enabled: Boolean(tenantId) && Boolean(taskId) && enabled,
    queryFn: async () =>
      responseData<ApiMember[]>(
        await apiClient.GET(
          "/api/v1/tenant/{tenantId}/tasks/{taskId}/members",
          {
            params: { path: { tenantId, taskId } },
          },
        ),
      ),
  });
}

export function useAddTaskMember(tenantId: string, taskId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      responseData<ApiMember>(
        await apiClient.POST(
          "/api/v1/tenant/{tenantId}/tasks/{taskId}/members",
          {
            params: { path: { tenantId, taskId } },
            body: { userId },
          },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.taskMembers(tenantId, taskId),
      });
    },
  });
}

export function useRemoveTaskMember(tenantId: string, taskId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      responseData(
        await apiClient.DELETE(
          "/api/v1/tenant/{tenantId}/tasks/{taskId}/members/{userId}",
          { params: { path: { tenantId, taskId, userId } } },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.taskMembers(tenantId, taskId),
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export interface CreateNoteInput {
  title: string;
  content?: string;
  projectId?: string;
  moduleId?: string;
  visibility?: string;
  followUpDate?: string;
}
export type UpdateNoteInput = Omit<
  Partial<CreateNoteInput>,
  "projectId" | "moduleId" | "followUpDate"
> & {
  /** null clears the link; omit to leave unchanged. */
  projectId?: string | null;
  moduleId?: string | null;
  followUpDate?: string | null;
  modulePinned?: boolean;
  pinned?: boolean;
};

export function useNotes(
  tenantId: string,
  projectId?: string,
  page = 1,
  enabled = true,
  options?: {
    pageSize?: number | "all";
    search?: string;
    projectOnly?: boolean;
    moduleId?: string;
    /** Also list notes shared with the caller from other workspaces. */
    includeShared?: boolean;
  },
) {
  const pageSize = options?.pageSize ?? 20;
  const search = options?.search?.trim() ?? "";
  const moduleId = options?.moduleId;
  const includeShared = options?.includeShared ?? false;
  return useQuery({
    queryKey: [
      ...apiKeys.notes(tenantId, projectId, page, pageSize, search),
      options?.projectOnly ?? false,
      moduleId ?? null,
      ...(includeShared ? [true] : []),
    ],
    enabled: Boolean(tenantId) && enabled,
    // Keep the search field mounted while a new result page is loading.
    // Never carry data across workspace or linked-paper boundaries.
    placeholderData: (previous, query) =>
      query?.queryKey[2] === tenantId &&
      query.queryKey[4] === (projectId ?? "all") &&
      query.queryKey[8] === (options?.projectOnly ?? false) &&
      query.queryKey[9] === (moduleId ?? null) &&
      (query.queryKey[10] ?? false) === includeShared
        ? keepPreviousData(previous)
        : undefined,
    retry: false,
    queryFn: async () =>
      responseData<PaginatedResponse<ApiNote>>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/notes", {
          params: {
            path: { tenantId },
            // The generated type marks projectId as required even though
            // it is optional at runtime.
            query: {
              ...(projectId ? { projectId } : {}),
              ...(moduleId ? { moduleId } : {}),
              page,
              pageSize,
              ...(search ? { search } : {}),
              ...(options?.projectOnly ? { projectOnly: true } : {}),
              ...(includeShared ? { includeShared: true } : {}),
            } as {
              projectId: string;
              moduleId?: string;
              page: number;
              pageSize: number | "all";
              search?: string;
              projectOnly?: boolean;
            },
          },
        }),
      ),
  });
}

export function useNote(tenantId: string, noteId: string, enabled = true) {
  return useQuery({
    queryKey: apiKeys.note(tenantId, noteId),
    enabled: Boolean(tenantId) && Boolean(noteId) && enabled,
    queryFn: async () =>
      responseData<ApiNoteDetail>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/notes/{noteId}", {
          params: { path: { tenantId, noteId } },
        }),
      ),
  });
}

export function useCreateNote(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateNoteInput) =>
      responseData<ApiNoteDetail>(
        await apiClient.POST("/api/v1/tenant/{tenantId}/notes", {
          params: { path: { tenantId } },
          body: input,
        }),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "notes"],
      });
    },
  });
}

export function useUpdateNote(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      noteId,
      input,
    }: {
      noteId: string;
      input: UpdateNoteInput;
    }) =>
      responseData<ApiNoteDetail>(
        await apiClient.PATCH("/api/v1/tenant/{tenantId}/notes/{noteId}", {
          params: { path: { tenantId, noteId } },
          // The generated type only allows `string | undefined` for
          // projectId/moduleId, but the backend accepts an explicit `null`
          // to clear either link — see NotesService.resolveLinkage.
          // Generated API types do not yet describe nullable update fields.
          body: input as Partial<CreateNoteInput>,
        }),
      ),
    async onSuccess(note, { input }) {
      if (input.title !== undefined) {
        void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      }
      queryClient.setQueryData(apiKeys.note(tenantId, note.id), note);
      // A note can be reached both via this tenant-scoped cache and via the
      // tenant-agnostic "my notes" cache — invalidate both, or a stale
      // "my notes" read keeps showing its pre-link state until a hard
      // refresh.
      await invalidateResourceEverywhere(queryClient, "notes");
    },
  });
}

export function useDeleteNote(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (noteId: string) =>
      responseData<ApiNote>(
        await apiClient.DELETE("/api/v1/tenant/{tenantId}/notes/{noteId}", {
          params: { path: { tenantId, noteId } },
        }),
      ),
    async onSuccess() {
      void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "notes"],
      });
    },
  });
}

export function useNoteMembers(
  tenantId: string,
  noteId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.noteMembers(tenantId, noteId),
    enabled: Boolean(tenantId) && Boolean(noteId) && enabled,
    queryFn: async () =>
      responseData<ApiMember[]>(
        await apiClient.GET(
          "/api/v1/tenant/{tenantId}/notes/{noteId}/members",
          {
            params: { path: { tenantId, noteId } },
          },
        ),
      ),
  });
}

export function useAddNoteMember(tenantId: string, noteId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      responseData<ApiMember>(
        await apiClient.POST(
          "/api/v1/tenant/{tenantId}/notes/{noteId}/members",
          {
            params: { path: { tenantId, noteId } },
            body: { userId },
          },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.noteMembers(tenantId, noteId),
      });
    },
  });
}

export function useRemoveNoteMember(tenantId: string, noteId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      responseData(
        await apiClient.DELETE(
          "/api/v1/tenant/{tenantId}/notes/{noteId}/members/{userId}",
          { params: { path: { tenantId, noteId, userId } } },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.noteMembers(tenantId, noteId),
      });
    },
  });
}

const myNotesKey = ["api", "me", "notes"] as const;
const myNoteKey = (noteId: string) => ["api", "me", "notes", noteId] as const;

/**
 * Tenant-agnostic: every note the caller can access, regardless of which
 * workspace it lives in — see MyNotesController on the backend.
 */
export function useMyNotes(enabled = true) {
  return useQuery({
    queryKey: myNotesKey,
    enabled,
    queryFn: async () =>
      responseData<ApiNote[]>(await apiClient.GET("/api/v1/me/notes")),
  });
}

export function useMyNote(noteId: string, enabled = true) {
  return useQuery({
    queryKey: myNoteKey(noteId),
    enabled: Boolean(noteId) && enabled,
    queryFn: async () =>
      responseData<ApiNoteDetail>(
        await apiClient.GET("/api/v1/me/notes/{noteId}", {
          params: { path: { noteId } },
        }),
      ),
  });
}

export function useUpdateMyNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      noteId,
      input,
    }: {
      noteId: string;
      input: UpdateNoteInput;
    }) =>
      responseData<ApiNote>(
        await apiClient.PATCH("/api/v1/me/notes/{noteId}", {
          params: { path: { noteId } },
          // See the tenant-scoped useUpdateNote above.
          // Generated API types do not yet describe nullable update fields.
          body: input as Partial<CreateNoteInput>,
        }),
      ),
    async onSuccess(note, { input }) {
      if (input.title !== undefined) {
        void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      }
      queryClient.setQueryData(myNoteKey(note.id), note);
      queryClient.setQueryData(
        apiKeys.note(note.tenantId,note.id),
        note,
      );
      await invalidateResourceEverywhere(queryClient, "notes");
    },
  });
}

export function useAddMyNoteEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      noteId,
      content,
    }: {
      noteId: string;
      content: string;
    }) =>
      authenticatedJson<ApiNoteDetail>(
        `/api/v1/me/notes/${encodeURIComponent(noteId)}/entries`,
        {
          method: "POST",
          body: JSON.stringify({ content }),
        },
      ),
    async onSuccess(note) {
      queryClient.setQueryData(myNoteKey(note.id), note);
      queryClient.setQueryData(
        apiKeys.note(note.tenantId, note.id),
        note,
      );
      await invalidateResourceEverywhere(queryClient, "notes");
    },
  });
}

export function useUpdateMyNoteEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      noteId,
      entryId,
      content,
    }: {
      noteId: string;
      entryId: string;
      content: string;
    }) =>
      authenticatedJson<ApiNoteDetail>(
        `/api/v1/me/notes/${encodeURIComponent(noteId)}/entries/${encodeURIComponent(entryId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ content }),
        },
      ),
    async onSuccess(note) {
      queryClient.setQueryData(myNoteKey(note.id), note);
      queryClient.setQueryData(
        apiKeys.note(note.tenantId, note.id),
        note,
      );
      await invalidateResourceEverywhere(queryClient, "notes");
    },
  });
}

export function useDeleteMyNoteEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      noteId,
      entryId,
    }: {
      noteId: string;
      entryId: string;
    }) =>
      authenticatedJson<ApiNoteDetail>(
        `/api/v1/me/notes/${encodeURIComponent(noteId)}/entries/${encodeURIComponent(entryId)}`,
        { method: "DELETE" },
      ),
    async onSuccess(note) {
      queryClient.setQueryData(myNoteKey(note.id), note);
      queryClient.setQueryData(
        apiKeys.note(note.tenantId, note.id),
        note,
      );
      await invalidateResourceEverywhere(queryClient, "notes");
    },
  });
}

export function useDeleteMyNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (noteId: string) =>
      responseData<ApiNote>(
        await apiClient.DELETE("/api/v1/me/notes/{noteId}", {
          params: { path: { noteId } },
        }),
      ),
    async onSuccess() {
      void queryClient.invalidateQueries({ queryKey: ["api", "work-time-entries"] });
      await queryClient.invalidateQueries({ queryKey: myNotesKey });
    },
  });
}

// ---------------------------------------------------------------------------
// Conferences
// ---------------------------------------------------------------------------

interface ConferencePageOptions {
  sortBy:
    | "conference"
    | "eventType"
    | "submissionDue"
    | "conferenceDates"
    | "type"
    | "intent"
    | "linkedProjects";
  sortDirection?: "asc" | "desc";
  today?: string;
  eventTypes?: readonly string[];
  types?: readonly string[];
  intents?: readonly string[];
  deadlines?: readonly string[];
  pageSearch?: string;
  pageSize?: number | "all";
}

export type ConferenceListOptions = {
  search?: string;
  dashboardDate?: string;
} & (ConferencePageOptions | { sortBy?: never });

export function useConferences(
  tenantId: string,
  page = 1,
  enabled = true,
  options?: ConferenceListOptions,
) {
  const search = options?.search?.trim() ?? "";
  const dashboardDate = options?.dashboardDate;
  const isSortedPage = Boolean(options?.sortBy && !search && !dashboardDate);
  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set("search", search);
  if (dashboardDate) params.set("dashboardDate", dashboardDate);
  if (options?.sortBy) {
    params.set("sortBy", options.sortBy);
    if (options.sortDirection)
      params.set("sortDirection", options.sortDirection);
    if (options.today) params.set("today", options.today);
    for (const field of [
      "eventTypes",
      "types",
      "intents",
      "deadlines",
    ] as const) {
      for (const value of options[field] ?? []) params.append(field, value);
    }
    const pageSearch = options.pageSearch?.trim();
    if (pageSearch) params.set("pageSearch", pageSearch);
    if (options.pageSize !== undefined)
      params.set("pageSize", String(options.pageSize));
  }
  const query = params.toString();
  return useQuery<PaginatedResponse<ApiConference>>({
    // Search results share the conferences prefix so writes still invalidate them.
    queryKey: [
      ...apiKeys.conferences(tenantId, page),
      ...(search ? ["search", search] : []),
      ...(dashboardDate ? ["dashboardDate", dashboardDate] : []),
      ...(options?.sortBy ? ["pageOptions", query] : []),
    ],
    enabled: Boolean(tenantId) && enabled,
    ...(isSortedPage && {
      // Keep rows only between sorted page requests in the same workspace.
      placeholderData: (previous, previousQuery) =>
        previousQuery?.queryKey[2] === tenantId &&
        previousQuery.queryKey[5] === "pageOptions"
          ? keepPreviousData(previous)
          : undefined,
      retry: false,
    }),
    queryFn: () =>
      authenticatedJson<PaginatedResponse<ApiConference>>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/conferences?${query}`,
      ),
  });
}

export type ApiConferenceCalendarItem = Pick<ApiConference,
  "id" | "name" | "location" | "submissionDue" | "preparationDate" | "startDate" | "endDate"
>;

export interface CalendarRange {
  from: string;
  through: string;
}

function calendarRangeSearch(range?: CalendarRange) {
  if (!range) return "";
  return `?${new URLSearchParams({ calendarFrom: range.from, calendarThrough: range.through })}`;
}

export function useConferenceCalendar(tenantId: string, enabled = true, range?: CalendarRange) {
  return useQuery({
    queryKey: ["api", "tenant", tenantId, "conferences", "calendar", ...(range ? [range.from, range.through] : [])],
    enabled: Boolean(tenantId) && enabled,
    staleTime: 30_000,
    queryFn: ({ signal }) => authenticatedJson<{ data: ApiConferenceCalendarItem[] }>(
      `/api/v1/tenant/${encodeURIComponent(tenantId)}/conferences/calendar${calendarRangeSearch(range)}`,
      { signal },
    ),
  });
}

export function useConference(
  tenantId: string,
  conferenceId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.conference(tenantId, conferenceId),
    enabled: Boolean(tenantId) && Boolean(conferenceId) && enabled,
    queryFn: () =>
      authenticatedJson<ApiConference>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/conferences/${encodeURIComponent(conferenceId)}`,
      ),
  });
}

export function useConferenceLinkOptions(
  tenantId: string,
  search: string,
  enabled = true,
) {
  const normalizedSearch = search.trim();
  return useQuery({
    queryKey: apiKeys.conferenceLinkOptions(tenantId, normalizedSearch),
    enabled: Boolean(tenantId) && enabled,
    queryFn: () =>
      authenticatedJson<ApiConferenceLinkOption[]>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/conferences/link-options?search=${encodeURIComponent(normalizedSearch)}`,
      ),
  });
}

export function useCreateConference(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ConferenceInput) =>
      apiJson<ApiConference>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/conferences`,
        { method: "POST", body: JSON.stringify(input) },
      ),
    async onSuccess() {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: apiKeys.conferences(tenantId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperVenueSuggestions(tenantId),
        }),
      ]);
    },
  });
}

export function useUpdateConference(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      conferenceId,
      input,
    }: {
      conferenceId: string;
      input: ConferenceInput;
    }) =>
      apiJson<ApiConference>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/conferences/${encodeURIComponent(conferenceId)}`,
        { method: "PATCH", body: JSON.stringify(input) },
      ),
    async onSuccess(conference) {
      queryClient.setQueryData(
        apiKeys.conference(tenantId, conference.id),
        conference,
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: apiKeys.conferences(tenantId),
        }),
        queryClient.invalidateQueries({
          queryKey: apiKeys.paperVenueSuggestions(tenantId),
        }),
      ]);
    },
  });
}

function conferenceSubmissionsPath(
  tenantId: string,
  conferenceId: string,
  submissionId?: string,
) {
  return (
    `/api/v1/tenant/${encodeURIComponent(tenantId)}` +
    `/conferences/${encodeURIComponent(conferenceId)}/submissions` +
    (submissionId ? `/${encodeURIComponent(submissionId)}` : "")
  );
}

/**
 * Shared refresh after a submission changes: the conference itself, the
 * conference list, and any paper's conference history.
 */
function useConferenceSubmissionMutation<TVariables>(
  tenantId: string,
  request: (variables: TVariables) => Promise<ApiConference>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    async onSuccess(conference) {
      queryClient.setQueryData(
        apiKeys.conference(tenantId, conference.id),
        conference,
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: apiKeys.conferences(tenantId),
        }),
        queryClient.invalidateQueries({
          predicate: (query) =>
            query.queryKey[2] === tenantId &&
            query.queryKey[3] === "modules" &&
            query.queryKey[5] === "conference-presentations",
        }),
      ]);
    },
  });
}

export function useAddConferenceSubmission(tenantId: string) {
  return useConferenceSubmissionMutation(
    tenantId,
    ({
      conferenceId,
      input,
    }: {
      conferenceId: string;
      input: ConferenceSubmissionInput;
    }) =>
      apiJson<ApiConference>(conferenceSubmissionsPath(tenantId, conferenceId), {
        method: "POST",
        body: JSON.stringify(input),
      }),
  );
}

export function useUpdateConferenceSubmission(tenantId: string) {
  return useConferenceSubmissionMutation(
    tenantId,
    ({
      conferenceId,
      submissionId,
      input,
    }: {
      conferenceId: string;
      submissionId: string;
      input: Omit<ConferenceSubmissionInput, "moduleId" | "projectId">;
    }) =>
      apiJson<ApiConference>(
        conferenceSubmissionsPath(tenantId, conferenceId, submissionId),
        { method: "PATCH", body: JSON.stringify(input) },
      ),
  );
}

export function useRemoveConferenceSubmission(tenantId: string) {
  return useConferenceSubmissionMutation(
    tenantId,
    ({
      conferenceId,
      submissionId,
    }: {
      conferenceId: string;
      submissionId: string;
    }) =>
      apiJson<ApiConference>(
        conferenceSubmissionsPath(tenantId, conferenceId, submissionId),
        { method: "DELETE" },
      ),
  );
}

export function useDeleteConference(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (conferenceId: string) =>
      apiJson<{ message: string; conference: ApiConference }>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/conferences/${encodeURIComponent(conferenceId)}`,
        { method: "DELETE" },
      ),
    async onSuccess(_result, conferenceId) {
      queryClient.removeQueries({
        queryKey: apiKeys.conference(tenantId, conferenceId),
      });
      await queryClient.invalidateQueries({
        queryKey: apiKeys.conferences(tenantId),
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Funding
// ---------------------------------------------------------------------------

export function useFundings(
  tenantId: string,
  page = 1,
  enabled = true,
  options?: {
    pageSize?: number | "all";
    search?: string;
    sortBy?: FundingSortField;
    sortDirection?: "asc" | "desc";
  },
) {
  const pageSize = options?.pageSize ?? 20;
  const search = options?.search?.trim() ?? "";
  return useQuery({
    queryKey: [
      ...apiKeys.fundings(tenantId, page, pageSize, search),
      options?.sortBy ?? "default",
      options?.sortDirection ?? "default",
    ],
    enabled: Boolean(tenantId) && enabled,
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search) params.set("search", search);
      if (options?.sortBy) params.set("sortBy", options.sortBy);
      if (options?.sortDirection)
        params.set("sortDirection", options.sortDirection);
      return authenticatedJson<PaginatedResponse<ApiFunding>>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/fundings?${params.toString()}`,
      );
    },
  });
}

export function useFunding(
  tenantId: string,
  fundingId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: apiKeys.funding(tenantId, fundingId),
    enabled: Boolean(tenantId) && Boolean(fundingId) && enabled,
    queryFn: () =>
      authenticatedJson<ApiFunding>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/fundings/${encodeURIComponent(fundingId)}`,
      ),
  });
}

export function useCreateFunding(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: FundingInput) =>
      apiJson<ApiFunding>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/fundings`,
        { method: "POST", body: JSON.stringify(input) },
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "fundings"],
      });
    },
  });
}

export function useUpdateFunding(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      fundingId,
      input,
    }: {
      fundingId: string;
      input: FundingInput;
    }) =>
      apiJson<ApiFunding>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/fundings/${encodeURIComponent(fundingId)}`,
        { method: "PATCH", body: JSON.stringify(input) },
      ),
    async onSuccess(funding) {
      queryClient.setQueryData(apiKeys.funding(tenantId, funding.id), funding);
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "fundings"],
      });
    },
  });
}

export function useDeleteFunding(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fundingId: string) =>
      apiJson<{ message: string; funding: ApiFunding }>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/fundings/${encodeURIComponent(fundingId)}`,
        { method: "DELETE" },
      ),
    async onSuccess(_result, fundingId) {
      queryClient.removeQueries({
        queryKey: apiKeys.funding(tenantId, fundingId),
      });
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "fundings"],
      });
    },
  });
}

function useFundingLinkMutation(
  tenantId: string,
  fundingId: string,
  kind: "notes" | "tasks",
  method: "POST" | "DELETE",
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (recordId: string) =>
      apiJson<ApiFunding>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/fundings/${encodeURIComponent(fundingId)}/${kind}/${encodeURIComponent(recordId)}`,
        { method },
      ),
    async onSuccess(funding) {
      queryClient.setQueryData(apiKeys.funding(tenantId, fundingId), funding);
      await queryClient.invalidateQueries({
        queryKey: apiKeys.funding(tenantId, fundingId),
      });
    },
  });
}

export function useAttachFundingNote(tenantId: string, fundingId: string) {
  return useFundingLinkMutation(tenantId, fundingId, "notes", "POST");
}

export function useDetachFundingNote(tenantId: string, fundingId: string) {
  return useFundingLinkMutation(tenantId, fundingId, "notes", "DELETE");
}

export function useSetFundingNotePin(
  tenantId: string,
  fundingId: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      noteId,
      pinned,
    }: {
      noteId: string;
      pinned: boolean;
    }) =>
      apiJson<ApiFunding>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/fundings/${encodeURIComponent(fundingId)}/notes/${encodeURIComponent(noteId)}/pin`,
        {
          method: "PATCH",
          body: JSON.stringify({ pinned }),
        },
      ),
    async onSuccess(funding) {
      queryClient.setQueryData(
        apiKeys.funding(tenantId, fundingId),
        funding,
      );
      await queryClient.invalidateQueries({
        queryKey: apiKeys.funding(tenantId, fundingId),
      });
    },
  });
}

export function useAttachFundingTask(tenantId: string, fundingId: string) {
  return useFundingLinkMutation(tenantId, fundingId, "tasks", "POST");
}

export function useDetachFundingTask(tenantId: string, fundingId: string) {
  return useFundingLinkMutation(tenantId, fundingId, "tasks", "DELETE");
}

// ---------------------------------------------------------------------------
// Calendar events
// ---------------------------------------------------------------------------

export function useCalendarEvents(
  tenantId: string,
  page = 1,
  enabled = true,
  pageSize?: number | "all",
) {
  return useQuery({
    queryKey: [...apiKeys.calendarEvents(tenantId, page), pageSize],
    enabled: Boolean(tenantId) && enabled,
    queryFn: async () => {
      const query = { page, pageSize };
      return responseData<PaginatedResponse<ApiCalendarEvent>>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/calendar-events", {
          params: { path: { tenantId }, query },
        }),
      );
    },
  });
}

export interface CalendarMilestones {
  supervision: {
    id: string;
    name: string;
    startDate: string | null;
    submissionDueDate: string | null;
  }[];
  registers: {
    id: string;
    name: string;
    kind: "ethics" | "service";
    applicationDate: string | null;
    expiryDate: string | null;
    startDate: string | null;
    endDate: string | null;
    amendments: { name: string; date: string }[];
  }[];
  requests: {
    id: string;
    title: string;
    kind: "journal" | "examination";
    requestedOn: string;
  }[];
  journals: {
    id: string;
    moduleId: string;
    journal: string;
    submittedDate: string;
    decisionDate: string | null;
  }[];
  submissions: {
    id: string;
    conference: string;
    conferenceId: string;
    title: string;
    submissionDue: string | null;
    presentedDate: string | null;
  }[];
}

export function useCalendarMilestones(tenantId: string, userId?: string, enabled = true, range?: CalendarRange) {
  return useQuery({
    queryKey: ["api", "tenant", tenantId, "calendar-milestones", userId, ...(range ? [range.from, range.through] : [])],
    enabled: Boolean(tenantId && userId) && enabled,
    // Refresh after visiting other registers. Filter changes can reuse the snapshot.
    refetchOnMount: "always",
    queryFn: ({ signal }) =>
      authenticatedJson<CalendarMilestones>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/calendar-events/milestones${calendarRangeSearch(range)}`,
        { signal },
      ),
  });
}

export function useCreateCalendarEvent(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CalendarEventInput) =>
      responseData<ApiCalendarEvent>(
        await apiClient.POST("/api/v1/tenant/{tenantId}/calendar-events", {
          params: { path: { tenantId } },
          body: input,
        }),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "calendar-events"],
      });
    },
  });
}

export function useUpdateCalendarEvent(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      eventId,
      input,
    }: {
      eventId: string;
      input: CalendarEventInput;
    }) =>
      responseData<ApiCalendarEvent>(
        await apiClient.PATCH(
          "/api/v1/tenant/{tenantId}/calendar-events/{eventId}",
          {
            params: { path: { tenantId, eventId } },
            body: input,
          },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "calendar-events"],
      });
    },
  });
}

export function useDeleteCalendarEvent(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (eventId: string) =>
      responseData<{ message: string }>(
        await apiClient.DELETE(
          "/api/v1/tenant/{tenantId}/calendar-events/{eventId}",
          {
            params: { path: { tenantId, eventId } },
          },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: ["api", "tenant", tenantId, "calendar-events"],
      });
    },
  });
}

// ---------------------------------------------------------------------------
// Generic enum values (e.g. project_status)
// ---------------------------------------------------------------------------

export interface ApiEnumValue {
  id: string;
  tenantId: string | null;
  category: string;
  value: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export function useEnumValues(category: string, enabled = true) {
  return useQuery({
    queryKey: ["api", "enum", category] as const,
    enabled: Boolean(category) && enabled,
    queryFn: async () =>
      responseData<ApiEnumValue[]>(
        await apiClient.GET("/api/v1/enum", {
          params: { query: { category } },
        }),
      ),
  });
}

// ---------------------------------------------------------------------------
// User and reusable invitation-contact search
// ---------------------------------------------------------------------------

export interface ApiUserSearchResult {
  id: string;
  displayName: string;
  /** Null for contacts that were added with only a name (and affiliation). */
  email: string | null;
  affiliation?: string | null;
}

/** Searches visible users and contacts previously invited by the signed-in user. */
export function useUserSearch(query: string, enabled = true) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ["api", "users", "search", trimmed] as const,
    enabled: trimmed.length > 0 && enabled,
    queryFn: async () =>
      responseData<ApiUserSearchResult[]>(
        await apiClient.GET("/api/v1/users/search", {
          params: { query: { q: trimmed } },
        }),
      ),
  });
}

// ---------------------------------------------------------------------------
// Pipeline stages
// ---------------------------------------------------------------------------

export interface ApiPipelineStage {
  id: string;
  tenantId: string | null;
  value: string;
  sortOrder: number;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * The workspace's one shared, ordered paper pipeline stage list — reorder
 * and hide/show only, the 15 stage names themselves are fixed. Returns the
 * tenant's own customized order/visibility if it has one, else the global
 * default list.
 */
export function useModulePipelineStagePool(tenantId: string, enabled = true) {
  return useQuery({
    queryKey: apiKeys.modulePipelineStages(tenantId),
    enabled: Boolean(tenantId) && enabled,
    queryFn: async () =>
      responseData<ApiPipelineStage[]>(
        await apiClient.GET(
          "/api/v1/tenant/{tenantId}/module-pipeline-stages",
          {
            params: { path: { tenantId } },
          },
        ),
      ),
  });
}

const INVITATION_COLLECTIONS: Record<InvitationTarget, string> = {
  project: "projects",
  module: "modules",
  task: "tasks",
  note: "notes",
};

function invitationCollectionPath(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
) {
  const collection = INVITATION_COLLECTIONS[target];
  return `/api/v1/tenant/${encodeURIComponent(tenantId)}/${collection}/${encodeURIComponent(entityId)}/invitations`;
}

function invitationQueryKey(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
) {
  switch (target) {
    case "project":
      return apiKeys.projectInvitations(tenantId, entityId);
    case "module":
      return apiKeys.moduleInvitations(tenantId, entityId);
    case "task":
      return apiKeys.taskInvitations(tenantId, entityId);
    case "note":
      return apiKeys.noteInvitations(tenantId, entityId);
  }
}

export interface DraftCollaboratorInput {
  /** Optional: a collaborator can be added by name alone. */
  email?: string;
  name?: string;
  affiliation?: string;
}

export async function createDraftInvitation(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
  input: DraftCollaboratorInput,
) {
  return apiJson<ApiInvitation>(
    invitationCollectionPath(target, tenantId, entityId),
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function sendCollaboratorInvitation(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
  invitationId: string,
) {
  return apiJson<CreatedInvitation>(
    `${invitationCollectionPath(target, tenantId, entityId)}/${encodeURIComponent(invitationId)}/send`,
    { method: "POST" },
  );
}

export function useCollaboratorInvitations(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: invitationQueryKey(target, tenantId, entityId),
    enabled: enabled && Boolean(tenantId && entityId),
    queryFn: () =>
      apiJson<ApiInvitation[]>(
        invitationCollectionPath(target, tenantId, entityId),
      ),
  });
}

export function useCreateDraftInvitation(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DraftCollaboratorInput) =>
      createDraftInvitation(target, tenantId, entityId, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: invitationQueryKey(target, tenantId, entityId),
        }),
        ...(target === "module"
          ? [
              queryClient.invalidateQueries({
                queryKey: apiKeys.moduleCollaboratorContacts(
                  tenantId,
                  entityId,
                ),
              }),
              queryClient.invalidateQueries({
                queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
              }),
            ]
          : []),
      ]);
    },
  });
}

export function useSendInvitation(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      sendCollaboratorInvitation(target, tenantId, entityId, invitationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: invitationQueryKey(target, tenantId, entityId),
      });
    },
  });
}

export function useRevokeCollaboratorInvitation(
  target: InvitationTarget,
  tenantId: string,
  entityId: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      apiJson<ApiInvitation>(
        `${invitationCollectionPath(target, tenantId, entityId)}/${encodeURIComponent(invitationId)}`,
        { method: "DELETE" },
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: invitationQueryKey(target, tenantId, entityId),
        }),
        ...(target === "module"
          ? [
              queryClient.invalidateQueries({
                queryKey: apiKeys.moduleCollaboratorContacts(
                  tenantId,
                  entityId,
                ),
              }),
              queryClient.invalidateQueries({
                queryKey: apiKeys.paperCurrentlyWithCollaborators(tenantId),
              }),
              invalidateResourceEverywhere(queryClient, "modules"),
            ]
          : []),
      ]);
    },
  });
}

export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: apiKeys.invitation(token),
    enabled: Boolean(token),
    retry: false,
    queryFn: () =>
      apiJson<InvitationPreview>(
        `/api/v1/invitations/${encodeURIComponent(token)}`,
      ),
  });
}

export function useAcceptInvitation(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiJson<{ type: InvitationTarget; row: ApiInvitation }>(
        `/api/v1/invitations/${encodeURIComponent(token)}/accept`,
        { method: "POST" },
      ),
    onSuccess: async () => {
      // A used link reports itself as unavailable. Keep its loaded details so
      // the page can confirm the acceptance.
      const accepted = hashKey(apiKeys.invitation(token));
      await queryClient.invalidateQueries({
        predicate: ({ queryHash }) => queryHash !== accepted,
      });
    },
  });
}

export function useUpdateModulePipelineStage(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { value: string; hidden: boolean }) =>
      responseData<ApiPipelineStage>(
        await apiClient.PATCH(
          "/api/v1/tenant/{tenantId}/module-pipeline-stages/visibility",
          {
            params: { path: { tenantId } },
            body: input,
          },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.modulePipelineStages(tenantId),
      });
    },
  });
}

export function useReorderModulePipelineStages(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (order: string[]) =>
      responseData<ApiPipelineStage[]>(
        await apiClient.PUT(
          "/api/v1/tenant/{tenantId}/module-pipeline-stages/order",
          {
            params: { path: { tenantId } },
            body: { order },
          },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.modulePipelineStages(tenantId),
      });
    },
  });
}

export function useResetModulePipelineStages(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      responseData<ApiPipelineStage[]>(
        await apiClient.POST(
          "/api/v1/tenant/{tenantId}/module-pipeline-stages/reset",
          {
            params: { path: { tenantId } },
          },
        ),
      ),
    async onSuccess() {
      await queryClient.invalidateQueries({
        queryKey: apiKeys.modulePipelineStages(tenantId),
      });
    },
  });
}

export interface ApiAnalyticsEventInput {
  name: string;
  path?: string;
  properties?: Record<string, string | number | boolean | null>;
}

export interface ApiAnalyticsSummary {
  windowDays: number;
  headlines: Record<
  | "papersMoved"
  | "stageChanges"
  | "submissionsLogged"
  | "accepted"
  | "rejected"
  | "revisionRequests"
  | "tasksCompleted"
  | "activeMembers",
  { current: number; previous: number }
  >;
  stageChangesByStage: Array<{
    stage: string;
    changes: number;
  }>;
  stageMovements: Array<{
    fromStage: string;
    toStage: string;
    papers: number;
  }>;
  pipelineNow: Array<{
    stage: string;
    papers: number;
    medianDays: number | null;
  }>;
  paperStatuses: Array<{ status: string; papers: number }>;
  submissions: {
    logged: number;
    accepted: number;
    rejected: number;
    withdrawn: number;
    acceptanceRate: number | null;
    medianDecisionDays: number | null;
    awaitingDecision: number;
    oldestAwaitingDays: number | null;
    journals: Array<{
      journal: string;
      submissions: number;
      accepted: number;
      rejected: number;
    }>;
  };
  currentlyWith: Array<{ holder: string; papers: number }>;
  work: {
    tasksCreated: number;
    tasksCompleted: number;
    overdueTasks: number;
    estimatedOpenHours: number;
    medianTaskCompletionDays: number | null;
    fundingByStatus: Array<{ status: string; applications: number }>;
    awardedByCurrency: Array<{ currency: string; amount: number }>;
    fundingDeadlines: number;
    conferencesAdded: number;
    conferencePaperLinks: number;
    conferenceDeadlines: number;
  };
  team: {
    registeredMembers: number;
    dailyActivity: Array<{
      day: string;
      activeMembers: number;
      pageVisits: number;
    }>;
    pages: Array<{
      page: string;
      visits: number;
      members: number;
      adoptionPercent: number;
    }>;
    members: Array<{
      userId: string;
      name: string;
      email: string;
      sessions: number;
      pageVisits: number;
      projectsAdded: number;
      papersAdded: number;
      tasksAdded: number;
      notesAdded: number;
      lastActive: string | null;
    }>;
  };
}

/**
 * Fire-and-forget: analytics must never disrupt the UI, so failures are
 * swallowed rather than surfaced through `isError`/`error`.
 */
export function useTrackEvent(tenantId: string) {
  const mutation = useMutation({
    mutationFn: (input: ApiAnalyticsEventInput) => {
      const body = withUsageContext(
        input,
        typeof window === "undefined" ? "/" : window.location.pathname,
        currentUsageSessionId(),
      );

      return apiJson<unknown>(
        `/api/v1/tenant/${encodeURIComponent(tenantId)}/analytics/events`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
    },
    retry: 0,
  });

  return (input: ApiAnalyticsEventInput) => {
    if (!trialAnalyticsEnabled || !tenantId) return;
    mutation.mutate(input, { onError: () => undefined });
  };
}

export function useAnalyticsSummary(
  tenantId: string,
  days?: number,
  enabled = true,
) {
  return useQuery({
    queryKey: [
      "api",
      "tenant",
      tenantId,
      "analytics",
      "summary",
      days ?? 30,
    ] as const,
    enabled: trialAnalyticsEnabled && Boolean(tenantId) && enabled,
    queryFn: async () =>
      responseData<ApiAnalyticsSummary>(
        await apiClient.GET("/api/v1/tenant/{tenantId}/analytics/summary", {
          params: { path: { tenantId }, query: days ? { days } : {} },
        }),
      ),
  });
}
