import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PriorityTasksTable } from "@/components/dashboard/priority-tasks-table";

interface FixtureTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  estimatedHours: string | null;
  projectId: string;
  moduleId: string | null;
}

const fixtures = vi.hoisted(() => ({
  reviews: [] as {
    id: string;
    kind: "journal" | "examination";
    status: string;
    dueOn: string | null;
    manuscriptTitle?: string;
    studentName?: string;
    journalName?: string;
  }[],
  modules: [] as { id: string; shortTitle: string | null; title: string | null }[],
  projects: [
    { id: "project-zeta", title: "Zeta Project" },
    { id: "project-alpha", title: "Alpha Project" },
    { id: "project-beta", title: "Beta Project" },
    { id: "project-omega", title: "Omega Project" },
  ],
  tasks: [
    {
      id: "task-critical",
      estimatedHours: "3",
      title: "Middle task",
      status: "To do",
      priority: "Critical",
      dueDate: "2026-10-10",
      projectId: "project-zeta",
      moduleId: null,
    },
    {
      id: "task-high",
      estimatedHours: "1.5",
      title: "Zulu task",
      status: "Underway",
      priority: "High",
      dueDate: "2026-10-02",
      projectId: "project-alpha",
      moduleId: null,
    },
    {
      id: "task-medium",
      estimatedHours: null,
      title: "Alpha task",
      status: "Waiting",
      priority: "Medium",
      dueDate: null,
      projectId: "project-beta",
      moduleId: null,
    },
    {
      id: "task-low",
      estimatedHours: "10",
      title: "Bravo task",
      status: "To do",
      priority: "Low",
      dueDate: "2026-10-05",
      projectId: "project-omega",
      moduleId: null,
    },
  ] as FixtureTask[],
}));

vi.mock("@/api/time-tracking", () => import("@/test/time-tracking-mock"));
vi.mock("@/api/hooks", () => ({
  useCurrentWorkspace: () => ({ data: { id: "workspace-1" } }),
  useMe: () => ({ data: { id: "user-1" } }),
  useTasks: (
    _tenantId?: string,
    _projectId?: string,
    _page?: number,
    _enabled?: boolean,
    options?: { pageSize?: number | "all" },
  ) => ({
    data: {
      data: options?.pageSize === "all"
        ? fixtures.tasks
        : fixtures.tasks.slice(0, options?.pageSize ?? 20),
    },
  }),
  useProjects: () => ({ data: { data: fixtures.projects } }),
  useModules: () => ({ data: { data: fixtures.modules } }),
}));

