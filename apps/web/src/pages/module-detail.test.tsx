vi.mock("@/api/paper-time-tracking", () => import("@/test/paper-time-tracking-mock"));
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { useNotes, useTasks } from "@/api/hooks";
import ModuleDetailPage from "@/pages/module-detail";

interface FixtureTask {
  id: string;
  displayId: string;
  moduleId: string | null;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
}

const fixtures = vi.hoisted(() => ({
  taskRequests: vi.fn(),
  noteRequests: vi.fn(),
  updateModule: vi.fn(),
  archiveModule: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  updateNote: vi.fn(),
  createSubmission: vi.fn(),
  createPaperSubmission: vi.fn(),
  updateSubmission: vi.fn(),
  deleteSubmission: vi.fn(),
  collaborators: [
    {
      id: "collaborator-owner",
      tenantId: "workspace-1",
      userId: "user-owner",
      role: "Owner",
      displayName: "Avi Researcher",
      email: "owner@example.com",
      affiliation: "University of Melbourne",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "collaborator-editor",
      tenantId: "workspace-1",
      userId: "user-editor",
      role: "Editor",
      displayName: "Sam Lee",
      email: "sam@example.com",
      affiliation: "CSIRO",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  submissions: [] as Array<{
    id: string;
    tenantId: string;
    moduleId: string;
    createdBy: string;
    submittedDate: string;
    journalName: string;
    paperTitle?: string | null;
    journalPublisher?: string | null;
    status: string;
    revisionRounds: number | null;
    decisionDate: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
  }>,
  tasks: [
    {
      id: "task-1",
      displayId: "TSK-001",
      moduleId: "module-1",
      title: "Extract references",
      status: "To do",
      priority: "Medium",
      dueDate: null,
    },
    {
      id: "task-2",
      displayId: "TSK-002",
      moduleId: null,
      title: "Independent task",
      status: "To do",
      priority: "Medium",
      dueDate: null,
    },
    {
      id: "task-3",
      displayId: "TSK-003",
      moduleId: "module-2",
      title: "Task on another paper",
      status: "To do",
      priority: "Medium",
      dueDate: null,
    },
  ] as FixtureTask[],
  notes: [
    {
      id: "note-1",
      moduleId: "module-1",
      title: "Meeting notes",
      content: "Discussed scope",
      updatedAt: "2026-09-02T00:00:00.000Z",
      modulePinned: false,
    },
    {
      id: "note-2",
      moduleId: null as string | null,
      title: "Independent note",
      content: "Unrelated",
      updatedAt: "2026-09-01T00:00:00.000Z",
      modulePinned: false,
    },
    {
      id: "note-3",
      moduleId: "module-2",
      title: "Note on another paper",
      content: "Other paper work",
      updatedAt: "2026-09-01T00:00:00.000Z",
      modulePinned: false,
    },
  ],
  module: {
    id: "module-1",
    displayId: "MOD-001",
    tenantId: "workspace-1",
    projectId: null as string | null,
    shortTitle: "Literature synthesis",
    title: "Literature synthesis",
    description: null as string | null,
    abstract: null as string | null,
    targetJournal: null as string | null,
    backupJournal: null as string | null,
    targetConference: null as string | null,
    backupConference: null as string | null,
    tag: "Research Paper",
    status: "Active",
    priority: "High" as string | null,
    pipelineStage: "Concept",
    dueDate: "2026-09-15" as string | null,
    workingDate: null as string | null,
    plannedHours: null as string | null,
    manuscriptUrl: null as string | null,
    dataUrl: null as string | null,
    otherFilesUrl: null as string | null,
    journalPublishers: [] as { journalName: string; publisher: string }[],
    assignedToUserId: null as string | null,
    currentlyWithType: null as "me" | "journal" | null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  projects: [
    {
      id: "project-1",
      userId: "user-owner",
      title: "Genome Sequencing Study",
    },
    {
      id: "project-2",
      userId: "user-owner",
      title: "Protein Folding Analysis",
    },
  ],
  stages: [
    {
      id: "stage-1",
      tenantId: null,
      category: "module_pipeline_stage",
      value: "Concept",
      sortOrder: 1,
      hidden: false,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "stage-2",
      tenantId: null,
      category: "module_pipeline_stage",
      value: "Submitted, Under Review",
      sortOrder: 2,
      hidden: false,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "stage-3",
      tenantId: null,
      category: "module_pipeline_stage",
      value: "Publication",
      sortOrder: 3,
      hidden: false,
      createdAt: "",
      updatedAt: "",
    },
  ],
}));
vi.mock("@/api/time-tracking", () => import("@/test/time-tracking-mock"));
function mockLinkedItems<T extends { moduleId: string | null }>(
  items: T[],
  enabled: boolean,
  moduleId?: string,
) {
  return {
    isPending: !enabled,
    data: enabled
      ? { data: items.filter((item) => !moduleId || item.moduleId === moduleId) }
      : undefined,
  };
}

vi.mock("@/api/hooks", () => ({
  useModuleConferencePresentations: () => ({
    data: {
      canLogPresentation: false,
      data: [],
    },
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  usePresentationConferenceOptions: () => ({
    data: [],
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useSaveConferencePresentation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useDeleteConferencePresentation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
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
    mutateAsync: fixtures.archiveModule,
    isPending: false,
  }),
  useModule: () => ({ data: fixtures.module }),
  useModules: () => ({
    data: {
      data: [fixtures.module],
      meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
    },
    isFetching: false,
  }),
  usePaperVenueSuggestions: () => ({
    data: { journals: [], conferences: [] },
    isPending: false,
  }),
  useCurrentWorkspace: () => ({
    data: { id: "workspace-1" },
    isPending: false,
  }),
  useMe: () => ({
    data: {
      id: "user-owner",
      displayName: "Avi Researcher",
      email: "owner@example.com",
    },
  }),
  useMyModule: () => ({
    data: fixtures.module,
    isPending: false,
    isError: false,
    error: undefined,
    refetch: vi.fn(),
  }),
  useModulePipelineStagePool: () => ({
    data: fixtures.stages,
    isPending: false,
    isError: false,
  }),
  useUpdateMyModule: () => ({
    mutateAsync: fixtures.updateModule,
    isPending: false,
  }),
  useArchiveMyModule: () => ({
    mutateAsync: fixtures.archiveModule,
    isPending: false,
  }),
  useCreateTask: () => ({ mutateAsync: fixtures.createTask, isPending: false }),
  useUpdateTask: () => ({ mutateAsync: fixtures.updateTask, isPending: false }),
  useUpdateNote: () => ({ mutateAsync: fixtures.updateNote, isPending: false }),
  useModuleSubmissions: () => ({
    data: fixtures.submissions,
    isPending: false,
  }),
  useCreateModuleSubmission: () => ({
    mutateAsync: fixtures.createSubmission,
    isPending: false,
  }),
  useCreatePaperSubmission: () => ({
    mutateAsync: fixtures.createPaperSubmission,
    isPending: false,
  }),
  useUpdateModuleSubmission: () => ({
    mutateAsync: fixtures.updateSubmission,
    isPending: false,
  }),
  useDeleteModuleSubmission: () => ({
    mutateAsync: fixtures.deleteSubmission,
    isPending: false,
  }),
  useTrackEvent: () => vi.fn(),
  useTasks: (...args: Parameters<typeof useTasks>) => {
    fixtures.taskRequests(...args);
    const [, , , enabled = true, options] = args;
    return mockLinkedItems(fixtures.tasks, enabled, options?.moduleId);
  },
  useNotes: (...args: Parameters<typeof useNotes>) => {
    fixtures.noteRequests(...args);
    const [, , , enabled = true, options] = args;
    return mockLinkedItems(fixtures.notes, enabled, options?.moduleId);
  },
  useMembers: () => ({
    data: {
      data: [],
      meta: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
      },
    },
    isPending: false,
  }),
  useEnumValues: () => ({ data: [] }),
  useMyProject: (projectId: string) => ({
    data: fixtures.projects.find((project) => project.id === projectId),
    isError: false,
  }),
  useProjects: () => ({
    data: {
      generalProject: {
        id: "project-general",
        tenantId: "workspace-1",
        userId: "user-owner",
        title: "General",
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
  }),
  useModuleCollaborators: () => ({
    data: fixtures.collaborators,
    isPending: false,
  }),
  useModuleCollaboratorContacts: () => ({
    data: [
      ...fixtures.collaborators.map((collaborator) => ({
        id: `user:${collaborator.userId}`,
        userId: collaborator.userId,
        invitationId: null,
        displayName: collaborator.displayName,
        affiliation: collaborator.affiliation,
      })),
      {
        id: "invitation:draft-1",
        userId: null,
        invitationId: "draft-1",
        displayName: "Dana Draft",
        affiliation: "Monash University",
      },
    ],
    isPending: false,
  }),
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
}));

describe("ModuleDetailPage", () => {
  beforeEach(() => {
    fixtures.taskRequests.mockClear();
    fixtures.noteRequests.mockClear();
    fixtures.notes.forEach((note) => {
      note.modulePinned = false;
    });
    fixtures.module.title = "Literature synthesis";
    fixtures.module.dueDate = "2026-09-15";
    fixtures.module.workingDate = null;
    fixtures.module.plannedHours = null;
    fixtures.module.manuscriptUrl = null;
    fixtures.module.dataUrl = null;
    fixtures.module.otherFilesUrl = null;
    fixtures.module.journalPublishers = [];
    fixtures.module.status = "Active";
    fixtures.module.pipelineStage = "Concept";
    fixtures.module.priority = "High";
    fixtures.module.projectId = "project-general";
    fixtures.module.description = null;
    fixtures.module.abstract = null;
    fixtures.module.assignedToUserId = null;
    fixtures.module.currentlyWithType = null;
    fixtures.module.targetJournal = null;
    fixtures.module.backupJournal = null;
    fixtures.module.targetConference = null;
    fixtures.module.backupConference = null;
    fixtures.updateModule.mockReset();
    fixtures.updateModule.mockImplementation(
      async ({ input }: { input: Record<string, unknown> }) => {
        Object.assign(fixtures.module, input);
        return fixtures.module;
      },
    );
    fixtures.archiveModule.mockReset();
    fixtures.archiveModule.mockResolvedValue({ module: fixtures.module, warning: "" });
    fixtures.createTask.mockReset();
    fixtures.createTask.mockResolvedValue({ id: "task-new" });
    fixtures.updateTask.mockReset();
    fixtures.updateTask.mockResolvedValue(fixtures.tasks[0]);
    fixtures.updateNote.mockReset();
    fixtures.updateNote.mockResolvedValue(fixtures.notes[0]);
    fixtures.submissions = [];
    fixtures.createSubmission.mockReset();
    fixtures.createPaperSubmission.mockReset();
    fixtures.createSubmission.mockResolvedValue({ id: "submission-1" });
    fixtures.updateSubmission.mockReset();
    fixtures.updateSubmission.mockResolvedValue({ id: "submission-1" });
    fixtures.deleteSubmission.mockReset();
    fixtures.deleteSubmission.mockResolvedValue({
      message: "Submission deleted successfully",
    });
  });

  function nativeDateInputFor(textInputId: string) {
    const textInput = document.getElementById(textInputId)!;
    return textInput
      .closest(".relative")!
      .querySelector<HTMLInputElement>('input[type="date"]')!;
  }

  function renderPage() {
    render(
      <MemoryRouter initialEntries={["/modules/module-1"]}>
        <Routes>
          <Route path="modules/:moduleId" element={<ModuleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("shows the paper's stage when it is missing from the stage options", () => {
    // A recipient cannot load the owner's stages; an owner may have hidden it.
    fixtures.module.pipelineStage = "Data Analysis";
    renderPage();
    expect(
      screen.getByRole("combobox", {
        name: "Change pipeline stage for Literature synthesis",
      }),
    ).toHaveTextContent("Data Analysis");
  });

  it("requests only this paper's linked work without restricting it to the first 20 rows", () => {
    renderPage();
    expect(fixtures.taskRequests).toHaveBeenCalledWith(
      "workspace-1", undefined, 1, true, { moduleId: "module-1", pageSize: "all" },
    );
    expect(fixtures.noteRequests).toHaveBeenCalledWith(
      "workspace-1", undefined, 1, true, { moduleId: "module-1", pageSize: "all" },
    );
    for (const requests of [fixtures.taskRequests, fixtures.noteRequests]) {
      expect(requests).toHaveBeenCalledWith(
        "workspace-1", undefined, 1, false, { pageSize: "all" },
      );
    }
    expect(screen.queryByText("Independent task")).not.toBeInTheDocument();
    expect(screen.queryByText("Independent note")).not.toBeInTheDocument();
  });

  it("warns on refresh or close only while the edit has unsaved changes", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    const title = screen.getByRole("textbox", { name: "Formal title" });
    function refreshIsBlocked() {
      const event = new Event("beforeunload", { cancelable: true });
      fireEvent(window, event);
      return event.defaultPrevented;
    }

    expect(refreshIsBlocked()).toBe(false);
    fireEvent.change(title, { target: { value: "Unsaved title" } });
    expect(refreshIsBlocked()).toBe(true);
    fireEvent.change(title, { target: { value: "Literature synthesis" } });
    expect(refreshIsBlocked()).toBe(false);
    fireEvent.change(title, { target: { value: "Saved title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await screen.findByRole("button", { name: "Edit Paper" });
    expect(refreshIsBlocked()).toBe(false);
  });

  it("closes a clean Edit paper form without asking", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.getByRole("button", { name: "Edit Paper" })).toBeVisible();
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });

  it("keeps a dirty edit when Cancel is declined and discards it when accepted", () => {
    const confirm = vi.spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
      const title = screen.getByRole("textbox", { name: "Formal title" });
      fireEvent.change(title, { target: { value: "Unsaved title" } });

      const cancel = screen.getByRole("button", { name: "Cancel" });
      fireEvent.click(cancel);
      expect(title).toHaveValue("Unsaved title");
      fireEvent.click(cancel);
      expect(screen.getByRole("button", { name: "Edit Paper" })).toBeVisible();
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(fixtures.updateModule).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });

  it.each(["Back", "Papers navigation"])("confirms before leaving a dirty edit with %s", (control) => {
    const confirm = vi.spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      render(
        <MemoryRouter initialEntries={["/modules/module-1"]}>
          <Link to="/modules">Papers navigation</Link>
          <Routes>
            <Route path="/modules/:moduleId" element={<ModuleDetailPage />} />
            <Route path="/modules" element={<h1>Papers list</h1>} />
          </Routes>
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
      const title = screen.getByRole("textbox", { name: "Formal title" });
      fireEvent.change(title, { target: { value: "Unsaved title" } });

      const leave = screen.getByRole(control === "Back" ? "button" : "link", {
        name: control,
      });
      fireEvent.click(leave);
      expect(title).toHaveValue("Unsaved title");
      expect(screen.queryByRole("heading", { name: "Papers list" })).toBeNull();
      fireEvent.click(leave);
      expect(screen.getByRole("heading", { name: "Papers list" })).toBeVisible();
      expect(confirm).toHaveBeenCalledTimes(2);
    } finally {
      confirm.mockRestore();
    }
  });

  it("drops the approved draft when navigation reuses the paper detail page", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      render(
        <MemoryRouter initialEntries={["/modules/module-1"]}>
          <Link to="/modules/module-2">Another paper</Link>
          <Routes>
            <Route path="/modules/:moduleId" element={<ModuleDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
      fireEvent.change(screen.getByRole("textbox", { name: "Formal title" }), {
        target: { value: "First paper's draft" },
      });

      fireEvent.click(screen.getByRole("link", { name: "Another paper" }));

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: "Edit Paper" })).toBeVisible();
      expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    } finally {
      confirm.mockRestore();
    }
  });

  it("returns to Papers after deleting through the linked-work dialog", async () => {
    render(
      <MemoryRouter initialEntries={["/modules/module-1"]}>
        <Routes>
          <Route
            path="modules/:moduleId"
            element={<ModuleDetailPage />}
          />
          <Route path="modules" element={<h1>Papers list</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Delete Paper" }),
    );

    const dialog = within(await screen.findByRole("dialog"));

    expect(fixtures.archiveModule).not.toHaveBeenCalled();

    fireEvent.click(
      dialog.getByRole("button", { name: "Delete Paper" }),
    );

    await waitFor(() =>
      expect(fixtures.archiveModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        mode: "archive_contents",
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Papers list" }),
    ).toBeInTheDocument();
  });

  it("cancels paper deletion without sending an archive request", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete Paper" }),
    );

    const dialog = within(await screen.findByRole("dialog"));

    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    expect(fixtures.archiveModule).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Edit Paper" }),
    ).toBeInTheDocument();
  });

  it("keeps the deletion dialog open when archiving fails", async () => {
    fixtures.archiveModule.mockRejectedValueOnce(
      new Error("Unable to delete paper"),
    );

    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete Paper" }),
    );

    const dialog = within(await screen.findByRole("dialog"));

    fireEvent.click(
      dialog.getByRole("button", { name: "Delete Paper" }),
    );

    expect(
      await dialog.findByRole("alert"),
    ).toHaveTextContent("Unable to delete paper");

    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await waitFor(() =>
      expect(
        dialog.getByRole("button", { name: "Delete Paper" }),
      ).toBeEnabled(),
    );
  });

  it("accepts a typed next due date from the header", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Change next due date" }),
    );

    fireEvent.change(
      screen.getByRole("textbox", { name: "Next Due Date" }),
      { target: { value: "20/11/2026" } },
    );

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { dueDate: "2026-11-20" },
      }),
    );
  });

  it("changes the next due date from the header", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Change next due date" }),
    );

    expect(
      screen.getByRole("button", { name: "Choose next due date" }),
    ).toBeInTheDocument();

    fireEvent.change(nativeDateInputFor("header-module-due"), {
      target: { value: "2026-11-20" },
    });

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { dueDate: "2026-11-20" },
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    expect(
      screen.getByRole("button", { name: "Change next due date" }),
    ).toHaveTextContent("20/11/2026");
  });

  it("clears the next due date from the header", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Change next due date" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Clear next due date" }),
    );

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { dueDate: null },
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    expect(
      screen.getByRole("button", { name: "Change next due date" }),
    ).toHaveTextContent("—");
  });

  it("keeps the previous date and picker open when saving fails", async () => {
    fixtures.updateModule.mockRejectedValueOnce(
      new Error("Unable to update date"),
    );
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Change next due date" }),
    );
    fireEvent.change(nativeDateInputFor("header-module-due"), {
      target: { value: "2026-11-20" },
    });

    await waitFor(() =>
      expect(screen.getByRole("dialog"))
        .toHaveTextContent("Unable to update date"),
    );

    expect(
      screen.getByRole("textbox", { name: "Next Due Date" }),
    ).toHaveValue("15/09/2026");
  });

  it("shows and edits paper priority", async () => {
    renderPage();

    expect(screen.getByText("Priority")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Priority" }));
    fireEvent.click(screen.getByRole("option", { name: "Critical" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith(
        expect.objectContaining({
          moduleId: "module-1",
          input: expect.objectContaining({ priority: "Critical" }),
        }),
      ),
    );
  });

  it("sends null when saved optional text or the next action date is cleared", async () => {
    fixtures.module.description = "Saved description";
    fixtures.module.abstract = "Saved abstract";
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    for (const label of ["Formal title", "Description", "Abstract"]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: "" } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Clear next action date" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: expect.objectContaining({
          title: null,
          description: null,
          abstract: null,
          dueDate: null,
        }),
      }),
    );
  });

  it("does not resend an unchanged Me assignment when editing the title", async () => {
    fixtures.module.assignedToUserId = "user-editor";
    fixtures.module.currentlyWithType = "me";
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.change(screen.getByLabelText("Formal title"), {
      target: { value: "Revised title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(fixtures.updateModule).toHaveBeenCalledTimes(1));
    const { input } = fixtures.updateModule.mock.calls[0]![0];
    expect(input).toHaveProperty("title", "Revised title");
    for (const field of ["currentlyWithType", "assignedToUserId", "assignedToInvitationId"]) {
      expect(input).not.toHaveProperty(field);
    }
  });

  it("sends the assignment fields when Currently With is changed to Me", async () => {
    fixtures.module.currentlyWithType = "journal";
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Currently With" }), {
      key: "Enter",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Me" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: expect.objectContaining({
          currentlyWithType: "me",
          assignedToUserId: "user-owner",
          assignedToInvitationId: null,
        }),
      }),
    );
  });

  it("saves and clears paper planning, reference URLs and per-journal publishers without changing its deadline", async () => {
    fixtures.module.targetJournal = "Nature; PLOS ONE";
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.change(screen.getByLabelText(/Working date/), { target: { value: "2027-01-12" } });
    fireEvent.change(screen.getByLabelText(/Planned duration/), { target: { value: "1.5" } });
    fireEvent.change(screen.getByLabelText(/Manuscript URL/), { target: { value: "https://example.org/manuscript" } });
    fireEvent.change(screen.getByLabelText(/Data URL/), { target: { value: "https://example.org/data" } });
    fireEvent.change(screen.getByLabelText(/Other files URL/), { target: { value: "https://example.org/files" } });
    fireEvent.change(screen.getByLabelText(/Publisher for Nature /), { target: { value: "Springer Nature" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fixtures.updateModule).toHaveBeenCalledWith(expect.objectContaining({ input: expect.objectContaining({
      dueDate: "2026-09-15", workingDate: "2027-01-12", plannedHours: 1.5,
      manuscriptUrl: "https://example.org/manuscript", dataUrl: "https://example.org/data", otherFilesUrl: "https://example.org/files",
      journalPublishers: [{ journalName: "Nature", publisher: "Springer Nature" }],
    }) })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Paper" })).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Open manuscript" })).toHaveAttribute("href", "https://example.org/manuscript");
    expect(screen.getByText("1h 30m")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    for (const label of [/Working date/, /Planned duration/, /Manuscript URL/, /Data URL/, /Other files URL/, /Publisher for Nature /]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: "" } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fixtures.updateModule).toHaveBeenLastCalledWith(expect.objectContaining({ input: expect.objectContaining({
      dueDate: "2026-09-15", workingDate: null, plannedHours: null, manuscriptUrl: null, dataUrl: null, otherFilesUrl: null, journalPublishers: [],
    }) })));
  });

  it("saves a cleared journal or conference list when its last entry is removed", async () => {
    fixtures.module.targetJournal = "Nature Communications";
    fixtures.module.backupConference = "AOM; EGOS";
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Nature Communications" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove AOM" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith(
        expect.objectContaining({
          moduleId: "module-1",
          input: expect.objectContaining({
            targetJournal: "",
            backupJournal: "",
            targetConference: "",
            backupConference: "EGOS",
          }),
        }),
      ),
    );
  });

  it("asks for the submission when the edit form moves the paper into Submitted, Under Review", async () => {
    fixtures.createSubmission.mockResolvedValue({ id: "submission-1" });
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Pipeline stage" }));
    fireEvent.click(
      screen.getByRole("option", {
        name: "Submitted, Under Review",
      }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Where was this paper submitted?",
    });
    expect(
      within(dialog).getByText(/When you save the paper, it moves to/),
    ).toBeInTheDocument();
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: /Journal \/ venue/ }),
      { target: { value: "Nature Communications" } },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));

    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: "Pipeline stage" }),
      ).toHaveTextContent("Submitted, Under Review"),
    );
    expect(fixtures.createSubmission).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith(
        expect.objectContaining({
          moduleId: "module-1",
          input: expect.objectContaining({
            pipelineStage: "Submitted, Under Review",
            currentlyWithType: "journal",
            assignedToUserId: null,
            assignedToInvitationId: null,
          }),
        }),
      ),
    );
    await waitFor(() =>
      expect(fixtures.createSubmission).toHaveBeenCalledWith(
        expect.objectContaining({
          journalName: "Nature Communications",
          status: "Submitted",
          submittedDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
      ),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Paper submitted — congratulations!",
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Literature synthesis",
    );
    expect(screen.getByTestId("celebration-video")).toBeInTheDocument();
  });

  it("keeps the edit form's stage when the submission form is cancelled", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Pipeline stage" }));
    fireEvent.click(
      screen.getByRole("option", { name: "Submitted, Under Review" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Where was this paper submitted?",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    expect(
      screen.getByRole("combobox", { name: "Pipeline stage" }),
    ).toHaveTextContent("Concept");
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(fixtures.updateModule).toHaveBeenCalled());
    expect(fixtures.updateModule.mock.calls[0][0].input.pipelineStage).toBe(
      "Concept",
    );
    expect(fixtures.createSubmission).not.toHaveBeenCalled();
  });

  it("returns to whatever page linked into edit mode when editing is cancelled", () => {
    render(
      <MemoryRouter
        initialEntries={["/pipeline", "/modules/module-1?edit=true"]}
        initialIndex={1}
      >
        <Routes>
          <Route path="modules/:moduleId" element={<ModuleDetailPage />} />
          <Route path="pipeline" element={<h1>Pipeline</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(
      screen.getByRole("heading", { name: "Pipeline" }),
    ).toBeInTheDocument();
  });

  it("falls back to the read-only module view when there is no previous page to return to", () => {
    render(
      <MemoryRouter initialEntries={["/modules/module-1?edit=true"]}>
        <Routes>
          <Route path="modules/:moduleId" element={<ModuleDetailPage />} />
          <Route path="pipeline" element={<h1>Pipeline</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(
      screen.getByRole("button", { name: "Edit Paper" }),
    ).toBeInTheDocument();
  });

  it("allows the linked project to be changed inside Edit Paper", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    const projectSearch = screen.getByRole("combobox", {
      name: "Linked project",
    });
    fireEvent.click(projectSearch);
    fireEvent.click(
      screen.getByRole("option", { name: /Genome Sequencing Study/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith(
        expect.objectContaining({
          moduleId: "module-1",
          input: expect.objectContaining({ projectId: "project-1" }),
        }),
      ),
    );
  });


  it("groups Edit Paper into six collapsible sections without losing hidden field values", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name:"Edit Paper" }));
    const form = document.getElementById("edit-module-details-form")!;
    // Section 6 sits just after the form so its Tasks and Notes buttons never
    // submit it; count the six sections across the whole edit card.
    const sections = Array.from(
      form.parentElement!.querySelectorAll<HTMLDetailsElement>(
        'details[class*="group/paper-section"]',
      ),
    );
    expect(sections).toHaveLength(6);
    expect(form.contains(sections[5]!)).toBe(false);
    expect(sections[0]!.querySelector("details")?.textContent).toContain(
      "More details",
    );
    expect(sections.map(section=>section.querySelector("h3")?.textContent)).toEqual(["Paper details","Status and planning","Publication targets","Collaborators","Links and files","Connect to existing work"]);
    const statusSummary = screen
      .getByRole("heading", { name: "Status and planning" })
      .closest("summary")!;
    expect(within(statusSummary).getByText("Stage, status, priority and dates"))
      .toBeVisible();
    const collaboratorsSummary = screen
      .getByRole("heading", { name: "Collaborators" })
      .closest("summary")!;
    expect(within(collaboratorsSummary).getByText("Co-authors and contributors"))
      .toBeVisible();
    expect(sections.slice(0,2).every(section=>section.open)).toBe(true);
    expect(sections.slice(2).every(section=>!section.open)).toBe(true);
    const files=sections[4]!;
    fireEvent.click(files.querySelector("summary")!);
    fireEvent.change(screen.getByLabelText("Manuscript URL (optional)"),{target:{value:"https://example.org/paper"}});
    fireEvent.click(files.querySelector("summary")!);
    fireEvent.change(screen.getByLabelText("Formal title"),{target:{value:"Updated title"}});
    expect(files).not.toHaveAttribute("open");
    expect(screen.getByLabelText("Manuscript URL (optional)")).toHaveValue("https://example.org/paper");
    expect(form.querySelector("form")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Save Changes"}));
    await waitFor(()=>expect(fixtures.updateModule).toHaveBeenCalledWith(expect.objectContaining({input:expect.objectContaining({manuscriptUrl:"https://example.org/paper",title:"Updated title"})})));
  });
  it("keeps More details open when both saved text fields are cleared", () => {
    fixtures.module.description = "Saved description";
    fixtures.module.abstract = "Saved abstract";
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));

    const details = screen.getByText("More details").closest("details")!;
    expect(details).toHaveAttribute("open");
    fireEvent.change(within(details).getByLabelText("Description"), {
      target: { value: "" },
    });
    fireEvent.change(within(details).getByLabelText("Abstract"), {
      target: { value: "" },
    });
    expect(details).toHaveAttribute("open");
  });

  it("opens the linked Tasks dialog from the edit card without saving the paper", async () => {
    renderPage();

    expect(screen.getAllByRole("heading", { name: /^Tasks \(/ })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));

    const connect = screen
      .getByRole("heading", { name: "Connect to existing work" })
      .closest("details")!;
    fireEvent.click(connect.querySelector("summary")!);
    expect(connect).toHaveAttribute("open");
    const tasksHeadings = screen.getAllByRole("heading", { name: /^Tasks \(/ });
    expect(tasksHeadings).toHaveLength(1);
    expect(connect.contains(tasksHeadings[0]!)).toBe(true);
    const notesHeadings = screen.getAllByRole("heading", { name: /^Notes \(/ });
    expect(notesHeadings).toHaveLength(1);
    expect(connect.contains(notesHeadings[0]!)).toBe(true);
    expect(
      document.getElementById("edit-module-details-form")!.contains(connect),
    ).toBe(false);

    fireEvent.change(screen.getByLabelText("Formal title"), {
      target: { value: "Unsaved title" },
    });
    fireEvent.click(within(connect).getAllByRole("button", { name: "Link existing" })[0]!);

    expect(await screen.findByRole("dialog", { name: "Link existing tasks" })).toBeVisible();
    expect(fixtures.updateModule).not.toHaveBeenCalled();
  });

  it("also offers collaborator management inside Edit Paper", () => {
    renderPage();

    expect(
      screen.queryByRole("button", { name: "Add collaborator" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));

    expect(
      screen.getByRole("button", { name: "Add collaborator" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Collaborator email" }),
    ).toBeInTheDocument();
  });

  it("opens paper collaborators to the right for Currently With", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Edit Paper" }));
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Currently With" }),
      {
        key: "Enter",
      },
    );
    expect(screen.getByRole("menuitem", { name: "Me" })).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Journal" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Friendly reviewer" }),
    ).toBeInTheDocument();
    fireEvent.pointerMove(await screen.findByText("Collaborators/Coauthors"));

    const collaborator = await screen.findByText("Sam Lee");
    expect(collaborator).toBeInTheDocument();
    // The paper's collaborator list now shows the current user too, as the
    // project list does, so this test no longer checks that they are absent.
  });

  it("opens the Add task dialog pre-linked to this module and creates the task", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Task title/ }), {
      target: { value: "Draft outline" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Task" }));

    await waitFor(() =>
      expect(fixtures.createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Draft outline",
          moduleId: "module-1",
        }),
      ),
    );
  });

  it("links the Add note button to the daily notes composer pre-linked to this module", () => {
    renderPage();

    expect(screen.getByRole("link", { name: /Add note/ })).toHaveAttribute(
      "href",
      "/daily-notes?moduleId=module-1&new=true",
    );
  });

  it("shows the linked project in the top panel", () => {
    fixtures.module.projectId = "project-1";
    renderPage();

    expect(screen.getByText("Linked project")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Genome Sequencing Study" }),
    ).toHaveAttribute("href", "/projects/project-1");
  });

  it("unlinks a task from this module", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Unlink Extract references from this module",
      }),
    );

    await waitFor(() =>
      expect(fixtures.updateTask).toHaveBeenCalledWith({
        taskId: "task-1",
        input: { moduleId: null },
      }),
    );
  });

  it("unlinks a note from this module", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Unlink Meeting notes from this module",
      }),
    );

    await waitFor(() =>
      expect(fixtures.updateNote).toHaveBeenCalledWith({
        noteId: "note-1",
        input: { moduleId: null },
      }),
    );
  });

  it("links an existing task to this paper", async () => {
    renderPage();

    fireEvent.click(
      screen.getAllByRole("button", { name: "Link existing" })[0],
    );

    const searchInput = await screen.findByPlaceholderText(
      "Search tasks by title",
    );
    fireEvent.click(searchInput);
    const dialog = within(screen.getByRole("dialog", { name: "Link existing tasks" }));
    expect(await dialog.findByRole("option", {
      name: "Task on another paper Linked to another paper",
    })).toBeVisible();
    expect(dialog.queryByRole("option", { name: /Extract references/ })).toBeNull();
    expect(fixtures.taskRequests).toHaveBeenCalledWith(
      "workspace-1", undefined, 1, true, { pageSize: "all" },
    );
    expect(fixtures.noteRequests).not.toHaveBeenCalledWith(
      "workspace-1", undefined, 1, true, { pageSize: "all" },
    );
    fireEvent.click(dialog.getByRole("option", { name: "Independent task Unlinked" }));
    fireEvent.click(screen.getByRole("button", { name: "Link tasks" }));

    await waitFor(() =>
      expect(fixtures.updateTask).toHaveBeenCalledWith({
        taskId: "task-2",
        input: { moduleId: "module-1" },
      }),
    );
  });

  it("links an existing note to this paper", async () => {
    renderPage();

    fireEvent.click(
      screen.getAllByRole("button", { name: "Link existing" })[1],
    );

    const searchInput = await screen.findByPlaceholderText(
      "Search notes by title",
    );
    fireEvent.click(searchInput);
    const dialog = within(screen.getByRole("dialog", { name: "Link existing notes" }));
    expect(await dialog.findByRole("option", {
      name: "Note on another paper Linked to another paper",
    })).toBeVisible();
    expect(dialog.queryByRole("option", { name: /Meeting notes/ })).toBeNull();
    expect(fixtures.noteRequests).toHaveBeenCalledWith(
      "workspace-1", undefined, 1, true, { pageSize: "all" },
    );
    expect(fixtures.taskRequests).not.toHaveBeenCalledWith(
      "workspace-1", undefined, 1, true, { pageSize: "all" },
    );
    fireEvent.click(dialog.getByRole("option", { name: "Independent note Unlinked" }));
    fireEvent.click(screen.getByRole("button", { name: "Link notes" }));

    await waitFor(() =>
      expect(fixtures.updateNote).toHaveBeenCalledWith({
        noteId: "note-2",
        input: { moduleId: "module-1" },
      }),
    );
  });

  it("logs a new submission for this paper", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Log submission" }));

    fireEvent.change(nativeDateInputFor("submission-submitted-date"), {
      target: { value: "2026-03-01" },
    });
    fireEvent.change(
      screen.getByRole("textbox", { name: /Journal \/ venue/ }),
      {
        target: { value: "Nature Communications" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Save submission" }));

    await waitFor(() =>
      expect(fixtures.createSubmission).toHaveBeenCalledWith(
        expect.objectContaining({
          submittedDate: "2026-03-01",
          journalName: "Nature Communications",
          paperTitle: "Literature synthesis",
          status: "Submitted",
        }),
      ),
    );
  });

  function startNewSubmission(journalName = "Nature Communications") {
    fireEvent.click(screen.getByRole("button", { name: "Log submission" }));
    fireEvent.change(nativeDateInputFor("submission-submitted-date"), {
      target: { value: "2026-03-01" },
    });
    fireEvent.change(
      screen.getByRole("textbox", { name: /Journal \/ venue/ }),
      { target: { value: journalName } },
    );
  }

  it("moves the paper to Submitted, Under Review and celebrates when a submission is logged", async () => {
    renderPage();

    startNewSubmission();
    fireEvent.click(screen.getByRole("button", { name: "Save submission" }));

    await waitFor(() =>
      expect(fixtures.createSubmission).toHaveBeenCalledWith(
        expect.objectContaining({ status: "Submitted" }),
      ),
    );
    expect(fixtures.createSubmission).toHaveBeenCalledTimes(1);
    expect(fixtures.updateModule).not.toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Paper submitted — congratulations!",
    );
    expect(screen.getByTestId("celebration-video")).toBeInTheDocument();
  });

  it("celebrates a resubmission through the normal review flow", async () => {
    renderPage();

    startNewSubmission();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("combobox", { name: "Status" }));
    fireEvent.click(screen.getByRole("option", { name: "Resubmitted" }));
    fireEvent.click(screen.getByRole("button", { name: "Save submission" }));

    await waitFor(() => expect(fixtures.createSubmission).toHaveBeenCalledWith(
      expect.objectContaining({ status: "Resubmitted" }),
    ));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Paper submitted — congratulations!",
    );
  });

  it.each(["Rejected", "Revision requested"])("logs %s without a review celebration", async (status) => {
    renderPage();

    startNewSubmission();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Status" }));
    fireEvent.click(screen.getByRole("option", { name: status }));

    fireEvent.click(screen.getByRole("button", { name: "Save submission" }));

    await waitFor(() =>
      expect(fixtures.createSubmission).toHaveBeenCalledWith(
        expect.objectContaining({ status }),
      ),
    );
    expect(fixtures.updateModule).not.toHaveBeenCalled();
  });

  it("shows a save error when logging the submission fails", async () => {
    fixtures.createSubmission.mockRejectedValueOnce(new Error("Network error"));
    renderPage();

    startNewSubmission();
    fireEvent.click(screen.getByRole("button", { name: "Save submission" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Network error",
    );
    expect(fixtures.createSubmission).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByTestId("celebration-video")).not.toBeInTheDocument();
  });

  it("starts a new submission with the paper's current title, which can be changed", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Log submission" }));

    const titleField = screen.getByRole("textbox", {
      name: "Paper title (as submitted)",
    });
    expect(titleField).toHaveValue("Literature synthesis");

    fireEvent.change(titleField, {
      target: { value: "  A shorter title for this journal  " },
    });
    fireEvent.change(nativeDateInputFor("submission-submitted-date"), {
      target: { value: "2026-03-01" },
    });
    fireEvent.change(
      screen.getByRole("textbox", { name: /Journal \/ venue/ }),
      { target: { value: "PLOS ONE" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Save submission" }));

    await waitFor(() =>
      expect(fixtures.createSubmission).toHaveBeenCalledWith(
        expect.objectContaining({
          journalName: "PLOS ONE",
          paperTitle: "A shorter title for this journal",
        }),
      ),
    );
  });

  it("hides publisher and submitted title from history while preserving both in the editor", async () => {
    fixtures.submissions = [
      {
        id: "submission-1",
        tenantId: "workspace-1",
        moduleId: "module-1",
        createdBy: "user-owner",
        submittedDate: "2026-03-01",
        journalName: "Nature Communications",
        paperTitle: "An earlier working title",
        journalPublisher: "Springer Nature",
        status: "Submitted",
        revisionRounds: null,
        decisionDate: null,
        notes: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    renderPage();

    expect(screen.queryByText("“An earlier working title”")).not.toBeInTheDocument();
    expect(screen.queryByText(/Publisher: Springer Nature/)).not.toBeInTheDocument();
    expect(screen.queryByText("Springer Nature", { exact: true })).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit submission to Nature Communications",
      }),
    );
    const titleField = screen.getByRole("textbox", {
      name: "Paper title (as submitted)",
    });
    expect(titleField).toHaveValue("An earlier working title");
    expect(screen.getByRole("textbox", { name: "Journal publisher (optional)" })).toHaveValue("Springer Nature");

    fireEvent.change(titleField, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateSubmission).toHaveBeenCalledWith({
        submissionId: "submission-1",
        input: expect.objectContaining({ paperTitle: null, journalPublisher: "Springer Nature" }),
      }),
    );
  });

  it("previews long submission notes in three lines and expands each note independently without saving", () => {
    const originalHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get() { return this.id?.startsWith("submission-notes-") ? 600 : 0; },
    });
    try {
      fixtures.submissions = [1, 2].map((i) => ({
        id: `long-notes-${i}`, tenantId: "workspace-1", moduleId: "module-1", createdBy: "user-owner",
        submittedDate: "2026-09-10", journalName: `Journal ${i}`, status: "Revision requested",
        revisionRounds: 2, decisionDate: "2026-12-10", notes: `Reviewer ${i} comments. `.repeat(100).trim(),
        createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
      }));
      renderPage();
      const first = screen.getByText(fixtures.submissions[0].notes!);
      const second = screen.getByText(fixtures.submissions[1].notes!);
      expect(first).toHaveClass("line-clamp-3");
      expect(second).toHaveClass("line-clamp-3");
      const more = screen.getAllByRole("button", { name: "Read more" });
      expect(more[0]).toHaveAttribute("aria-controls", first.id);
      expect(more[0]).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(more[0]);
      expect(first).not.toHaveClass("line-clamp-3");
      expect(first.textContent).toBe(fixtures.submissions[0].notes);
      expect(second).toHaveClass("line-clamp-3");
      fireEvent.click(screen.getByRole("button", { name: "Show less" }));
      expect(first).toHaveClass("line-clamp-3");
      expect(fixtures.updateSubmission).not.toHaveBeenCalled();
      expect(fixtures.deleteSubmission).not.toHaveBeenCalled();
    } finally {
      if (originalHeight) Object.defineProperty(HTMLElement.prototype, "scrollHeight", originalHeight);
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
    }
  });

  it("keeps short submission notes readable without an unnecessary expander", () => {
    fixtures.submissions = [{
      id: "short-note", tenantId: "workspace-1", moduleId: "module-1", createdBy: "user-owner",
      submittedDate: "2026-09-10", journalName: "Example Journal", status: "Rejected",
      revisionRounds: null, decisionDate: "2026-12-10", notes: "A short note.",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
    }];
    renderPage();
    expect(screen.getByText("A short note.")).toHaveClass("line-clamp-3");
    expect(screen.queryByRole("button", { name: "Read more" })).not.toBeInTheDocument();
    expect(screen.getByText("Rejected 10/12/2026")).toBeInTheDocument();
  });

  it("previews the three most recent submissions and can show and collapse the complete history", () => {
    fixtures.submissions = Array.from({ length: 5 }, (_, i) => ({
      id: `submission-${i}`, tenantId: "workspace-1", moduleId: "module-1",
      createdBy: "user-owner", submittedDate: `2026-0${5 - i}-10`,
      journalName: `Journal ${5 - i}`, status: "Rejected", revisionRounds: null,
      decisionDate: `2026-0${5 - i}-15`, notes: `Full notes for Journal ${5 - i}`,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    renderPage();
    expect(screen.getByRole("heading", { name: "Journal submission history (5)" })).toBeInTheDocument();
    for (const name of ["Journal 5", "Journal 4", "Journal 3"]) {
      expect(screen.getByText(name, { exact: true })).toBeInTheDocument();
    }
    expect(screen.queryByText("Journal 2", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText("Journal 1", { exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all 5 submissions" }));
    expect(screen.getByText("Journal 1", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("Full notes for Journal 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit submission to Journal 1" })).toBeInTheDocument();
    expect(screen.getByText("Rejected 15/01/2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.queryByText("Journal 1", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show all 5 submissions" })).toBeInTheDocument();
    expect(fixtures.updateSubmission).not.toHaveBeenCalled();
    expect(fixtures.deleteSubmission).not.toHaveBeenCalled();
  });

  it("does not show an unnecessary history expander when there are no submissions", () => {
    renderPage();
    expect(screen.queryByRole("button", { name: /Show all.*submissions/ })).not.toBeInTheDocument();
  });

  it.each(["Rejected", "Accepted", "Revision requested"])(
    "shows the recorded %s decision beside the submitted date",
    (status) => {
      fixtures.submissions = [{
        id: "submission-dates", tenantId: "workspace-1", moduleId: "module-1",
        createdBy: "user-owner", submittedDate: "2026-01-10",
        journalName: "Example Journal", status, revisionRounds: 1,
        decisionDate: "2026-12-10", notes: null,
        createdAt: "2026-01-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
      }];
      renderPage();
      const submitted = screen.getByText("Submitted 10/01/2026");
      const decision = screen.getByText(`${status === "Rejected" ? "Rejected" : "Decision"} 10/12/2026`);
      expect(submitted.parentElement).toBe(decision.parentElement);
      expect(screen.getByText(status, { exact: true })).toBeInTheDocument();
    },
  );

  it("does not invent a rejection date when none was recorded", () => {
    fixtures.submissions = [{
      id: "submission-dates", tenantId: "workspace-1", moduleId: "module-1",
      createdBy: "user-owner", submittedDate: "2026-01-10",
      journalName: "Example Journal", status: "Rejected", revisionRounds: null,
      decisionDate: null, notes: null,
      createdAt: "2026-01-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
    }];
    renderPage();
    expect(screen.getByText("Submitted 10/01/2026")).toBeInTheDocument();
    expect(screen.getByText("Rejected date not recorded")).toBeInTheDocument();
    expect(fixtures.updateSubmission).not.toHaveBeenCalled();
  });

  it("edits an existing submission", async () => {
    fixtures.submissions = [
      {
        id: "submission-1",
        tenantId: "workspace-1",
        moduleId: "module-1",
        createdBy: "user-owner",
        submittedDate: "2026-03-01",
        journalName: "Nature Communications",
        status: "Submitted",
        revisionRounds: null,
        decisionDate: null,
        notes: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit submission to Nature Communications",
      }),
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
    fireEvent.click(screen.getByRole("option", { name: "Accepted" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(fixtures.updateSubmission).toHaveBeenCalledWith({
        submissionId: "submission-1",
        input: expect.objectContaining({ status: "Accepted" }),
      }),
    );
    expect(fixtures.updateModule).not.toHaveBeenCalled();
  });

  it("celebrates when an edited rejection becomes a resubmission", async () => {
    fixtures.submissions = [{
      id: "submission-1",
      tenantId: "workspace-1",
      moduleId: "module-1",
      createdBy: "user-owner",
      submittedDate: "2026-03-01",
      journalName: "Nature Communications",
      status: "Rejected",
      revisionRounds: null,
      decisionDate: null,
      notes: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }];
    fixtures.module.pipelineStage = "Revisions";
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Edit submission to Nature Communications" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
    fireEvent.click(screen.getByRole("option", { name: "Resubmitted" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(fixtures.updateSubmission).toHaveBeenCalledWith({
      submissionId: "submission-1",
      input: expect.objectContaining({ status: "Resubmitted" }),
    }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Paper submitted — congratulations!",
    );
  });

  it("deletes a submission after confirmation", async () => {
    fixtures.submissions = [
      {
        id: "submission-1",
        tenantId: "workspace-1",
        moduleId: "module-1",
        createdBy: "user-owner",
        submittedDate: "2026-03-01",
        journalName: "Nature Communications",
        status: "Submitted",
        revisionRounds: null,
        decisionDate: null,
        notes: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete submission to Nature Communications",
      }),
    );

    await waitFor(() =>
      expect(fixtures.deleteSubmission).toHaveBeenCalledWith("submission-1"),
    );
  });

  it("shows a compact collaborator summary in the header", () => {
    renderPage();

    expect(
      screen.queryByText("Avi Researcher · University of Melbourne"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Sam Lee · CSIRO")).toBeInTheDocument();
    expect(
      screen.getByText("Dana Draft · Monash University"),
    ).toBeInTheDocument();
  });

  it("keeps Abstract collapsed by default and expands it on request", () => {
    fixtures.module.abstract = "A focused summary of the paper.";
    renderPage();

    expect(
      screen.getByRole("heading", { name: "Abstract" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("A focused summary of the paper."),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show abstract" }));

    expect(
      screen.getByText("A focused summary of the paper."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Hide abstract" }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps Journals & conferences collapsed by default and expands it on request", () => {
    fixtures.module.targetJournal = "Nature Communications";
    renderPage();

    expect(
      screen.getByRole("heading", { name: "Journals & conferences" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Nature Communications")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Show journals & conferences" }),
    );

    expect(screen.getByText("Nature Communications")).toBeInTheDocument();
  });

  it("shows every journal and conference heading, saying when one has none", () => {
    fixtures.module.targetJournal = "Nature Communications; Science";
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Show journals & conferences" }),
    );

    for (const heading of [
      "Target journals",
      "Backup journals",
      "Target conferences",
      "Backup conferences",
    ]) {
      expect(screen.getByText(heading)).toBeInTheDocument();
    }
    expect(screen.getByText("Nature Communications")).toBeInTheDocument();
    expect(screen.getByText("Science")).toBeInTheDocument();
    expect(screen.getAllByText("None added")).toHaveLength(3);
  });

  it("shows tasks and notes as separate panels, each of which can be hidden", () => {
    renderPage();

    expect(
      screen.queryByRole("heading", { name: "Linked work" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Extract references")).toBeInTheDocument();
    expect(screen.getByText("Meeting notes")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide tasks" }));
    expect(screen.queryByText("Extract references")).not.toBeInTheDocument();
    expect(screen.getByText("Meeting notes")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show tasks" }),
    ).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: "Hide notes" }));
    expect(screen.queryByText("Meeting notes")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show notes" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Sam Lee · CSIRO")).toBeInTheDocument();
  });

  it("lists the paper's active tasks first, three at a time", () => {
    const originalTasks = fixtures.tasks;
    const task = (
      id: string,
      title: string,
      dueDate: string | null,
      status = "To do",
    ) => ({
      ...originalTasks[0],
      id,
      displayId: id.toUpperCase(),
      title,
      dueDate,
      status,
    });
    fixtures.tasks = [
      task("t-late", "Late task", "2026-12-01"),
      task("t-undated", "Undated task", null),
      task("t-soon", "Soon task", "2026-10-20"),
      task("t-done", "Finished task", "2026-10-01", "Complete"),
      task("t-mid", "Middle task", "2026-11-01"),
    ];
    try {
      renderPage();

      expect(
        screen.getByRole("heading", { name: "Tasks (4 active)" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Finished task")).not.toBeInTheDocument();
      expect(screen.getByText("Soon task")).toBeInTheDocument();
      expect(screen.getByText("Middle task")).toBeInTheDocument();
      expect(screen.getByText("Late task")).toBeInTheDocument();
      expect(screen.queryByText("Undated task")).not.toBeInTheDocument();

      fireEvent.click(
        screen.getByRole("button", { name: "Show all 4 active tasks" }),
      );
      expect(screen.getByText("Undated task")).toBeInTheDocument();
      expect(screen.queryByText("Finished task")).not.toBeInTheDocument();
    } finally {
      fixtures.tasks = originalTasks;
    }
  });

  it("shows journal submission history expanded by default, with an option to hide it", () => {
    renderPage();

    expect(
      screen.getAllByRole("heading", { name: /^Journal submission history/}),
    ).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Hide journal submission history" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText("No submissions logged yet for this paper."),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Hide journal submission history" }),
    );

    expect(
      screen.queryByText("No submissions logged yet for this paper."),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Journal submission history (0)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show journal submission history"}),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("changes status directly from the paper header", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change status for Literature synthesis",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Closed" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { status: "Closed" },
      }),
    );

    expect(
      screen.queryByRole("heading", { name: "Edit paper details" }),
    ).not.toBeInTheDocument();
  });

  it("changes priority directly from the paper header", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change priority for Literature synthesis",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Critical" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { priority: "Critical" },
      }),
    );
  });

  it("asks for the submission when the header moves the paper into Submitted, Under Review", async () => {
    fixtures.createPaperSubmission.mockResolvedValue({ id: "submission-1" });
    renderPage();

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change pipeline stage for Literature synthesis",
      }),
    );
    fireEvent.click(
      screen.getByRole("option", {
        name: "Submitted, Under Review",
      }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Where was this paper submitted?",
    });
    expect(fixtures.updateModule).not.toHaveBeenCalled();
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: /Journal \/ venue/ }),
      { target: { value: "Nature Communications" } },
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save and move paper" }),
    );

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: {
          pipelineStage: "Submitted, Under Review",
          currentlyWithType: "journal",
          assignedToUserId: null,
          assignedToInvitationId: null,
        },
      }),
    );
    expect(fixtures.createPaperSubmission).toHaveBeenCalledWith({
      moduleId: "module-1",
      input: expect.objectContaining({
        journalName: "Nature Communications",
        status: "Submitted",
      }),
    });
    expect(
      fixtures.createPaperSubmission.mock.invocationCallOrder[0],
    ).toBeLessThan(fixtures.updateModule.mock.invocationCallOrder[0]);

    expect(await screen.findByRole("status"))
      .toHaveTextContent("Paper submitted — congratulations!");
    expect(screen.getByTestId("celebration-video")).toBeInTheDocument();
  });

  it("puts the header stage back when the submission form is cancelled", async () => {
    renderPage();

    const stage = screen.getByRole("combobox", {
      name: "Change pipeline stage for Literature synthesis",
    });
    fireEvent.click(stage);
    fireEvent.click(
      screen.getByRole("option", { name: "Submitted, Under Review" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Where was this paper submitted?",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(stage).toHaveTextContent("Concept"));
    expect(fixtures.updateModule).not.toHaveBeenCalled();
    expect(fixtures.createPaperSubmission).not.toHaveBeenCalled();
    expect(screen.queryByTestId("celebration-video")).not.toBeInTheDocument();
  });

  it("restores the previous header value when saving fails", async () => {
    fixtures.updateModule.mockRejectedValueOnce(
      new Error("Unable to update priority"),
    );
    renderPage();

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change priority for Literature synthesis",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Critical" }));

    expect(await screen.findByRole("alert"))
      .toHaveTextContent("Unable to update priority");

    await waitFor(() =>
      expect(
        screen.getByRole("combobox", {
          name: "Change priority for Literature synthesis",
        }),
      ).toHaveTextContent("High"),
    );
  });

  it("changes Currently With directly from the header", async () => {
    renderPage();

    fireEvent.keyDown(
      screen.getByRole("combobox", {
        name: "Change currently with for Literature synthesis",
      }),
      { key: "Enter" },
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Journal" }));

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: {
          currentlyWithType: "journal",
          assignedToUserId: null,
          assignedToInvitationId: null,
        },
      }),
    );
  });

  it("opens collaborator management directly from the header", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Manage paper collaborators",
      }),
    );

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add collaborator" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Edit paper details" }),
    ).not.toBeInTheDocument();
  });

  it("makes a paper independent (no project) from the header", async () => {
    fixtures.module.projectId = "project-1";
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Change linked project" }),
    );
    const search = await screen.findByRole("combobox", {
      name: "Linked project",
    });
    fireEvent.change(search, { target: { value: "Independent" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Independent paper/ }),
    );

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { projectId: null },
      }),
    );
  });

  it("shows a paper with no project as an independent paper", () => {
    fixtures.module.projectId = null;
    renderPage();

    expect(screen.getByText("Independent paper")).toBeInTheDocument();
  });

  it("changes the linked project directly from the header", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Change linked project" }),
    );

    const search = await screen.findByRole("combobox", {
      name: "Linked project",
    });

    fireEvent.change(search, {
      target: { value: "Genome" },
    });
    fireEvent.click(
      screen.getByRole("option", { name: /Genome Sequencing Study/ }),
    );

    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { projectId: "project-1" },
      }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
  it.each([
    [false, "Pin Meeting notes", true],
    [true, "Unpin Meeting notes", false],
  ] as const)(
    "saves the paper note pin when initially pinned=%s",
    async (initialPinned, buttonName, expectedPinned) => {
      fixtures.notes[0].modulePinned = initialPinned;
      renderPage();

      fireEvent.click(
        screen.getByRole("button", { name: buttonName }),
      );

      await waitFor(() =>
        expect(fixtures.updateNote).toHaveBeenCalledWith({
          noteId: "note-1",
          input: {
            modulePinned: expectedPinned,
          },
        }),
      );

      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: buttonName }),
        ).toBeEnabled(),
      );

      expect(fixtures.updateNote).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the existing pin state and shows an error when saving fails", async () => {
    fixtures.notes[0].modulePinned = true;
    fixtures.updateNote.mockRejectedValueOnce(
      new Error("Unable to update note pin"),
    );

    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Unpin Meeting notes" }),
    );

    expect(
      await screen.findByText("Unable to update note pin"),
    ).toBeInTheDocument();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Unpin Meeting notes" }),
      ).toBeEnabled(),
    );

    expect(
      screen.getByRole("button", { name: "Unpin Meeting notes" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  it("offers direct note and task edit links without opening Edit Paper", () => {
    renderPage();
    expect(
      screen.getByRole("link", { name: `Edit ${fixtures.notes[0].title}` }),
    ).toHaveAttribute("href", `/daily-notes/${fixtures.notes[0].id}?edit=true`);
    expect(
      screen.getByRole("link", { name: `Edit ${fixtures.tasks[0].title}` }),
    ).toHaveAttribute("href", `/tasks/${fixtures.tasks[0].id}?edit=true`);
    expect(
      screen.queryByLabelText("edit-module-title"),
    ).not.toBeInTheDocument();
  });
  it("edits an abstract in its own dialog and sends no unrelated paper fields", async () => {
    fixtures.module.abstract = "Original abstract";
    renderPage();
    expect(screen.queryByText("Original abstract")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit abstract" }));
    const field = await screen.findByLabelText("Abstract");
    expect(field).toHaveValue("Original abstract");
    fireEvent.change(field, { target: { value: "Revised abstract" } });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Save changes",
      }),
    );
    await waitFor(() =>
      expect(fixtures.updateModule).toHaveBeenCalledWith({
        moduleId: "module-1",
        input: { abstract: "Revised abstract" },
      }),
    );
    expect(
      screen.getByRole("button", { name: /Edit Paper/ }),
    ).toBeInTheDocument();
  });
});
