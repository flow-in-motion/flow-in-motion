import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SortDirection, TaskSortField } from "@/api/hooks";
import TasksPage from "@/pages/tasks";
const hookMocks = vi.hoisted(() => ({
  useTasks: vi.fn(),
  updateTask: vi.fn(),
  updateMyTask: vi.fn(),
  includeShared: vi.fn(),
  search: vi.fn(),
  filters: vi.fn(),
  sortRequests: vi.fn(),
  dueRequests: vi.fn(),
  completedRequests: vi.fn(),
  activeTasksPending: false,
  pendingStatus: null as string | null,
  pagination: {
    totalItems: 1,
    totalPages: 1,
  },
}));

type TaskFixture = {
  id: string;
  displayId: string | null;
  tenantId: string;
  projectId: string | null;
  moduleId: string | null;
  linkedToLabel?: string;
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
};

// Mirrors react-query's cache-subscription behaviour so hand-written mocks
// still trigger a re-render when the underlying fixture data changes.
const store = vi.hoisted(() => {
  let tasks: TaskFixture[] = [];
  const listeners = new Set<() => void>();
  return {
    getTasks: () => tasks,
    setTasks: (next: TaskFixture[]) => {
      tasks = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  sharingEnabled: false,
  projects: [] as Array<{ id: string; title: string }>,
  modules: [] as Array<{ id: string; title: string }>,
  members: [
    {
      id: "membership-owner",
      userId: "user-owner",
      displayName: "Avi Researcher",
      email: "owner@example.com",
      role: "owner",
    },
  ],
}));

const sharingMutations = vi.hoisted(() => ({
  addTaskMember: vi.fn(),
}));

vi.mock("@/lib/feature-flags", () => ({
  get TASK_NOTE_SHARING_ENABLED() {
    return fixtures.sharingEnabled;
  },
}));

vi.mock("@/api/client", () => ({
  apiClient: {
    POST: vi
      .fn()
      .mockResolvedValue({
        data: {},
        error: undefined,
        response: new Response(),
      }),
  },
}));

vi.mock("@/api/time-tracking", () => import("@/test/time-tracking-mock"));
vi.mock("@/api/hooks", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useCurrentWorkspace: () => ({
      data: { id: fixtures.tenantId },
      isPending: false,
    }),
    useTrackEvent: () => vi.fn(),
    useMe: () => ({ data: { id: "user-owner" }, isPending: false }),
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
    useModules: () => ({
      data: {
        data: fixtures.modules,
        meta: {
          page: 1,
          pageSize: 20,
          totalItems: fixtures.modules.length,
          totalPages: 1,
        },
      },
    }),
    useTasks: (
      tenantId: string,
      projectId?: string,
      page = 1,
      enabled = true,
      options?: {
        pageSize?: number | "all";
        search?: string;
        statuses?: readonly string[];
        priorities?: readonly string[];
        sortBy?: TaskSortField;
        sortDirection?: SortDirection;
        due?: string;
        today?: string;
        includeShared?: boolean;
      },
    ) => {
      void enabled;

      const isCompletedQuery =
        options?.statuses?.length === 1 &&
        options.statuses[0] === "Complete";

      hookMocks.includeShared({ completed: isCompletedQuery, includeShared: options?.includeShared });
      hookMocks.sortRequests({
        completed: isCompletedQuery, page, sortBy: options?.sortBy, sortDirection: options?.sortDirection,
      });
      hookMocks.dueRequests({
        completed: isCompletedQuery,
        page,
        due: options?.due,
        today: options?.today,
      });

      if (isCompletedQuery) {
        hookMocks.completedRequests({
          page,
          pageSize: options?.pageSize ?? 20,
          search: options?.search,
          statuses: options?.statuses ?? [],
          priorities: options?.priorities ?? [],
        });
      } else {
        hookMocks.useTasks(tenantId, projectId, page);
        hookMocks.search(options?.search);
        hookMocks.filters({
          statuses: options?.statuses ?? [],
          priorities: options?.priorities ?? [],
        });
      }

      const tasks = useSyncExternalStore(store.subscribe, store.getTasks);

      // Model server-side status and priority filtering.
      // Search results remain supplied by fixtures, including linked-paper matches.
      const matching = tasks.filter(
        (task) =>
          (!options?.statuses?.length ||
            options.statuses.includes(task.status ?? "")) &&
          (!options?.priorities?.length ||
            options.priorities.includes(task.priority ?? "")),
      );

      const requestedPageSize = options?.pageSize ?? 20;
      const pageSize =
        requestedPageSize === "all"
          ? Math.max(matching.length, 1)
          : requestedPageSize;

      const data = isCompletedQuery
        ? matching.slice((page - 1) * pageSize, page * pageSize)
        : matching;
      const isPending =
        !isCompletedQuery &&
        (hookMocks.activeTasksPending ||
          (options?.statuses?.length === 1 &&
            options.statuses[0] === hookMocks.pendingStatus));

      return {
        data: isPending
          ? undefined
          : {
              data,
              meta: {
                page,
                pageSize,
                totalItems: isCompletedQuery
                  ? matching.length
                  : hookMocks.pagination.totalItems,
                totalPages: isCompletedQuery
                  ? Math.max(1, Math.ceil(matching.length / pageSize))
                  : hookMocks.pagination.totalPages,
              },
            },
        isPending,
        isFetching: isPending,
        isError: false,
        error: undefined,
        refetch: vi.fn(),
      };
    },
    useCreateTask: () => ({
      mutateAsync: vi.fn(async (input: Record<string, unknown>) => {
        const tasks = store.getTasks();
        const task: TaskFixture = {
          id: `task-${tasks.length + 1}`,
          displayId: `TSK-${String(tasks.length + 1).padStart(4, "0")}`,
          tenantId: fixtures.tenantId,
          projectId: (input.projectId as string | undefined) ?? null,
          moduleId: (input.moduleId as string | undefined) ?? null,
          createdBy: "user-owner",
          title: input.title as string,
          description: (input.description as string | undefined) ?? null,
          status: (input.status as string | undefined) ?? "To do",
          priority: (input.priority as string | undefined) ?? "Medium",
          visibility: (input.visibility as string | undefined) ?? "Private",
          workingWith: (input.workingWith as string | undefined) ?? null,
          estimatedHours: (input.estimatedHours as string | undefined) ?? null,
          dueDate: (input.dueDate as string | undefined) ?? null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
        store.setTasks([task, ...tasks]);
        return task;
      }),
    }),
    useUpdateTask: () => ({
      mutateAsync: hookMocks.updateTask,
    }),
    useUpdateMyTask: () => ({
      mutateAsync: hookMocks.updateMyTask,
    }),
    useDeleteTask: () => ({
      mutateAsync: vi.fn(async (taskId: string) => {
        store.setTasks(store.getTasks().filter((item) => item.id !== taskId));
      }),
    }),
    useTaskMembers: () => ({ data: [], isPending: false }),
    useAddTaskMember: () => ({ mutate: sharingMutations.addTaskMember }),
    useRemoveTaskMember: () => ({ mutate: vi.fn() }),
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
  };
});