describe("PriorityTasksTable", () => {
  it("links directly to task, review and examination editors while preserving view links", () => {
    fixtures.reviews = [
      { id: "review-edit", kind: "journal", status: "To do", dueOn: "2027-01-01", manuscriptTitle: "Review to edit" },
      { id: "exam-edit", kind: "examination", status: "Waiting", dueOn: "2027-01-02", studentName: "Examination to edit" },
    ];
    render(<MemoryRouter><PriorityTasksTable /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Edit Middle task" })).toHaveAttribute("href", "/tasks/task-critical?edit=true");
    expect(screen.getByRole("link", { name: "Middle task" })).toHaveAttribute("href", "/tasks/task-critical");
    expect(within(screen.getByRole("link", { name: "Middle task" }).closest("td")!).getByRole("img", { name: "Task" })).toHaveAttribute("title", "Task");
    expect(within(screen.getByRole("link", { name: "Review to edit" }).closest("td")!).getByRole("img", { name: "Journal review" })).toHaveAttribute("title", "Journal review");
    expect(within(screen.getByRole("link", { name: "Examination to edit" }).closest("td")!).getByRole("img", { name: "HDR examination" })).toHaveAttribute("title", "HDR examination");
    expect(screen.getAllByRole("row")).toHaveLength(7);
    expect(screen.getByRole("link", { name: "Edit Review to edit" })).toHaveAttribute("href", "/future/reviews-hdr-examinations?kind=journal&record=review-edit&edit=true");
    expect(screen.getByRole("link", { name: "Edit Examination to edit" })).toHaveAttribute("href", "/future/reviews-hdr-examinations?kind=examination&record=exam-edit&edit=true");
  });
  beforeEach(() => {
    window.localStorage?.clear();
    window.sessionStorage.clear();
    fixtures.reviews = [];
  });

  it("includes dated open reviews and HDR examinations without creating duplicate tasks", () => {
    fixtures.reviews = [
      {
        id: "review-1",
        kind: "journal",
        status: "To do",
        dueOn: "2027-01-03",
        manuscriptTitle: "Private review deadline",
        journalName: "Journal A",
      },
      {
        id: "exam-1",
        kind: "examination",
        status: "Underway",
        dueOn: "2027-01-04",
        studentName: "Private examination deadline",
      },
      {
        id: "complete",
        kind: "journal",
        status: "Complete",
        dueOn: "2027-01-01",
        manuscriptTitle: "Completed review",
      },
      {
        id: "no-date",
        kind: "journal",
        status: "To do",
        dueOn: null,
        manuscriptTitle: "Undated review",
      },
    ];
    const view = render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("link", { name: "Private review deadline" }),
    ).toHaveAttribute(
      "href",
      "/future/reviews-hdr-examinations?kind=journal&record=review-1",
    );
    expect(
      screen.getByRole("link", { name: "Private examination deadline" }),
    ).toHaveAttribute(
      "href",
      "/future/reviews-hdr-examinations?kind=examination&record=exam-1",
    );
    expect(screen.queryByText("Completed review")).not.toBeInTheDocument();
    expect(screen.queryByText("Undated review")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Start timer for Private review deadline",
      }),
    ).toHaveAttribute("data-kind", "review");
    expect(
      screen.getByRole("button", {
        name: "Start timer for Private examination deadline",
      }),
    ).toHaveAttribute("data-kind", "examination");
    fixtures.reviews = [
      { ...fixtures.reviews[0], status: "Complete" },
      { ...fixtures.reviews[1], dueOn: "2027-01-09" },
    ];
    view.rerender(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );
    expect(
      screen.queryByRole("link", { name: "Private review deadline" }),
    ).not.toBeInTheDocument();
    expect(
      screen
        .getByRole("link", { name: "Private examination deadline" })
        .closest("tr"),
    ).toHaveTextContent("Jan 9, 2027");
  });
  it("includes a review beyond the first 20 and searches its journal", () => {
    fixtures.reviews = Array.from({ length: 26 }, (_, i) => ({
      id: `review-${i}`,
      kind: "journal" as const,
      status: "To do",
      dueOn: "2027-01-03",
      manuscriptTitle: `Review ${i + 1}`,
      journalName: i === 25 ? "Rare journal" : "Journal",
    }));
    render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Review 26" })).toBeInTheDocument();
    fireEvent.change(
      screen.getByPlaceholderText("Search tasks, papers or review deadlines…"),
      { target: { value: "Rare journal" } },
    );
    expect(screen.getByRole("link", { name: "Review 26" })).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Review 1" }),
    ).not.toBeInTheDocument();
  });
  it("marks linked paper/project names without changing the entry type or destinations", () => {
    fixtures.modules = [{ id: "paper-icon", shortTitle: "Linked paper", title: "Full title" }];
    const original = [...fixtures.tasks];
    fixtures.tasks = [{ ...original[0], id: "linked-task", title: "Task for paper", moduleId: "paper-icon" }, original[1]];
    try {
      render(<MemoryRouter><PriorityTasksTable /></MemoryRouter>);
      const task = screen.getByRole("link", { name: "Task for paper" });
      expect(task).toHaveAttribute("href", "/tasks/linked-task");
      expect(within(task.closest("td")!).getByRole("img", { name: "Task" })).toBeInTheDocument();
      const paper = screen.getByRole("link", { name: "Paper Linked paper" });
      expect(paper).toHaveAttribute("href", "/modules/paper-icon");
      expect(within(paper).getByRole("img", { name: "Paper" })).toHaveAttribute("title", "Paper");
      const project = screen.getByRole("link", { name: "Project Alpha Project" });
      expect(project).toHaveAttribute("href", "/projects/project-alpha");
      expect(within(project).getByRole("img", { name: "Project" })).toHaveAttribute("title", "Project");
    } finally {
      fixtures.tasks = original;
      fixtures.modules = [];
    }
  });

  it("searches a paper's working title, formal title, and project", () => {
    const originalTasks = fixtures.tasks;
    fixtures.modules = [{
      id: "paper-1",
      shortTitle: "Working paper name",
      title: "Formal publication title",
    }];
    fixtures.tasks = [{
      ...originalTasks[0],
      id: "paper-task",
      title: "Revise introduction",
      moduleId: "paper-1",
    }, originalTasks[1]];

    try {
      render(
        <MemoryRouter>
          <PriorityTasksTable />
        </MemoryRouter>,
      );

      const search = screen.getByPlaceholderText(
        "Search tasks, papers or review deadlines…",
      );
      for (const query of [
        "working paper",
        "formal publication",
        "zeta project",
        "revise introduction",
      ]) {
        fireEvent.change(search, { target: { value: query } });
        expect(screen.getByRole("link", { name: "Revise introduction" })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "Zulu task" })).not.toBeInTheDocument();
      }
    } finally {
      fixtures.tasks = originalTasks;
      fixtures.modules = [];
    }
  });

  it.each(["2026-10-05", null])(
    "orders tasks sharing due date %s by priority",
    (dueDate) => {
      const originalTasks = fixtures.tasks;

      fixtures.tasks = originalTasks
        .map((task) => ({ ...task, dueDate }))
        .reverse();

      try {
        render(
          <MemoryRouter>
            <PriorityTasksTable />
          </MemoryRouter>,
        );

        const taskNames = screen
          .getAllByRole("link")
          .filter((link) => link.getAttribute("href")?.startsWith("/tasks/") && !link.hasAttribute("aria-label"))
          .map((link) => link.textContent);

        expect(taskNames).toEqual([
          "Middle task",
          "Zulu task",
          "Alpha task",
          "Bravo task",
        ]);
      } finally {
        fixtures.tasks = originalTasks;
      }
    },
  );

  it("filters incomplete tasks by due-date horizon", () => {
    const originalTasks = fixtures.tasks;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 2, 12));

    fixtures.tasks = [
      ...[
        ["overdue", "2026-11-01"],
        ["today", "2026-11-02"],
        ["day-6", "2026-11-08"],
        ["day-7", "2026-11-09"],
        ["day-13", "2026-11-15"],
        ["day-14", "2026-11-16"],
        ["day-29", "2026-12-01"],
        ["day-30", "2026-12-02"],
      ].map(([id, dueDate]) => ({
        ...originalTasks[0],
        id,
        title: id,
        dueDate,
      })),
      {
        ...originalTasks[0],
        id: "undated",
        title: "undated",
        dueDate: null,
      },
      {
        ...originalTasks[0],
        id: "completed",
        title: "completed",
        status: "Complete",
        dueDate: "2026-11-02",
      },
    ];

    try {
      render(
        <MemoryRouter>
          <PriorityTasksTable />
        </MemoryRouter>,
      );

      const dueFilter = () => screen.getByRole("combobox", { name: "Filter by due date" });
      const choose = (label: string) => {
        fireEvent.click(dueFilter());
        fireEvent.click(screen.getByRole("option", { name: label }));
      };

      expect(dueFilter()).toHaveTextContent(/^All open items$/);
      expect(screen.getByText("9 to do")).toBeInTheDocument();

      choose("Next 7 days");
      expect(dueFilter()).toHaveTextContent(/^Due: Next 7 days$/);
      expect(screen.getByText("2 of 9 to do")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "day-6" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "day-7" })).not.toBeInTheDocument();

      choose("Next 14 days");
      expect(screen.getByText("4 of 9 to do")).toBeInTheDocument();

      choose("Next 30 days");
      expect(screen.getByText("6 of 9 to do")).toBeInTheDocument();

      choose("Overdue");
      expect(dueFilter()).toHaveTextContent(/^Due: Overdue$/);
      expect(screen.getByText("1 of 9 to do")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "overdue" })).toBeInTheDocument();

      choose("No due date");
      expect(dueFilter()).toHaveTextContent(/^Due: No due date$/);
      expect(screen.getByRole("link", { name: "undated" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(dueFilter()).toHaveTextContent(/^All open items$/);
      expect(screen.getByText("9 to do")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "completed" })).not.toBeInTheDocument();
    } finally {
      fixtures.tasks = originalTasks;
      vi.useRealTimers();
    }
  });

  it("finds selected priorities beyond the first task page", async () => {
    const originalTasks = fixtures.tasks;

    fixtures.tasks = [
      ...Array.from({ length: 20 }, (_, index) => ({
        id: `low-task-${index}`,
        title: `Low priority task ${index}`,
        status: "To do",
        priority: "Low",
        dueDate: null,
        estimatedHours: null,
        projectId: "project-zeta",
        moduleId: null,
      })),
      ...originalTasks.filter(
        (task) => task.priority === "Critical" || task.priority === "High",
      ),
    ];

    try {
      render(
        <MemoryRouter>
          <PriorityTasksTable />
        </MemoryRouter>,
      );

      fireEvent.keyDown(
        screen.getByRole("button", { name: "Filter by priorities" }),
        { key: "Enter" },
      );

      fireEvent.click(
        screen.getByRole("menuitemcheckbox", { name: "Critical" }),
      );
      fireEvent.click(
        screen.getByRole("menuitemcheckbox", { name: "High" }),
      );

      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

      await waitFor(() => {
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      });

      expect(
        screen.getByRole("link", { name: "Middle task" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Zulu task" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: /^Low priority task/ }),
      ).not.toBeInTheDocument();
    } finally {
      fixtures.tasks = originalTasks;
    }
  });

  it("describes Priority sorting with Critical first in ascending order", () => {
    render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );

    const sort = screen.getByRole("button", { name: "Sort by Priority" });
    fireEvent.click(sort);
    expect(screen.getByText("Critical first")).toBeVisible();
    fireEvent.click(sort);
    expect(screen.getByText("Low first")).toBeVisible();
    expect(screen.queryByText("Critical first")).not.toBeInTheDocument();
  });

  it("sorts Task, Project, Due, and Priority and reverses the active column", () => {
    render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );

    const taskNames = () =>
      screen
        .getAllByRole("link")
        .filter((link) => link.getAttribute("href")?.startsWith("/tasks/") && !link.hasAttribute("aria-label"))
        .map((link) => link.textContent);

    expect(taskNames()).toEqual([
      "Zulu task",
      "Bravo task",
      "Middle task",
      "Alpha task",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Sort by Item" }));
    expect(taskNames()).toEqual([
      "Alpha task",
      "Bravo task",
      "Middle task",
      "Zulu task",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Item" }));
    expect(taskNames()).toEqual([
      "Zulu task",
      "Middle task",
      "Bravo task",
      "Alpha task",
    ]);

    fireEvent.click(
      screen.getByRole("button", { name: "Sort by Project/paper" }),
    );
    expect(taskNames()).toEqual([
      "Zulu task",
      "Alpha task",
      "Bravo task",
      "Middle task",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Sort by Due" }));
    expect(taskNames()).toEqual([
      "Zulu task",
      "Bravo task",
      "Middle task",
      "Alpha task",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Due" }));
    expect(taskNames()).toEqual([
      "Middle task",
      "Bravo task",
      "Zulu task",
      "Alpha task",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Sort by Priority" }));
    expect(taskNames()).toEqual([
      "Middle task",
      "Zulu task",
      "Alpha task",
      "Bravo task",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Priority" }));
    expect(taskNames()).toEqual([
      "Bravo task",
      "Alpha task",
      "Zulu task",
      "Middle task",
    ]);
  });

  it("filters by several priorities at once, like the pipeline filters", async () => {
    render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );
    expect(screen.getByText("4 to do")).toBeInTheDocument();
    const taskNames = () =>
      screen
        .getAllByRole("link")
        .filter((link) => link.getAttribute("href")?.startsWith("/tasks/") && !link.hasAttribute("aria-label"))
        .map((link) => link.textContent)
        .sort();
    const filter = screen.getByRole("button", { name: "Filter by priorities" });
    expect(filter).toHaveTextContent("All priorities");

    fireEvent.keyDown(filter, { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Critical" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "High" }));
    expect(screen.getByText("2 of 4 to do")).toBeInTheDocument();
    // The menu stays open while ticking.
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    expect(filter).toHaveTextContent("Priority: Critical, High");
    expect(taskNames()).toEqual(["Middle task", "Zulu task"]);

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("4 to do")).toBeInTheDocument();
    expect(filter).toHaveTextContent("All priorities");
    expect(taskNames()).toEqual([
      "Alpha task",
      "Bravo task",
      "Middle task",
      "Zulu task",
    ]);
  });

  it("clears the task search and restores rows within the selected priorities", async () => {
    render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "Filter by priorities" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Critical" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "High" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    const search = screen.getByPlaceholderText("Search tasks, papers or review deadlines…");
    expect(screen.getByText("2 of 4 to do")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Clear task search" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "Middle" } });
    expect(screen.getByRole("link", { name: "Middle task" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Zulu task" })).not.toBeInTheDocument();
    const clearSearch = screen.getByRole("button", { name: "Clear task search" });
    clearSearch.focus();
    expect(clearSearch).toHaveFocus();
    fireEvent.click(clearSearch);

    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear task search" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filter by priorities: Critical, High" })).toBeVisible();
    expect(screen.getByText("2 of 4 to do")).toBeVisible();
    expect(screen.getByRole("link", { name: "Middle task" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Zulu task" })).toBeVisible();
  });

  it("restores descending task sorting after leaving and returning", () => {
    const first = render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sort by Item" }));
    fireEvent.click(screen.getByRole("button", { name: "Sort by Item" }));

    first.unmount();

    render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );

    const taskNames = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/tasks/") && !link.hasAttribute("aria-label"))
      .map((link) => link.textContent);

    expect(taskNames).toEqual([
      "Zulu task",
      "Middle task",
      "Bravo task",
      "Alpha task",
    ]);
  });

  it("shows estimated then logged hours before Due and sorts by them, blanks last", () => {
    render(
      <MemoryRouter>
        <PriorityTasksTable />
      </MemoryRouter>,
    );

    const sortLabels = screen
      .getAllByRole("columnheader")
      .map((header) => within(header).getByRole("button", { name: /^Sort by / }).getAttribute("aria-label"));
    const loggedIndex = sortLabels.indexOf("Sort by Logged");
    expect(sortLabels[loggedIndex - 1]).toBe("Sort by Est. hours");
    expect(sortLabels[loggedIndex + 1]).toBe("Sort by Due");
    expect(screen.getByText("1h 30m")).toBeInTheDocument();

    const taskNames = () =>
      screen
        .getAllByRole("link")
        .filter((link) => link.getAttribute("href")?.startsWith("/tasks/") && !link.hasAttribute("aria-label"))
        .map((link) => link.textContent);

    fireEvent.click(screen.getByRole("button", { name: "Sort by Est. hours" }));
    expect(taskNames()).toEqual([
      "Zulu task",
      "Middle task",
      "Bravo task",
      "Alpha task",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Sort by Est. hours" }));
    expect(taskNames()).toEqual([
      "Bravo task",
      "Middle task",
      "Zulu task",
      "Alpha task",
    ]);
  });
});

vi.mock("@/api/reviews", () => ({
  useReviewDeadlines: () => ({ data: { data: fixtures.reviews } }),
  reviewRecordPath: (kind: string, id: string) =>
    `/future/reviews-hdr-examinations?kind=${kind}&record=${id}`,
}));
vi.mock("@/components/time-tracking/work-timer-controls", () => ({
  WorkTimerControls: ({
    kind,
    targetId,
    title,
  }: {
    kind: string;
    targetId: string;
    title: string;
  }) => (
    <button type="button" data-kind={kind} data-target={targetId}>
      Start timer for {title}
    </button>
  ),
}));
