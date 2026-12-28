import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import type { ConferenceIntent } from "@/api/hooks";
import { ConferenceSubmissionsTable } from "@/components/dashboard/conference-submissions-table";
import { sessionListStateKey } from "@/hooks/use-session-list-state";

type ConferenceFixture = {
  id: string;
  tenantId: string;
  ownerUserId: string;
  acronym: string | null;
  name: string;
  location: string | null;
  submissionDue: string | null;
  startDate: string | null;
  endDate: string | null;
  submissionType: string | null;
  intents: ConferenceIntent[];
  daysRemaining: number | null;
  submissionDeadlinePending?: boolean;
  projects: Array<{ id: string; displayId: string; title: string }>;
  papers: Array<{
    id: string;
    displayId: string;
    shortTitle: string;
    title: string;
    projectId: string;
  }>;
  createdAt: string;
  updatedAt: string;
  eventType?: string;
  upcomingSubmissions?: Array<Record<string, unknown>>;
  preparationDate?: string | null;
};

const store = vi.hoisted(() => {
  let conferences: ConferenceFixture[] = [];
  const listeners = new Set<() => void>();
  return {
    get: () => conferences,
    set: (next: ConferenceFixture[]) => {
      conferences = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});
const hookMocks = vi.hoisted(() => ({
  useConferences: vi.fn(),
  pagination: {
    totalItems: 0,
    totalPages: 1,
  },
}));

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  userId: "user-1",
  project: {
    id: "project-1",
    displayId: "PRJ-001",
    title: "Genome Project",
    userId: "user-1",
    role: "owner",
  },
}));

