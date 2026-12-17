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
import { beforeEach, describe, expect, it, vi } from "vitest";

import ConferencesPage from "@/pages/conferences";
import { useConferences, type ConferenceListOptions } from "@/api/hooks";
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
  isPending: false,
  rejectAll: false,
  requestConferences: vi.fn(),
  fetchConferences: vi.fn(),
  deleteConference: vi.fn(),
}));

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  authenticatedJson: fixtures.fetchConferences,
}));

vi.mock("@/api/hooks", async (importOriginal) => ({
  CONFERENCE_INTENTS: (await importOriginal<typeof import("@/api/hooks")>())
    .CONFERENCE_INTENTS,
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
  useConferences: vi.fn(
    (
      tenantId: string,
      page = 1,
      enabled = true,
      options?: ConferenceListOptions,
    ) => {
      fixtures.requestConferences(tenantId, page, enabled, options);
      const pageSize = options?.sortBy ? options.pageSize : undefined;
      const requestedSize = pageSize === "all" ? 5000 : (pageSize ?? 20);
      const error =
        fixtures.rejectAll && pageSize === "all"
          ? new Error("All is limited to 5000 items")
          : null;
      return {
        data:
          fixtures.isPending || error
            ? undefined
            : {
                data: fixtures.conferences,
                meta: {
                  page,
                  pageSize: requestedSize,
                  totalItems:
                    (fixtures.totalPages - 1) * requestedSize +
                    fixtures.conferences.length,
                  totalPages: fixtures.totalPages,
                },
              },
        isPending: fixtures.isPending,
        isFetching: fixtures.isPending,
        isError: Boolean(error),
        error,
        refetch: vi.fn(),
      };
    },
  ),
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
  fireEvent.keyDown(
    screen.getByRole("button", { name: `Filter by ${filter}` }),
    { key: "Enter" },
  );
  for (const name of options) {
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
  }
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
}

function expectRequest(options: Record<string, unknown>, page = 1) {
  expect(fixtures.requestConferences).toHaveBeenLastCalledWith(
    fixtures.tenantId,
    page,
    true,
    expect.objectContaining(options),
  );
}

describe("ConferencesPage", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    fixtures.totalPages = 1;
    fixtures.isPending = false;
    fixtures.rejectAll = false;
    fixtures.requestConferences.mockClear();
    fixtures.fetchConferences.mockReset();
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
      fixtures.conferences = [
        { ...fixtures.conferences[1], startDate: "2026-11-23" },
      ];
      render(
        <MemoryRouter>
          <ConferencesPage />
        </MemoryRouter>,
      );
      expect(screen.getByText("1 day until event")).toBeInTheDocument();
      expect(screen.getByText("Deadline passed")).toBeInTheDocument();
      expect(screen.queryByText(/overdue/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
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

      const label = screen.getByText("Deadline passed");
      expect(label).toBeInTheDocument();
      expect(label.className.includes("text-destructive")).toBe(false);
      expect(screen.queryByText("5 days overdue")).not.toBeInTheDocument();
    },
  );

  it("sizes the table to its columns so the last one stays inside the row", () => {
    renderPage();

    // A fixed min-width narrower than the grid's columns lets the last columns
    // overflow. jsdom has no layout engine, so assert on the class instead.
    const wrapper = screen
      .getByRole("button", { name: "Sort by Linked Projects/Papers" })
      .closest(".overflow-x-auto")?.firstElementChild;
    expect(wrapper).toHaveClass("min-w-min");
  });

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

    const sort = screen.getByRole("button", {
      name: "Sort by Linked Projects/Papers",
    });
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

  it("shows each event type and sends the selected type to the server", () => {
    fixtures.conferences[1] = {
      ...fixtures.conferences[1],
      eventType: "Research seminar",
    };
    renderPage();

    expect(screen.getByText("Conference", { selector: "span" })).toBeVisible();
    expect(screen.getByText("Research seminar")).toBeVisible();
    chooseConferenceOptions("events", "Research seminar");
    expectRequest({ eventTypes: ["Research seminar"] });
  });

  it("sends the By invitation submission type", () => {
    renderPage();
    chooseConferenceOptions("types", "By invitation");
    expectRequest({ types: ["By invitation"] });
  });

  it("combines event, type and deadline choices, restores them after remounting, and clears them", () => {
    const view = renderPage();

    chooseConferenceOptions("events", "Conference", "Research seminar");
    chooseConferenceOptions("types", "By invitation", "Poster");
    chooseConferenceOptions(
      "deadlines",
      "This week",
      "This month",
      "Later",
      "Past",
    );

    const filters = {
      eventTypes: ["Conference", "Research seminar"],
      types: ["Poster", "By invitation"],
      deadlines: ["week", "month", "later", "past"],
    };
    expectRequest(filters);
    view.unmount();

    renderPage();
    expect(
      screen.getByRole("button", { name: /^Filter by events/ }),
    ).toHaveTextContent("Event type: Conference, Research seminar");
    expect(
      screen.getByRole("button", { name: /^Filter by types/ }),
    ).toHaveTextContent("Type: Poster, By invitation");
    expect(
      screen.getByRole("button", { name: /^Filter by deadlines/ }),
    ).toHaveTextContent("Deadline: This week, This month");
    expectRequest(filters);

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expectRequest({ eventTypes: [], types: [], deadlines: [] });
  });

  describe("Intent filter", () => {
    it("lists intents in conference order with Not specified last", () => {
      renderPage();
      const trigger = screen.getByRole("button", { name: "Filter by intents" });
      expect(trigger).toHaveTextContent("All intents");
      fireEvent.keyDown(trigger, { key: "Enter" });

      expect(
        screen
          .getAllByRole("menuitemcheckbox")
          .map((option) => option.textContent),
      ).toEqual([
        "All intents",
        "Considering",
        "Submitting",
        "Attending",
        "Presented",
        "Not specified",
      ]);
    });

    it.each([
      {
        label: "Considering",
        choices: ["Considering"],
        intents: ["Considering"],
      },
      {
        label: "Considering, Submitting",
        choices: ["Submitting", "Considering"],
        intents: ["Considering", "Submitting"],
      },
      { label: "Not specified", choices: ["Not specified"], intents: ["none"] },
      {
        label: "Considering, Not specified",
        choices: ["Not specified", "Considering"],
        intents: ["Considering", "none"],
      },
    ])(
      "sends the choices for Intent: $label",
      ({ label, choices, intents }) => {
        renderPage();
        chooseConferenceOptions("intents", ...choices);

        expectRequest({ intents });
        expect(
          screen.getByRole("button", { name: /^Filter by intents/ }),
        ).toHaveTextContent("Intent: " + label);
        expect(
          screen.getByRole("button", { name: "Clear filters" }),
        ).toBeVisible();
      },
    );

    it("combines Intent and Type, restores both after remounting, and clears them", () => {
      const view = renderPage();
      chooseConferenceOptions(
        "intents",
        "Considering",
        "Submitting",
        "Not specified",
      );
      chooseConferenceOptions("types", "Poster");

      const filters = {
        intents: ["Considering", "Submitting", "none"],
        types: ["Poster"],
      };
      expectRequest(filters);
      view.unmount();

      renderPage();
      const intent = screen.getByRole("button", {
        name: "Filter by intents: Considering, Submitting, Not specified",
      });
      expect(intent).toHaveTextContent("Intent: Considering, Submitting");
      expect(within(intent).getByText("+1 other")).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Filter by types: Poster" }),
      ).toBeVisible();
      expectRequest(filters);

      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(
        screen.getByRole("button", { name: "Filter by intents" }),
      ).toHaveTextContent("All intents");
      expect(
        screen.getByRole("button", { name: "Filter by types" }),
      ).toHaveTextContent("All types");
      expectRequest({ intents: [], types: [] });
    });
  });

  it.each([
    ["events", "Workshop", "eventTypes", "Workshop"],
    ["types", "Poster", "types", "Poster"],
    ["intents", "Considering", "intents", "Considering"],
    ["deadlines", "This week", "deadlines", "week"],
  ])(
    "resets to page 1 as the %s filter changes",
    (filter, choice, field, value) => {
      fixtures.totalPages = 2;
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expectRequest({}, 2);
      fixtures.requestConferences.mockClear();

      chooseConferenceOptions(filter, choice);
      expectRequest({ [field]: [value] });
      expect(
        fixtures.requestConferences.mock.calls.map(([, page]) => page),
      ).not.toContain(2);
    },
  );

  it("drops a saved conference type that is no longer offered", () => {
    const key = sessionListStateKey(
      "user-owner",
      fixtures.tenantId,
      "conferences:types",
    );
    window.sessionStorage.setItem(
      key,
      JSON.stringify({ kind: "set", value: ["Retired type"] }),
    );
    renderPage();

    expect(screen.getByText("All types")).toBeInTheDocument();
    expectRequest({ types: [] });
    expect(JSON.parse(window.sessionStorage.getItem(key)!)).toEqual({
      kind: "set",
      value: [],
    });
  });

  it("debounces page search, resets to page 1 with the new term, and restores it after remounting", () => {
    vi.useFakeTimers();
    try {
      fixtures.totalPages = 2;
      const view = renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      const search = screen.getByPlaceholderText(
        "Search conference, project, or location…",
      );
      fireEvent.change(search, { target: { value: "NI" } });
      act(() => vi.advanceTimersByTime(200));
      fireEvent.change(search, { target: { value: "  NIPS  " } });
      act(() => vi.advanceTimersByTime(399));
      expectRequest({ pageSearch: "" }, 2);
      fixtures.requestConferences.mockClear();

      act(() => vi.advanceTimersByTime(1));
      expectRequest({ pageSearch: "NIPS" });
      expect(
        fixtures.requestConferences.mock.calls.map(([, page]) => page),
      ).not.toContain(2);
      view.unmount();

      renderPage();
      expect(
        screen.getByPlaceholderText("Search conference, project, or location…"),
      ).toHaveValue("  NIPS  ");
      expectRequest({ pageSearch: "NIPS" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears just the conference search immediately and restores focus while results load", () => {
    const searchKey = sessionListStateKey(
      "user-owner",
      fixtures.tenantId,
      "conferences:search",
    );
    window.sessionStorage.setItem(
      searchKey,
      JSON.stringify({ kind: "value", value: "NIPS" }),
    );
    renderPage();
    chooseConferenceOptions("types", "Poster");
    expectRequest({ pageSearch: "NIPS", types: ["Poster"] });

    const search = screen.getByPlaceholderText(
      "Search conference, project, or location…",
    );
    fixtures.isPending = true;
    fireEvent.click(
      screen.getByRole("button", { name: "Clear conference search" }),
    );

    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(
      screen.queryByRole("button", { name: "Clear conference search" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Filter by types: Poster" }),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading conferences…",
    );
    expect(
      screen.queryByRole("link", {
        name: "Neural Information Processing Systems",
      }),
    ).not.toBeInTheDocument();
    expectRequest({ pageSearch: "", types: ["Poster"] });
  });

  it("clears search and filters together without a request for the old search", () => {
    const searchKey = sessionListStateKey(
      "user-owner",
      fixtures.tenantId,
      "conferences:search",
    );
    window.sessionStorage.setItem(
      searchKey,
      JSON.stringify({ kind: "value", value: "NIPS" }),
    );
    renderPage();
    chooseConferenceOptions("types", "Poster");
    fixtures.requestConferences.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    expectRequest({ pageSearch: "", types: [] });
    expect(fixtures.requestConferences).not.toHaveBeenCalledWith(
      fixtures.tenantId,
      1,
      true,
      expect.objectContaining({ pageSearch: "NIPS" }),
    );
  });

  it("keeps the menu open while a new filter loads", () => {
    renderPage();
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Filter by intents" }),
      { key: "Enter" },
    );
    fixtures.isPending = true;
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Considering" }),
    );

    expect(screen.getByRole("menu")).toBeVisible();
    expect(
      screen.getByRole("menuitemcheckbox", { name: "Considering" }),
    ).toHaveAttribute("aria-checked", "true");
    expectRequest({ intents: ["Considering"] });
  });

  it("shows an empty server result and keeps the page-size selector", () => {
    fixtures.conferences = [];
    renderPage();
    expect(
      screen.getByText("No conferences match the current filters."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Items per page" }),
    ).toHaveValue("20");
  });

  it("uses the default sort, local date, server row order and server totals", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 14, 0, 15));
    try {
      fixtures.totalPages = 2;
      renderPage();
      expectRequest({
        sortBy: "submissionDue",
        sortDirection: "asc",
        today: "2026-12-14",
        pageSize: 20,
      });
      expect(screen.getByText("Showing 1–20 of 22")).toBeVisible();
      expect(
        screen
          .getAllByRole("link", {
            name: /International Conference|Neural Information/,
          })
          .map((link) => link.textContent),
      ).toEqual([
        "International Conference on Machine Learning",
        "Neural Information Processing Systems",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["Conference", "conference"],
    ["Event", "eventType"],
    ["Submission Due", "submissionDue"],
    ["Event Dates", "conferenceDates"],
    ["Type", "type"],
    ["Intent", "intent"],
    ["Linked Projects/Papers", "linkedProjects"],
  ])("sends both directions for %s and resets the page", (header, sortBy) => {
    fixtures.totalPages = 2;
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fixtures.requestConferences.mockClear();

    const sortButton = screen.getByRole("button", {
      name: "Sort by " + header,
    });
    const firstDirection = sortBy === "submissionDue" ? "desc" : "asc";
    fireEvent.click(sortButton);
    expectRequest({ sortBy, sortDirection: firstDirection });
    expect(
      fixtures.requestConferences.mock.calls.map(([, page]) => page),
    ).not.toContain(2);

    fireEvent.click(sortButton);
    expectRequest({
      sortBy,
      sortDirection: firstDirection === "asc" ? "desc" : "asc",
    });
  });

  it("shows the Intent workflow hint and restores the saved sort", () => {
    const view = renderPage();
    const intent = screen.getByRole("button", { name: "Sort by Intent" });
    fireEvent.click(intent);
    expect(screen.getByText("Workflow order")).toBeVisible();
    fireEvent.click(intent);
    expect(screen.getByText("Reverse order")).toBeVisible();
    view.unmount();

    renderPage();
    expectRequest({ sortBy: "intent", sortDirection: "desc" });
    expect(screen.getByText("Reverse order")).toBeVisible();
  });

  it("keeps the previous rows visible until the new sort returns", async () => {
    const { useConferences: actualUseConferences } =
      await vi.importActual<typeof import("@/api/hooks")>("@/api/hooks");
    const meta = { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 };
    const initial = { data: fixtures.conferences.slice(0, 1), meta };
    let finishSort!: (response: typeof initial) => void;
    const sorted = new Promise<typeof initial>((resolve) => {
      finishSort = resolve;
    });
    fixtures.fetchConferences
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(sorted);

    await vi
      .mocked(useConferences)
      .withImplementation(actualUseConferences, async () => {
        render(
          <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter>
              <ConferencesPage />
            </MemoryRouter>
          </QueryClientProvider>,
        );
        const previous = await screen.findByRole("link", {
          name: "International Conference on Machine Learning",
        });
        fireEvent.click(screen.getByRole("button", { name: "Sort by Event" }));
        await waitFor(() =>
          expect(fixtures.fetchConferences).toHaveBeenLastCalledWith(
            expect.stringContaining("sortBy=eventType&sortDirection=asc"),
          ),
        );
        expect(previous).toBeVisible();
        expect(
          screen.queryByText("Loading conferences…"),
        ).not.toBeInTheDocument();

        finishSort({ data: fixtures.conferences.slice(1), meta });
        expect(
          await screen.findByRole("link", {
            name: "Neural Information Processing Systems",
          }),
        ).toBeVisible();
        expect(previous).not.toBeInTheDocument();
      });
  });

  it.each([50, 100, "all"] as const)(
    "sends page size %s and starts on page 1",
    (pageSize) => {
      fixtures.totalPages = 2;
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      fixtures.requestConferences.mockClear();
      fireEvent.change(
        screen.getByRole("combobox", { name: "Items per page" }),
        {
          target: { value: String(pageSize) },
        },
      );

      expectRequest({ pageSize });
      expect(
        fixtures.requestConferences.mock.calls.map(([, page]) => page),
      ).not.toContain(2);
    },
  );

  it("lets the user choose a smaller page after an All limit error", () => {
    fixtures.rejectAll = true;
    renderPage();
    const size = screen.getByRole("combobox", { name: "Items per page" });
    fireEvent.change(size, { target: { value: "all" } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "All is limited to 5000 items",
    );
    expect(size).toHaveValue("all");

    fireEvent.change(size, { target: { value: "20" } });
    expectRequest({ pageSize: 20 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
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
