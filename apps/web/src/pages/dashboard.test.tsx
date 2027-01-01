import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import DashboardPage from "@/pages/dashboard";
import { PreferencesContext } from "@/preferences/preferences-context";

vi.mock("@/pages/calendar", () => ({
  default: ({ agenda }: { agenda?: boolean }) =>
    agenda ? <div>Monthly activity list</div> : null,
}));

// The global search has its own tests; keep it out of the dashboard tests.
vi.mock("@/components/search/global-search", () => ({
  GlobalSearch: () => <div data-testid="global-search" />,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div role="menu">{children}</div>,
  DropdownMenuCheckboxItem: ({ children, checked, onCheckedChange }: {
    children: ReactNode;
    checked?: boolean;
    onCheckedChange?: () => void;
  }) => (
    <button type="button" role="menuitemcheckbox" aria-checked={checked} onClick={onCheckedChange}>
      {children}
    </button>
  ),
  DropdownMenuSub: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuSubTrigger: ({ children }: { children: ReactNode }) => (
    <button type="button" role="menuitem">{children}</button>
  ),
  DropdownMenuSubContent: ({ children }: { children: ReactNode }) => (
    <div role="menu">{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onSelect,
  }: {
    children: ReactNode;
    onSelect?: (event: { preventDefault: () => void }) => void;
  }) => (
    <button type="button" role="menuitem" onClick={(event) => onSelect?.(event)}>
      {children}
    </button>
  ),
}));

vi.mock("@/api/hdr", () => ({
  useHdrCounts: (...args: unknown[]) => {
    queryState.hdrCounts(...args);
    return {
      data: { currentStudents: 31, potentialStudents: 7 },
      isError: false,
    };
  },
}));

const queryState = vi.hoisted(() => ({
  hdrCounts: vi.fn(),
  projectsPending: false,
  tasksPending: false,
  stagesPending: false,
  projectsError: null as Error | null,
  projectList: vi.fn(),
  tasksError: null as Error | null,
  stagesError: null as Error | null,
  projectsRefetch: vi.fn(),
  tasksRefetch: vi.fn(),
  stagesRefetch: vi.fn(),
}));

vi.mock("@/api/hooks", () => ({
  CONFERENCE_INTENTS: ["Considering", "Submitting", "Attending"],
  usePaperVenueSuggestions: () => ({
    data: { journals: [], conferences: [] },
    isPending: false,
  }),
  useCurrentWorkspace: () => ({
    data: {
      id: "workspace-1",
      name: "Research Operations",
      membershipRole: "owner",
    },
    isPending: false,
  }),
  useModulePipelineStagePool: () => ({
    data: [
      { id: "stage-1", value: "Concept, Ideation", sortOrder: 1, hidden: false },
      { id: "stage-2", value: "Lit Review, Study Design, Protocol", sortOrder: 2, hidden: false },
    ],
    isPending: queryState.stagesPending,
    isError: queryState.stagesError !== null,
    error: queryState.stagesError,
    refetch: queryState.stagesRefetch,
  }),
  useProjects: (...args: unknown[]) => {
    queryState.projectList(...args);
    return {
      data: queryState.projectsPending || queryState.projectsError ? undefined : {
        summary: { active: 45 },
        data: [],
        meta: { page: 1, pageSize: 1, totalItems: 69, totalPages: 69 },
      },
      isPending: queryState.projectsPending,
      isError: queryState.projectsError !== null,
      error: queryState.projectsError,
      refetch: queryState.projectsRefetch,
    };
  },
  useTasks: () => ({
    data: queryState.tasksPending || queryState.tasksError ? undefined : {
      summary: { open: 61, overdue: 3, dueSoon: 12 },
      data: [],
      meta: {
        page: 1,
        pageSize: 20,
        totalItems: 85,
        totalPages: 5,
      },
    },
    isPending: queryState.tasksPending,
    isError: queryState.tasksError !== null,
    error: queryState.tasksError,
    refetch: queryState.tasksRefetch,
  }),
  useModules: () => ({
    data: { data: [], meta: { page: 1, pageSize: 20, totalItems: 47, totalPages: 3 }, summary: { active: 34, review: 25, rr: 22 } },
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useNotes: () => ({
    data: { data: [], meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 } },
    isPending: false,
  }),
  useMe: () => ({ data: { id: "user-1" }, isPending: false }),
  useMembers: () => ({
    data: { data: [], meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 } },
    isPending: false,
  }),
  useEnumValues: () => ({ data: [], isPending: false }),
  useCreateProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateModule: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateConference: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useConferenceLinkOptions: () => ({ data: undefined, isFetching: false }),
  useUpdateModule: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreatePaperSubmission: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTrackEvent: () => vi.fn(),
  useUserSearch: () => ({ data: [], isPending: false, isError: false }),
}));

