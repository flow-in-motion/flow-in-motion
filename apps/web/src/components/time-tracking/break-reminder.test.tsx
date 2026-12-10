import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiTimer } from "@/api/time-tracking";
import { getBreakState, resetBreakState, setBreakState } from "@/lib/break-state";
import { playChime } from "@/lib/chime";
import { timeTrackingState } from "@/test/time-tracking-mock";

import { BreakReminder } from "./break-reminder";
import { BreakReminderSettingsCard } from "./break-reminder-settings";
import { RunningTimerBar } from "./running-timer-bar";

const resumeTimer = vi.hoisted(() => vi.fn());
vi.mock("@/api/time-tracking", async () => ({
  ...(await import("@/test/time-tracking-mock")),
  useResumeTimer: () => ({ mutateAsync: resumeTimer, isPending: false }),
}));
vi.mock("@/lib/chime", () => ({ playChime: vi.fn(), primeChime: vi.fn() }));

const MINUTE = 60_000;
const NOW = new Date("2026-10-28T01:00:00.000Z").getTime();
const BREAK_PROMPT_TITLES = ["Time for a break", "Break's over"] as const;

function timer(overrides: Partial<ApiTimer> = {}): ApiTimer {
  return {
    id: "entry-1",
    taskId: "task-1",
    tenantId: "tenant-1",
    taskTitle: "Literature review",
    taskDisplayId: "TSK-0001",
    startedAt: new Date(NOW - 60 * MINUTE).toISOString(),
    isOpen: true,
    isRunning: true,
    durationSeconds: 0,
    runningSeconds: 0,
    elapsedSeconds: 0,
    ...overrides,
  };
}

function showTimer(value: ApiTimer | null) {
  showTimers(value ? [value] : []);
}

function showTimers(timers: ApiTimer[]) {
  timeTrackingState.current = {
    timers,
    receivedAt: Date.now(),
  };
}

function showBreakPrompt(title: (typeof BREAK_PROMPT_TITLES)[number]) {
  if (title === "Break's over") {
    showTimer(timer({ isRunning: false }));
    setBreakState({ breakEndsAt: NOW, pausedTimerIds: ["entry-1"] });
  } else {
    showTimer(timer({ runningSeconds: 50 * 60 }));
  }
}

function setTabVisibility(visibility: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: visibility,
  });
  fireEvent(document, new Event("visibilitychange"));
}

beforeEach(() => {
  timeTrackingState.pauseTimer = vi.fn().mockResolvedValue({ timer: null });
  resumeTimer.mockReset().mockResolvedValue({ timer: null });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetBreakState();
  timeTrackingState.breakReminders = {
    enabled: true,
    workMinutes: 50,
    breakMinutes: 10,
    notifications: false,
    sound: true,
  };
  vi.mocked(playChime).mockClear();
  showTimer(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "visible",
  });
});

