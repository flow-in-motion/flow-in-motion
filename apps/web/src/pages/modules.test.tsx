vi.mock("@/api/paper-time-tracking", () => import("@/test/paper-time-tracking-mock"));
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ModulesPage from "@/pages/modules";

type ModuleFixture = {
  id: string;
  displayId: string | null;
  tenantId: string;
  projectId: string | null;
  shortTitle: string | null;
  title: string | null;
  description: string | null;
  status: string | null;
  priority?: string | null;
  pipelineStage: string | null;
  dueDate: string | null;
  assignedToUserId: string | null;
  assignedToInvitationId?: string | null;
  assignedToDisplayName?: string | null;
  currentlyWithType?:
    "me" | "collaborator" | "journal" | "friendly_reviewer" | "others" | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  submittedToJournal?: string | null;
};

// A minimal reactive store standing in for react-query's cache subscription:
// mutating fixtures.modules in the real app always yields a fresh array from
// a refetch, which react-query then pushes to every subscribed component.
// Plain mock functions can't replicate that push, so components here
// subscribe via useSyncExternalStore and get notified on every mutation.
const store = vi.hoisted(() => {
  let modules: ModuleFixture[] = [];
  const listeners = new Set<() => void>();
  return {
    useMe: () => ({
      data: {
        id: "user-owner",
        displayName: "Avi Researcher",
        email: "owner@example.com",
      },
    }),
    getModules: () => modules,
    setModules: (next: ModuleFixture[]) => {
      modules = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});
const hookMocks = vi.hoisted(() => ({
  useModules: vi.fn(),
  useModulesOptions: vi.fn(),
  updateModule: vi.fn(),
  createPaperSubmission: vi.fn(),
  createdModuleInput: vi.fn(),
  createDraftInvitation: vi.fn(),
  useModuleCollaborators: vi.fn(),
  archiveModule: vi.fn(),
  currentlyWithCollaborators: [
    {
      id: "user:user-collaborator",
      userIds: ["user-collaborator"],
      invitationIds: [],
      displayName: "Sam Coauthor",
      affiliation: "Research Institute",
    },
    {
      id: "invitation:invite-draft",
      userIds: [],
      invitationIds: ["invite-draft"],
      displayName: "Dana Draft",
      affiliation: "Monash University",
    },
  ],
  pagination: {
    totalItems: 1,
    totalPages: 1,
  },
}));

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  stagesPending: false,
  projects: [] as Array<{
    id: string;
    userId: string;
    title: string;
  }>,
  tasks: [] as Array<{
    id: string;
    moduleId: string | null;
    status: string | null;
  }>,
  members: [
    {
      id: "membership-owner",
      userId: "user-owner",
      displayName: "Avi Researcher",
      email: "owner@example.com",
      role: "owner",
    },
  ],
  stageValues: [
    {
      id: "stage-1",
      tenantId: null,
      category: "module_pipeline_stage",
      value: "Concept & Ideation",
      sortOrder: 1,
      hidden: false,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "stage-2",
      tenantId: null,
      category: "module_pipeline_stage",
      value: "Literature Review",
      sortOrder: 2,
      hidden: false,
      createdAt: "",
      updatedAt: "",
    },
  ],
}));
vi.mock("@/api/client", () => ({
  apiClient: {
    POST: vi.fn().mockResolvedValue({
      data: {},
      error: undefined,
      response: new Response(),
    }),
  },
}));
vi.mock("@/api/time-tracking", () =>
  import("@/test/time-tracking-mock"),
);
vi.mock("@/api/hooks", async () => {
  const { useSyncExternalStore: useStore } = await import("react");
  return {
    useMyModuleArchiveImpact: () => ({
      data: { tasks: 3, notes: 2 },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    }),
    useMyModuleArchiveDestinations: () => ({
      data: [
        {
          id: "destination-paper",
          shortTitle: "Destination paper",
          title: null,
          displayId: "MOD-0099",
        },
      ],
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    }),
    useArchiveMyModuleWithOptions: () => ({
      mutateAsync: hookMocks.archiveModule,
      isPending: false,
    }),
    usePaperVenueSuggestions: () => ({
      data: { journals: [], conferences: [] },
      isPending: false,
    }),
    usePaperCurrentlyWithCollaborators: () => ({
      data: hookMocks.currentlyWithCollaborators,
      isLoading: false,
    }),
    useCurrentWorkspace: () => ({
      data: { id: fixtures.tenantId },
      isPending: false,
    }),
    useTrackEvent: () => vi.fn(),
    useMe: store.useMe,
    useMembers: () => ({
      data: {
        data: fixtures.members,
        meta: {
          page: 1,
          pageSize: 20,
          totalItems: fixtures.members.length,
          totalPages: 1,
        },
      },
      isPending: false,
    }),
    useProjects: () => ({
      data: {
        generalProject: {
          id: "project-general",
          displayId: "PRJ-0001",
          tenantId: fixtures.tenantId,
          userId: "user-owner",
          title: "General",
          description: null,
          researchArea: null,
          status: null,
          importance: null,
          scheduledFor: null,
          dueDate: null,
          totalBudget: null,
          targetJournals: null,
          archivedAt: null,
          role: "Owner",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        data: fixtures.projects,
        meta: {
          page: 1,
          pageSize: 20,
          totalItems: fixtures.projects.length,
          totalPages: 1,
        },
      },
      isPending: false,
      isError: false,
    }),
    useTasks: () => ({
      data: {
        data: fixtures.tasks,
        meta: {
          page: 1,
          pageSize: 20,
          totalItems: fixtures.tasks.length,
          totalPages: 1,
        },
      },
      isPending: false,
    }),
    useNotes: () => ({
      data: {
        data: [],
        meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
      },
      isPending: false,
    }),
    useUpdateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useUpdateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useModules: (
      tenantId: string,
      projectId?: string,
      page = 1,
      _enabled = true,
      options?: Record<string, unknown>,
    ) => {
      void _enabled;
      hookMocks.useModules(tenantId, projectId, page);
      hookMocks.useModulesOptions(options);

      const moduleRows = useStore(store.subscribe, store.getModules);
      // Like the API, name each paper's project.
      const projectTitles = new Map<string, string>([
        ["project-general", "General"],
        ...fixtures.projects.map(
          (project): [string, string] => [project.id, project.title],
        ),
      ]);

      return {
        data: {
          data: moduleRows.map((module) => ({
            ...module,
            projectLabel: module.projectId
              ? (projectTitles.get(module.projectId) ?? "Unknown project")
              : "Independent paper",
          })),
          meta: {
            page,
            pageSize: 20,
            totalItems: hookMocks.pagination.totalItems,
            totalPages: hookMocks.pagination.totalPages,
          },
        },
        isPending: false,
        isFetching: false,
        isError: false,
        error: undefined,
        refetch: vi.fn(),
      };
    },
    useEnumValues: (category: string) => ({
      data:
        category === "project_role"
          ? [{ id: "role-owner", value: "Owner" }]
          : [],
    }),
    useModulePipelineStagePool: () => ({
      data: fixtures.stagesPending ? undefined : fixtures.stageValues,
      isPending: fixtures.stagesPending,
      isError: false,
    }),
    useCreateModule: () => ({
      mutateAsync: vi.fn(async (input: Record<string, unknown>) => {
        hookMocks.createdModuleInput(input);
        const modules = store.getModules();
        const module: ModuleFixture = {
          id: `module-${modules.length + 1}`,
          displayId: `MOD-${String(modules.length + 1).padStart(3, "0")}`,
          tenantId: fixtures.tenantId,
          projectId: (input.projectId as string | undefined) ?? null,
          shortTitle: (input.shortTitle as string | undefined) ?? null,
          title: (input.title as string | undefined) ?? null,
          description: (input.description as string | undefined) ?? null,
          status: (input.status as string | undefined) ?? "Active",
          priority: (input.priority as string | undefined) ?? null,
          pipelineStage: (input.pipelineStage as string | undefined) ?? null,
          dueDate: (input.dueDate as string | undefined) ?? null,
          assignedToUserId:
            (input.assignedToUserId as string | undefined) ?? null,
          archivedAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
        store.setModules([...modules, module]);
        return module;
      }),
    }),
    useUpdateModule: () => ({
      mutateAsync: hookMocks.updateModule,
      isPending: false,
    }),
    useCreatePaperSubmission: () => ({
      mutateAsync: hookMocks.createPaperSubmission,
      isPending: false,
    }),
    useArchiveModule: () => ({
      mutateAsync: vi.fn(async (moduleId: string) => {
        store.setModules(
          store.getModules().filter((item) => item.id !== moduleId),
        );
      }),
    }),
    useModuleCollaboratorContacts: (
      tenantId: string,
      moduleId: string,
      enabled: boolean,
    ) => {
      hookMocks.useModuleCollaborators(tenantId, moduleId, enabled);
      return {
        data: [
          {
            id: "user:user-owner",
            userId: "user-owner",
            invitationId: null,
            displayName: "Avi Researcher",
            affiliation: null,
          },
          {
            id: "invitation:invite-draft",
            userId: null,
            invitationId: "invite-draft",
            displayName: "Dana Draft",
            affiliation: "Monash University",
          },
        ],
        isPending: false,
      };
    },
    useRemoveModuleCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
    useCollaboratorInvitations: () => ({
      data: [],
      isPending: false,
      isError: false,
    }),
    useCreateDraftInvitation: () => ({
      mutateAsync: vi.fn(),
      isPending: false,
      isError: false,
    }),
    useSendInvitation: () => ({
      mutateAsync: vi.fn(),
      isPending: false,
      isError: false,
    }),
    useRevokeCollaboratorInvitation: () => ({
      mutate: vi.fn(),
      isPending: false,
      isError: false,
    }),
    useUserSearch: () => ({ data: [], isPending: false, isError: false }),
    createDraftInvitation: hookMocks.createDraftInvitation,
  };
});

/** Clicks Next in the new paper modal until the named step is showing. */
function goToPaperStep(title: string) {
  for (
    let clicks = 0;
    clicks < 6 && !screen.queryByRole("heading", { name: title });
    clicks += 1
  ) {
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
  }
  expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
}

describe("ModulesPage", () => {
  beforeEach(() => {
    hookMocks.archiveModule.mockReset();
    hookMocks.archiveModule.mockImplementation(
      ({ moduleId }: { moduleId: string }) => {
        const module = store
          .getModules()
          .find((item) => item.id === moduleId);

        store.setModules(
          store.getModules().filter((item) => item.id !== moduleId),
        );

        return Promise.resolve({ module, warning: "14 days" });
      },
    );
    window.sessionStorage.clear();
    store.setModules([
      {
        id: "module-1",
        displayId: "MOD-001",
        tenantId: fixtures.tenantId,
        projectId: null,
        shortTitle: "Literature synthesis",
        title: "Literature synthesis",
        description: "",
        status: "Active",
        pipelineStage: "Concept & Ideation",
        dueDate: "2026-09-15",
        assignedToUserId: null,
        currentlyWithType: "me",
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    fixtures.projects = [];
    fixtures.tasks = [];
    fixtures.stagesPending = false;
    hookMocks.useModules.mockClear();
    hookMocks.useModulesOptions.mockClear();
    hookMocks.updateModule.mockReset();
    hookMocks.createDraftInvitation.mockReset();
    hookMocks.createdModuleInput.mockReset();
    hookMocks.useModuleCollaborators.mockClear();
    hookMocks.updateModule.mockImplementation(
      async ({
        moduleId,
        input,
      }: {
        moduleId: string;
        input: Record<string, unknown>;
      }) => {
        const updated = store
          .getModules()
          .map((item) => (item.id === moduleId ? { ...item, ...input } : item));
        store.setModules(updated);
        return updated.find((item) => item.id === moduleId);
      },
    );
    hookMocks.pagination.totalItems = 1;
    hookMocks.pagination.totalPages = 1;
  });
  it.each<{
    count: number;
    current: string | null;
    hidden: number[];
    expected: number;
  }>([
    { count: 10, current: "Stage 3", hidden: [], expected: 30 },
    { count: 10, current: "Stage 3", hidden: [1, 2, 8, 9, 10], expected: 20 },
    { count: 10, current: "Stage 10", hidden: [1, 2], expected: 100 },
    { count: 1, current: "Stage 1", hidden: [], expected: 100 },
    { count: 0, current: null, hidden: [], expected: 0 },
    { count: 3, current: "Stage 2", hidden: [2], expected: 0 },
  ])(
    "uses selected stages for progress: $current, $expected%",
    ({ count, current, hidden, expected }) => {
      const originalStages = fixtures.stageValues;
      try {
        fixtures.stageValues = Array.from({ length: count }, (_, index) => ({
          ...originalStages[0],
          id: `stage-${index + 1}`,
          value: `Stage ${index + 1}`,
          sortOrder: index + 1,
          hidden: hidden.includes(index + 1),
        })).reverse();
        store.setModules(
          store
            .getModules()
            .map((module) => ({ ...module, pipelineStage: current })),
        );
        render(
          <MemoryRouter>
            <ModulesPage />
          </MemoryRouter>,
        );

        const percentage = screen.getByText(`${expected}%`);
        expect(
          percentage.parentElement?.querySelector(".bg-primary"),
        ).toHaveStyle({ width: `${expected}%` });
      } finally {
        fixtures.stageValues = originalStages;
      }
    },
  );

  it.each(["Submitted, Under Review", "Revisions"])(
    "shows the active submitted journal in %s",
    (stage) => {
      store.setModules(
        store.getModules().map((paper) => ({
          ...paper,
          pipelineStage: stage,
          submittedToJournal: "Nature Communications",
        })),
      );

      render(
        <MemoryRouter>
          <ModulesPage />
        </MemoryRouter>,
      );

      expect(
        screen.getByRole("button", { name: "Sort by Submitted to" }),
      ).toBeInTheDocument();
      expect(screen.getByText("Nature Communications")).toBeInTheDocument();
    },
  );

  it("shows when an under-review paper has no active submission logged", () => {
    store.setModules(
      store.getModules().map((paper) => ({
        ...paper,
        pipelineStage: "Submitted, Under Review",
        submittedToJournal: null,
      })),
    );

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByText("No active submission logged"),
    ).toBeInTheDocument();
  });

  it("does not add a missing-submission prompt to a revision without an active journal", () => {
    store.setModules(
      store.getModules().map((paper) => ({
        ...paper,
        pipelineStage: "Revisions",
        submittedToJournal: null,
      })),
    );
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );
    expect(
      screen.queryByText("No active submission logged"),
    ).not.toBeInTheDocument();
  });

  it("hides the submitted journal outside the submitted stage", () => {
    store.setModules(
      store.getModules().map((paper) => ({
        ...paper,
        pipelineStage: "Literature Review",
        submittedToJournal: "Nature Communications",
      })),
    );

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(
      screen.queryByText("Nature Communications"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("No active submission logged"),
    ).not.toBeInTheDocument();
  });

  it("deletes a paper from the list through the linked-work dialog", async () => {
    const paper = store.getModules()[0]!;

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    const title = paper.shortTitle || paper.title || "Untitled paper";

    fireEvent.click(
      screen.getByRole("button", { name: `Delete ${title}` }),
    );

    const dialog = within(await screen.findByRole("dialog"));

    expect(
      dialog.getByText(/3 tasks and 2 notes are linked/),
    ).toBeInTheDocument();

    expect(hookMocks.archiveModule).not.toHaveBeenCalled();

    fireEvent.click(
      dialog.getByRole("button", { name: "Delete Paper" }),
    );

    await waitFor(() =>
      expect(hookMocks.archiveModule).toHaveBeenCalledWith({
        moduleId: paper.id,
        mode: "archive_contents",
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    expect(
      screen.queryByRole("button", { name: `Delete ${title}` }),
    ).not.toBeInTheDocument();
  });

  it("moves linked work to the selected paper before deleting from the list", async () => {
    const paper = store.getModules()[0]!;

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    const title = paper.shortTitle || paper.title || "Untitled paper";

    fireEvent.click(
      screen.getByRole("button", { name: `Delete ${title}` }),
    );

    const dialog = within(await screen.findByRole("dialog"));

    fireEvent.click(
      dialog.getByRole("radio", {
        name: /Move linked work, then delete paper/,
      }),
    );

    expect(
      dialog.getByRole("button", { name: "Delete Paper" }),
    ).toBeDisabled();

    fireEvent.change(dialog.getByPlaceholderText("Search papers…"), {
      target: { value: "Destination" },
    });

    fireEvent.click(
      dialog.getByRole("option", {
        name: /Destination paper/,
      }),
    );

    fireEvent.click(
      dialog.getByRole("button", { name: "Delete Paper" }),
    );

    await waitFor(() =>
      expect(hookMocks.archiveModule).toHaveBeenCalledWith({
        moduleId: paper.id,
        mode: "move_contents",
        destinationModuleId: "destination-paper",
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
  it("filters by a new paper status", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Filter by statuses" }),
      { key: "Enter" },
    );
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Proposed" }),
    );

    await waitFor(() =>
      expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({ statuses: ["Proposed"] }),
      ),
    );
  });
  it("restores paper search and status filters after returning", async () => {
    const first = render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("Search papers…"), {
      target: { value: "Literature" },
    });

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Filter by statuses" }),
      { key: "Enter" },
    );
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Stalled" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    await waitFor(() =>
      expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: "Literature",
          statuses: ["Stalled"],
        }),
      ),
    );

    first.unmount();

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(screen.getByPlaceholderText("Search papers…")).toHaveValue(
      "Literature",
    );

    await waitFor(() =>
      expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: "Literature",
          statuses: ["Stalled"],
        }),
      ),
    );

    fireEvent.keyDown(
      screen.getByRole("button", { name: /^Filter by statuses/ }),
      { key: "Enter" },
    );

    expect(
      screen.getByRole("menuitemcheckbox", { name: "Stalled" }),
    ).toHaveAttribute("aria-checked", "true");
  });

  it("updates progress when selected stages are reordered", () => {
    const originalStages = fixtures.stageValues;
    try {
      const { rerender } = render(
        <MemoryRouter>
          <ModulesPage />
        </MemoryRouter>,
      );
      expect(screen.getByText("50%")).toBeInTheDocument();

      fixtures.stageValues = originalStages.map((stage) => ({
        ...stage,
        sortOrder: 3 - stage.sortOrder,
      }));
      rerender(
        <MemoryRouter>
          <ModulesPage />
        </MemoryRouter>,
      );
      expect(screen.getByText("100%")).toBeInTheDocument();
    } finally {
      fixtures.stageValues = originalStages;
    }
  });

  it("describes Stage sorting alphabetically", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    const sort = screen.getByRole("button", { name: "Sort by Stage" });
    fireEvent.click(sort);
    expect(screen.getByText("A–Z")).toBeVisible();
    fireEvent.click(sort);
    expect(screen.getByText("Z–A")).toBeVisible();
    expect(screen.queryByText("A–Z")).not.toBeInTheDocument();
  });

  it("labels the paper date column as Next Action Date", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Next Action Date")).toBeInTheDocument();
  });

  it("changes a paper status directly from its list row", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change status for Literature synthesis",
      }),
    );
    for (const status of ["Proposed", "Parked", "Closed"]) {
      expect(screen.getByRole("option", { name: status })).toBeInTheDocument();
    }
    expect(
      screen.queryByRole("option", { name: "Review" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Parked" }));

    await waitFor(() =>
      expect(hookMocks.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { status: "Parked" },
      }),
    );
  });

  it("changes a paper stage directly from its list row", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change stage for Literature synthesis",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Literature Review" }));

    await waitFor(() =>
      expect(hookMocks.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { pipelineStage: "Literature Review" },
      }),
    );
  });

  it("asks for the submission when a paper is moved to Submitted, Under Review from the list", async () => {
    hookMocks.createPaperSubmission.mockReset();
    hookMocks.createPaperSubmission.mockResolvedValue({ id: "submission-1" });
    const originalStages = fixtures.stageValues;
    fixtures.stageValues = [
      ...originalStages,
      {
        ...originalStages[0],
        id: "stage-submitted",
        value: "Submitted, Under Review",
        sortOrder: 3,
      },
    ];
    try {
      render(
        <MemoryRouter>
          <ModulesPage />
        </MemoryRouter>,
      );

      fireEvent.click(
        screen.getByRole("combobox", {
          name: "Change stage for Literature synthesis",
        }),
      );
      fireEvent.click(
        screen.getByRole("option", { name: "Submitted, Under Review" }),
      );

      const dialog = await screen.findByRole("dialog", {
        name: "Where was this paper submitted?",
      });
      expect(hookMocks.updateModule).not.toHaveBeenCalled();
      fireEvent.change(
        within(dialog).getByRole("textbox", { name: /Journal \/ venue/ }),
        { target: { value: "Nature Communications" } },
      );
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Save and move paper" }),
      );

      await waitFor(() =>
        expect(hookMocks.updateModule).toHaveBeenCalledWith({
          moduleId: "module-1",
          input: {
            pipelineStage: "Submitted, Under Review",
            currentlyWithType: "journal",
            assignedToUserId: null,
            assignedToInvitationId: null,
          },
        }),
      );
      expect(hookMocks.createPaperSubmission).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: expect.objectContaining({
          journalName: "Nature Communications",
          status: "Submitted",
        }),
      });
      expect(
        await screen.findByText("Paper submitted — congratulations!"),
      ).toBeInTheDocument();
    } finally {
      fixtures.stageValues = originalStages;
    }
  });

  it("keeps a paper's stage when the submission form is cancelled from the list", async () => {
    hookMocks.createPaperSubmission.mockReset();
    const originalStages = fixtures.stageValues;
    fixtures.stageValues = [
      ...originalStages,
      {
        ...originalStages[0],
        id: "stage-submitted",
        value: "Submitted, Under Review",
        sortOrder: 3,
      },
    ];
    try {
      render(
        <MemoryRouter>
          <ModulesPage />
        </MemoryRouter>,
      );

      const stage = screen.getByRole("combobox", {
        name: "Change stage for Literature synthesis",
      });
      const before = stage.textContent;
      fireEvent.click(stage);
      fireEvent.click(
        screen.getByRole("option", { name: "Submitted, Under Review" }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Where was this paper submitted?",
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(stage.textContent).toBe(before));
      expect(hookMocks.updateModule).not.toHaveBeenCalled();
      expect(hookMocks.createPaperSubmission).not.toHaveBeenCalled();
    } finally {
      fixtures.stageValues = originalStages;
    }
  });

  it("requests the next modules page when Next is clicked", () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(hookMocks.useModules).toHaveBeenCalledWith(
      fixtures.tenantId,
      undefined,
      1,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(hookMocks.useModules).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      undefined,
      2,
    );

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });

  it("shows General for a paper assigned to the General project", () => {
    store.setModules(
      store.getModules().map((module) => ({
        ...module,
        projectId: "project-general",
      })),
    );

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("General")).toBeInTheDocument();
    expect(screen.queryByText("Unknown project")).not.toBeInTheDocument();
  });

  it("keeps Add paper short by showing one step at a time", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));

    const shortTitle = screen.getByRole("textbox", { name: /Short title/ });
    const formalTitle = screen.getByRole("textbox", { name: /Formal title/ });
    expect(
      screen.getByRole("textbox", { name: /Description/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Abstract/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Status and planning" }),
    ).not.toBeInTheDocument();
    expect(shortTitle).toBeRequired();
    expect(formalTitle).not.toBeRequired();

    fireEvent.change(shortTitle, { target: { value: "Short paper" } });
    goToPaperStep("Status and planning");
    expect(
      screen.getByText("Stage, status, priority and dates"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: /Short title/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Pipeline stage").parentElement).not.toHaveTextContent("*");
  });

  it("waits for stages and sends the first visible stage when none is chosen", async () => {
    fixtures.stagesPending = true;
    const page = (
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>
    );
    const view = render(page);
    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Paper with delayed stages" },
    });
    goToPaperStep("Status and planning");

    const create = screen.getByRole("button", { name: "Create Paper" });
    expect(create).toBeDisabled();
    fireEvent.submit(create.closest("form")!);
    expect(hookMocks.createdModuleInput).not.toHaveBeenCalled();

    fixtures.stagesPending = false;
    view.rerender(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );
    expect(create).toBeEnabled();
    fireEvent.click(create);

    await waitFor(() =>
      expect(hookMocks.createdModuleInput).toHaveBeenCalledWith(
        expect.objectContaining({
          shortTitle: "Paper with delayed stages",
          pipelineStage: "Concept & Ideation",
        }),
      ),
    );
  });

  it("does not create a paper when Enter is pressed in the link search", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Unsaved paper" },
    });
    goToPaperStep("Connect to existing work");
    const search = screen.getByPlaceholderText("Search tasks by title");
    fireEvent.change(search, { target: { value: "Task" } });

    // The test DOM does not implicitly submit forms on Enter. Verify that
    // the key's default action is cancelled as it would be in the browser.
    expect(fireEvent.keyDown(search, { key: "Enter" })).toBe(false);
    expect(hookMocks.createdModuleInput).not.toHaveBeenCalled();
  });

  it("creates an independent module and shows it in the table", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    expect(
      screen.getByRole("textbox", { name: /Description/ }),
    ).not.toBeRequired();
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Independent literature synthesis" },
    });
    goToPaperStep("Status and planning");
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: /Pipeline stage/ }),
      ).toHaveTextContent("Concept & Ideation"),
    );
    expect(
      screen.getByRole("combobox", { name: "Priority" }),
    ).toHaveTextContent("Medium");
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));

    await waitFor(() =>
      expect(
        screen.getByText("Independent literature synthesis"),
      ).toBeInTheDocument(),
    );
    expect(screen.getAllByText("Independent paper").length).toBeGreaterThan(0);
    // Independent papers no longer go into the General project.
    expect(store.getModules().at(-1)?.projectId).toBeNull();
    expect(screen.getAllByText("Concept & Ideation").length).toBeGreaterThan(0);
    expect(screen.getByText("Medium")).toBeInTheDocument();
    expect(hookMocks.createDraftInvitation).not.toHaveBeenCalled();
  });

  it("keeps optional publication and file data when moving between steps", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Grouped paper" },
    });
    goToPaperStep("Publication targets");
    const journal = screen.getByRole("combobox", { name: "Target journals" });
    fireEvent.change(journal, { target: { value: "Example Journal" } });
    fireEvent.keyDown(journal, { key: "Enter" });
    // Enter adds the journal; it doesn't move to the next step.
    expect(
      screen.getByRole("heading", { name: "Publication targets" }),
    ).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("textbox", {
        name: "Publisher for Example Journal (optional)",
      }),
      { target: { value: "Example Publisher" } },
    );
    goToPaperStep("Links and files");
    fireEvent.change(
      screen.getByRole("textbox", { name: "Manuscript URL (optional)" }),
      { target: { value: "https://example.org/manuscript" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("heading", { name: "Publication targets" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", {
        name: "Publisher for Example Journal (optional)",
      }),
    ).toHaveValue("Example Publisher");
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));
    await waitFor(() =>
      expect(hookMocks.createdModuleInput).toHaveBeenCalledWith(
        expect.objectContaining({
          targetJournal: "Example Journal",
          manuscriptUrl: "https://example.org/manuscript",
          journalPublishers: [
            { journalName: "Example Journal", publisher: "Example Publisher" },
          ],
        }),
      ),
    );
    expect(hookMocks.createDraftInvitation).not.toHaveBeenCalled();
  });

  it("saves separate working and next action dates from the same day/month/year format", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Scheduled paper" },
    });
    goToPaperStep("Status and planning");
    const nextAction = screen.getByLabelText("Next Action Date");
    const working = screen.getByLabelText("Working date (optional)");
    expect(nextAction).toHaveAttribute("placeholder", "DD/MM/YYYY");
    expect(working).toHaveAttribute("placeholder", "DD/MM/YYYY");
    fireEvent.change(nextAction, { target: { value: "08/12/2026" } });
    fireEvent.change(working, { target: { value: "11/12/2026" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));
    await waitFor(() =>
      expect(hookMocks.createdModuleInput).toHaveBeenCalledWith(
        expect.objectContaining({
          dueDate: "2026-12-08",
          workingDate: "2026-12-11",
        }),
      ),
    );
  });

  it("returns to the step with an invalid file URL before saving", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Invalid link paper" },
    });
    goToPaperStep("Links and files");
    const url = screen.getByRole("textbox", {
      name: "Manuscript URL (optional)",
    });
    fireEvent.change(url, { target: { value: "not-a-url" } });
    // Next won't leave a step with an invalid field.
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("heading", { name: "Links and files" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("heading", { name: "Status and planning" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));
    expect(url).toBeInvalid();
    expect(
      await screen.findByRole("heading", { name: "Links and files" }),
    ).toBeInTheDocument();
    expect(hookMocks.createdModuleInput).not.toHaveBeenCalled();
  });
  it("includes an optional Next Action Date in the module form", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Dated paper" },
    });
    goToPaperStep("Status and planning");
    const dueDate = screen.getByRole("textbox", {
      name: /^Next action date$/i,
    });
    expect(dueDate).toHaveAttribute("placeholder", "DD/MM/YYYY");
    expect(dueDate).not.toBeRequired();
  });

  it("routes editing to the module page", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", { name: "Edit Literature synthesis" }),
    ).toHaveAttribute("href", "/modules/module-1?edit=true");
  });

  it("allows a module to be linked to a project", async () => {
    fixtures.projects = [
      { id: "project-1", userId: "user-owner", title: "Genome Project" },
    ];
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Linked paper" },
    });
    goToPaperStep("Connect to existing work");

    const projectSearch = screen.getByPlaceholderText(
      "Search projects by title",
    );
    fireEvent.click(projectSearch);
    fireEvent.click(await screen.findByText("Genome Project"));

    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));

    await waitFor(() =>
      expect(screen.getByText("Linked paper")).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("link", { name: "Genome Project" }),
    ).toBeInTheDocument();
  });

  it("creates an independent paper even after the project is cleared", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "No project at all" },
    });
    goToPaperStep("Connect to existing work");
    fireEvent.click(
      screen.getByRole("button", { name: /Remove Independent paper/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));

    await waitFor(() =>
      expect(screen.getByText("No project at all")).toBeInTheDocument(),
    );
    expect(store.getModules().at(-1)?.projectId).toBeNull();
  });

  it("still lets a paper be put in the existing General project", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Paper in General" },
    });
    goToPaperStep("Connect to existing work");
    fireEvent.click(screen.getByPlaceholderText("Search projects by title"));
    fireEvent.click(await screen.findByText("General project"));
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));

    await waitFor(() =>
      expect(screen.getByText("Paper in General")).toBeInTheDocument(),
    );
    expect(store.getModules().at(-1)?.projectId).toBe("project-general");
  });

  it("keeps collaborator management inside the paper edit page", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", {
        name: "Manage collaborators for Literature synthesis",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Edit Literature synthesis" }),
    ).toHaveAttribute("href", "/modules/module-1?edit=true");
  });

  it("filters by multiple statuses and stages before pagination", async () => {
    const originalStages = fixtures.stageValues;
    fixtures.stageValues = [
      ...originalStages,
      {
        ...originalStages[0],
        id: "stage-3",
        value: "Submitted, Under Review",
        sortOrder: 3,
      },
    ];
    store.setModules([
      {
        ...store.getModules()[0],
        status: "Complete",
        pipelineStage: "Literature Review",
      },
      {
        id: "module-2",
        displayId: "MOD-002",
        tenantId: fixtures.tenantId,
        projectId: null,
        shortTitle: "Stalled concept paper",
        title: "Stalled concept paper",
        description: "",
        status: "Stalled",
        pipelineStage: "Concept & Ideation",
        dueDate: null,
        assignedToUserId: null,
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "module-3",
        displayId: "MOD-003",
        tenantId: fixtures.tenantId,
        projectId: null,
        shortTitle: "Review literature paper",
        title: "Review literature paper",
        description: "",
        status: "Review",
        pipelineStage: "Literature Review",
        dueDate: null,
        assignedToUserId: null,
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "module-4",
        displayId: "MOD-004",
        tenantId: fixtures.tenantId,
        projectId: null,
        shortTitle: "Stalled submitted paper",
        title: "Stalled submitted paper",
        description: "",
        status: "Stalled",
        pipelineStage: "Submitted, Under Review",
        dueDate: null,
        assignedToUserId: null,
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    try {
      render(
        <MemoryRouter>
          <ModulesPage />
        </MemoryRouter>,
      );

      fireEvent.keyDown(
        screen.getByRole("button", { name: "Filter by statuses" }),
        { key: "Enter" },
      );
      fireEvent.click(
        screen.getByRole("menuitemcheckbox", { name: "Complete" }),
      );
      fireEvent.click(
        screen.getByRole("menuitemcheckbox", { name: "Stalled" }),
      );
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      await waitFor(() =>
        expect(screen.queryByRole("menu")).not.toBeInTheDocument(),
      );

      fireEvent.keyDown(
        screen.getByRole("button", { name: "Filter by stages" }),
        { key: "Enter" },
      );
      fireEvent.click(
        screen.getByRole("menuitemcheckbox", { name: "Literature Review" }),
      );
      fireEvent.click(
        screen.getByRole("menuitemcheckbox", { name: "Concept & Ideation" }),
      );
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

      expect(
        screen.getByRole("button", { name: /^Filter by statuses/ }),
      ).toHaveTextContent("Status: Stalled, Complete");
      expect(
        screen.getByRole("button", { name: /^Filter by stages/ }),
      ).toHaveTextContent("Stage: Concept & Ideation, Literature Review");

      await waitFor(() =>
        expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
          expect.objectContaining({
            statuses: expect.arrayContaining(["Complete", "Stalled"]),
            stages: expect.arrayContaining([
              "Literature Review",
              "Concept & Ideation",
            ]),
          }),
        ),
      );
    } finally {
      fixtures.stageValues = originalStages;
    }
  });

  it("shows selected-stage progress even when linked task completion differs", () => {
    fixtures.tasks = [
      { id: "task-1", moduleId: "module-1", status: "Complete" },
      { id: "task-2", moduleId: "module-1", status: "To do" },
      { id: "task-3", moduleId: "module-1", status: "Complete" },
      { id: "task-4", moduleId: "module-1", status: "Complete" },
    ];
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: "Sort by Progress" }),
    ).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.queryByText("75%")).not.toBeInTheDocument();
  });

  it("asks the server to sort, toggling direction on repeated clicks", () => {
    store.setModules([
      {
        id: "module-1",
        displayId: "MOD-001",
        tenantId: fixtures.tenantId,
        projectId: null,
        shortTitle: "Charlie module",
        title: "Charlie module",
        description: "",
        status: "Active",
        pipelineStage: null,
        dueDate: null,
        assignedToUserId: null,
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "module-2",
        displayId: "MOD-002",
        tenantId: fixtures.tenantId,
        projectId: null,
        shortTitle: "Alpha module",
        title: "Alpha module",
        description: "",
        status: "Active",
        pipelineStage: null,
        dueDate: null,
        assignedToUserId: null,
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "module-3",
        displayId: "MOD-003",
        tenantId: fixtures.tenantId,
        projectId: null,
        shortTitle: "Bravo module",
        title: "Bravo module",
        description: "",
        status: "Active",
        pipelineStage: null,
        dueDate: null,
        assignedToUserId: null,
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    const titleOrder = () =>
      screen
        .getAllByRole("link")
        .map((el) => el.textContent)
        .filter((text): text is string =>
          ["Alpha module", "Bravo module", "Charlie module"].includes(
            text ?? "",
          ),
        );

    // Rows appear in the order the server returns them; the page no
    // longer re-sorts the loaded page.
    expect(titleOrder()).toEqual([
      "Charlie module",
      "Alpha module",
      "Bravo module",
    ]);
    expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortBy: "alphabetical", sortDirection: "asc" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Sort by Paper" }));
    expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortBy: "alphabetical", sortDirection: "desc" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Sort by Currently With" }));
    expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortBy: "currentlyWith", sortDirection: "asc" }),
    );
  });

  it("offers an Unassigned stage and sends it to the server", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Filter by stages" }),
      { key: "Enter" },
    );
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Unassigned" }),
    );

    await waitFor(() =>
      expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({ stages: ["Unassigned"] }),
      ),
    );
  });

  it("offers optional collaborator entry while creating a paper", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Shared paper" },
    });

    goToPaperStep("Status and planning");
    expect(
      screen.getByRole("combobox", { name: "Currently With" }),
    ).toHaveTextContent("Me");
    goToPaperStep("Collaborators");
    expect(screen.getByLabelText("Collaborator email")).not.toBeRequired();
  });

  it("saves an entered paper collaborator as an invitation draft", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Collaborative paper" },
    });
    goToPaperStep("Collaborators");
    fireEvent.change(screen.getByLabelText("Collaborator email"), {
      target: { value: "sam@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add collaborator" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));

    await waitFor(() =>
      expect(hookMocks.createDraftInvitation).toHaveBeenCalledWith(
        "module",
        fixtures.tenantId,
        "module-2",
        { email: "sam@example.com", name: undefined, affiliation: undefined },
      ),
    );
  });

  it("walks through the new paper steps with Next and Back", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    expect(
      screen.getByRole("heading", { name: "Paper details" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create Paper" }),
    ).not.toBeInTheDocument();

    // The short title is required, so Next stays on the first step without it.
    const shortTitle = screen.getByRole("textbox", { name: /Short title/ });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("heading", { name: "Paper details" }),
    ).toBeInTheDocument();
    expect(shortTitle).toBeInvalid();

    fireEvent.change(shortTitle, { target: { value: "Stepped paper" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("heading", { name: "Status and planning" }),
    ).toHaveFocus();
    expect(
      within(screen.getByRole("list", { name: "Progress" })).getAllByRole(
        "listitem",
      )[1],
    ).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create Paper" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("textbox", { name: /Short title/ }),
    ).toHaveValue("Stepped paper");

    goToPaperStep("Connect to existing work");
    expect(
      screen.getByRole("button", { name: "Create Paper" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Next" }),
    ).not.toBeInTheDocument();
    expect(hookMocks.createdModuleInput).not.toHaveBeenCalled();
  });

  it("moves to the next step when Enter is pressed in a text field", () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    const shortTitle = screen.getByRole("textbox", { name: /Short title/ });
    fireEvent.change(shortTitle, { target: { value: "Enter paper" } });
    fireEvent.keyDown(shortTitle, { key: "Enter" });

    expect(
      screen.getByRole("heading", { name: "Status and planning" }),
    ).toBeInTheDocument();
    expect(hookMocks.createdModuleInput).not.toHaveBeenCalled();
  });

  it("starts a new paper from the first step each time the modal opens", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Abandoned paper" },
    });
    goToPaperStep("Publication targets");
    fireEvent.keyDown(
      screen.getByRole("heading", { name: "Publication targets" }),
      { key: "Escape" },
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    expect(
      screen.getByRole("heading", { name: "Paper details" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: /Short title/ }),
    ).toHaveValue("");
    expect(hookMocks.createdModuleInput).not.toHaveBeenCalled();
  });

  it("updates Currently With directly from the paper list", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(hookMocks.useModuleCollaborators).toHaveBeenCalledWith(
      fixtures.tenantId,
      "module-1",
      false,
    );
    fireEvent.keyDown(
      screen.getByRole("combobox", {
        name: "Change Currently With for Literature synthesis",
      }),
      { key: "Enter" },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Journal" }));

    await waitFor(() =>
      expect(hookMocks.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: {
          currentlyWithType: "journal",
          assignedToUserId: null,
          assignedToInvitationId: null,
        },
      }),
    );
  });

  it("can assign Currently With to a saved collaborator contact", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(
      screen.getByRole("combobox", {
        name: "Change Currently With for Literature synthesis",
      }),
      { key: "Enter" },
    );
    const collaboratorsSubmenu = await screen.findByRole("menuitem", {
      name: /Collaborators\/Coauthors/,
    });
    fireEvent.focus(collaboratorsSubmenu);
    fireEvent.pointerMove(collaboratorsSubmenu, { pointerType: "mouse" });
    fireEvent.keyDown(collaboratorsSubmenu, { key: "ArrowRight" });
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /Dana Draft/ }),
    );

    await waitFor(() =>
      expect(hookMocks.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: {
          currentlyWithType: "collaborator",
          assignedToUserId: null,
          assignedToInvitationId: "invite-draft",
        },
      }),
    );
  });

  it("shows the saved collaborator name before opening the dropdown", () => {
    store.setModules([
      {
        ...store.getModules()[0],
        currentlyWithType: "collaborator",
        assignedToInvitationId: "invite-draft",
        assignedToDisplayName: "Dana Draft",
      },
    ]);

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("combobox", {
        name: "Change Currently With for Literature synthesis",
      }),
    ).toHaveTextContent("Dana Draft");
    expect(hookMocks.useModuleCollaborators).toHaveBeenCalledWith(
      fixtures.tenantId,
      "module-1",
      false,
    );
  });

  it("can assign Currently With to Others", async () => {
    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(
      screen.getByRole("combobox", {
        name: "Change Currently With for Literature synthesis",
      }),
      { key: "Enter" },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Others" }));

    await waitFor(() =>
      expect(hookMocks.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: {
          currentlyWithType: "others",
          assignedToUserId: null,
          assignedToInvitationId: null,
        },
      }),
    );
  });

  it("filters by multiple Currently With categories before pagination", async () => {
    store.setModules([
      {
        ...store.getModules()[0],
        currentlyWithType: "journal",
      },
      {
        ...store.getModules()[0],
        id: "module-2",
        displayId: "MOD-002",
        shortTitle: "Friendly review paper",
        title: "Friendly review paper",
        currentlyWithType: "friendly_reviewer",
      },
      {
        ...store.getModules()[0],
        id: "module-3",
        displayId: "MOD-003",
        shortTitle: "Paper with me",
        title: "Paper with me",
        currentlyWithType: "me",
      },
      {
        ...store.getModules()[0],
        id: "module-4",
        displayId: "MOD-004",
        shortTitle: "Paper with others",
        title: "Paper with others",
        currentlyWithType: "others",
      },
    ]);

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Filter by current holders" }),
      { key: "Enter" },
    );
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Journal" }));
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Friendly reviewer" }),
    );
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Others" }));

    await waitFor(() =>
      expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          currentlyWithTypes: expect.arrayContaining([
            "journal",
            "friendly_reviewer",
            "others",
          ]),
        }),
      ),
    );
  });

  it("filters by an individual collaborator before pagination", async () => {
    store.setModules([
      {
        ...store.getModules()[0],
        id: "module-sam",
        shortTitle: "Paper with Sam",
        title: "Paper with Sam",
        currentlyWithType: "collaborator",
        assignedToUserId: "user-collaborator",
      },
      {
        ...store.getModules()[0],
        id: "module-other",
        shortTitle: "Paper with another collaborator",
        title: "Paper with another collaborator",
        currentlyWithType: "collaborator",
        assignedToUserId: "user-other",
      },
    ]);

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Filter by current holders" }),
      { key: "Enter" },
    );
    const collaboratorsSubmenu = await screen.findByRole("menuitem", {
      name: /Collaborators\/Coauthors/,
    });
    fireEvent.focus(collaboratorsSubmenu);
    fireEvent.pointerMove(collaboratorsSubmenu, { pointerType: "mouse" });
    fireEvent.keyDown(collaboratorsSubmenu, { key: "ArrowRight" });
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: /Sam Coauthor/ }),
    );

    await waitFor(() =>
      expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          currentlyWithUserIds: ["user-collaborator"],
        }),
      ),
    );
  });

  it("filters by a saved collaborator contact before pagination", async () => {
    store.setModules([
      {
        ...store.getModules()[0],
        id: "module-dana",
        shortTitle: "Paper with Dana",
        title: "Paper with Dana",
        currentlyWithType: "collaborator",
        assignedToUserId: null,
        assignedToInvitationId: "invite-draft",
      },
    ]);

    render(
      <MemoryRouter>
        <ModulesPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Filter by current holders" }),
      { key: "Enter" },
    );
    const collaboratorsSubmenu = await screen.findByRole("menuitem", {
      name: /Collaborators\/Coauthors/,
    });
    fireEvent.focus(collaboratorsSubmenu);
    fireEvent.pointerMove(collaboratorsSubmenu, { pointerType: "mouse" });
    fireEvent.keyDown(collaboratorsSubmenu, { key: "ArrowRight" });
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: /Dana Draft/ }),
    );

    expect(screen.getByText("Paper with Dana")).toBeInTheDocument();
    await waitFor(() =>
      expect(hookMocks.useModulesOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          currentlyWithInvitationIds: ["invite-draft"],
        }),
      ),
    );
  });
});
