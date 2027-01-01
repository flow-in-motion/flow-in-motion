import { sessionListStateKey } from "@/hooks/use-session-list-state";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ProjectsPage from "@/pages/projects";

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  projects: [] as Record<string, unknown>[],
  project: {
    id: "PRJ-101",
    displayId: "PRJ-101",
    userId: "user-owner",
    tenantId: "workspace-1",
    title: "Enzyme Kinetics Inhibition Study Across Temperature Gradients",
    description: "A study of enzyme kinetics under varying temperature.",
    researchArea: "Biochemistry",
    status: "Active",
    importance: "Low",
    scheduledFor: "2026-07-01",
    dueDate: "2026-08-01",
    totalBudget: "5000",
    targetJournals: "Nature Communications",
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    role: "Owner",
    paperCount: 43,
    noteCount: 27,
  },
  task: {
    id: "task-1",
    displayId: "TSK-1",
    tenantId: "workspace-1",
    projectId: "PRJ-101",
    moduleId: null,
    createdBy: "user-owner",
    title: "Calibrate spectrophotometer",
    description: null,
    status: "In Progress",
    priority: "Medium",
    visibility: "Shared",
    workingWith: null,
    estimatedHours: null,
    dueDate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  note: {
    id: "note-1",
    displayId: "NTE-1",
    tenantId: "workspace-1",
    projectId: "PRJ-101",
    moduleId: null,
    createdBy: "user-owner",
    title: "Initial observations",
    content: null,
    visibility: "Shared",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
}));
const hookMocks = vi.hoisted(() => ({
  useProjects: vi.fn(),
  projectsOptions: vi.fn(),
  updateProject: vi.fn(),
  updateProjectRole: vi.fn(),
  pagination: {
    totalItems: 1,
    totalPages: 1,
  },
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

vi.mock("@/api/hooks", () => ({
  useModule: () => ({ data: undefined }),
  apiKeys: {
    projectCollaborators: (tenantId: string, projectId: string) => [
      "api",
      "tenant",
      tenantId,
      "projects",
      projectId,
      "collaborators",
    ],
  },
  useMe: () => ({
    data: {
      id: "user-owner",
      email: "owner@example.com",
      displayName: "Avi Researcher",
    },
  }),
  useCurrentWorkspace: () => ({
    data: { id: fixtures.tenantId },
    isPending: false,
  }),
  useProjects: (tenantId: string, page = 1, _enabled?: boolean, options?: Record<string, unknown>) => {
    hookMocks.useProjects(tenantId, page);
    hookMocks.projectsOptions(options);

    return {
      data: {
        generalProject: null,
        data: fixtures.projects,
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
  useCreateProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateMyProject: () => ({
    mutateAsync: hookMocks.updateProject,
    isPending: false,
  }),
  useUpdateProjectCollaboratorRole: () => ({
    mutateAsync: hookMocks.updateProjectRole,
    isPending: false,
  }),
  useArchiveProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useProjectArchiveImpact: () => ({
    data: { papers: 0, tasks: 0, notes: 0 },
    isPending: false,
  }),
  useTrackEvent: () => vi.fn(),
  useModules: () => ({
    data: {
      data: [],
      meta: {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
      },
    },
  }),
  useTasks: () => ({
    data: {
      data: [fixtures.task],
      meta: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
      },
    },
  }),
  useNotes: () => ({
    data: {
      data: [fixtures.note],
      meta: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
      },
    },
  }),
  useUpdateModule: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUserSearch: () => ({ data: [], isPending: false, isError: false }),
  createDraftInvitation: vi.fn(),
}));

vi.mock("@/components/projects/project-collaborators", () => ({
  ProjectCollaborators: ({ entityTitle }: { entityTitle: string }) => (
    <div>Collaborators for {entityTitle}</div>
  ),
}));

vi.mock("@/components/projects/archive-project-dialog", () => ({
  ArchiveProjectDialog: () => null,
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ProjectsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const lastOptions = () => hookMocks.projectsOptions.mock.lastCall![0];

describe("ProjectsPage", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage?.clear();
    fixtures.projects = [fixtures.project];
    hookMocks.useProjects.mockClear();
    hookMocks.updateProject.mockReset();
    hookMocks.updateProject.mockResolvedValue(fixtures.project);
    hookMocks.updateProjectRole.mockReset();
    hookMocks.updateProjectRole.mockResolvedValue({
      userId: "user-owner",
      role: "Lead",
    });
    hookMocks.pagination.totalItems = 1;
    hookMocks.pagination.totalPages = 1;
  });
  it("requests the next projects page when Next is clicked", () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    renderPage();

    expect(hookMocks.useProjects).toHaveBeenCalledWith(fixtures.tenantId, 1);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(hookMocks.useProjects).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      2,
    );

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });
  it("offers 20, 50, 100 and All, returns to page one and remembers the choice", () => {
    const view = render(<MemoryRouter><ProjectsPage /></MemoryRouter>);
    const selector = () => screen.getByRole("combobox", { name: "Items per page" });
    expect([...selector().querySelectorAll("option")].map((option) => option.value)).toEqual(["20", "50", "100", "all"]);
    expect(lastOptions().pageSize).toBe(20);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(selector(), { target: { value: "all" } });
    expect(hookMocks.useProjects).toHaveBeenLastCalledWith(fixtures.tenantId, 1);
    expect(lastOptions().pageSize).toBe("all");

    view.unmount();
    render(<MemoryRouter><ProjectsPage /></MemoryRouter>);
    expect(selector()).toHaveValue("all");
    expect(lastOptions().pageSize).toBe("all");
  });

  it("provides a direct edit action for each project row", () => {
    renderPage();

    const editLink = screen.getByRole("link", {
      name: "Edit Enzyme Kinetics Inhibition Study Across Temperature Gradients",
    });

    expect(editLink).toHaveAttribute("href", "/projects/PRJ-101?edit=true");
    expect(
      screen.queryByRole("combobox", { name: /Change importance/ }),
    ).not.toBeInTheDocument();
  });

  it("does not retain a retired Review filter that would hide all projects", () => {
    const key = sessionListStateKey("user-owner", fixtures.tenantId, "projects:statuses");
    sessionStorage.setItem(key, JSON.stringify({ kind: "set", value: ["Review"] }));
    renderPage();
    expect(screen.getByRole("link", { name: fixtures.project.title })).toBeInTheDocument();
    expect(screen.getByText("All statuses")).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({ kind: "set", value: [] });
  });

  it("asks the server to filter every project and clears both filters", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Filter by statuses" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Active" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Complete" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Filter by roles" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Owner" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    expect(lastOptions()).toMatchObject({ statuses: ["Active", "Complete"], roles: ["Owner"] });
    expect(hookMocks.useProjects).toHaveBeenLastCalledWith(fixtures.tenantId, 1);

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("All statuses")).toBeInTheDocument();
    expect(screen.getByText("All roles")).toBeInTheDocument();
    expect(lastOptions()).toMatchObject({ statuses: [], roles: [] });
  });

  it("searches every project on the server from page one", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByPlaceholderText("Search projects…"), { target: { value: " telco " } });

    await waitFor(() => expect(lastOptions().search).toBe("telco"));
    expect(hookMocks.useProjects).toHaveBeenLastCalledWith(fixtures.tenantId, 1);
  });

  it("lists shared projects without the owner's controls", async () => {
    fixtures.projects = [
      { ...fixtures.project, id: "shared", tenantId: "workspace-2", title: "Shared study", role: "Collaborator" },
    ];
    renderPage();

    expect(lastOptions().includeShared).toBe(true);
    expect(screen.getByText("Shared with you")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Shared study" })).toHaveAttribute("href", "/projects/shared");
    expect(screen.queryByRole("button", { name: "Delete Shared study" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manage collaborators for Shared study" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Change role for Shared study" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Change status for Shared study" })).toBeEnabled();
  });

  it("restores selected project statuses after remounting", () => {
    const view = renderPage();
    fireEvent.keyDown(screen.getByRole("button", { name: "Filter by statuses" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Active" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Complete" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    view.unmount();

    renderPage();
    expect(screen.getByRole("button", { name: /^Filter by statuses/ })).toHaveTextContent("Status: Active, Complete");
    expect(lastOptions().statuses).toEqual(["Active", "Complete"]);
  });

  it("keeps My Role close to the project without dropping or reordering columns", () => {
    const {container}=renderPage();
    const grids=container.querySelectorAll<HTMLElement>("[style*=grid-template-columns]");
    expect(grids.length).toBeGreaterThan(1);
    for(const grid of grids) expect(grid.style.gridTemplateColumns).toMatch(/^minmax\(240px,\s*360px\) 110px 110px 80px 80px 130px 110px$/);
    expect(screen.getByRole("button",{name:"Sort by My Role"})).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Sort by Due Date"})).toBeInTheDocument();
  });

  it("changes a project status directly from its list row", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change status for Enzyme Kinetics Inhibition Study Across Temperature Gradients",
      }),
    );
    expect(screen.queryByRole("option", { name: "Review" })).not.toBeInTheDocument();
    for (const status of ["Proposed", "Active", "Stalled", "Complete", "Parked", "Closed"]) expect(screen.getByRole("option", { name: status })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Parked" }));

    await waitFor(() =>
      expect(hookMocks.updateProject).toHaveBeenCalledWith({
        projectId: "PRJ-101",
        input: { status: "Parked" },
      }),
    );
  });

  it("does not show project importance in the list", () => {
    renderPage();

    expect(screen.queryByText("Importance")).not.toBeInTheDocument();
    expect(screen.queryByText("Low")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Sort by Importance/ }),
    ).not.toBeInTheDocument();
  });

  it("changes the current user's role directly from a project row", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change role for Enzyme Kinetics Inhibition Study Across Temperature Gradients",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Lead" }));

    await waitFor(() =>
      expect(hookMocks.updateProjectRole).toHaveBeenCalledWith({
        projectId: "PRJ-101",
        userId: "user-owner",
        role: "Lead",
      }),
    );
  });

  it("shows General together with the other projects", () => {
    fixtures.projects.push({ ...fixtures.project, id: "PRJ-GENERAL", title: "General" });
    renderPage();

    expect(screen.queryByText("General workspace")).not.toBeInTheDocument();

    const generalLink = screen.getByRole("link", {
      name: "General",
    });

    expect(generalLink).toHaveAttribute("href", "/projects/PRJ-GENERAL");

    expect(
      screen.getByText(
        "Enzyme Kinetics Inhibition Study Across Temperature Gradients",
      ),
    ).toBeInTheDocument();
  });

  it("opens collaborator management directly from the project row", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Manage collaborators for Enzyme Kinetics Inhibition Study Across Temperature Gradients",
      }),
    );

    expect(
      screen.getByRole("heading", { name: "Project collaborators" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Collaborators for Enzyme Kinetics Inhibition Study Across Temperature Gradients",
      ),
    ).toBeInTheDocument();
  });

  it("shows scheduled dates in the table and new-project form", () => {
    renderPage();

    expect(screen.getAllByText("Scheduled For").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "New Project" }));

    const scheduledFor = screen.getByLabelText(/Scheduled for/);
    const dueDate = screen.getByLabelText(/Due date/);

    expect(scheduledFor).toHaveAttribute("placeholder", "DD/MM/YYYY");
    expect(scheduledFor).not.toBeRequired();
    expect(dueDate).toHaveAttribute("placeholder", "DD/MM/YYYY");
    expect(dueDate).not.toBeRequired();
    expect(
      screen.getByRole("button", { name: "Choose scheduled for date" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Choose due date" }),
    ).toBeInTheDocument();
  });

  it("offers optional collaborator entry during project creation", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New Project" }));
    expect(screen.getByText("Collaborators (optional)")).toBeInTheDocument();
    expect(screen.getByLabelText("Collaborator email")).not.toBeRequired();
  });

  it("shows linked paper/note counts and a description line directly in the row, without needing to expand", () => {
    renderPage();

    const projectLink = screen.getByRole("link", {
      name: "Enzyme Kinetics Inhibition Study Across Temperature Gradients",
    });
    expect(projectLink).toHaveAttribute("href", "/projects/PRJ-101");
    expect(
      screen.queryByRole("button", { name: /expand/i }),
    ).not.toBeInTheDocument();

    const projectRow = projectLink.closest(".grid") as HTMLElement;
    expect(
      within(projectRow).getByText(
        "A study of enzyme kinetics under varying temperature.",
      ),
    ).toBeInTheDocument();

    expect(within(projectRow).getByText("43")).toBeInTheDocument();
    expect(within(projectRow).getByText("27")).toBeInTheDocument();
  });

  it("shows a Papers column and no Progress column", () => {
    renderPage();
    expect(screen.getByRole("button", { name: "Sort by Papers" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sort by Progress" })).not.toBeInTheDocument();
  });

  it("describes sorting the Papers column by count", () => {
    renderPage();

    const sort = screen.getByRole("button", { name: "Sort by Papers" });
    fireEvent.click(sort);
    expect(screen.getByText("Fewest first")).toBeVisible();
    fireEvent.click(sort);
    expect(screen.getByText("Most first")).toBeVisible();
    expect(screen.queryByText("Fewest first")).not.toBeInTheDocument();
  });

  it("sorts every project on the server, toggling direction on repeated clicks", () => {
    renderPage();
    expect(lastOptions()).toMatchObject({ sortBy: "due", sortDirection: "asc" });

    fireEvent.click(screen.getByRole("button", { name: "Sort by Project" }));
    expect(lastOptions()).toMatchObject({ sortBy: "project", sortDirection: "asc" });
    fireEvent.click(screen.getByRole("button", { name: "Sort by Project" }));
    expect(lastOptions()).toMatchObject({ sortBy: "project", sortDirection: "desc" });
  });
});

vi.mock("@/components/time-tracking/work-timer-controls", () => ({ WorkTimerControls: () => null }));
