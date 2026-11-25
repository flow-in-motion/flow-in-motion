import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { ConferenceSubmissionsTable } from "@/components/dashboard/conference-submissions-table";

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
  intents: Array<"Considering" | "Submitting" | "Attending">;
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

vi.mock("@/api/hooks", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    CONFERENCE_INTENTS: ["Considering", "Submitting", "Attending"],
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

    expect(screen.getByText("Upcoming Submission Deadlines")).toBeInTheDocument();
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

  it("filters deadlines by event type", () => {
    Element.prototype.scrollIntoView ??= vi.fn();
    Element.prototype.hasPointerCapture ??= vi.fn(() => false);
    Element.prototype.releasePointerCapture ??= vi.fn();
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

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Filter by event type" }), {
      key: "Enter",
    });
    fireEvent.click(screen.getByRole("option", { name: "Research seminar" }));

    expect(screen.getByRole("link", { name: "Department seminar" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Big Conference" })).not.toBeInTheDocument();
  });

  it("filters dashboard deadlines by the By invitation submission type", () => {
    Element.prototype.scrollIntoView ??= vi.fn();
    Element.prototype.hasPointerCapture ??= vi.fn(() => false);
    Element.prototype.releasePointerCapture ??= vi.fn();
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
    fireEvent.keyDown(screen.getByText("All types"), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "By invitation" }));

    expect(screen.getByRole("link", { name: "Invited conference" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Poster conference" })).not.toBeInTheDocument();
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
});
