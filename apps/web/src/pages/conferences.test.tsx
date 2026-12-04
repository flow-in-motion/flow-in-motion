import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ConferencesPage from "@/pages/conferences";
import { sessionListStateKey } from "@/hooks/use-session-list-state";

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  conferences: [] as Record<string, unknown>[],
  projects: [
    {
      id: "project-1",
      title: "Genome Sequencing Study",
      userId: "user-owner",
      role: "owner",
    },
  ],
  modules: [] as Record<string, unknown>[],
  totalPages: 1,
  requestConferences: vi.fn(),
  deleteConference: vi.fn(),
}));

vi.mock("@/api/hooks", async (importOriginal) => ({
  CONFERENCE_INTENTS: (await importOriginal<typeof import("@/api/hooks")>()).CONFERENCE_INTENTS,
  useCurrentWorkspace: () => ({
    data: { id: fixtures.tenantId },
    isPending: false,
  }),
  useMe: () => ({
    data: {
      id: "user-owner",
      displayName: "Avi Researcher",
      email: "owner@example.com",
    },
  }),
  useConferences: (tenantId: string, page = 1) => {
    fixtures.requestConferences(tenantId, page);
    return {
      data: {
        data: fixtures.conferences,
        meta: {
          page,
          pageSize: 20,
          totalItems: (fixtures.totalPages - 1) * 20 + fixtures.conferences.length,
          totalPages: fixtures.totalPages,
        },
      },
      isPending: false,
      isFetching: false,
      isError: false,
      error: undefined,
      refetch: vi.fn(),
    };
  },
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
  useConferenceLinkOptions: () => ({ data: undefined, isFetching: false }),
  useCreateConference: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateConference: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteConference: () => ({
    mutateAsync: fixtures.deleteConference,
    isPending: false,
  }),
  useTrackEvent: () => vi.fn(),
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/conferences"]}>
      <ConferencesPage />
    </MemoryRouter>,
  );
}

function chooseConferenceOptions(filter: string, ...options: string[]) {
  fireEvent.keyDown(screen.getByRole("button", { name: `Filter by ${filter}` }), { key: "Enter" });
  for (const name of options) {
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
  }
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
}

describe("ConferencesPage", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    fixtures.totalPages = 1;
    fixtures.requestConferences.mockClear();
    fixtures.projects = [
      {
        id: "project-1",
        title: "Genome Sequencing Study",
        userId: "user-owner",
        role: "owner",
      },
    ];
    fixtures.conferences = [
      {
        id: "conf-1",
        tenantId: "workspace-1",
        ownerUserId: "user-owner",
        acronym: "ICML",
        name: "International Conference on Machine Learning",
        location: "Vienna, Austria",
        submissionDue: "2026-03-01",
        startDate: "2026-07-01",
        endDate: "2026-07-05",
        submissionType: "Abstract",
        intents: ["Submitting", "Attending"],
        daysRemaining: 10,
        projects: [
          {
            id: "project-1",
            title: "Genome Sequencing Study",
            displayId: "PRJ-1",
          },
        ],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "conf-2",
        tenantId: "workspace-1",
        ownerUserId: "someone-else",
        acronym: "NIPS",
        name: "Neural Information Processing Systems",
        location: "Vancouver, Canada",
        submissionDue: "2026-02-01",
        startDate: "2026-12-01",
        endDate: "2026-12-06",
        submissionType: "Full paper",
        intents: [],
        daysRemaining: -5,
        projects: [],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    fixtures.deleteConference.mockReset();
    fixtures.deleteConference.mockResolvedValue({});
  });

  it("shows days until the event even when its submission deadline has passed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 22, 23, 45));
    try {
      fixtures.conferences = [{ ...fixtures.conferences[1], startDate: "2026-11-23" }];
      render(<MemoryRouter><ConferencesPage /></MemoryRouter>);
      expect(screen.getByText("1 day until event")).toBeInTheDocument();
      expect(screen.getByText("Deadline passed")).toBeInTheDocument();
      expect(screen.queryByText(/overdue/)).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });
  it.each([true, false])(
    "shows expired submission dates without overdue warnings: %s",
    (pending) => {
      fixtures.conferences = [
        { ...fixtures.conferences[1], submissionDeadlinePending: pending },
      ];
      render(
        <MemoryRouter>
          <ConferencesPage />
        </MemoryRouter>,
      );

      const label = screen.getByText(
        "Deadline passed",
      );
      expect(label).toBeInTheDocument();
      expect(label.className.includes("text-destructive")).toBe(false);
      expect(
        screen.queryByText("5 days overdue"),
      ).not.toBeInTheDocument();
    },
  );

  it("lists conferences with their linked projects, using the expandable list layout shared with Projects/Papers/Tasks", () => {
    renderPage();

    expect(
      screen.getByRole("heading", { name: "Conferences/Events" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "International Conference on Machine Learning",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "PRJ-1" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sort by Conference" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sort by Submission Due" }),
    ).toBeInTheDocument();
  });

  it("describes sorting linked projects and papers by count", () => {
    renderPage();

    const sort = screen.getByRole("button", { name: "Sort by Linked Projects/Papers" });
    fireEvent.click(sort);
    expect(screen.getByText("Fewest first")).toBeVisible();
    fireEvent.click(sort);
    expect(screen.getByText("Most first")).toBeVisible();
    expect(screen.queryByText("Fewest first")).not.toBeInTheDocument();
  });

  it("only shows edit/delete controls for conferences the current user owns", () => {
    renderPage();

    expect(
      screen.getByRole("button", {
        name: "Edit International Conference on Machine Learning",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "Edit Neural Information Processing Systems",
      }),
    ).not.toBeInTheDocument();
  });

  it("shows each entry's event type and filters by it", () => {
    fixtures.conferences = [
      fixtures.conferences[0]!,
      { ...fixtures.conferences[1]!, eventType: "Research seminar" },
    ];
    renderPage();

    // Entries saved before event types existed count as conferences.
    expect(screen.getAllByText("Conference").length).toBeGreaterThan(0);
    expect(screen.getByText("Research seminar")).toBeInTheDocument();

    chooseConferenceOptions("events", "Research seminar");

    expect(
      screen.getByRole("link", { name: "Neural Information Processing Systems" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "International Conference on Machine Learning" }),
    ).not.toBeInTheDocument();
  });

  it("filters conferences by the By invitation submission type", () => {
    fixtures.conferences = [
      { ...fixtures.conferences[0]!, submissionType: "By invitation" },
      { ...fixtures.conferences[1]!, submissionType: "Poster" },
    ];
    renderPage();

    expect(
      screen.getByRole("link", { name: "Neural Information Processing Systems" }),
    ).toBeInTheDocument();
    chooseConferenceOptions("types", "By invitation");

    expect(
      screen.getByRole("link", { name: "International Conference on Machine Learning" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Neural Information Processing Systems" }),
    ).not.toBeInTheDocument();
  });

  it("combines conference choices, restores them after remounting, and clears them", () => {
    const base = fixtures.conferences[0]!;
    fixtures.conferences = [
      { ...base, id: "invited", name: "Invited conference", submissionType: "By invitation", daysRemaining: 4 },
      { ...base, id: "seminar", name: "Poster seminar", eventType: "Research seminar", submissionType: "Poster", daysRemaining: 15 },
      { ...base, id: "workshop", name: "Poster workshop", eventType: "Workshop", submissionType: "Poster", daysRemaining: 4 },
      { ...base, id: "abstract", name: "Abstract conference", submissionType: "Abstract", daysRemaining: 15 },
      { ...base, id: "later", name: "Later conference", submissionType: "Poster", daysRemaining: 42 },
    ];
    const view = renderPage();

    chooseConferenceOptions("events", "Conference", "Research seminar");
    expect(screen.queryByRole("link", { name: "Poster workshop" })).not.toBeInTheDocument();
    chooseConferenceOptions("types", "By invitation", "Poster");
    expect(screen.queryByRole("link", { name: "Abstract conference" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Later conference" })).toBeInTheDocument();
    chooseConferenceOptions("deadlines", "This week", "This month");
    expect(screen.getByRole("link", { name: "Invited conference" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Poster seminar" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Later conference" })).not.toBeInTheDocument();
    view.unmount();

    renderPage();
    expect(screen.getByRole("button", { name: /^Filter by events/ })).toHaveTextContent("Event type: Conference, Research seminar");
    expect(screen.getByRole("button", { name: /^Filter by types/ })).toHaveTextContent("Type: Poster, By invitation");
    expect(screen.getByRole("button", { name: /^Filter by deadlines/ })).toHaveTextContent("Deadline: This week, This month");
    expect(screen.queryByRole("link", { name: "Later conference" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("link", { name: "Poster workshop" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abstract conference" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Later conference" })).toBeInTheDocument();
  });

  describe("Intent filter", () => {
    function visibleEvents() {
      return screen.queryAllByRole("link", { name: / conference$/ })
        .map((link) => link.textContent)
        .sort();
    }

    beforeEach(() => {
      const base = { ...fixtures.conferences[0], acronym: null, projects: [] };
      fixtures.conferences = [
        { ...base, id: "considering", name: "Considering conference", intents: ["Considering"], submissionType: "Poster" },
        { ...base, id: "submitting", name: "Submitting conference", intents: ["Submitting"], submissionType: "Abstract" },
        { ...base, id: "blank", name: "Blank conference", intents: [], submissionType: "Poster" },
        { ...base, id: "attending", name: "Attending conference", intents: ["Attending", "Presented"], submissionType: "Poster" },
      ];
    });

    it("lists intents in conference order with Not specified last", () => {
      renderPage();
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
        events: ["Considering conference"],
      },
      {
        label: "Intent: Considering, Submitting",
        choices: ["Submitting", "Considering"],
        events: ["Considering conference", "Submitting conference"],
      },
      {
        label: "Intent: Not specified",
        choices: ["Not specified"],
        events: ["Blank conference"],
      },
      {
        label: "Intent: Considering, Not specified",
        choices: ["Not specified", "Considering"],
        events: ["Blank conference", "Considering conference"],
      },
    ])("shows only matching conferences for $label", ({ label, choices, events }) => {
      renderPage();
      chooseConferenceOptions("intents", ...choices);

      expect(visibleEvents()).toEqual(events);
      expect(screen.getByRole("button", { name: /^Filter by intents/ })).toHaveTextContent(label);
      expect(screen.getByRole("button", { name: "Clear filters" })).toBeVisible();
    });

    it("combines Intent and Type, restores both after remounting, and clears them", () => {
      const view = renderPage();
      chooseConferenceOptions("intents", "Considering", "Submitting", "Not specified");
      chooseConferenceOptions("types", "Poster");

      const matching = ["Blank conference", "Considering conference"];
      expect(visibleEvents()).toEqual(matching);
      view.unmount();

      renderPage();
      const intent = screen.getByRole("button", { name: "Filter by intents: Considering, Submitting, Not specified" });
      expect(intent).toHaveTextContent("Intent: Considering, Submitting");
      expect(within(intent).getByText("+1 other")).toBeVisible();
      expect(screen.getByRole("button", { name: "Filter by types: Poster" })).toBeVisible();
      expect(visibleEvents()).toEqual(matching);

      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(screen.getByRole("button", { name: "Filter by intents" })).toHaveTextContent("All intents");
      expect(screen.getByRole("button", { name: "Filter by types" })).toHaveTextContent("All types");
      expect(visibleEvents()).toEqual([
        "Attending conference", "Blank conference", "Considering conference", "Submitting conference",
      ]);
    });

    it("returns to page 1 when the Intent filter changes", () => {
      fixtures.totalPages = 2;
      renderPage();

      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(fixtures.requestConferences).toHaveBeenLastCalledWith(fixtures.tenantId, 2);
      expect(screen.getByText("Page 2 of 2")).toBeVisible();

      chooseConferenceOptions("intents", "Considering");

      expect(fixtures.requestConferences).toHaveBeenLastCalledWith(fixtures.tenantId, 1);
      expect(screen.getByText("Page 1 of 2")).toBeVisible();
    });
  });

  it("drops a saved conference type that is no longer offered", () => {
    const key = sessionListStateKey("user-owner", fixtures.tenantId, "conferences:types");
    window.sessionStorage.setItem(key, JSON.stringify({ kind: "set", value: ["Retired type"] }));
    renderPage();

    expect(screen.getByText("All types")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "International Conference on Machine Learning" })).toBeInTheDocument();
    expect(JSON.parse(window.sessionStorage.getItem(key)!)).toEqual({ kind: "set", value: [] });
  });

  it("filters the list by search text", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText("Search conference, project, or location…"),
      {
        target: { value: "NIPS" },
      },
    );

    expect(
      screen.getByRole("link", {
        name: "Neural Information Processing Systems",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", {
        name: "International Conference on Machine Learning",
      }),
    ).not.toBeInTheDocument();
  });

  it("clears the conference search and restores rows within the selected type", () => {
    const base = fixtures.conferences[0]!;
    fixtures.conferences = [
      { ...base, id: "alpha", name: "Alpha conference", submissionType: "Poster" },
      { ...base, id: "beta", name: "Beta conference", submissionType: "Poster" },
      { ...base, id: "gamma", name: "Gamma conference", submissionType: "Abstract" },
    ];
    renderPage();
    chooseConferenceOptions("types", "Poster");

    const search = screen.getByPlaceholderText("Search conference, project, or location…");
    expect(screen.getByRole("link", { name: "Beta conference" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Clear conference search" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "Alpha" } });
    expect(screen.getByRole("link", { name: "Alpha conference" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Beta conference" })).not.toBeInTheDocument();
    const clearSearch = screen.getByRole("button", { name: "Clear conference search" });
    clearSearch.focus();
    expect(clearSearch).toHaveFocus();
    fireEvent.click(clearSearch);

    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear conference search" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filter by types: Poster" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Alpha conference" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Beta conference" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Gamma conference" })).not.toBeInTheDocument();
  });

  it("shows an empty state when no conference matches the filters", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText("Search conference, project, or location…"),
      {
        target: { value: "nothing matches this" },
      },
    );

    expect(
      screen.getByText("No conferences match the current filters."),
    ).toBeInTheDocument();
  });

  it("shows a name-only conference and allows creating one without a project", () => {
    fixtures.projects = [];
    fixtures.conferences = [
      {
        id: "conf-partial",
        tenantId: "workspace-1",
        ownerUserId: "user-owner",
        acronym: null,
        name: "XYZ, London, 2027",
        location: null,
        submissionDue: null,
        startDate: null,
        endDate: null,
        submissionType: null,
        intents: [],
        daysRemaining: null,
        projects: [],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    renderPage();

    expect(
      screen.getByRole("link", { name: "XYZ, London, 2027" }),
    ).toBeInTheDocument();
    const createButton = screen.getByRole("button", { name: "Add Event" });
    expect(createButton).toBeEnabled();
    fireEvent.click(createButton);
    expect(
      screen.getByRole("heading", { name: "Add an event" }),
    ).toBeInTheDocument();
  });

  it("deletes a conference after confirmation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete International Conference on Machine Learning",
      }),
    );

    expect(fixtures.deleteConference).toHaveBeenCalledWith("conf-1");
  });
});
