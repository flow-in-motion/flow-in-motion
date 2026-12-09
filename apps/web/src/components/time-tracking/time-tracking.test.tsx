import { checkTimeEntryDraft } from "@/test/time-entry-draft-check";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiTaskTime, ApiTimer } from "@/api/time-tracking";
import { localDateInput, middayOn } from "@/lib/time-format";

import { LoggedTime } from "./logged-time";
import { RunningTimerBar } from "./running-timer-bar";
import { TaskTimeCard } from "./task-time-card";
import { TaskTimeSummary } from "./task-time-summary";
import { TaskTimerButton } from "./task-timer-button";
import { PaperTimerButton } from "./paper-timer-button";

const server = vi.hoisted(() => ({
  timers: [] as ApiTimer[],
  receivedAt: 0,
  taskTime: undefined as ApiTaskTime | undefined,
  calls: [] as Array<{ method: string; path: string; body?: unknown }>,
}));

function timerFor(taskId: string, overrides: Partial<ApiTimer> = {}): ApiTimer {
  return {
    id: "entry-open",
    taskId,
    tenantId: "tenant-1",
    taskTitle: taskId === "task-1" ? "Literature review" : "Other task",
    taskDisplayId: "TSK-0001",
    startedAt: "2026-10-28T00:00:00.000Z",
    isOpen: true,
    isRunning: true,
    durationSeconds: 0,
    runningSeconds: 0,
    elapsedSeconds: 0,
    ...overrides,
  };
}

vi.mock("@/auth/auth-provider", () => ({
  useAuth: () => ({ user: { id: "auth-user-1" } }),
}));
vi.mock("@/api/client", () => ({
  authenticatedJson: vi.fn(async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    server.calls.push({ method, path, body });

    // Advance each running timer independently, as the real server does.
    const now = Date.now();
    const elapsed = Math.max(0, (now - server.receivedAt) / 1000);

    server.timers = server.timers.map((timer) => {
      const runningSeconds =
        timer.runningSeconds + (timer.isRunning ? elapsed : 0);

      return {
        ...timer,
        runningSeconds,
        elapsedSeconds: timer.durationSeconds + runningSeconds,
      };
    });
    server.receivedAt = now;

    if (path === "/api/v1/me/time-entries/current") {
      return { timers: server.timers };
    }

    const startsTask = path === "/api/v1/me/time-entries/timer/start";
    const startsPaper =
      path === "/api/v1/me/time-entries/timer/start-paper";

    if (startsTask || startsPaper) {
      const existing = server.timers.find((timer) =>
        startsTask
          ? timer.taskId === body.taskId
          : timer.moduleId === body.moduleId,
      );

      if (existing) {
        existing.isRunning = true;
        return { timer: existing };
      }

      const created = startsTask
        ? timerFor(body.taskId, {
            id: `entry-${body.taskId}`,
          })
        : timerFor("", {
            id: `entry-${body.moduleId}`,
            taskId: null,
            moduleId: body.moduleId,
            taskTitle: null,
            paperTitle: body.moduleId,
          });

      server.timers.push(created);
      return { timer: created };
    }

    const action = path.match(
      /^\/api\/v1\/me\/time-entries\/timer\/([^/]+)\/(pause|resume|stop)$/,
    );

    if (action) {
      const entryId = decodeURIComponent(action[1]!);
      const timer = server.timers.find((item) => item.id === entryId);

      if (!timer) throw new Error("Open timer not found");

      if (action[2] === "resume") {
        timer.isRunning = true;
        return { timer };
      }

      timer.durationSeconds += timer.runningSeconds;
      timer.runningSeconds = 0;
      timer.elapsedSeconds = timer.durationSeconds;
      timer.isRunning = false;

      if (action[2] === "stop") {
        server.timers = server.timers.filter(
          (item) => item.id !== entryId,
        );
        return { stopped: { ...timer, isOpen: false } };
      }

      return { timer };
    }

    if (path.endsWith("/time-entries") && method === "GET") {
      return server.taskTime;
    }

    return { id: "entry-new", taskId: "task-1" };
  }),
}));

function renderWithClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  server.timers = [];
  server.receivedAt = Date.now();
  server.taskTime = undefined;
  server.calls = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TaskTimerButton", () => {
  it("starts, pauses and resumes the timer for its task", async () => {
    renderWithClient(
      <TaskTimerButton taskId="task-1" taskTitle="Literature review" />,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Start timer for Literature review",
      }),
    );
    await waitFor(() =>
      expect(server.calls).toContainEqual({
        method: "POST",
        path: "/api/v1/me/time-entries/timer/start",
        body: { taskId: "task-1" },
      }),
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Pause timer for Literature review",
      }),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Resume timer for Literature review",
      }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Pause timer for Literature review",
      }),
    ).toBeInTheDocument();
  });

  it("offers Start on a task when another task is being timed", async () => {
    server.timers = [timerFor("task-2")];
    renderWithClient(
      <TaskTimerButton taskId="task-1" taskTitle="Literature review" />,
    );

    expect(
      await screen.findByRole("button", {
        name: "Start timer for Literature review",
      }),
    ).toBeInTheDocument();
  });
});