vi.mock("@/components/dashboard/priority-tasks-table", () => ({
  PriorityTasksTable: () => <div data-testid="dashboard-table-tasks">Tasks table</div>,
}));
vi.mock("@/components/dashboard/pipeline-overview-table", () => ({
  PipelineOverviewTable: () => <div data-testid="dashboard-table-pipeline">Pipeline table</div>,
}));
vi.mock("@/components/dashboard/conference-submissions-table", () => ({
  ConferenceSubmissionsTable: () => (
    <div data-testid="dashboard-table-conferences">Conferences table</div>
  ),
}));

describe("DashboardPage", () => {
  it("shows the server-wide R&R count and lets it be hidden independently", async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    expect(screen.getByRole("link", { name: /Papers in R&R/ })).toHaveTextContent("22");
    fireEvent.click(screen.getByRole("button", { name: "Customise dashboard" }));
    expect(screen.getByRole("checkbox", { name: "Papers in R&R" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Papers in R&R" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("link", { name: /Papers in R&R/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /In Review Stage/ })).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem("research-in-motion.dashboard-layout.v1") ?? "{}").hidden).toContain("kpi:rr-papers"));
  });

  it("opens and closes the agenda even when the tasks widget is hidden", async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    const toggle = screen.getByRole("button", { name: "Agenda" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(await screen.findByText("Monthly activity list")).toBeVisible();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    expect(screen.queryByText("Monthly activity list")).not.toBeInTheDocument();
  });

  it("links the In Review Stage card to the submitted stage", () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", { name: /In Review Stage/i }),
    ).toHaveAttribute("href", "/pipeline#submitted-under-review");
  });
  it("restores a resized widget after remounting", async () => {
    const view = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Customise dashboard" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Resize widgets" }),
    );

    expect(
      screen.getAllByRole("button", { name: "Finish resizing" }),
    ).toHaveLength(1);

    fireEvent.keyDown(
      screen.getByRole("slider", {
        name: "Resize Pipeline project overview",
      }),
      { key: "Home" },
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Finish resizing" }),
    );

    await waitFor(() => {
      const stored = JSON.parse(
        window.localStorage.getItem(
          "research-in-motion.dashboard-layout.v1",
        ) ?? "{}",
      ) as { widths?: Record<string, number> };

      expect(stored.widths?.pipeline).toBe(25);
    });

    view.unmount();

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByTestId("dashboard-widget-pipeline")
        .style.getPropertyValue("--dashboard-widget-width"),
    ).toBe("calc(25% - 0.75rem)");
  });
  it("uses server totals even when the loaded page is empty", () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    expect(screen.getByText("34", { exact: true })).toBeInTheDocument();
    expect(screen.queryByText("34 of 47")).not.toBeInTheDocument();
    expect(screen.getByText("61", { exact: true })).toBeInTheDocument();
    expect(screen.queryByText("61 of 85")).not.toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Active Projects/ })).toHaveTextContent("45");
    expect(queryState.projectList).toHaveBeenCalledWith("workspace-1", 1, true, { pageSize: 1 });
    expect(queryState.projectList).not.toHaveBeenCalledWith("workspace-1", 1, true, { pageSize: "all" });
  });

  beforeEach(() => {
    window.localStorage.clear();
    queryState.projectsPending = false;
    queryState.projectList.mockClear();
    queryState.tasksPending = false;
    queryState.stagesPending = false;
    queryState.projectsError = null;
    queryState.tasksError = null;
    queryState.stagesError = null;
    queryState.projectsRefetch.mockReset();
    queryState.tasksRefetch.mockReset();
    queryState.stagesRefetch.mockReset();
  });

  it("shows a pending count while the rest of the dashboard is usable", () => {
    queryState.projectsPending = true;
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: /Active Projects/ })).toHaveTextContent("Loading count");
    expect(screen.getByRole("button", { name: "Agenda" })).toBeVisible();
    expect(screen.getByTestId("dashboard-table-pipeline")).toBeVisible();
  });

  it("retries only failed counts and keeps the dashboard available", () => {
    queryState.tasksError = new Error("Tasks endpoint is down");
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Some dashboard counts could not be loaded");
    expect(screen.getByRole("link", { name: /Open Tasks/ })).toHaveTextContent("Count unavailable");
    expect(screen.getByRole("link", { name: /Active Projects/ })).toHaveTextContent("45");
    fireEvent.click(screen.getByRole("button", { name: "Retry counts" }));
    expect(queryState.tasksRefetch).toHaveBeenCalledOnce();
    expect(queryState.projectsRefetch).not.toHaveBeenCalled();
  });

  it("shows only the pipeline and conference tables by default, with insight cards hidden", () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("dashboard-table-pipeline")).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-table-conferences")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-table-tasks")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Longest in current stage" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Task health" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Priority workload" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Project progress" })).not.toBeInTheDocument();
  });

  it("lets you create a paper or a note from the Create menu", () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("menuitem", { name: /^Paper$/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^Note$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: /^Paper$/ }));
    expect(screen.getByRole("dialog", { name: "Create a new paper" })).toBeInTheDocument();
  });

  it("adds a hidden-by-default insight card back via Customise dashboard", () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Customise dashboard" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Task health/ }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.getByRole("heading", { name: "Task health" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /tasks completed/ })).toBeInTheDocument();
  });

  it("customises widget visibility and preserves the layout across remounts", () => {
    const view = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Customise dashboard" }));
    expect(screen.getByRole("heading", { name: "Dashboard widgets" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Task health/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Upcoming conferences & deadlines/ }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.getByRole("heading", { name: "Task health" })).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-table-conferences")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/dashboard-table-/).map((table) => table.textContent)).toEqual([
      "Pipeline table",
    ]);

    view.unmount();
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Task health" })).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-table-conferences")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/dashboard-table-/).map((table) => table.textContent)).toEqual([
      "Pipeline table",
    ]);
  });

  it("widens panels so a reordered layout leaves no gaps in a row", () => {
    render(
      <MemoryRouter>
        <PreferencesContext.Provider
          value={{
            workspaceId: "workspace-1",
            workspacePreferences: {
              dashboardLayout: {
                // "project-progress" was removed; a stale saved layout that
                // still lists it should simply ignore it.
                order: [
                  "task-health",
                  "priority-workload",
                  "tasks",
                  "project-progress",
                  "stalled-papers",
                  "pipeline",
                  "conferences",
                ],
                hidden: [],
              },
            },
            updateDashboardLayout: vi.fn(),
            updateTableColumns: vi.fn(),
            updatePipelineHiddenStages: vi.fn(),
            updateCalendarFilter: vi.fn(),
          }}
        >
          <DashboardPage />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );

    // Task health (2) + Priority workload (2) would leave a 1-column gap
    // before Tasks (5), so Priority workload widens to 3; Longest in current
    // stage (3) sits alone and widens to the full row.
    expect(screen.getByTestId("dashboard-widget-task-health")).toHaveClass("xl:col-span-2");
    expect(screen.getByTestId("dashboard-widget-priority-workload")).toHaveClass("xl:col-span-3");
    expect(screen.getByTestId("dashboard-widget-tasks")).toHaveClass("xl:col-span-5");
    expect(screen.getByTestId("dashboard-widget-stalled-papers")).toHaveClass("xl:col-span-5");
    expect(
      screen.queryByTestId("dashboard-widget-project-progress"),
    ).not.toBeInTheDocument();
  });

  it("saves the first dashboard change after hydrating a default server layout", async () => {
    const updateDashboardLayout = vi.fn();
    render(
      <MemoryRouter>
        <PreferencesContext.Provider
          value={{
            workspaceId: "workspace-1",
            workspacePreferences: {
              dashboardLayout: {
                order: [
                  "stalled-papers",
                  "task-health",
                  "priority-workload",
                  "project-progress",
                  "tasks",
                  "pipeline",
                  "conferences",
                ],
                hidden: [],
              },
            },
            updateDashboardLayout,
            updateTableColumns: vi.fn(),
            updatePipelineHiddenStages: vi.fn(),
            updateCalendarFilter: vi.fn(),
          }}
        >
          <DashboardPage />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Customise dashboard" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Task health/ }));

    await waitFor(() => expect(updateDashboardLayout).toHaveBeenCalledTimes(1));
    expect(updateDashboardLayout.mock.calls[0]?.[0].hidden).toContain("task-health");
  });

  it("debounces a burst of reorder clicks into a single save with the final order", async () => {
    const updateDashboardLayout = vi.fn();
    render(
      <MemoryRouter>
        <PreferencesContext.Provider
          value={{
            workspaceId: "workspace-1",
            workspacePreferences: {
              dashboardLayout: {
                order: [
                  "stalled-papers",
                  "task-health",
                  "priority-workload",
                  "tasks",
                  "pipeline",
                  "conferences",
                ],
                hidden: [],
              },
            },
            updateDashboardLayout,
            updateTableColumns: vi.fn(),
            updatePipelineHiddenStages: vi.fn(),
            updateCalendarFilter: vi.fn(),
          }}
        >
          <DashboardPage />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Customise dashboard" }));

    // Projects have no stages, so "Project progress" is no longer offered.
    expect(
      screen.queryByRole("checkbox", { name: /Project progress/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: /Task health/ }),
    ).toBeInTheDocument();

    // Move "Longest in current stage" (first row) down three times in quick succession —
    // this used to fire one save request per click; each carried its own
    // snapshot of the order, and an earlier request settling after a later
    // one could stomp the final order back to an intermediate step.
    const moveDown = screen.getByRole("button", { name: "Move Longest in current stage down" });
    fireEvent.click(moveDown);
    fireEvent.click(moveDown);
    fireEvent.click(moveDown);

    await waitFor(() => expect(updateDashboardLayout).toHaveBeenCalledTimes(1));
    expect(updateDashboardLayout.mock.calls[0]?.[0].order).toEqual([
      "task-health",
      "priority-workload",
      "tasks",
      "stalled-papers",
      "pipeline",
      "conferences",
    ]);
  });
  it("shows all seven KPI choices and persists hiding a KPI independently of widget order", async () => {
    const view = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("Current Students")).toBeInTheDocument();
    expect(screen.getByText("31")).toBeInTheDocument();
    expect(screen.getByText("Potential Students")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Customise dashboard" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Current Students" }));
    expect(
      screen.getByRole("checkbox", { name: "Current Students" }),
    ).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Current Students")).not.toBeInTheDocument();
    expect(screen.getByText("Potential Students")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        JSON.parse(
          localStorage.getItem("research-in-motion.dashboard-layout.v1") ??
            "{}",
        ).hidden,
      ).toContain("kpi:current-students"),
    );
    view.unmount();
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Current Students")).not.toBeInTheDocument();
    expect(screen.getByText("Potential Students")).toBeInTheDocument();
  });
  it("can hide all KPIs and avoids loading student counts when both student KPIs are hidden", () => {
    localStorage.setItem(
      "research-in-motion.dashboard-layout.v1",
      JSON.stringify({
        order: ["pipeline", "conferences"],
        hidden: [
          "kpi:active-projects",
          "kpi:active-papers",
          "kpi:open-tasks",
          "kpi:review-stage",
          "kpi:rr-papers",
          "kpi:current-students",
          "kpi:potential-students",
        ],
      }),
    );
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    for (const label of [
      "Active Projects",
      "Active Papers",
      "Open Tasks",
      "In Review Stage",
      "Papers in R&R",
      "Current Students",
      "Potential Students",
    ])
      expect(
        screen.queryByText(label, { exact: true }),
      ).not.toBeInTheDocument();
    expect(queryState.hdrCounts).toHaveBeenLastCalledWith("workspace-1", false);
  });
  it("restores KPI defaults through the existing Reset layout button", () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Customise dashboard" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Active Papers" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(
      screen.getByRole("checkbox", { name: "Active Papers" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Current Students" }),
    ).toBeChecked();
  });
  it("restores KPI choices saved on the server and saves later changes through existing preferences", async () => {
    const save = vi.fn();
    render(
      <MemoryRouter>
        <PreferencesContext.Provider
          value={{
            workspaceId: "workspace-1",
            workspacePreferences: {
              dashboardLayout: {
                order: ["pipeline", "conferences"],
                hidden: [
                  "kpi:current-students",
                  "stalled-papers",
                  "task-health",
                  "priority-workload",
                  "tasks",
                ],
              },
            },
            updateDashboardLayout: save,
            updateTableColumns: vi.fn(),
            updatePipelineHiddenStages: vi.fn(),
            updateCalendarFilter: vi.fn(),
          }}
        >
          <DashboardPage />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.queryByText("Current Students")).not.toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Customise dashboard" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Current Students" }),
    ).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Current Students" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          hidden: expect.not.arrayContaining(["kpi:current-students"]),
        }),
      ),
    );
  });
});