describe("TasksPage", () => {
  beforeEach(() => {
    hookMocks.completedRequests.mockClear();
    hookMocks.sortRequests.mockClear();
    hookMocks.dueRequests.mockClear();
    hookMocks.activeTasksPending = false;
    hookMocks.pendingStatus = null;
    fixtures.sharingEnabled = false;
    window.sessionStorage.clear();
    sharingMutations.addTaskMember.mockClear();
    store.setTasks([
      {
        id: "task-1",
        displayId: "TSK-0441",
        tenantId: fixtures.tenantId,
        projectId: null,
        moduleId: null,
        createdBy: "user-owner",
        title: "Submit interim safety report to IRB",
        description:
          "Compile interim safety findings and submit the approved report package.",
        status: "To do",
        priority: "Critical",
        visibility: "Private",
        workingWith: null,
        estimatedHours: "3",
        dueDate: "2026-08-01",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    fixtures.projects = [];
    fixtures.modules = [];
    hookMocks.useTasks.mockClear();
    hookMocks.updateTask.mockReset();
    hookMocks.updateMyTask.mockReset();
    hookMocks.includeShared.mockClear();
    hookMocks.updateTask.mockImplementation(
      async ({
        taskId,
        input,
      }: {
        taskId: string;
        input: Record<string, unknown>;
      }) => {
        const updated = store
          .getTasks()
          .map((item) => (item.id === taskId ? { ...item, ...input } : item));
        store.setTasks(updated);
        return updated.find((item) => item.id === taskId);
      },
    );
    hookMocks.search.mockClear();
    hookMocks.filters.mockClear();
    hookMocks.pagination.totalItems = 1;
    hookMocks.pagination.totalPages = 1;
  });
  function renderTasks() {
    return render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );
  }

  function openFilter(label: "statuses" | "priorities") {
    fireEvent.keyDown(
      screen.getByRole("button", { name: `Filter by ${label}` }),
      { key: "ArrowDown" },
    );
  }

  function closeFilter(optionName: string) {
    fireEvent.keyDown(
      screen.getByRole("menuitemcheckbox", { name: optionName }),
      { key: "Escape" },
    );
  }

  it("shows the full-page skeleton on the first Tasks load", () => {
    hookMocks.activeTasksPending = true;
    renderTasks();

    const skeleton = screen.getByRole("status");
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    expect(skeleton).toHaveTextContent("Loading tasks");
    expect(screen.queryByPlaceholderText("Search tasks…")).not.toBeInTheDocument();
  });

  it("hides completed tasks until their section is expanded", () => {
    const original = store.getTasks()[0];

    store.setTasks([
      original,
      {
        ...original,
        id: "task-completed",
        title: "Finished report",
        status: "Complete",
      },
    ]);

    renderTasks();

    expect(
      screen.getByRole("link", {
        name: "Submit interim safety report to IRB",
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Finished report" }),
    ).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", {
      name: /^Completed tasks/,
    });

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("1");
    expect(hookMocks.completedRequests).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 1,
      search: "",
      statuses: ["Complete"],
      priorities: [],
    });

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("link", { name: "Finished report" }),
    ).toBeVisible();
    expect(hookMocks.completedRequests).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      statuses: ["Complete"],
      priorities: [],
    });

    fireEvent.click(toggle);

    expect(
      screen.queryByRole("link", { name: "Finished report" }),
    ).not.toBeInTheDocument();
  });

  it("moves completed work out of the main list and lets it be reopened", async () => {
    renderTasks();

    const title = "Submit interim safety report to IRB";

    fireEvent.click(
      screen.getByRole("combobox", {
        name: `Change status for ${title}`,
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Complete" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: title }),
      ).not.toBeInTheDocument(),
    );

    expect(
      screen.getByText("No tasks match the current filters."),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /^Completed tasks/ }),
    );

    const completed = within(
      screen.getByRole("region", { name: /^Completed tasks/ }),
    );

    expect(
      completed.getByRole("link", { name: title }),
    ).toBeVisible();

    fireEvent.click(
      completed.getByRole("combobox", {
        name: `Change status for ${title}`,
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "To do" }));

    await waitFor(() =>
      expect(
        completed.queryByRole("link", { name: title }),
      ).not.toBeInTheDocument(),
    );

    expect(
      screen.getByRole("link", { name: title }),
    ).toBeVisible();
    expect(hookMocks.updateTask).toHaveBeenLastCalledWith({
      taskId: "task-1",
      input: { status: "To do" },
    });
  });

  it("paginates completed tasks independently from unfinished tasks", () => {
    const original = store.getTasks()[0];

    store.setTasks([
      original,
      ...Array.from({ length: 21 }, (_, index) => ({
        ...original,
        id: `completed-${index}`,
        title: `Finished task ${index}`,
        status: "Complete",
      })),
    ]);

    renderTasks();

    fireEvent.click(
      screen.getByRole("button", { name: /^Completed tasks/ }),
    );

    const completed = within(
      screen.getByRole("region", { name: /^Completed tasks/ }),
    );

    expect(
      completed.getByRole("link", { name: "Finished task 0" }),
    ).toBeVisible();
    expect(
      completed.queryByRole("link", { name: "Finished task 20" }),
    ).not.toBeInTheDocument();

    fireEvent.click(completed.getByRole("button", { name: "Next" }));

    expect(
      completed.getByRole("link", { name: "Finished task 20" }),
    ).toBeVisible();
    expect(
      completed.queryByRole("link", { name: "Finished task 0" }),
    ).not.toBeInTheDocument();

    expect(hookMocks.completedRequests).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, pageSize: 20 }),
    );
    expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      undefined,
      1,
    );
  });

  it("sends search and priority filters to both lists", async () => {
    renderTasks();

    fireEvent.change(screen.getByPlaceholderText("Search tasks…"), {
      target: { value: "report" },
    });

    await waitFor(() => {
      expect(hookMocks.search).toHaveBeenLastCalledWith("report");
      expect(hookMocks.completedRequests).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "report" }),
      );
    });

    openFilter("priorities");
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "Critical" }),
    );
    closeFilter("Critical");

    expect(hookMocks.filters).toHaveBeenLastCalledWith({
      statuses: ["To do", "Underway", "Waiting"],
      priorities: ["Critical"],
    });
    expect(hookMocks.completedRequests).toHaveBeenLastCalledWith(
      expect.objectContaining({
        search: "report",
        statuses: ["Complete"],
        priorities: ["Critical"],
      }),
    );
  });
  it("keeps the status menu open while selecting multiple statuses", async () => {
    renderTasks();
    openFilter("statuses");

    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "To do" }),
    );

    expect(
      screen.getByRole("menuitemcheckbox", { name: "To do" }),
    ).toHaveAttribute("aria-checked", "true");

    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Underway" }),
    );
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Waiting" }),
    );

    expect(
      screen.getByRole("menuitemcheckbox", { name: "Underway" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("menuitemcheckbox", { name: "Waiting" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.queryByRole("menuitemcheckbox", { name: "Complete" }),
    ).not.toBeInTheDocument();

    expect(hookMocks.filters).toHaveBeenLastCalledWith({
      statuses: ["To do", "Underway", "Waiting"],
      priorities: [],
    });
  });

  it("keeps the Tasks filter bar and status menu open while filtered results load", async () => {
    renderTasks();
    expect(screen.getByText("Submit interim safety report to IRB")).toBeVisible();
    const search = screen.getByPlaceholderText("Search tasks…");
    expect(search).toBeVisible();

    openFilter("statuses");
    const option = await screen.findByRole("menuitemcheckbox", { name: "To do" });
    expect(option).toBeVisible();
    hookMocks.pendingStatus = "To do";
    fireEvent.click(option);

    expect(hookMocks.filters).toHaveBeenLastCalledWith({
      statuses: ["To do"],
      priorities: [],
    });
    expect({
      statusMenuOpen:
        screen.queryByRole("menuitemcheckbox", { name: "To do" }) !== null,
      filterBarMounted: search.isConnected,
    }).toEqual({ statusMenuOpen: true, filterBarMounted: true });
    const loading = screen.getByText("Loading tasks…");
    expect(loading).toBeVisible();
    expect(loading).toHaveAttribute("role", "status");
    expect(screen.queryByText("Submit interim safety report to IRB")).not.toBeInTheDocument();
  });

  it("combines multiple priorities with the selected statuses", async () => {
    renderTasks();
    openFilter("statuses");

    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "To do" }),
    );
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Underway" }),
    );
    closeFilter("Underway");

    openFilter("priorities");

    expect((await screen.findAllByRole("menuitemcheckbox")).map((item) => item.textContent))
      .toEqual(["All priorities", "Critical", "High", "Medium", "Low"]);

    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "High" }),
    );
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Critical" }),
    );

    expect(
      screen.getByRole("menuitemcheckbox", { name: "High" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("menuitemcheckbox", { name: "Critical" }),
    ).toHaveAttribute("aria-checked", "true");

    expect(hookMocks.filters).toHaveBeenLastCalledWith({
      statuses: ["To do", "Underway"],
      priorities: ["Critical", "High"],
    });

    closeFilter("Critical");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(hookMocks.filters).toHaveBeenLastCalledWith({
      statuses: ["To do", "Underway", "Waiting"],
      priorities: [],
    });
  });

  it("returns to page 1 when status or priority selections change", async () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    renderTasks();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      undefined,
      2,
    );

    openFilter("statuses");
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "To do" }),
    );

    await waitFor(() =>
      expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
        fixtures.tenantId,
        undefined,
        1,
      ),
    );

    closeFilter("To do");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      undefined,
      2,
    );

    openFilter("priorities");
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "High" }),
    );

    await waitFor(() =>
      expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
        fixtures.tenantId,
        undefined,
        1,
      ),
    );
  });

  it("restores multiple selections after navigating away and back", async () => {
    const firstRender = renderTasks();

    openFilter("statuses");
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "To do" }),
    );
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Waiting" }),
    );
    closeFilter("Waiting");

    openFilter("priorities");
    fireEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "High" }),
    );
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Critical" }),
    );
    closeFilter("Critical");

    firstRender.unmount();
    hookMocks.filters.mockClear();

    renderTasks();

    await waitFor(() =>
      expect(hookMocks.filters).toHaveBeenLastCalledWith({
        statuses: ["To do", "Waiting"],
        priorities: ["Critical", "High"],
      }),
    );

    expect(
      screen.getByRole("button", { name: /^Filter by statuses/ }),
    ).toHaveTextContent("Status: To do, Waiting");
    expect(
      screen.getByRole("button", { name: /^Filter by priorities/ }),
    ).toHaveTextContent("Priority: Critical, High");
  });
  it("preserves server matches when the linked paper is outside the loaded paper page", async () => {
    store.setTasks(
      store
        .getTasks()
        .map((task) => ({
          ...task,
          moduleId: "paper-outside-page",
          linkedToLabel: "Quantum paper",
          title: "Prepare draft",
        })),
    );
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByPlaceholderText("Search tasks…"), {
      target: { value: "quantum paper" },
    });
    await waitFor(() =>
      expect(hookMocks.search).toHaveBeenLastCalledWith("quantum paper"),
    );
    expect(
      screen.getByRole("link", { name: "Prepare draft" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Quantum paper" })).toHaveAttribute(
      "href", "/modules/paper-outside-page",
    );
  });

  it("returns to page 1 when the search changes", async () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      undefined,
      2,
    );

    fireEvent.change(screen.getByPlaceholderText("Search tasks…"), {
      target: { value: "safety" },
    });

    await waitFor(() => {
      expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
        fixtures.tenantId,
        undefined,
        1,
      );
    });
  });

  it("requests the next page when Next is clicked", () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    expect(hookMocks.useTasks).toHaveBeenCalledWith(
      fixtures.tenantId,
      undefined,
      1,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(hookMocks.useTasks).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      undefined,
      2,
    );

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });
  it("requests the default sort and starts on page 1 when the sort changes", () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;
    renderTasks();

    expect(hookMocks.sortRequests).toHaveBeenCalledWith({
      completed: false, page: 1, sortBy: "due", sortDirection: "asc",
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(hookMocks.sortRequests).toHaveBeenCalledWith({
      completed: false, page: 2, sortBy: "due", sortDirection: "asc",
    });

    hookMocks.sortRequests.mockClear();
    const sort = screen.getByRole("button", { name: "Sort by Linked to" });
    fireEvent.click(sort);
    expect(hookMocks.sortRequests).toHaveBeenCalledWith({
      completed: false, page: 1, sortBy: "linkedTo", sortDirection: "asc",
    });
    expect(hookMocks.sortRequests).not.toHaveBeenCalledWith(
      expect.objectContaining({ completed: false, page: 2 }),
    );
    expect(screen.getByText("Page 1 of 2")).toBeVisible();
    fireEvent.click(sort);
    expect(hookMocks.sortRequests).toHaveBeenCalledWith({
      completed: false, page: 1, sortBy: "linkedTo", sortDirection: "desc",
    });
  });

  it("filters open tasks by due date, resets to page 1, and clears the filter", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 7, 23, 30));
    try {
      hookMocks.pagination.totalItems = 21;
      hookMocks.pagination.totalPages = 2;
      renderTasks();
      const trigger = screen.getByRole("combobox", { name: "Filter by due date" });
      expect(trigger).toHaveTextContent(/^All open items$/);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Page 2 of 2")).toBeVisible();

      hookMocks.dueRequests.mockClear();
      fireEvent.click(trigger);
      expect(within(screen.getByRole("listbox")).getAllByRole("option").map((item) => item.textContent)).toEqual([
        "All open items", "Overdue", "Next 7 days", "Next 14 days", "Next 30 days", "No due date",
      ]);
      fireEvent.click(screen.getByRole("option", { name: "Next 7 days" }));
      expect(trigger).toHaveTextContent(/^Due: Next 7 days$/);
      expect(screen.getByText("Page 1 of 2")).toBeVisible();
      expect(hookMocks.dueRequests).toHaveBeenCalledWith({
        completed: false, page: 1, due: "7", today: "2026-12-07",
      });
      expect(hookMocks.dueRequests).not.toHaveBeenCalledWith(
        expect.objectContaining({ completed: false, page: 2, due: "7" }),
      );
      for (const [request] of hookMocks.dueRequests.mock.calls) {
        if (request.completed) {
          expect(request.due).toBeUndefined();
          expect(request.today).toBeUndefined();
        }
      }

      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(trigger).toHaveTextContent(/^All open items$/);
      expect(hookMocks.dueRequests).toHaveBeenCalledWith({
        completed: false, page: 1, due: undefined, today: undefined,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores the saved Due choice in this tab and sends the API value for No due date", () => {
    const first = renderTasks();
    const trigger = screen.getByRole("combobox", { name: "Filter by due date" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name: "No due date" }));
    first.unmount();

    hookMocks.dueRequests.mockClear();
    renderTasks();
    expect(screen.getByRole("combobox", { name: "Filter by due date" }))
      .toHaveTextContent(/^Due: No due date$/);
    expect(hookMocks.dueRequests).toHaveBeenCalledWith(
      expect.objectContaining({ completed: false, page: 1, due: "none" }),
    );
  });

  it("keeps the server order and label in both lists and leaves Completed unsorted by the page", () => {
    const base = store.getTasks()[0]!;
    store.setTasks([
      { ...base, id: "open-z", title: "Open later", dueDate: "2026-12-15" },
      { ...base, id: "open-a", title: "Open sooner", dueDate: "2026-12-10" },
      {
        ...base, id: "done-newer", title: "Done newer", status: "Complete",
        projectId: "project-outside-page", linkedToLabel: "Earlier project",
        createdAt: "2026-12-07T00:00:00.000Z",
      },
      { ...base, id: "done-older", title: "Done older", status: "Complete" },
    ]);
    renderTasks();

    expect(screen.getAllByRole("link", { name: /^Open (later|sooner)$/ }).map((link) => link.textContent))
      .toEqual(["Open later", "Open sooner"]);
    fireEvent.click(screen.getByRole("button", { name: /^Completed tasks/ }));
    const completed = within(document.getElementById("completed-tasks-content")!);
    expect(completed.getByText("Earlier project")).toBeVisible();
    expect(completed.getAllByRole("link", { name: /^Done (newer|older)$/ }).map((link) => link.textContent))
      .toEqual(["Done newer", "Done older"]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Priority" }));
    const completedRequests = hookMocks.sortRequests.mock.calls
      .map(([request]) => request)
      .filter((request) => request.completed);
    expect(completedRequests.length).toBeGreaterThan(0);
    for (const request of completedRequests) {
      expect(request.sortBy).toBeUndefined();
      expect(request.sortDirection).toBeUndefined();
    }
  });

  it("describes Priority sorting with Critical first in ascending order", () => {
    renderTasks();

    const sort = screen.getByRole("button", { name: "Sort by Priority" });
    fireEvent.click(sort);
    expect(screen.getByText("Critical first")).toBeVisible();
    fireEvent.click(sort);
    expect(screen.getByText("Low first")).toBeVisible();
    expect(screen.queryByText("Critical first")).not.toBeInTheDocument();
  });

  it("shows the due date in the table and new-task form", () => {
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: "Sort by Due" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New Task" }));

    const dueDate = screen.getByLabelText(/Due date/);
    expect(dueDate).toHaveAttribute("placeholder", "DD/MM/YYYY");
    expect(dueDate).not.toBeRequired();
    expect(
      screen.getByRole("button", { name: "Choose due date" }),
    ).toBeInTheDocument();
  });

  it("changes a task status directly from its list row", async () => {
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change status for Submit interim safety report to IRB",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Underway" }));

    await waitFor(() =>
      expect(hookMocks.updateTask).toHaveBeenCalledWith({
        taskId: "task-1",
        input: { status: "Underway" },
      }),
    );
  });

  it("changes task priority directly from its list row", async () => {
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "Change priority for Submit interim safety report to IRB",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "High" }));

    await waitFor(() =>
      expect(hookMocks.updateTask).toHaveBeenCalledWith({
        taskId: "task-1",
        input: { priority: "High" },
      }),
    );
  });

  it("shows the automatically recorded creation date in a sortable column", () => {
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: "Sort by Created" }),
    ).toBeInTheDocument();
    expect(screen.getByText("01/01/2026")).toBeInTheDocument();
  });

  it("links a task attached to a project-linked paper to the paper, not its parent project", () => {
    // The backend denormalizes a module-linked task's projectId to the
    // module's parent project, so both fields are set here — the "Linked
    // to" cell must still route to the paper, matching its own label.
    fixtures.projects = [{ id: "project-1", title: "Genome Sequencing Study" }];
    fixtures.modules = [{ id: "module-1", title: "Assay optimization" }];
    store.setTasks([
      ...store.getTasks(),
      {
        id: "task-2",
        displayId: "TSK-0442",
        tenantId: fixtures.tenantId,
        projectId: "project-1",
        moduleId: "module-1",
        linkedToLabel: "Assay optimization",
        createdBy: "user-owner",
        title: "Run inhibition assay",
        description: null,
        status: "To do",
        priority: "Medium",
        visibility: "Private",
        workingWith: null,
        estimatedHours: null,
        dueDate: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);

    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", { name: "Assay optimization" }),
    ).toHaveAttribute("href", "/modules/module-1");
  });

  it("points to inviting collaborators after the task is created, instead of staging them", () => {
    fixtures.sharingEnabled = true;
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Task" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Visibility" }));
    fireEvent.click(screen.getByRole("option", { name: "Shared" }));

    expect(
      screen.queryByRole("combobox", { name: /Share with/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "After creating the task, open it to invite collaborators by email using a secure acceptance link.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the collaborators icon only for shared tasks the current user owns", () => {
    store.setTasks(
      store.getTasks().map((task) => ({ ...task, visibility: "Shared" })),
    );

    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", {
        name: "Manage collaborators for Submit interim safety report to IRB",
      }),
    ).toBeInTheDocument();
  });

  it("hides the collaborators icon for private tasks", () => {
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", { name: /Manage collaborators/ }),
    ).not.toBeInTheDocument();
  });

  it("routes table-row editing to the task page", () => {
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", {
        name: "Edit Submit interim safety report to IRB",
      }),
    ).toHaveAttribute("href", "/tasks/task-1?edit=true");
  });

  it("asks for tasks shared from other workspaces in both lists", () => {
    renderTasks();

    for (const completed of [false, true]) {
      expect(hookMocks.includeShared).toHaveBeenCalledWith({ completed, includeShared: true });
    }
  });

  it("limits a task from another workspace to what an invitee may do", async () => {
    const shared = {
      ...store.getTasks()[0],
      tenantId: "workspace-2",
      projectId: "their-project",
      linkedToLabel: "Unknown project",
      createdBy: "user-other",
    };
    store.setTasks([shared, { ...shared, id: "task-2", title: "Their finished task", status: "Complete" }]);
    renderTasks();
    const title = shared.title;

    expect(screen.getByText("Shared with you")).toBeVisible();
    expect(screen.queryByText("Unknown project")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Delete ${title}` })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: `Edit ${title}` })).toBeVisible();

    fireEvent.click(screen.getByRole("combobox", { name: `Change priority for ${title}` }));
    fireEvent.click(screen.getByRole("option", { name: "Low" }));
    await waitFor(() =>
      expect(hookMocks.updateMyTask).toHaveBeenLastCalledWith({
        taskId: "task-1",
        input: { priority: "Low" },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: /^Completed tasks/ }));
    const completed = within(screen.getByRole("region", { name: /^Completed tasks/ }));
    expect(completed.getByText("Shared with you")).toBeVisible();
    fireEvent.click(completed.getByRole("combobox", { name: "Change status for Their finished task" }));
    fireEvent.click(screen.getByRole("option", { name: "To do" }));
    await waitFor(() =>
      expect(hookMocks.updateMyTask).toHaveBeenLastCalledWith({
        taskId: "task-2",
        input: { status: "To do" },
      }),
    );
    expect(hookMocks.updateTask).not.toHaveBeenCalled();
  });

  it("deletes a task after confirmation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete Submit interim safety report to IRB",
      }),
    );

    await waitFor(() =>
      expect(
        screen.getByText("No tasks match the current filters."),
      ).toBeInTheDocument(),
    );
  });
});