describe("RunningTimerBar", () => {
  it("stays hidden without timers", async () => {
    renderWithClient(<RunningTimerBar />);

    await waitFor(() => expect(server.calls.length).toBe(1));

    expect(
      screen.queryByRole("region", { name: "Open timers" }),
    ).toBeNull();
  });

  it("counts up while running and retains elapsed time when paused", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "Date"],
    });

    server.receivedAt = Date.now();
    server.timers = [
      timerFor("task-1", {
        durationSeconds: 600,
        runningSeconds: 125,
        elapsedSeconds: 725,
      }),
    ];

    renderWithClient(<RunningTimerBar />);

    const bar = await screen.findByRole("region", {
      name: "Task timer: Literature review",
    });

    expect(
      within(bar).getByRole("link", { name: "Literature review" }),
    ).toHaveAttribute("href", "/tasks/task-1");

    expect(within(bar).getByRole("timer")).toHaveTextContent("12:05");

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(within(bar).getByRole("timer")).toHaveTextContent("12:08");

    fireEvent.click(
      within(bar).getByRole("button", {
        name: "Pause timer for Literature review",
      }),
    );

    expect(await within(bar).findByText("Paused")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(within(bar).getByRole("timer")).toHaveTextContent("12:08");

    fireEvent.click(
      within(bar).getByRole("button", {
        name: "Stop timer for Literature review",
      }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: "Open timers" }),
      ).toBeNull(),
    );
  });

  it("pauses and stops one timer without changing another", async () => {
    server.timers = [
      timerFor("task-1", { id: "entry-task" }),
      timerFor("", {
        id: "entry-paper",
        taskId: null,
        moduleId: "paper-1",
        taskTitle: null,
        paperTitle: "Paper one",
      }),
    ];

    renderWithClient(<RunningTimerBar />);

    const taskBar = await screen.findByRole("region", {
      name: "Task timer: Literature review",
    });
    const paperBar = await screen.findByRole("region", {
      name: "Paper timer: Paper one",
    });

    expect(
      within(paperBar).getByRole("link", { name: "Paper one" }),
    ).toHaveAttribute("href", "/modules/paper-1");

    fireEvent.click(
      within(taskBar).getByRole("button", {
        name: "Pause timer for Literature review",
      }),
    );

    await waitFor(() =>
      expect(
        server.timers.find((timer) => timer.id === "entry-task")
          ?.isRunning,
      ).toBe(false),
    );

    expect(
      server.timers.find((timer) => timer.id === "entry-paper")
        ?.isRunning,
    ).toBe(true);

    fireEvent.click(
      within(taskBar).getByRole("button", {
        name: "Stop timer for Literature review",
      }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("region", {
          name: "Task timer: Literature review",
        }),
      ).toBeNull(),
    );

    expect(
      screen.getByRole("region", {
        name: "Paper timer: Paper one",
      }),
    ).toBeInTheDocument();

    expect(server.timers.map((timer) => timer.id)).toEqual([
      "entry-paper",
    ]);
  });
});