describe("BreakReminder", () => {
  it.each(BREAK_PROMPT_TITLES)("shakes %s on an outside click and keeps Escape working", async (title) => {
    showBreakPrompt(title);
    render(<BreakReminder />);
    const dialog = screen.getByRole("dialog", { name: title });
    expect(dialog).not.toHaveAttribute("data-break-dialog-shaking");

    // Radix attaches the outside pointer listener after the dialog mounts.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);
    expect(dialog).toBeVisible();
    expect(dialog).toHaveAttribute("data-break-dialog-shaking", "true");
    expect(getBreakState().snoozeUntil).toBeNull();
    expect(getBreakState().dismissedBreakEnd).toBeNull();

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    if (title === "Break's over") {
      expect(getBreakState().dismissedBreakEnd).toBe(NOW);
      expect(resumeTimer).not.toHaveBeenCalled();
    } else {
      expect(getBreakState().snoozeUntil).toBe(NOW + 10 * MINUTE);
    }
  });

  it("keeps the dialog open without a shake when reduced motion is enabled", async () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    showBreakPrompt("Time for a break");
    render(<BreakReminder />);
    const dialog = screen.getByRole("dialog", { name: "Time for a break" });

    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);

    expect(dialog).toBeVisible();
    expect(dialog).not.toHaveAttribute("data-break-dialog-shaking");
  });

  it.each(BREAK_PROMPT_TITLES)("alternates the hidden tab title for %s and restores it", (title) => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(NOW);
    const originalTitle = document.title;
    const normalTitle = "A custom app title";
    document.title = normalTitle;
    showBreakPrompt(title);
    const view = render(<BreakReminder />);
    try {
      expect(document.title).toBe(normalTitle);
      setTabVisibility("hidden");
      expect(document.title).toBe(title);
      act(() => vi.advanceTimersByTime(1999));
      expect(document.title).toBe(title);
      act(() => vi.advanceTimersByTime(1));
      expect(document.title).toBe(normalTitle);
      act(() => vi.advanceTimersByTime(2000));
      expect(document.title).toBe(title);

      setTabVisibility("visible");
      expect(document.title).toBe(normalTitle);
      act(() => vi.advanceTimersByTime(2000));
      expect(document.title).toBe(normalTitle);

      setTabVisibility("hidden");
      expect(document.title).toBe(title);
      fireEvent.keyDown(screen.getByRole("dialog", { name: title }), { key: "Escape" });
      expect(document.title).toBe(normalTitle);
      act(() => vi.advanceTimersByTime(2000));
      expect(document.title).toBe(normalTitle);
    } finally {
      view.unmount();
      document.title = originalTitle;
    }
  });

  it("stays quiet before the chosen time", () => {
    showTimer(timer({ runningSeconds: 20 * 60 }));
    render(<BreakReminder />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reminds after the chosen time of work, and can be snoozed", () => {
    showTimer(timer({ runningSeconds: 52 * 60 }));
    const { rerender } = render(<BreakReminder />);

    const dialog = screen.getByRole("dialog", { name: "Time for a break" });
    expect(dialog).toHaveTextContent(
      "You've been working for 52m on “Literature review”",
    );
    expect(dialog).toHaveTextContent(
      "Your timer pauses during the break. Select Resume when you’re back.",
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Snooze 10 minutes" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getBreakState().snoozeUntil).toBe(NOW + 10 * MINUTE);

    vi.setSystemTime(NOW + 10 * MINUTE);
    rerender(<BreakReminder />);
    expect(screen.getByRole("dialog", { name: "Time for a break" })).toBeInTheDocument();
  });

  it("pauses the timer for a break of the chosen length", async () => {
    showTimer(timer({ runningSeconds: 50 * 60 }));
    timeTrackingState.pauseTimer = vi.fn(async () => {
      showTimer(timer({ isRunning: false, durationSeconds: 50 * 60 }));
      return { timer: timeTrackingState.current.timers[0] ?? null };
    });
    const { rerender } = render(<BreakReminder />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Take a 10-minute break" }),
      );
    });
    rerender(<BreakReminder />);

    expect(timeTrackingState.pauseTimer).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getBreakState()).toEqual(
      expect.objectContaining({
        breakEndsAt: NOW + 10 * MINUTE,
        pausedTimerIds: ["entry-1"],
        streakStart: null,
      }),
    );
  });

  it("chimes once when the reminder pops up", () => {
    showTimer(timer({ runningSeconds: 50 * 60 }));
    const { rerender } = render(<BreakReminder />);
    rerender(<BreakReminder />);
    rerender(<BreakReminder />);

    expect(playChime).toHaveBeenCalledTimes(1);
    expect(playChime).toHaveBeenCalledWith("reminder");
  });

  it("stays silent when the sound is turned off", () => {
    timeTrackingState.breakReminders.sound = false;
    showTimer(timer({ runningSeconds: 50 * 60 }));
    render(<BreakReminder />);

    expect(screen.getByRole("dialog", { name: "Time for a break" })).toBeInTheDocument();
    expect(playChime).not.toHaveBeenCalled();
  });

  it("chimes when a break is over", () => {
    showTimer(timer({ isRunning: false, durationSeconds: 3000 }));
    setBreakState({ breakEndsAt: NOW - 1, lastSeenRunningAt: NOW - 11 * MINUTE });
    const { rerender } = render(<BreakReminder />);
    rerender(<BreakReminder />);

    expect(playChime).toHaveBeenCalledTimes(1);
    expect(playChime).toHaveBeenCalledWith("break-over");
  });

  it("opens the resume prompt when the break ends with a timer still paused", () => {
    showTimer(timer({ isRunning: false }));
    setBreakState({ breakEndsAt: NOW + MINUTE, pausedTimerIds: ["entry-1"] });
    const { rerender } = render(<BreakReminder />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    vi.setSystemTime(NOW + MINUTE);
    rerender(<BreakReminder />);

    const dialog = screen.getByRole("dialog", { name: "Break's over" });
    expect(dialog).toHaveTextContent("Your timer is still paused.");
    expect(within(dialog).getByRole("button", { name: "Resume timer" })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Not yet" })).toBeEnabled();
    expect(playChime).toHaveBeenCalledWith("break-over");
  });

  it("keeps the background break-end notification until clicked and focuses the app", () => {
    const notify = vi.fn();
    const close = vi.fn();
    const notifications: FakeNotification[] = [];
    class FakeNotification {
      static permission = "granted";
      onclick: (() => void) | null = null;
      constructor(title: string, options: NotificationOptions) {
        notify(title, options);
        notifications.push(this);
      }
      close = close;
    }
    vi.stubGlobal("Notification", FakeNotification);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    timeTrackingState.breakReminders.notifications = true;
    const paused = timer({ isRunning: false });
    showTimer(paused);
    setBreakState({ breakEndsAt: NOW, pausedTimerIds: [paused.id] });

    const { rerender } = render(<BreakReminder />);
    rerender(<BreakReminder />);

    expect(notify.mock.calls).toEqual([
      ["Break's over", expect.objectContaining({ requireInteraction: true })],
    ]);
    const focus = vi.spyOn(window, "focus").mockImplementation(() => {});
    try {
      const [notification] = notifications;
      expect(notification?.onclick).toBeTypeOf("function");
      notification?.onclick?.();
      expect(focus).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledOnce();
    } finally {
      focus.mockRestore();
    }
  });

  it("only resumes the task and paper timers paused by the break", async () => {
    showTimers([
      timer({ runningSeconds: 50 * 60 }),
      timer({ id: "paper-entry", taskId: null, moduleId: "paper-1", runningSeconds: 120 }),
      timer({ id: "already-paused", isRunning: false }),
    ]);
    timeTrackingState.pauseTimer.mockImplementation(async (id: string) => {
      showTimers(timeTrackingState.current.timers.map((item) =>
        item.id === id ? { ...item, isRunning: false } : item,
      ));
    });
    const { rerender } = render(<BreakReminder />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Take a 10-minute break" }));
    });
    expect(getBreakState().pausedTimerIds).toEqual(["entry-1", "paper-entry"]);

    vi.setSystemTime(NOW + 10 * MINUTE);
    rerender(<BreakReminder />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resume timer" }));
    });

    expect(resumeTimer.mock.calls).toEqual([["entry-1"], ["paper-entry"]]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getBreakState().pausedTimerIds).toEqual([]);
  });

  it("dismisses the prompt with Not yet and leaves timers paused after reopening the app", () => {
    showTimer(timer({ isRunning: false }));
    setBreakState({ breakEndsAt: NOW, pausedTimerIds: ["entry-1"] });
    const view = render(<BreakReminder />);
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(resumeTimer).not.toHaveBeenCalled();
    expect(timeTrackingState.current.timers[0]?.isRunning).toBe(false);
    expect(getBreakState().dismissedBreakEnd).toBe(NOW);

    view.unmount();
    render(<BreakReminder />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows a partial resume failure and retries only the timer that failed", async () => {
    showTimers([timer({ isRunning: false }), timer({ id: "entry-2", isRunning: false })]);
    setBreakState({ breakEndsAt: NOW, pausedTimerIds: ["entry-1", "entry-2"] });
    resumeTimer.mockImplementationOnce(async () => {
      showTimers([timer(), timer({ id: "entry-2", isRunning: false })]);
    }).mockRejectedValueOnce(new Error("Cannot resume"));

    render(<BreakReminder />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resume timer" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't resume one timer");
    expect(getBreakState().pausedTimerIds).toEqual(["entry-2"]);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resume timer" }));
    });
    expect(resumeTimer.mock.calls).toEqual([["entry-1"], ["entry-2"], ["entry-2"]]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("records earlier successful pauses when a break needs a retry to start", async () => {
    showTimers([timer({ runningSeconds: 50 * 60 }), timer({ id: "entry-2", runningSeconds: 50 * 60 })]);
    timeTrackingState.pauseTimer.mockImplementationOnce(async () => {
      showTimers([timer({ isRunning: false }), timer({ id: "entry-2", runningSeconds: 50 * 60 })]);
    }).mockRejectedValueOnce(new Error("Cannot pause"))
      .mockImplementationOnce(async () => {
        showTimers([timer({ isRunning: false }), timer({ id: "entry-2", isRunning: false })]);
      });

    render(<BreakReminder />);
    const takeBreak = () => fireEvent.click(screen.getByRole("button", { name: "Take a 10-minute break" }));
    await act(async () => { takeBreak(); });
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't pause 1 timer");
    expect(getBreakState().breakEndsAt).toBeNull();

    await act(async () => { takeBreak(); });
    expect(timeTrackingState.pauseTimer.mock.calls).toEqual([["entry-1"], ["entry-2"], ["entry-2"]]);
    expect(getBreakState().pausedTimerIds).toEqual(["entry-1", "entry-2"]);
  });

  it("doesn't remind when reminders are turned off", () => {
    timeTrackingState.breakReminders.enabled = false;
    showTimer(timer({ runningSeconds: 120 * 60 }));
    render(<BreakReminder />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("notifies when another app is in front, even though the tab is showing", () => {
    const shown: string[] = [];
    class FakeNotification {
      static permission = "granted";
      onclick: (() => void) | null = null;
      constructor(title: string) {
        shown.push(title);
      }
      close() {}
    }
    vi.stubGlobal("Notification", FakeNotification);
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    timeTrackingState.breakReminders.notifications = true;
    showTimer(timer({ runningSeconds: 50 * 60 }));

    render(<BreakReminder />);

    expect(shown).toEqual(["Time for a break"]);
    hasFocus.mockRestore();
  });

  it("doesn't send a notification while the app is in front", () => {
    const shown: string[] = [];
    class FakeNotification {
      static permission = "granted";
      onclick: (() => void) | null = null;
      constructor(title: string) {
        shown.push(title);
      }
      close() {}
    }
    vi.stubGlobal("Notification", FakeNotification);
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    timeTrackingState.breakReminders.notifications = true;
    showTimer(timer({ runningSeconds: 50 * 60 }));

    render(<BreakReminder />);

    expect(screen.getByRole("dialog", { name: "Time for a break" })).toBeInTheDocument();
    expect(shown).toEqual([]);
    hasFocus.mockRestore();
  });

  it("shows a system notification when the app is in the background", () => {
    const shown: Array<{ title: string; body?: string; requireInteraction?: boolean }> = [];
    class FakeNotification {
      static permission = "granted";
      onclick: (() => void) | null = null;
      constructor(title: string, options?: NotificationOptions) {
        shown.push({ title, body: options?.body, requireInteraction: options?.requireInteraction });
      }
      close() {}
    }
    vi.stubGlobal("Notification", FakeNotification);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    timeTrackingState.breakReminders.notifications = true;
    showTimer(timer({ runningSeconds: 50 * 60 }));

    const { rerender } = render(<BreakReminder />);
    rerender(<BreakReminder />);

    expect(shown).toEqual([
      {
        title: "Time for a break",
        body: "You've been working for 50m. Step away for 10 minutes.",
        requireInteraction: true,
      },
    ]);
  });
  it("does not add overlapping timer durations together", () => {
    timeTrackingState.current = {
      timers: [
        timer({ id: "entry-1", runningSeconds: 30 * 60 }),
        timer({
          id: "entry-2",
          taskId: null,
          moduleId: "paper-1",
          taskTitle: null,
          paperTitle: "Paper one",
          runningSeconds: 30 * 60,
        }),
      ],
      receivedAt: NOW,
    };

    render(<BreakReminder />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("pauses every running timer for a break, leaving paused timers alone", async () => {
    timeTrackingState.current = {
      timers: [
        timer({ id: "entry-1", runningSeconds: 50 * 60 }),
        timer({
          id: "entry-2",
          taskId: null,
          moduleId: "paper-1",
          taskTitle: null,
          paperTitle: "Paper one",
          runningSeconds: 20 * 60,
        }),
        timer({
          id: "entry-3",
          taskId: "task-3",
          isRunning: false,
        }),
      ],
      receivedAt: NOW,
    };

    render(<BreakReminder />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: "Take a 10-minute break",
        }),
      );
    });

    expect(timeTrackingState.pauseTimer).toHaveBeenCalledTimes(2);
    expect(timeTrackingState.pauseTimer).toHaveBeenCalledWith("entry-1");
    expect(timeTrackingState.pauseTimer).toHaveBeenCalledWith("entry-2");
    expect(timeTrackingState.pauseTimer).not.toHaveBeenCalledWith("entry-3");
  });
});

describe("RunningTimerBar during a break", () => {
  function renderBar() {
    return render(
      <MemoryRouter>
        <RunningTimerBar />
      </MemoryRouter>,
    );
  }

  it("counts the break down", () => {
    showTimer(timer({ isRunning: false, durationSeconds: 3000 }));
    setBreakState({ breakEndsAt: NOW + 4 * MINUTE });
    renderBar();

    const bar = screen.getByRole("region", { name: "Open timers" });

    expect(bar).toHaveTextContent("On a break");
    expect(
      within(bar).getByRole("timer", { name: "Break time left" }),
    ).toHaveTextContent("04:00");
    expect(
      within(bar).getByRole("button", {
        name: "Resume timer for Literature review",
      }),
    ).toBeInTheDocument();
  });

  it("says when the break is over", () => {
    showTimer(timer({ isRunning: false, durationSeconds: 3000 }));
    setBreakState({ breakEndsAt: NOW - 1 });
    renderBar();

    const bar = screen.getByRole("region", { name: "Open timers" });

    expect(bar).toHaveTextContent("Break's over");
    expect(
      within(bar).getByRole("button", {
        name: "Resume timer for Literature review",
      }),
    ).toBeInTheDocument();
  });
});

describe("BreakReminderSettingsCard", () => {
  beforeEach(() => {
    timeTrackingState.saveBreakReminders = vi.fn().mockResolvedValue(undefined);
  });

  it("saves the chosen rhythm", async () => {
    render(<BreakReminderSettingsCard />);

    expect(screen.getByRole("button", { name: "50 min" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "25 min" }));
    });
    expect(timeTrackingState.saveBreakReminders).toHaveBeenCalledWith({
      enabled: true,
      workMinutes: 25,
      breakMinutes: 10,
      notifications: false,
      sound: true,
    });
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });

  it("saves a custom reminder time and break length", async () => {
    render(<BreakReminderSettingsCard />);

    const [customWork, customBreak] = screen.getAllByRole("button", {
      name: "Custom",
    });
    fireEvent.click(customWork!);
    const workInput = screen.getByLabelText("Remind me after, in minutes");
    fireEvent.change(workInput, { target: { value: "35" } });
    await act(async () => {
      fireEvent.keyDown(workInput, { key: "Enter" });
    });
    expect(timeTrackingState.saveBreakReminders).toHaveBeenLastCalledWith(
      expect.objectContaining({ workMinutes: 35 }),
    );

    fireEvent.click(customBreak!);
    const breakInput = screen.getByLabelText("Break length, in minutes");
    fireEvent.change(breakInput, { target: { value: "7" } });
    await act(async () => {
      fireEvent.blur(breakInput);
    });
    expect(timeTrackingState.saveBreakReminders).toHaveBeenLastCalledWith(
      expect.objectContaining({ breakMinutes: 7 }),
    );
  });

  it("explains the allowed range for a custom time", async () => {
    render(<BreakReminderSettingsCard />);

    fireEvent.click(screen.getAllByRole("button", { name: "Custom" })[1]!);
    const breakInput = screen.getByLabelText("Break length, in minutes");
    fireEvent.change(breakInput, { target: { value: "90" } });
    await act(async () => {
      fireEvent.blur(breakInput);
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose between 1 and 60 minutes.",
    );
    expect(timeTrackingState.saveBreakReminders).not.toHaveBeenCalled();
  });

  it("shows a saved custom time as Custom", () => {
    timeTrackingState.breakReminders = {
      ...timeTrackingState.breakReminders,
      workMinutes: 35,
    };
    render(<BreakReminderSettingsCard />);

    expect(screen.getAllByRole("button", { name: "Custom" })[0]).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Remind me after, in minutes")).toHaveValue(35);
    expect(screen.getByRole("button", { name: "50 min" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("asks the browser before turning on notifications", async () => {
    const requestPermission = vi.fn().mockResolvedValue("granted");
    vi.stubGlobal("Notification", { permission: "default", requestPermission });
    render(<BreakReminderSettingsCard />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("checkbox", { name: /Also show a system notification/ }),
      );
    });

    expect(requestPermission).toHaveBeenCalled();
    expect(timeTrackingState.saveBreakReminders).toHaveBeenCalledWith(
      expect.objectContaining({ notifications: true }),
    );
  });

  it("explains when notifications are blocked", async () => {
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission: vi.fn().mockResolvedValue("denied"),
    });
    render(<BreakReminderSettingsCard />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("checkbox", { name: /Also show a system notification/ }),
      );
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Notifications are blocked for this site",
    );
    expect(timeTrackingState.saveBreakReminders).not.toHaveBeenCalled();
  });

  it("waits for the browser when notifications are on but not yet allowed", async () => {
    timeTrackingState.breakReminders.notifications = true;
    const requestPermission = vi.fn(async () => {
      fakeNotification.permission = "granted";
      return "granted";
    });
    const fakeNotification = { permission: "default", requestPermission };
    vi.stubGlobal("Notification", fakeNotification);
    render(<BreakReminderSettingsCard />);

    const checkbox = screen.getByRole("checkbox", {
      name: /Also show a system notification/,
    });
    expect(checkbox).not.toBeChecked();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Allow notifications" }));
    });

    expect(requestPermission).toHaveBeenCalled();
    expect(checkbox).toBeChecked();
    expect(screen.getByText("Notifications are on")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow notifications" })).toBeNull();
  });

  it("explains how to allow notifications when the browser doesn't ask", async () => {
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission: vi.fn().mockResolvedValue("default"),
    });
    render(<BreakReminderSettingsCard />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("checkbox", { name: /Also show a system notification/ }),
      );
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "open Site settings, set Notifications to Allow",
    );
    expect(timeTrackingState.saveBreakReminders).not.toHaveBeenCalled();
  });

  it("can turn the sound off, and play it to hear it", async () => {
    render(<BreakReminderSettingsCard />);

    fireEvent.click(screen.getByRole("button", { name: "Play sound" }));
    expect(playChime).toHaveBeenCalledWith("reminder");

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Play a sound/ }));
    });
    expect(timeTrackingState.saveBreakReminders).toHaveBeenCalledWith(
      expect.objectContaining({ sound: false }),
    );
  });

  it("can turn reminders off", async () => {
    render(<BreakReminderSettingsCard />);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Remind me to take breaks/ }));
    });
    expect(timeTrackingState.saveBreakReminders).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });
});
