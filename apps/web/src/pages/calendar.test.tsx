import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { useCalendarRecords } from "@/api/calendar-records";
import CalendarPage from "@/pages/calendar";

type CalendarEventFixture = {
  id: string;
  tenantId: string;
  createdBy: string;
  title: string;
  eventDate: string;
  createdAt: string;
  updatedAt: string;
};

// Mirrors react-query's cache-subscription behaviour so hand-written mocks
// still trigger a re-render when the underlying fixture data changes.
const calendarEventsStore = vi.hoisted(() => {
  let items: CalendarEventFixture[] = [];
  const listeners = new Set<() => void>();
  return {
    get: () => items,
    set: (next: CalendarEventFixture[]) => {
      items = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

const fixtures = vi.hoisted(() => {
  const today = new Date();
  const dueDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-15`;
  return {
    dueDate,
    recordRequests: vi.fn(),
    recordFailure: null as Error | null,
    pendingTasks: false,
    retryRecords: vi.fn(),
    milestoneRequests: vi.fn(),
    reviewRequests: vi.fn(),
    reviews: [] as { id: string; kind: "journal" | "examination"; status: string; dueOn: string; manuscriptTitle?: string; studentName?: string }[],
    projects: [
      {
        id: "project-1",
        title: "Research launch",
        scheduledFor: dueDate,
        dueDate,
        status: "Active",
      },
    ],
    modules: [
      {
        id: "module-1",
        title: "Analysis module",
        dueDate: dueDate as string | null,
        workingDate: null as string | null,
        plannedHours: null as string | null,
        projectId: "project-1",
      },
    ],
    conferences: [
      {
        id: "conference-1",
        acronym: "CONF",
        name: "Research Conference",
        location: "Sydney, Australia",
        submissionDue: dueDate,
        preparationDate: dueDate,
        startDate: dueDate,
        endDate: dueDate,
      },
      {
        id: "conference-partial",
        acronym: null,
        name: "Conference details pending",
        location: null,
        submissionDue: null,
        startDate: null,
        endDate: null,
      },
    ],
    tasks: [
      {
        id: "task-1",
        title: "Submit ethics application",
        dueDate,
        projectId: "project-1",
      },
    ],
    notes: [
      {
        id: "note-1",
        title: "Follow up with collaborator",
        followUpDate: dueDate,
      },
    ],
  };
});

vi.mock("@/api/reviews", () => ({
  useReviewDeadlines: (...args: unknown[]) => {
    fixtures.reviewRequests(...args);
    return { data: { data: fixtures.reviews }, isEnabled: args[2], isPending: false, isError: false };
  },
  reviewRecordPath: (kind: string, id: string) => `/future/reviews-hdr-examinations?kind=${kind}&record=${id}`,
}));

vi.mock("@/api/calendar-records", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useCalendarRecords: (...args: Parameters<typeof useCalendarRecords>) => {
      const source = args[2];
      fixtures.recordRequests(...args);
      const events = useSyncExternalStore(
        calendarEventsStore.subscribe,
        calendarEventsStore.get,
      );
      const error = source === "modules" ? fixtures.recordFailure : null;
      const isPending = source === "tasks" && fixtures.pendingTasks;
      const records = {
        projects: fixtures.projects,
        modules: fixtures.modules,
        tasks: fixtures.tasks,
        notes: fixtures.notes,
        "calendar-events": events,
        fundings: [
          { id: "grant", fundingBody: "Science Council", scheme: "Early career", applicationDeadline: fixtures.dueDate, followUpDate: fixtures.dueDate },
          { id: "undated", fundingBody: "No dates" },
        ],
      };
      return {
        data: isPending ? undefined : records[source],
        isEnabled: args[3],
        isPending,
        isError: Boolean(error),
        error,
        refetch: fixtures.retryRecords,
      };
    },
  };
});

vi.mock("@/api/hooks", () => {
  return {
    useCurrentWorkspace: () => ({
      data: { id: "workspace-1" },
      isPending: false,
    }),
    useMe: () => ({ data: { id: "user-owner" } }),
    useCalendarMilestones: (...args: unknown[]) => ({
      _request: fixtures.milestoneRequests(...args),
      isEnabled: args[2],
      data: {
        supervision: [{ id: "student", name: "Student A", startDate: fixtures.dueDate, submissionDueDate: fixtures.dueDate }],
        registers: [
          { id: "approval", kind: "ethics", name: "Interview study", applicationDate: fixtures.dueDate, expiryDate: fixtures.dueDate, amendments: [{ name: "Consent", date: fixtures.dueDate }] },
          { id: "panel", kind: "service", name: "Editorial board", startDate: fixtures.dueDate, endDate: fixtures.dueDate },
        ],
        requests: [{ id: "request", kind: "journal", title: "Requested review", requestedOn: fixtures.dueDate }],
        journals: [{ id: "journal", moduleId: "module-1", journal: "Science", submittedDate: fixtures.dueDate, decisionDate: fixtures.dueDate }],
        submissions: [{ id: "poster", conferenceId: "conference-partial", conference: "Research meeting", title: "Poster", submissionDue: fixtures.dueDate, presentedDate: fixtures.dueDate }],
      },
    }),
    useConferenceCalendar: (_tenantId: string, isEnabled: boolean) => ({
      isEnabled,
      data: {
        data: fixtures.conferences,
        meta: {
          page: 1,
          pageSize: 20,
          totalItems: fixtures.conferences.length,
          totalPages: 1,
        },
      },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    }),
    useCreateCalendarEvent: () => ({
      mutateAsync: vi.fn(
        async (input: { title: string; eventDate: string }) => {
          const current = calendarEventsStore.get();
          const event: CalendarEventFixture = {
            id: `event-${current.length + 1}`,
            tenantId: "workspace-1",
            createdBy: "user-owner",
            title: input.title,
            eventDate: input.eventDate,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          };
          calendarEventsStore.set([...current, event]);
          return event;
        },
      ),
    }),
    useUpdateCalendarEvent: () => ({
      mutateAsync: vi.fn(
        async ({
          eventId,
          input,
        }: {
          eventId: string;
          input: { title: string; eventDate: string };
        }) => {
          const updated = calendarEventsStore
            .get()
            .map((item) =>
              item.id === eventId ? { ...item, ...input } : item,
            );
          calendarEventsStore.set(updated);
          return updated.find((item) => item.id === eventId);
        },
      ),
    }),
    useDeleteCalendarEvent: () => ({
      mutateAsync: vi.fn(async (eventId: string) => {
        calendarEventsStore.set(
          calendarEventsStore.get().filter((item) => item.id !== eventId),
        );
      }),
    }),
  };
});

const filterButton = () => screen.getByRole("button", { name: /^Filter by categories/ });

/** Ticks or unticks categories in the filter menu, then closes it. */
function toggleCategories(...names: string[]) {
  fireEvent.keyDown(filterButton(), { key: "Enter" });
  for (const name of names) fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
}

function showOnly(name: string) {
  const clear = screen.queryByRole("button", { name: "Show all" });
  if (clear) fireEvent.click(clear);
  toggleCategories(name);
}

describe("CalendarPage", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    calendarEventsStore.set([]);
    fixtures.recordRequests.mockClear();
    fixtures.recordFailure = null;
    fixtures.pendingTasks = false;
    fixtures.retryRecords.mockClear();
    fixtures.milestoneRequests.mockClear();
    fixtures.reviewRequests.mockClear();
  });

  it("shows all date sources in the dashboard agenda once and links to their records", () => {
    render(<MemoryRouter><CalendarPage agenda /></MemoryRouter>);
    for (const source of ["projects", "modules"]) {
      expect(fixtures.recordRequests).toHaveBeenCalledWith("workspace-1", "user-owner", source, true);
    }
    const range = fixtures.recordRequests.mock.calls.find(([, , source]) => source === "tasks")?.[4];
    expect((Date.parse(range.through) - Date.parse(range.from)) / 86_400_000).toBe(41);
    expect(fixtures.recordRequests).toHaveBeenCalledWith("workspace-1", "user-owner", "notes", true, range);
    expect(fixtures.recordRequests).toHaveBeenCalledWith("workspace-1", "user-owner", "calendar-events", true, range);
    expect(fixtures.recordRequests).toHaveBeenCalledWith("workspace-1", "user-owner", "fundings", true, range);
    expect(fixtures.milestoneRequests).toHaveBeenCalledWith("workspace-1", "user-owner", true, range);
    for (const [name, path] of [
      ["Research launch — scheduled", "/projects/project-1"],
      ["Science Council · Early career — application deadline", "/funding/grant"],
      ["Science Council · Early career — follow-up", "/funding/grant"],
      ["Student A — supervision starts", "/future/hdr-students"],
      ["Student A — submission due", "/future/hdr-students"],
      ["Interview study — application", "/ethics"],
      ["Interview study — approval expires", "/ethics"],
      ["Interview study — amendment · Consent", "/ethics"],
      ["Editorial board — starts", "/service"],
      ["Editorial board — ends", "/service"],
      ["Requested review — requested", "/future/reviews-hdr-examinations?kind=journal&record=request"],
      ["Analysis module — submitted to Science", "/modules/module-1"],
      ["Analysis module — decision from Science", "/modules/module-1"],
      ["Poster — submission due · Research meeting", "/conferences/conference-partial"],
      ["Poster — presentation · Research meeting", "/conferences/conference-partial"],
    ]) {
      expect(screen.getByText(name).closest("a")).toHaveAttribute("href", path);
    }
    expect(screen.queryByText(/No dates/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    const taskRequests = fixtures.recordRequests.mock.calls.filter(([, , source]) => source === "tasks");
    const nextRange = taskRequests[taskRequests.length - 1]?.[4];
    expect(nextRange).not.toEqual(range);
    expect(fixtures.recordRequests).toHaveBeenCalledWith("workspace-1", "user-owner", "notes", true, nextRange);
    expect(screen.queryByText(/Early career/)).not.toBeInTheDocument();
    expect(screen.getByText("No matching activities this month.")).toBeInTheDocument();
  });

  it.each([false, true])("keeps available activities visible when a source fails (agenda=%s)", (agenda) => {
    fixtures.recordFailure = new Error("Could not load all papers.");
    render(<MemoryRouter><CalendarPage agenda={agenda} /></MemoryRouter>);

    expect(screen.getByRole("alert")).toHaveTextContent("Some activities could not be loaded");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load all papers.");
    expect(screen.getAllByRole("link", { name: /Follow up with collaborator/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Analysis module")).not.toBeInTheDocument();
    if (!agenda) expect(screen.getByRole("table", { name: "Monthly calendar" })).toBeInTheDocument();
    expect(screen.queryByText("No matching activities this month.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(fixtures.retryRecords).toHaveBeenCalledTimes(1);

    toggleCategories("Notes");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Follow up with collaborator/ }).length).toBeGreaterThan(0);
  });

  it("keeps available activities visible while other sources are loading", () => {
    fixtures.pendingTasks = true;
    const { rerender } = render(<MemoryRouter><CalendarPage agenda /></MemoryRouter>);
    expect(screen.getByRole("status")).toHaveTextContent("Loading more activities");
    expect(screen.getByRole("link", { name: /Follow up with collaborator/ })).toBeInTheDocument();
    expect(screen.queryByText("Submit ethics application")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.queryByText("No matching activities this month.")).not.toBeInTheDocument();

    fixtures.pendingTasks = false;
    rerender(<MemoryRouter><CalendarPage agenda /></MemoryRouter>);
    expect(screen.getByRole("status")).toHaveTextContent("No matching activities this month.");
  });

  it("keeps the planner filters independent and enables only the saved filter's sources", () => {
    window.localStorage.setItem(
      "flow-calendar-filter:workspace-1:user-owner:agenda",
      JSON.stringify(["note"]),
    );
    const { rerender } = render(<MemoryRouter><CalendarPage agenda /></MemoryRouter>);
    const enabledRecords = () => fixtures.recordRequests.mock.calls
      .filter(([, , , enabled]) => enabled)
      .map(([, , source]) => source);
    expect(enabledRecords()).toEqual(["notes"]);
    expect(fixtures.milestoneRequests).toHaveBeenCalledWith("workspace-1", "user-owner", false, expect.any(Object));
    expect(fixtures.reviewRequests).toHaveBeenCalledWith("workspace-1", "all", false, expect.any(Object));
    expect(filterButton()).toHaveAccessibleName("Filter by categories: Notes");

    rerender(<MemoryRouter><CalendarPage key="calendar" /></MemoryRouter>);
    expect(filterButton()).toHaveTextContent("All categories");
    expect(screen.getByRole("columnheader", { name: "Monday" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Research launch" })).not.toHaveLength(0);
  });

  it.each([false, true])("uses dated item icons with accessible type text (agenda=%s)", (agenda) => {
    render(<MemoryRouter><CalendarPage agenda={agenda} /></MemoryRouter>);
    const [year, month, day] = fixtures.dueDate.split("-").map(Number);
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: "full" }).format(new Date(year, month - 1, day));

    for (const [title, kind, icon] of [
      ["Research launch", "Project", "folder-kanban"],
      ["Analysis module", "Paper", "boxes"],
    ]) {
      const rows = screen.getAllByText(title).map((node) => node.closest("a"));
      expect(rows).toHaveLength(agenda ? 1 : 2);
      const dateIds = new Set<string>();
      for (const row of rows) {
        expect(row?.querySelector(`svg.lucide-${icon}`)).toHaveAttribute("aria-hidden", "true");
        const ids = row?.getAttribute("aria-describedby")?.split(" ") ?? [];
        const dateId = ids[ids.length - 1];
        expect(document.getElementById(dateId)).toHaveAttribute("datetime", fixtures.dueDate);
        dateIds.add(dateId);
        if (row?.hasAttribute("title")) {
          expect(row).toHaveAccessibleDescription(`${kind} ${date}`);
        } else {
          expect(row).toHaveAccessibleName(new RegExp(kind));
          expect(row).toHaveAccessibleDescription(date);
        }
      }
      expect(dateIds.size).toBe(rows.length);
    }
  });

  it("filters funding, service, supervision and ethics on the monthly calendar", () => {
    render(<MemoryRouter><CalendarPage /></MemoryRouter>);
    for (const [filter, visible] of [
      ["Funding", /Early career/],
      ["Supervision", /Student A/],
      ["Ethics", /Interview study/],
      ["Service", /Editorial board/],
    ] as const) {
      showOnly(filter);
      const links = screen.getAllByRole("link");
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) expect(link).toHaveTextContent(visible);
    }
  });

  it("shows planned paper work alongside its unchanged deadline using all accessible papers", () => {
    const original = fixtures.modules;
    try {
      fixtures.modules = [
        ...Array.from({ length: 24 }, (_, index) => ({ ...original[0]!, id: `paper-${index}`, title: `Other paper ${index}`, dueDate: null })),
        { ...original[0]!, id: "paper-25", title: "Twenty-fifth paper", workingDate: fixtures.dueDate, plannedHours: "1.5" },
      ];
      render(<MemoryRouter><CalendarPage /></MemoryRouter>);
      expect(fixtures.recordRequests).toHaveBeenCalledWith("workspace-1", "user-owner", "modules", true);
      expect(screen.getAllByRole("link", { name: "Twenty-fifth paper" }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: /Work on Twenty-fifth paper \(1h 30m\)/ }).length).toBeGreaterThan(0);
      showOnly("Tasks");
      expect(screen.queryByRole("link", { name: "Twenty-fifth paper" })).not.toBeInTheDocument();
    } finally { fixtures.modules = original; }
  });

  it("starts with every filter unselected and shows all due dates", () => {
    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    expect(
      screen.getAllByRole("link", { name: "Research launch" }),
    ).not.toHaveLength(0);
    expect(
      screen.getAllByRole("link", { name: "Analysis module" }),
    ).not.toHaveLength(0);
    expect(
      screen.getAllByRole("link", { name: "Submit ethics application" }),
    ).not.toHaveLength(0);
    expect(
      screen.getAllByRole("link", {
        name: "Research Conference — submission deadline",
      }),
    ).not.toHaveLength(0);
    expect(
      screen.getAllByRole("link", { name: "Follow up with collaborator" }),
    ).not.toHaveLength(0);

    expect(filterButton()).toHaveTextContent("All categories");
    expect(screen.queryByRole("button", { name: "Show all" })).not.toBeInTheDocument();
  });

  it("combines several categories, remembers them and shows everything again on request", () => {
    const view = render(<MemoryRouter><CalendarPage /></MemoryRouter>);
    toggleCategories("Notes", "Tasks");
    expect(filterButton()).toHaveAccessibleName("Filter by categories: Tasks, Notes");
    expect(screen.getAllByRole("link", { name: "Follow up with collaborator" })).not.toHaveLength(0);
    expect(screen.getAllByRole("link", { name: "Submit ethics application" })).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Research launch" })).not.toBeInTheDocument();

    view.unmount();
    render(<MemoryRouter><CalendarPage /></MemoryRouter>);
    expect(filterButton()).toHaveAccessibleName("Filter by categories: Tasks, Notes");
    expect(screen.queryByRole("link", { name: "Research launch" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(filterButton()).toHaveFocus();
    expect(filterButton()).toHaveTextContent("All categories");
    expect(screen.getAllByRole("link", { name: "Research launch" })).not.toHaveLength(0);
  });

  it("gives every category its own colour in the filter", () => {
    render(<MemoryRouter><CalendarPage /></MemoryRouter>);
    fireEvent.keyDown(filterButton(), { key: "Enter" });
    const swatches = screen.getAllByRole("menuitemcheckbox").slice(1).map((option) =>
      [...(option.querySelector("span.rounded-full")?.classList ?? [])].find((name) => name.startsWith("bg-")),
    );
    expect(swatches).toHaveLength(12);
    expect(new Set(swatches).size).toBe(12);
  });

  it("shows only note follow-ups when Notes is selected", () => {
    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    showOnly("Notes");

    expect(
      screen.getAllByRole("link", { name: "Follow up with collaborator" }),
    ).not.toHaveLength(0);
    expect(
      screen.queryByRole("link", { name: "Research launch" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Analysis module" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Submit ethics application" }),
    ).not.toBeInTheDocument();
  });

  it("shows only project due dates when Projects is selected", () => {
    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    showOnly("Projects");

    expect(
      screen.getAllByRole("link", { name: "Research launch" }),
    ).not.toHaveLength(0);
    expect(
      screen.queryByRole("link", { name: "Analysis module" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Submit ethics application" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Research Conference" }),
    ).not.toBeInTheDocument();
  });

  it("switches exclusively between module, task, and conference due dates", () => {
    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    showOnly("Papers");
    expect(
      screen.getAllByRole("link", { name: "Analysis module" }),
    ).not.toHaveLength(0);
    expect(
      screen.queryByRole("link", { name: "Research launch" }),
    ).not.toBeInTheDocument();

    showOnly("Tasks");
    expect(
      screen.getAllByRole("link", { name: "Submit ethics application" }),
    ).not.toHaveLength(0);
    expect(
      screen.queryByRole("link", { name: "Analysis module" }),
    ).not.toBeInTheDocument();

    showOnly("Conferences");
    expect(
      screen.getAllByRole("link", {
        name: "Research Conference — submission deadline",
      }),
    ).not.toHaveLength(0);
    expect(
      screen.getAllByRole("link", { name: "Research Conference" }),
    ).not.toHaveLength(0);
    expect(
      screen.queryByRole("link", { name: "Submit ethics application" }),
    ).not.toBeInTheDocument();

    toggleCategories("Conferences");
    expect(
      screen.getAllByRole("link", { name: "Research launch" }),
    ).not.toHaveLength(0);
    expect(
      screen.getAllByRole("link", { name: "Analysis module" }),
    ).not.toHaveLength(0);
    expect(
      screen.getAllByRole("link", { name: "Submit ethics application" }),
    ).not.toHaveLength(0);
  });

  it("does not create invalid calendar entries for a conference with no dates", () => {
    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    showOnly("Conferences");

    expect(
      screen.queryByRole("link", { name: "Conference details pending" }),
    ).not.toBeInTheDocument();
  });

  it("supports month navigation and returning to today", () => {
    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    const initialMonth = screen.getByRole("heading", { level: 2 }).textContent;
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { level: 2 })).not.toHaveTextContent(
      initialMonth ?? "",
    );
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      initialMonth ?? "",
    );
  });

  it("creates a standalone calendar event with just a title and date", async () => {
    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Event" }));
    fireEvent.change(screen.getByLabelText(/Title/), {
      target: { value: "Lab equipment booking closes" },
    });

    const dateInput = document
      .getElementById("calendar-event-date")!
      .closest(".relative")!
      .querySelector<HTMLInputElement>('input[type="date"]')!;
    fireEvent.change(dateInput, { target: { value: fixtures.dueDate } });

    fireEvent.click(screen.getByRole("button", { name: "Add Event" }));

    await waitFor(() =>
      expect(
        screen.getAllByText("Lab equipment booking closes").length,
      ).toBeGreaterThan(0),
    );
  });

  it("restores focus to New Event when the dialog is dismissed", async () => {
    render(<MemoryRouter><CalendarPage /></MemoryRouter>);
    const trigger = screen.getByRole("button", { name: "New Event" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("edits and deletes an existing calendar event created by the caller", async () => {
    calendarEventsStore.set([
      {
        id: "event-1",
        tenantId: "workspace-1",
        createdBy: "user-owner",
        title: "Existing reminder",
        eventDate: fixtures.dueDate,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);

    render(
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getAllByText("Existing reminder")[0]!);

    expect(
      screen.getByRole("heading", { name: "Edit event" }),
    ).toBeInTheDocument();

    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(screen.queryByText("Existing reminder")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Today" })).toHaveFocus());
  });
  it("shows private review and examination deadlines, including completed records, with independent filters", () => {
    fixtures.reviews = [
      { id: "r1", kind: "journal", status: "Complete", dueOn: fixtures.dueDate, manuscriptTitle: "Calendar review" },
      { id: "e1", kind: "examination", status: "To do", dueOn: fixtures.dueDate, studentName: "Calendar examination" },
    ];
    render(<MemoryRouter><CalendarPage /></MemoryRouter>);
    expect(fixtures.reviewRequests).toHaveBeenCalledWith("workspace-1", "all", true, expect.any(Object));
    expect(screen.getAllByRole("link", { name: /Calendar review/ })[0]).toHaveAttribute("href", "/future/reviews-hdr-examinations?kind=journal&record=r1");
    expect(screen.getAllByText("Calendar examination").length).toBeGreaterThan(0);
    showOnly("Reviews");
    expect(screen.queryByText("Calendar examination")).not.toBeInTheDocument();
    expect(screen.getAllByText("Calendar review").length).toBeGreaterThan(0);
    showOnly("HDR examinations");
    expect(screen.queryByText("Calendar review")).not.toBeInTheDocument();
    expect(screen.getAllByText("Calendar examination").length).toBeGreaterThan(0);
    fixtures.reviews = [];
  });
  it("shows conference preparation on its own date without creating a task", () => {
    render(<MemoryRouter><CalendarPage /></MemoryRouter>);
    expect(screen.getAllByRole("link", { name: /Research Conference — preparation/ })[0]).toHaveAttribute("href", "/conferences/conference-1");
    expect(screen.getAllByText("Submit ethics application").length).toBeGreaterThan(0);
  });

});