describe("simultaneous paper timers", () => {
  it("starts two paper timers without stopping either", async () => {
    renderWithClient(
      <>
        <PaperTimerButton
          moduleId="paper-1"
          paperTitle="Paper one"
        />
        <PaperTimerButton
          moduleId="paper-2"
          paperTitle="Paper two"
        />
      </>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Start timer for Paper one",
      }),
    );

    await screen.findByRole("button", {
      name: "Pause timer for Paper one",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Start timer for Paper two",
      }),
    );

    await screen.findByRole("button", {
      name: "Pause timer for Paper two",
    });

    expect(
      screen.getByRole("button", {
        name: "Pause timer for Paper one",
      }),
    ).toBeInTheDocument();

    expect(server.timers).toHaveLength(2);
    expect(server.timers.every((timer) => timer.isRunning)).toBe(true);
    expect(
      server.calls.some((call) => call.path.endsWith("/stop")),
    ).toBe(false);
  });
});
describe("TaskTimeCard", () => {
  const finished = {
    id: "entry-1",
    taskId: "task-1",
    source: "timer" as const,
    startedAt: "2026-10-27T23:00:00.000Z",
    endedAt: "2026-10-28T00:00:00.000Z",
    note: "Read three papers",
    isOpen: false,
    isRunning: false,
    durationSeconds: 3600,
    runningSeconds: 0,
  };

  it("shows logged time against the estimate, with everyone's total", async () => {
    server.taskTime = {
      taskId: "task-1",
      estimatedHours: "6.00",
      entries: [finished],
      mySeconds: 3600,
      totalSeconds: 5400,
    };
    renderWithClient(
      <TaskTimeCard task={{ id: "task-1", estimatedHours: "6.00" }} />,
    );

    expect(await screen.findByText("Read three papers")).toBeInTheDocument();
    expect(screen.getByText(/logged of/)).toHaveTextContent(
      "1h 30m logged of 6h estimated",
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "25",
    );
    expect(screen.getByText("You: 1h · Everyone: 1h 30m")).toBeInTheDocument();
  });

  it("warns when the time logged goes over the estimate", async () => {
    server.taskTime = {
      taskId: "task-1",
      estimatedHours: "1.00",
      entries: [],
      mySeconds: 5400,
      totalSeconds: 5400,
    };
    renderWithClient(
      <TaskTimeCard task={{ id: "task-1", estimatedHours: "1.00" }} />,
    );

    expect(await screen.findByText(/30m over/)).toBeInTheDocument();
  });

  it("adds time by hand", async () => {
    server.taskTime = {
      taskId: "task-1",
      estimatedHours: null,
      entries: [],
      mySeconds: 0,
      totalSeconds: 0,
    };
    renderWithClient(
      <TaskTimeCard task={{ id: "task-1", estimatedHours: null }} />,
    );

    expect(await screen.findByText(/No time logged yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add time" }));
    const form = screen.getByRole("form", { name: "Add time" });

    fireEvent.click(within(form).getByRole("button", { name: "Add time" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Enter between 1 minute and 24 hours.",
    );

    fireEvent.change(within(form).getByLabelText("Hours"), {
      target: { value: "1" },
    });
    fireEvent.change(within(form).getByLabelText("Minutes"), {
      target: { value: "30" },
    });
    fireEvent.change(within(form).getByLabelText(/What did you do/), {
      target: { value: "  Coded interviews " },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Add time" }));

    await waitFor(() =>
      expect(server.calls).toContainEqual({
        method: "POST",
        path: "/api/v1/me/tasks/task-1/time-entries",
        body: {
          startedAt: middayOn(localDateInput(new Date())).toISOString(),
          minutes: 90,
          note: "Coded interviews",
        },
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "Add time" })).toBeNull(),
    );
  });

  it("keeps manual task time when Cancel or entry switching is declined", async () => {
    server.taskTime = {
      taskId: "task-1",
      estimatedHours: null,
      entries: [finished, { ...finished, id: "entry-2", note: "Second entry" }],
      mySeconds: 7200,
      totalSeconds: 7200,
    };
    renderWithClient(<TaskTimeCard task={{ id: "task-1", estimatedHours: null }} />);
    await checkTimeEntryDraft();
  });

  it("corrects and deletes an entry", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    server.taskTime = {
      taskId: "task-1",
      estimatedHours: null,
      entries: [finished],
      mySeconds: 3600,
      totalSeconds: 3600,
    };
    renderWithClient(
      <TaskTimeCard task={{ id: "task-1", estimatedHours: null }} />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: /^Edit time logged/ }),
    );
    const form = screen.getByRole("form", { name: "Edit time entry" });
    expect(within(form).getByLabelText("Hours")).toHaveValue(1);
    fireEvent.change(within(form).getByLabelText("Minutes"), {
      target: { value: "15" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(server.calls).toContainEqual({
        method: "PATCH",
        path: "/api/v1/me/time-entries/entry-1",
        body: {
          startedAt: finished.startedAt,
          minutes: 75,
          note: "Read three papers",
        },
      }),
    );

    fireEvent.click(
      await screen.findByRole("button", { name: /^Delete time logged/ }),
    );
    await waitFor(() =>
      expect(server.calls).toContainEqual({
        method: "DELETE",
        path: "/api/v1/me/time-entries/entry-1",
        body: undefined,
      }),
    );
  });
});

describe("summaries", () => {
  it("adds up a paper's or project's tasks, counting a running timer", async () => {
    server.timers = [
      timerFor("task-1", { runningSeconds: 1800 }),
    ];
    renderWithClient(
      <TaskTimeSummary
        label="Time on this paper"
        tasks={[
          { id: "task-1", estimatedHours: "2.00", loggedSeconds: 1800 },
          { id: "task-2", estimatedHours: "1.50", loggedSeconds: 0 },
          { id: "task-3", estimatedHours: null, loggedSeconds: 600 },
        ]}
      />,
    );

    // 30m + 10m logged, plus 30m on the timer running now.
    await waitFor(() =>
      expect(screen.getByText(/logged of/)).toHaveTextContent(
        "1h 10m logged of 3h 30m estimated",
      ),
    );
    expect(
      screen.getByRole("progressbar", { name: "Time on this paper" }),
    ).toBeInTheDocument();
  });

  it("shows nothing when no task has an estimate or time", () => {
    const { container } = renderWithClient(
      <TaskTimeSummary
        label="Time on this paper"
        tasks={[{ id: "task-1", estimatedHours: null, loggedSeconds: 0 }]}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a task's logged time", async () => {
    renderWithClient(<LoggedTime task={{ id: "task-1", loggedSeconds: 4500 }} />);
    expect(await screen.findByText("1h 15m")).toBeInTheDocument();
  });
});