vi.mock("@/api/hooks", async (importOriginal) => {
  const { CONFERENCE_INTENTS } = await importOriginal<typeof import("@/api/hooks")>();
  const { useSyncExternalStore } = await import("react");
  return {
    CONFERENCE_INTENTS,
    useCurrentWorkspace: () => ({
      data: { id: fixtures.tenantId },
      isPending: false,
    }),
    useTrackEvent: () => vi.fn(),
    useMe: () => ({ data: { id: fixtures.userId }, isPending: false }),
    useProjects: () => ({
      data: {
        data: [fixtures.project],
        meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      },
      isPending: false,
    }),
    useModules: () => ({ data: [], isPending: false }),
    useConferenceLinkOptions: (
      _tenantId: string,
      _search: string,
      enabled: boolean,
    ) => ({
      data: enabled
        ? [
            {
              kind: "project",
              id: fixtures.project.id,
              projectId: fixtures.project.id,
              displayId: fixtures.project.displayId,
              label: fixtures.project.title,
              projectTitle: fixtures.project.title,
            },
          ]
        : undefined,
      isFetching: false,
    }),
    useConferences: (tenantId: string, page = 1) => {
      hookMocks.useConferences(tenantId, page);

      const conferences = useSyncExternalStore(store.subscribe, store.get);

      return {
        data: {
          data: conferences,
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
        error: null,
      };
    },
    useCreateConference: () => ({
      mutateAsync: vi.fn(async (input: Record<string, unknown>) => {
        const row: ConferenceFixture = {
          id: "conference-new",
          tenantId: fixtures.tenantId,
          ownerUserId: fixtures.userId,
          acronym: (input.acronym as string | null | undefined) ?? null,
          name: input.name as string,
          location: (input.location as string | null | undefined) ?? null,
          submissionDue:
            (input.submissionDue as string | null | undefined) ?? null,
          startDate: (input.startDate as string | null | undefined) ?? null,
          endDate: (input.endDate as string | null | undefined) ?? null,
          submissionType:
            (input.submissionType as string | null | undefined) ?? null,
          intents:
            (input.intents as ConferenceFixture["intents"] | undefined) ?? [],
          daysRemaining: input.submissionDue ? 90 : null,
          projects: (input.projectIds as string[] | undefined)?.length
            ? [
                {
                  id: fixtures.project.id,
                  displayId: fixtures.project.displayId,
                  title: fixtures.project.title,
                },
              ]
            : [],
          papers: [],
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
        store.set([...store.get(), row]);
        return row;
      }),
    }),
    useUpdateConference: () => ({
      mutateAsync: vi.fn(
        async ({
          conferenceId,
          input,
        }: {
          conferenceId: string;
          input: Record<string, unknown>;
        }) => {
          store.set(
            store.get().map((row) =>
              row.id === conferenceId
                ? {
                    ...row,
                    ...input,
                    projects: row.projects,
                  }
                : row,
            ),
          );
        },
      ),
    }),
    useDeleteConference: () => ({
      mutateAsync: vi.fn(async (conferenceId: string) => {
        store.set(store.get().filter((row) => row.id !== conferenceId));
      }),
    }),
  };
});

function conferenceFixture(name: string, changes: Partial<ConferenceFixture> = {}): ConferenceFixture {
  return {
    id: name,
    name,
    tenantId: fixtures.tenantId,
    ownerUserId: fixtures.userId,
    acronym: null,
    location: null,
    submissionDue: null,
    startDate: null,
    endDate: null,
    submissionType: null,
    intents: [],
    daysRemaining: null,
    projects: [],
    papers: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...changes,
  };
}

function renderDashboard() {
  return render(
    <MemoryRouter>
      <ConferenceSubmissionsTable dashboardView />
    </MemoryRouter>,
  );
}

function deadlineTableRows() {
  return screen.getAllByRole("row").slice(1);
}

function displayedEvents() {
  return deadlineTableRows().map((row) =>
    within(within(row).getAllByRole("cell")[0]!).getByRole("link").textContent,
  );
}

function clickSort(label: string) {
  fireEvent.click(screen.getByRole("button", { name: `Sort by ${label}` }));
}

function chooseDeadlineOptions(filter: string, ...options: string[]) {
  fireEvent.keyDown(screen.getByRole("button", { name: `Filter by ${filter}` }), { key: "Enter" });
  for (const name of options) {
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
  }
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
}

function sortStateKey(field: "column" | "direction") {
  const scope = [fixtures.userId, fixtures.tenantId, `dashboard-conferences:upcoming:sort-${field}`];
  return `flow-session-list:v1:${JSON.stringify(scope)}`;
}

describe("ConferenceSubmissionsTable", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    store.set([]);
    hookMocks.useConferences.mockClear();
    hookMocks.pagination.totalItems = 0;
    hookMocks.pagination.totalPages = 1;
  });
  it.each([true, false])(
    "does not mark expired event or submission deadlines overdue: %s",
    (pending) => {
      store.set([
        {
          id: "conf-1",
          tenantId: fixtures.tenantId,
          ownerUserId: fixtures.userId,
          name: "Conference",
          acronym: null,
          location: null,
          submissionDue: "2026-11-01",
          daysRemaining: -5,
          submissionDeadlinePending: pending,
          startDate: null,
          endDate: null,
          submissionType: null,
          intents: [],
          projects: [],
          papers: [],
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
          upcomingSubmissions: [
            {
              id: "submission-1",
              name: "Pending workshop",
              kind: "other",
              moduleId: null,
              projectId: null,
              submissionDue: "2026-10-30",
              daysRemaining: -7,
              submissionType: "PDW",
              status: "Planning",
            },
          ],
        },
      ]);
      render(
        <MemoryRouter>
          <ConferenceSubmissionsTable showPast />
        </MemoryRouter>,
      );

      const labels = screen.getAllByText("Deadline passed");
      expect(labels).toHaveLength(2);
      for (const label of labels) expect(label).toHaveClass("text-muted-foreground");
      expect(screen.queryByText(/days overdue/)).not.toBeInTheDocument();
      expect(screen.getByText("Pending workshop")).toBeInTheDocument();
    },
  );

  it("requests the next conferences page on the full Conferences table", () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    render(
      <MemoryRouter>
        <ConferenceSubmissionsTable showPast />
      </MemoryRouter>,
    );

    expect(hookMocks.useConferences).toHaveBeenCalledWith(fixtures.tenantId, 1);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(hookMocks.useConferences).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      2,
    );

    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });

  it("lists every deadline soonest first, including a submission's own deadline", () => {
    const base = {
      tenantId: fixtures.tenantId,
      ownerUserId: fixtures.userId,
      startDate: null,
      endDate: null,
      intents: [] as ConferenceFixture["intents"],
      projects: [],
      papers: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    store.set([
      {
        ...base,
        id: "conf-aom",
        acronym: "AOM",
        name: "Academy of Management 2027",
        location: "Boston",
        eventType: "Conference",
        submissionDue: "2027-01-10",
        daysRemaining: 20,
        submissionType: "Full paper",
        upcomingSubmissions: [
          {
            id: "submission-pdw",
            kind: "other",
            moduleId: null,
            projectId: null,
            displayId: null,
            name: "PDW: Qualitative methods",
            titleAsSubmitted: "PDW: Qualitative methods",
            submissionType: "PDW",
            status: "Planning",
            submissionDue: "2027-01-25",
            daysRemaining: 35,
            presentedDate: null,
            notes: null,
          },
        ],
      },
      {
        ...base,
        id: "conf-issue",
        acronym: null,
        name: "Special issue on AI in accounting",
        location: "Accounting, Organizations and Society",
        eventType: "Journal special issue",
        submissionDue: "2027-01-05",
        daysRemaining: 15,
        submissionType: "Full paper",
      },
    ]);

    render(
      <MemoryRouter>
        <ConferenceSubmissionsTable dashboardView />
      </MemoryRouter>,
    );

    expect(screen.getByText("Upcoming Conferences & Deadlines")).toBeInTheDocument();
    const [, ...rows] = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Special issue on AI in accounting");
    expect(rows[0]).toHaveTextContent(
      "Journal special issue · Accounting, Organizations and Society",
    );
    expect(rows[1]).toHaveTextContent("Academy of Management 2027");
    expect(rows[1]).not.toHaveTextContent("PDW");
    // The PDW is due later than the conference's own deadline.
    expect(rows[2]).toHaveTextContent("Academy of Management 2027");
    expect(within(rows[2]!).getByText("PDW: Qualitative methods")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("PDW")).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent("35 days left");
  });

  it("defaults to the earliest deadline, breaks date ties by event name, and reverses with blanks last", () => {
    store.set([
      conferenceFixture("Zulu", { submissionDue: "2026-12-01" }),
      conferenceFixture("No deadline"),
      conferenceFixture("Later", { submissionDue: "2027-01-15" }),
      conferenceFixture("Alpha", { submissionDue: "2026-12-01" }),
    ]);
    renderDashboard();

    const header = screen.getByRole("columnheader", { name: "Submission Due" });
    expect(header).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getByRole("columnheader", { name: "Event" })).toHaveAttribute("aria-sort", "none");
    expect(displayedEvents()).toEqual(["Alpha", "Zulu", "Later", "No deadline"]);
    clickSort("Submission Due");
    expect(header).toHaveAttribute("aria-sort", "descending");
    expect(displayedEvents()).toEqual(["Later", "Alpha", "Zulu", "No deadline"]);
    clickSort("Submission Due");
    expect(displayedEvents()).toEqual(["Alpha", "Zulu", "Later", "No deadline"]);
  });

  it("shows the default sort hint beside Submission Due only", () => {
    renderDashboard();

    const dueHeader = screen.getByRole("columnheader", { name: "Submission Due" });
    const dueHint = within(dueHeader).getByText("Soonest first");
    expect(dueHint).not.toHaveAttribute("title");
    expect(screen.getAllByText(/^(Soonest first|Latest first|A–Z|Z–A|Conference order\*|Reverse order\*)$/)).toEqual([dueHint]);
  });

  it("moves the hint to Event and shows both alphabetic directions", () => {
    renderDashboard();
    const eventHeader = screen.getByRole("columnheader", { name: "Event" });

    clickSort("Event");
    expect(within(eventHeader).getByText("A–Z")).not.toHaveAttribute("title");
    expect(screen.queryByText("Soonest first")).not.toBeInTheDocument();
    clickSort("Event");
    expect(within(eventHeader).getByText("Z–A")).toBeInTheDocument();
    expect(screen.queryByText("A–Z")).not.toBeInTheDocument();
  });

  it("opens the Intent sort order by pointer or keyboard and closes it with Escape", () => {
    renderDashboard();
    const intentHeader = screen.getByRole("columnheader", { name: "Intent" });
    const fullOrder = "Considering → Submitting → Attending → Presented";

    clickSort("Intent");
    const hint = within(intentHeader).getByRole("button", { name: "Conference order*" });
    expect(hint).not.toHaveAttribute("title");
    expect(hint).toHaveClass("cursor-help", "underline", "decoration-dotted");
    expect(screen.queryByText(fullOrder)).not.toBeInTheDocument();
    fireEvent(hint, new MouseEvent("pointerdown", { button: 0, bubbles: true }));
    let menu = screen.getByRole("menu");
    expect(within(menu).getByText(fullOrder)).toBeInTheDocument();
    expect(menu).toHaveAccessibleDescription(fullOrder);
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByText(fullOrder)).not.toBeInTheDocument();

    clickSort("Intent");
    const reverseHint = within(intentHeader).getByRole("button", { name: "Reverse order*" });
    expect(reverseHint).not.toHaveAttribute("title");
    for (const key of ["Enter", " "]) {
      fireEvent.keyDown(reverseHint, { key });
      menu = screen.getByRole("menu");
      expect(within(menu).getByText(fullOrder)).toBeInTheDocument();
      fireEvent.keyDown(menu, { key: "Escape" });
      expect(screen.queryByText(fullOrder)).not.toBeInTheDocument();
    }
  });

  it("sorts events both ways with the event row first and submission names in order", () => {
    const submission = {
      kind: "other",
      moduleId: null,
      projectId: null,
      displayId: null,
      submissionDue: "2027-01-20",
      daysRemaining: 20,
    };
    store.set([
      conferenceFixture("Zulu"),
      conferenceFixture("Alpha", {
        submissionDue: "2027-01-15",
        upcomingSubmissions: [
          { ...submission, id: "sub-z", name: "Zulu submission" },
          { ...submission, id: "sub-a", name: "Alpha submission" },
        ],
      }),
    ]);
    renderDashboard();
    const submissionNames = () => deadlineTableRows().map((row) =>
      ["Alpha submission", "Zulu submission"].find((name) => within(row).queryByText(name)) ?? null,
    );

    clickSort("Event");
    expect(displayedEvents()).toEqual(["Alpha", "Alpha", "Alpha", "Zulu"]);
    expect(submissionNames()).toEqual([null, "Alpha submission", "Zulu submission", null]);
    clickSort("Event");
    expect(displayedEvents()).toEqual(["Zulu", "Alpha", "Alpha", "Alpha"]);
    expect(submissionNames()).toEqual([null, null, "Zulu submission", "Alpha submission"]);
  });

  it.each([
    {
      column: "Event Dates",
      earlier: { endDate: "2026-12-01" },
      later: { startDate: "2027-01-15", endDate: "2027-01-20" },
    },
    {
      column: "Type",
      earlier: { submissionType: "abstract" },
      later: { submissionType: "Full paper" },
    },
    {
      column: "Linked Projects or Papers",
      earlier: {
        projects: [fixtures.project, { id: "project-9", displayId: "PRJ-0009", title: "Zulu" }],
      },
      later: {
        projects: [fixtures.project, { id: "project-10", displayId: "PRJ-0010", title: "Alpha" }],
      },
    },
  ])("sorts $column both ways with blanks last", ({ column, earlier, later }) => {
    store.set([
      conferenceFixture("Blank"),
      conferenceFixture("Later", later),
      conferenceFixture("Earlier", earlier),
    ]);
    renderDashboard();

    clickSort(column);
    expect(displayedEvents()).toEqual(["Earlier", "Later", "Blank"]);
    clickSort(column);
    expect(displayedEvents()).toEqual(["Later", "Earlier", "Blank"]);
  });

  it("ignores case when types tie and uses due date in both directions", () => {
    store.set([
      conferenceFixture("Early", { submissionType: "abstract", submissionDue: "2026-12-01" }),
      conferenceFixture("Late", { submissionType: "Abstract", submissionDue: "2027-01-15" }),
    ]);
    renderDashboard();

    clickSort("Type");
    expect(displayedEvents()).toEqual(["Early", "Late"]);
    clickSort("Type");
    expect(displayedEvents()).toEqual(["Early", "Late"]);
  });

  it("displays and sorts intents in conference order with blanks last", () => {
    store.set([
      conferenceFixture("No intents"),
      conferenceFixture("Presented", { intents: ["Presented"] }),
      conferenceFixture("Attending then presented", { intents: ["Presented", "Attending"] }),
      conferenceFixture("Submitting then attending", { intents: ["Attending", "Submitting"] }),
      conferenceFixture("Submitting", { intents: ["Submitting"] }),
      conferenceFixture("Considering then attending", { intents: ["Attending", "Considering"] }),
      conferenceFixture("Considering", { intents: ["Considering"] }),
    ]);
    renderDashboard();
    const ascending = [
      "Considering",
      "Considering then attending",
      "Submitting",
      "Submitting then attending",
      "Attending then presented",
      "Presented",
    ];

    clickSort("Intent");
    expect(displayedEvents()).toEqual([...ascending, "No intents"]);
    const row = screen.getByRole("link", { name: "Submitting then attending" }).closest("tr")!;
    const firstBadge = within(row).getByText("Submitting");
    expect(firstBadge.nextElementSibling).toHaveTextContent("Attending");
    clickSort("Intent");
    expect(displayedEvents()).toEqual([...ascending.reverse(), "No intents"]);
  });

  it("restores the saved sort after remounting and falls back when the column is hidden", () => {
    store.set([
      conferenceFixture("Alpha", { submissionDue: "2027-01-15", submissionType: "Poster" }),
      conferenceFixture("Zulu", { submissionDue: "2026-12-01", submissionType: "Abstract" }),
    ]);
    const view = renderDashboard();
    clickSort("Type");
    clickSort("Type");
    expect(displayedEvents()).toEqual(["Alpha", "Zulu"]);
    view.unmount();

    const restored = renderDashboard();
    expect(displayedEvents()).toEqual(["Alpha", "Zulu"]);
    expect(screen.getByRole("columnheader", { name: "Type" })).toHaveAttribute("aria-sort", "descending");
    restored.unmount();

    window.localStorage.setItem("flow-table-columns:conferences", JSON.stringify(["type"]));
    renderDashboard();
    window.localStorage.removeItem("flow-table-columns:conferences");
    expect(screen.queryByRole("columnheader", { name: "Type" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Submission Due" })).toHaveAttribute("aria-sort", "ascending");
    expect(displayedEvents()).toEqual(["Zulu", "Alpha"]);
  });

  it.each([
    ["actions", "desc"],
    ["conference", "sideways"],
  ])("uses the default sort for invalid saved settings %s / %s", (column, direction) => {
    window.sessionStorage.setItem(sortStateKey("column"), JSON.stringify({ kind: "value", value: column }));
    window.sessionStorage.setItem(sortStateKey("direction"), JSON.stringify({ kind: "value", value: direction }));
    store.set([
      conferenceFixture("Alpha", { submissionDue: "2027-01-15" }),
      conferenceFixture("Zulu", { submissionDue: "2026-12-01" }),
    ]);
    renderDashboard();

    expect(screen.getByRole("columnheader", { name: "Submission Due" })).toHaveAttribute("aria-sort", "ascending");
    expect(displayedEvents()).toEqual(["Zulu", "Alpha"]);
  });

  it("sorts the rows that match the Type filter", () => {
    store.set([
      conferenceFixture("Alpha", { submissionType: "Poster" }),
      conferenceFixture("Zulu", { submissionType: "Poster" }),
      conferenceFixture("Middle", { submissionType: "Abstract" }),
    ]);
    renderDashboard();

    chooseDeadlineOptions("types", "Poster");
    clickSort("Event");
    clickSort("Event");

    expect(displayedEvents()).toEqual(["Zulu", "Alpha"]);
  });

  it("filters deadlines by event type", () => {
    const base = {
      tenantId: fixtures.tenantId,
      ownerUserId: fixtures.userId,
      acronym: null,
      location: null,
      startDate: null,
      endDate: null,
      submissionType: null,
      intents: [] as ConferenceFixture["intents"],
      projects: [],
      papers: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    store.set([
      { ...base, id: "conf-1", name: "Big Conference", submissionDue: "2027-01-10", daysRemaining: 20 },
      {
        ...base,
        id: "conf-2",
        name: "Department seminar",
        eventType: "Research seminar",
        submissionDue: "2027-01-12",
        daysRemaining: 22,
      },
    ]);

    render(
      <MemoryRouter>
        <ConferenceSubmissionsTable dashboardView />
      </MemoryRouter>,
    );

    chooseDeadlineOptions("events", "Research seminar");

    expect(screen.getByRole("link", { name: "Department seminar" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Big Conference" })).not.toBeInTheDocument();
  });

  it("filters dashboard deadlines by the By invitation submission type", () => {
    const base = {
      tenantId: fixtures.tenantId,
      ownerUserId: fixtures.userId,
      acronym: null,
      location: null,
      startDate: null,
      endDate: null,
      submissionDue: "2027-01-10",
      daysRemaining: 20,
      intents: [] as ConferenceFixture["intents"],
      projects: [],
      papers: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    store.set([
      { ...base, id: "conf-1", name: "Invited conference", submissionType: "By invitation" },
      { ...base, id: "conf-2", name: "Poster conference", submissionType: "Poster" },
    ]);

    render(
      <MemoryRouter>
        <ConferenceSubmissionsTable dashboardView />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Poster conference" })).toBeInTheDocument();
    chooseDeadlineOptions("types", "By invitation");

    expect(screen.getByRole("link", { name: "Invited conference" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Poster conference" })).not.toBeInTheDocument();
  });

  it("combines deadline table choices, restores them after remounting, and clears them", () => {
    store.set([
      conferenceFixture("Invited conference", { submissionType: "By invitation", daysRemaining: 4 }),
      conferenceFixture("Poster seminar", { eventType: "Research seminar", submissionType: "Poster", daysRemaining: 15 }),
      conferenceFixture("Poster workshop", { eventType: "Workshop", submissionType: "Poster", daysRemaining: 4 }),
      conferenceFixture("Abstract conference", { submissionType: "Abstract", daysRemaining: 15 }),
      conferenceFixture("Later conference", { submissionType: "Poster", daysRemaining: 42 }),
    ]);
    const view = renderDashboard();

    chooseDeadlineOptions("events", "Conference", "Research seminar");
    expect(displayedEvents()).not.toContain("Poster workshop");
    chooseDeadlineOptions("types", "By invitation", "Poster");
    expect(displayedEvents()).not.toContain("Abstract conference");
    expect(displayedEvents()).toContain("Later conference");
    chooseDeadlineOptions("deadlines", "This week", "This month");
    expect(displayedEvents()).toEqual(["Invited conference", "Poster seminar"]);
    view.unmount();

    renderDashboard();
    expect(screen.getByRole("button", { name: /^Filter by events/ })).toHaveTextContent("Event type: Conference, Research seminar");
    expect(screen.getByRole("button", { name: /^Filter by types/ })).toHaveTextContent("Type: Poster, By invitation");
    expect(screen.getByRole("button", { name: /^Filter by deadlines/ })).toHaveTextContent("Deadline: This week, This month");
    expect(displayedEvents()).toEqual(["Invited conference", "Poster seminar"]);

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(displayedEvents()).toEqual([
      "Abstract conference", "Invited conference", "Later conference", "Poster seminar", "Poster workshop",
    ]);
  });

  it("clears the dashboard conference search while keeping the Type filter", () => {
    store.set([
      conferenceFixture("Alpha conference", { submissionType: "Poster" }),
      conferenceFixture("Beta conference", { submissionType: "Poster" }),
      conferenceFixture("Gamma conference", { submissionType: "Abstract" }),
    ]);
    renderDashboard();
    chooseDeadlineOptions("types", "Poster");

    const search = screen.getByPlaceholderText("Search conference, project, or location…");
    expect(displayedEvents()).toEqual(["Alpha conference", "Beta conference"]);
    expect(screen.queryByRole("button", { name: "Clear conference search" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "Alpha" } });
    expect(displayedEvents()).toEqual(["Alpha conference"]);
    const clearSearch = screen.getByRole("button", { name: "Clear conference search" });
    clearSearch.focus();
    expect(clearSearch).toHaveFocus();
    fireEvent.click(clearSearch);

    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear conference search" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filter by types: Poster" })).toBeVisible();
    expect(displayedEvents()).toEqual(["Alpha conference", "Beta conference"]);
  });

  describe("Intent filter", () => {
    beforeEach(() => {
      store.set([
        conferenceFixture("Considering conference", {
          intents: ["Considering"],
          submissionType: "Poster",
          upcomingSubmissions: [
            {
              id: "intent-submission",
              kind: "other",
              name: "Considering submission",
              moduleId: null,
              projectId: null,
              submissionDue: null,
              daysRemaining: null,
              submissionType: "Poster",
            },
          ],
        }),
        conferenceFixture("Submitting conference", {
          intents: ["Submitting"],
          submissionType: "Abstract",
        }),
        conferenceFixture("Blank conference", { submissionType: "Poster" }),
        conferenceFixture("Attending conference", {
          intents: ["Attending", "Presented"],
          submissionType: "Poster",
        }),
      ]);
    });

    it("returns to page 1 when the Intent filter changes in the paged table", () => {
      hookMocks.pagination.totalItems = 21;
      hookMocks.pagination.totalPages = 2;
      render(
        <MemoryRouter>
          <ConferenceSubmissionsTable showPast />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(hookMocks.useConferences).toHaveBeenLastCalledWith(fixtures.tenantId, 2);
      expect(screen.getByText("Page 2 of 2")).toBeVisible();

      chooseDeadlineOptions("intents", "Considering");

      expect(hookMocks.useConferences).toHaveBeenLastCalledWith(fixtures.tenantId, 1);
      expect(screen.getByText("Page 1 of 2")).toBeVisible();
    });

    it("lists intents in conference order with Not specified last", () => {
      renderDashboard();
      const trigger = screen.getByRole("button", { name: "Filter by intents" });
      expect(trigger).toHaveTextContent("All intents");

      fireEvent.keyDown(trigger, { key: "Enter" });
      expect(screen.getAllByRole("menuitemcheckbox").map((option) => option.textContent)).toEqual([
        "All intents", "Considering", "Submitting", "Attending", "Presented", "Not specified",
      ]);
    });

    it.each([
      {
        label: "Intent: Considering",
        choices: ["Considering"],
        events: ["Considering conference", "Considering conference"],
      },
      {
        label: "Intent: Considering, Submitting",
        choices: ["Submitting", "Considering"],
        events: ["Considering conference", "Considering conference", "Submitting conference"],
      },
      {
        label: "Intent: Not specified",
        choices: ["Not specified"],
        events: ["Blank conference"],
      },
      {
        label: "Intent: Considering, Not specified",
        choices: ["Not specified", "Considering"],
        events: ["Blank conference", "Considering conference", "Considering conference"],
      },
    ])("shows only matching rows for $label", ({ label, choices, events }) => {
      renderDashboard();
      chooseDeadlineOptions("intents", ...choices);

      expect(displayedEvents()).toEqual(events);
      expect(screen.getByRole("button", { name: /^Filter by intents/ })).toHaveTextContent(label);
      expect(screen.getByRole("button", { name: "Clear filters" })).toBeVisible();
    });

    it("combines Intent and Type, restores both after remounting, and clears them", () => {
      const view = renderDashboard();
      chooseDeadlineOptions("intents", "Considering", "Submitting", "Not specified");
      chooseDeadlineOptions("types", "Poster");

      const matching = ["Blank conference", "Considering conference", "Considering conference"];
      expect(displayedEvents()).toEqual(matching);
      expect(screen.getByText("Considering submission")).toBeVisible();
      view.unmount();

      renderDashboard();
      const intent = screen.getByRole("button", { name: "Filter by intents: Considering, Submitting, Not specified" });
      expect(intent).toHaveTextContent("Intent: Considering, Submitting");
      expect(within(intent).getByText("+1 other")).toBeVisible();
      expect(screen.getByRole("button", { name: "Filter by types: Poster" })).toBeVisible();
      expect(displayedEvents()).toEqual(matching);

      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(screen.getByRole("button", { name: "Filter by intents" })).toHaveTextContent("All intents");
      expect(screen.getByRole("button", { name: "Filter by types" })).toHaveTextContent("All types");
      expect(displayedEvents()).toEqual([
        "Attending conference", "Blank conference", "Considering conference",
        "Considering conference", "Submitting conference",
      ]);
    });
  });

  it("drops deadline choices that are not offered on the upcoming table", () => {
    const key = sessionListStateKey(fixtures.userId, fixtures.tenantId, "dashboard-conferences:upcoming:deadlines");
    window.sessionStorage.setItem(key, JSON.stringify({ kind: "set", value: ["Past", "Retired deadline"] }));
    store.set([conferenceFixture("Upcoming conference", { daysRemaining: 5 })]);
    renderDashboard();

    expect(screen.getByText("All deadlines")).toBeInTheDocument();
    expect(displayedEvents()).toEqual(["Upcoming conference"]);
    expect(JSON.parse(window.sessionStorage.getItem(key)!)).toEqual({ kind: "set", value: [] });
  });

  it("does not show pagination controls in dashboard view", () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    render(
      <MemoryRouter>
        <ConferenceSubmissionsTable dashboardView />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("navigation", { name: "Pagination" }),
    ).not.toBeInTheDocument();
  });

  it("creates, edits, and deletes a conference through the API hooks", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <MemoryRouter>
        <ConferenceSubmissionsTable showPast />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add Event" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Acronym/ }), {
      target: { value: "Test" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /Conference name/ }), {
      target: { value: "Test Research Conference 2027" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /Location/ }), {
      target: { value: "Sydney, Australia" },
    });

    const dateInputs =
      document.querySelectorAll<HTMLInputElement>('input[type="date"]');
    fireEvent.change(dateInputs[0], { target: { value: "2026-12-01" } });
    fireEvent.change(dateInputs[1], { target: { value: "2027-03-04" } });
    fireEvent.change(dateInputs[2], { target: { value: "2027-03-06" } });
    fireEvent.focus(screen.getByRole("combobox", { name: "Linked projects" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Linked projects" }), {
      target: { value: "Genome" },
    });
    fireEvent.click(
      await screen.findByRole("option", { name: /Genome Project/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add Event" }));

    await waitFor(() =>
      expect(
        screen.getByText("Test Research Conference 2027"),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("PRJ-001")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit Test Research Conference 2027",
      }),
    );
    fireEvent.change(screen.getByRole("textbox", { name: /Conference name/ }), {
      target: { value: "Updated Research Conference 2027" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(
        screen.getByText("Updated Research Conference 2027"),
      ).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete Updated Research Conference 2027",
      }),
    );

    expect(confirm).toHaveBeenCalledWith(
      'Delete "Updated Research Conference 2027"? This action cannot be undone.',
    );
    await waitFor(() =>
      expect(
        screen.queryByText("Updated Research Conference 2027"),
      ).not.toBeInTheDocument(),
    );
  });
  it("keeps a future event visible on the dashboard after submissions close, with its preparation reminder", () => {
    store.set([conferenceFixture("Still attending", {
      daysRemaining: -60, startDate: "2027-03-01", endDate: "2027-03-03",
      submissionDue: "2026-10-01", preparationDate: "2027-02-15", intents: ["Considering", "Attending"],
    })]);
    render(<MemoryRouter><ConferenceSubmissionsTable dashboardView /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Still attending" })).toBeInTheDocument();
    const expectedDate = new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(2027, 1, 15));
    expect(screen.getByText(/Preparation:/)).toHaveTextContent(`Preparation: ${expectedDate}`);
    expect(screen.queryByText(/overdue/i)).not.toBeInTheDocument();
  });

});
