import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import DailyNotesPage from "@/pages/daily-notes";

type NoteFixture = {
  id: string;
  displayId: string | null;
  tenantId: string;
  projectId: string | null;
  moduleId: string | null;
  createdBy: string;
  title: string | null;
  content: string | null;
  visibility: string | null;
  followUpDate: string | null;
  createdAt: string | null;
  updatedAt: string;
  pinned?: boolean;
};

// Mirrors react-query's cache-subscription behaviour so hand-written mocks
// still trigger a re-render when the underlying fixture data changes.
const store = vi.hoisted(() => {
  let notes: NoteFixture[] = [];
  const listeners = new Set<() => void>();
  return {
    getNotes: () => notes,
    setNotes: (next: NoteFixture[]) => {
      notes = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});
const hookMocks = vi.hoisted(() => ({
  useNotes: vi.fn(),
  includeShared: vi.fn(),
  useModules: vi.fn(),
  useProjects: vi.fn(),
  pagination: {
    totalItems: 1,
    totalPages: 1,
  },
}));

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  sharingEnabled: false,
  projects: [
    { id: "project-1", title: "Genome Project", displayId: "PRJ-001" },
    { id: "project-21", title: "Remote Telco Project", displayId: "PRJ-021" },
  ],
  modules: [
    {
      id: "module-1",
      shortTitle: "Assay optimization",
      title: "Assay optimization",
    },
    {
      id: "module-21",
      shortTitle: "Remote paper match",
      title: "Remote paper match",
      displayId: "PAP-021",
    },
  ],
}));

const deleteNoteMock = vi.hoisted(() => vi.fn());
const updateNoteMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/feature-flags", () => ({
  get TASK_NOTE_SHARING_ENABLED() {
    return fixtures.sharingEnabled;
  },
}));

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
        data: [],
        meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
      },
      isPending: false,
    }),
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
    useNoteMembers: () => ({ data: [], isPending: false }),
    useRemoveNoteMember: () => ({ mutate: vi.fn(), isPending: false }),
    useProjects: (
      tenantId: string,
      page = 1,
      enabled = true,
      options?: { pageSize?: number | "all"; search?: string },
    ) => {
      hookMocks.useProjects(tenantId, page, enabled, options);
      const search = options?.search?.toLowerCase();
      const data = !enabled
        ? []
        : search
          ? fixtures.projects.filter((project) =>
              project.title.toLowerCase().includes(search),
            )
          : fixtures.projects.slice(0, 1);
      return {
        data: {
          data,
          generalProject: null,
          meta: {
            page: 1,
            pageSize: options?.pageSize ?? 20,
            totalItems: data.length,
            totalPages: 1,
          },
        },
        isPending: false,
        isFetching: false,
        isError: false,
      };
    },
    useModules: (
      tenantId: string,
      projectId?: string,
      page = 1,
      enabled = true,
      options?: { pageSize?: number | "all"; search?: string },
    ) => {
      hookMocks.useModules(tenantId, projectId, page, enabled, options);
      const search = options?.search?.toLowerCase();
      const data = !enabled
        ? []
        : search
          ? fixtures.modules.filter((module) =>
              `${module.shortTitle} ${module.title}`
                .toLowerCase()
                .includes(search),
            )
          : fixtures.modules.slice(0, 1);
      return {
        data: {
          data,
          meta: {
            page: 1,
            pageSize: options?.pageSize ?? 20,
            totalItems: data.length,
            totalPages: 1,
          },
        },
        isFetching: false,
      };
    },
    useNotes: (
      tenantId: string,
      projectId?: string,
      page = 1,
      _enabled = true,
      options?: { search?: string; includeShared?: boolean },
    ) => {
      void _enabled;
      hookMocks.useNotes(tenantId, projectId, page);
      hookMocks.includeShared(options?.includeShared);

      const notes = useSyncExternalStore(store.subscribe, store.getNotes);

      return {
        data: {
          data: notes.filter(
            (note) =>
              !options?.search ||
              `${note.title ?? ""} ${note.content ?? ""}`
                .toLowerCase()
                .includes(options.search.toLowerCase()),
          ),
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
        error: undefined,
        refetch: vi.fn(),
      };
    },
    useCreateNote: () => ({
      mutateAsync: vi.fn(async (input: Record<string, unknown>) => {
        const notes = store.getNotes();
        const note: NoteFixture = {
          id: `note-${notes.length + 1}`,
          displayId: `NTE-${String(notes.length + 1).padStart(3, "0")}`,
          tenantId: fixtures.tenantId,
          projectId: (input.projectId as string | undefined) ?? null,
          moduleId: (input.moduleId as string | undefined) ?? null,
          createdBy: "user-owner",
          title: input.title as string,
          content: (input.content as string | undefined) ?? null,
          visibility: (input.visibility as string | undefined) ?? "Private",
          followUpDate: (input.followUpDate as string | undefined) ?? null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
        store.setNotes([note, ...notes]);
        return note;
      }),
    }),
    useDeleteNote: () => ({ mutateAsync: deleteNoteMock }),
    useUpdateNote: () => ({ mutateAsync: updateNoteMock, isPending: false }),
  };
});

function renderPage(initialEntries: string[] = ["/daily-notes"]) {
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route path="daily-notes" element={<DailyNotesPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

vi.mock("@/lib/feature-flags", () => ({
  get TASK_NOTE_SHARING_ENABLED() {
    return fixtures.sharingEnabled;
  },
}));

describe("DailyNotesPage", () => {
  beforeEach(() => {
    fixtures.sharingEnabled = false;
    window.sessionStorage.clear();
    hookMocks.useNotes.mockClear();
    hookMocks.useModules.mockClear();
    hookMocks.useProjects.mockClear();
    hookMocks.pagination.totalItems = 1;
    hookMocks.pagination.totalPages = 1;
    deleteNoteMock.mockReset();
    deleteNoteMock.mockResolvedValue({});
    updateNoteMock.mockReset();
    updateNoteMock.mockResolvedValue({});
    store.setNotes([
      {
        id: "note-1",
        displayId: "NTE-001",
        tenantId: fixtures.tenantId,
        projectId: null,
        moduleId: null,
        createdBy: "user-owner",
        title: "Initial observations",
        content: "Baseline readings look consistent.",
        visibility: "Private",
        followUpDate: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
  });

  it("limits a note from another workspace to what an invitee may do", () => {
    const shared = {
      ...store.getNotes()[0],
      tenantId: "workspace-2",
      createdBy: "user-other",
      visibility: "Shared",
    };
    store.setNotes([
      { ...shared, projectId: "their-project" },
      { ...shared, id: "note-2", title: "Their general note" },
    ]);

    renderPage();

    expect(hookMocks.includeShared).toHaveBeenCalledWith(true);
    expect(screen.getAllByText("Shared with you")).toHaveLength(2);
    expect(screen.queryByText("Unknown project")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Pin|Unpin|Delete) / })).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Edit Initial observations" }),
    ).toHaveAttribute("href", "/daily-notes/note-1?edit=true");
    expect(screen.queryByTestId("timer-note-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("timer-note-2")).toBeInTheDocument();
  });

  it("lists notes using the flat table layout shared with Projects/Papers/Tasks", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "Notes" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Initial observations" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sort by Note" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sort by Created" }),
    ).toBeInTheDocument();
  });

  it("describes Follow-up sorting by date", () => {
    renderPage();

    const sort = screen.getByRole("button", { name: "Sort by Follow-up" });
    fireEvent.click(sort);
    expect(screen.getByText("Soonest first")).toBeVisible();
    fireEvent.click(sort);
    expect(screen.getByText("Latest first")).toBeVisible();
    expect(screen.queryByText("Soonest first")).not.toBeInTheDocument();
  });

  it("shows note content in its own column, without needing to expand", () => {
    renderPage();

    expect(
      screen.getByRole("button", { name: "Sort by Content" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Baseline readings look consistent."),
    ).toBeInTheDocument();
  });

  it("shows Linked to between Note and Content in the header and note rows", () => {
    renderPage();

    const noteHeader = screen.getByRole("button", { name: "Sort by Note" });
    const linkedHeader = screen.getByRole("button", { name: "Sort by Linked to" });
    const contentHeader = screen.getByRole("button", { name: "Sort by Content" });
    expect(noteHeader.compareDocumentPosition(linkedHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(linkedHeader.compareDocumentPosition(contentHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const row = screen.getByRole("link", { name: "Initial observations" })
      .closest<HTMLElement>('[style*="grid-template-columns"]');
    expect(row).not.toBeNull();
    const linkedCell = within(row!).getByText("General");
    const contentCell = within(row!).getByText("Baseline readings look consistent.");
    expect(linkedCell.compareDocumentPosition(contentCell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("requests the next notes page when Next is clicked", () => {
    hookMocks.pagination.totalItems = 21;
    hookMocks.pagination.totalPages = 2;

    renderPage();

    expect(hookMocks.useNotes).toHaveBeenCalledWith(
      fixtures.tenantId,
      undefined,
      1,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(hookMocks.useNotes).toHaveBeenLastCalledWith(
      fixtures.tenantId,
      undefined,
      2,
    );
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });

  it("creates a general note", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New Note" }));
    fireEvent.change(screen.getByPlaceholderText("Enter a note title"), {
      target: { value: "Reagent calibration notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Note" }));

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "Reagent calibration notes" }),
      ).toBeInTheDocument(),
    );
  });

  it("shows a project search field when the Project link target is chosen", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New Note" }));
    fireEvent.click(screen.getByRole("button", { name: "Project" }));

    expect(
      screen.getByPlaceholderText("Search all projects…"),
    ).toBeInTheDocument();
  });

  it("searches all projects before pagination when linking a new note", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New Note" }));
    fireEvent.click(screen.getByRole("button", { name: "Project" }));
    const projectSearch = screen.getByPlaceholderText("Search all projects…");
    fireEvent.focus(projectSearch);
    fireEvent.change(projectSearch, { target: { value: "Remote" } });

    await waitFor(() =>
      expect(hookMocks.useProjects).toHaveBeenCalledWith(
        fixtures.tenantId,
        1,
        true,
        { pageSize: "all", search: "Remote" },
      ),
    );

    fireEvent.click(
      screen.getByRole("option", { name: /Remote Telco Project/ }),
    );
    expect(
      screen.getByDisplayValue("Remote Telco Project"),
    ).toBeInTheDocument();
  });

  it("searches all papers before pagination when linking a new note", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New Note" }));
    fireEvent.click(screen.getByRole("button", { name: "Paper" }));
    const paperSearch = screen.getByPlaceholderText("Search all papers…");
    fireEvent.focus(paperSearch);
    fireEvent.change(paperSearch, {
      target: { value: "Remote" },
    });

    await waitFor(() =>
      expect(hookMocks.useModules).toHaveBeenCalledWith(
        fixtures.tenantId,
        undefined,
        1,
        true,
        { pageSize: "all", search: "Remote" },
      ),
    );

    fireEvent.click(screen.getByRole("option", { name: /Remote paper match/ }));
    expect(screen.getByDisplayValue("Remote paper match")).toBeInTheDocument();
  });

  it("points to inviting collaborators after the note is created, instead of staging them", () => {
    fixtures.sharingEnabled = true;
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New Note" }));

    const visibilityTrigger = screen
      .getAllByRole("combobox")
      .find((el) => el.textContent?.includes("Private"));
    fireEvent.click(visibilityTrigger!);
    fireEvent.click(screen.getByRole("option", { name: "Shared" }));

    expect(
      screen.queryByPlaceholderText("Type a name or email to search all users"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "After creating the note, open it to invite collaborators by email using a secure acceptance link.",
      ),
    ).toBeInTheDocument();
  });

  it("pre-fills and opens the create dialog when linked via a project's Add note action", () => {
    renderPage(["/daily-notes?projectId=project-1&new=true"]);

    expect(
      screen.getByRole("dialog", { name: "Create a new note" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Project" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByDisplayValue("Genome Project")).toBeInTheDocument();
  });

  it("filters the list using server search results", async () => {
    store.setNotes([
      ...store.getNotes(),
      {
        id: "note-2",
        displayId: "NTE-002",
        tenantId: fixtures.tenantId,
        projectId: null,
        moduleId: null,
        createdBy: "user-owner",
        title: "Reagent calibration",
        content: null,
        visibility: "Private",
        followUpDate: null,
        createdAt: "2026-01-02T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
    ]);
    renderPage();

    fireEvent.change(screen.getByPlaceholderText("Search notes…"), {
      target: { value: "Reagent" },
    });

    expect(
      screen.getByRole("link", { name: "Reagent calibration" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: "Initial observations" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows the collaborators icon only for shared notes the current user owns", () => {
    store.setNotes(
      store.getNotes().map((note) => ({ ...note, visibility: "Shared" })),
    );

    renderPage();

    expect(
      screen.getByRole("button", {
        name: "Manage collaborators for Initial observations",
      }),
    ).toBeInTheDocument();
  });

  it("hides the collaborators icon for private notes", () => {
    renderPage();

    expect(
      screen.queryByRole("button", { name: /Manage collaborators/ }),
    ).not.toBeInTheDocument();
  });

  it("deletes a note after confirmation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete Initial observations" }),
    );

    expect(deleteNoteMock).toHaveBeenCalledWith("note-1");
  });

  it("pins a note to the top of the Notes page", async () => {
    renderPage();

    const pinButton = screen.getByRole("button", {
      name: "Pin Initial observations",
    });
    expect(pinButton).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(pinButton);

    await waitFor(() =>
      expect(updateNoteMock).toHaveBeenCalledWith({
        noteId: "note-1",
        input: { pinned: true },
      }),
    );
  });

  it("unpins a pinned note", async () => {
    store.setNotes([{ ...store.getNotes()[0], pinned: true }]);
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Unpin Initial observations" }),
    );

    await waitFor(() =>
      expect(updateNoteMock).toHaveBeenCalledWith({
        noteId: "note-1",
        input: { pinned: false },
      }),
    );
  });

  it("keeps pinned notes above others whatever the sort", () => {
    const base = store.getNotes()[0];
    store.setNotes([
      { ...base, id: "note-a", title: "Alpha note", pinned: false },
      { ...base, id: "note-z", title: "Zulu pinned note", pinned: true },
      { ...base, id: "note-m", title: "Mike note", pinned: false },
    ]);
    renderPage();

    // Sort by title A→Z; the pinned "Zulu" note should still come first.
    fireEvent.click(screen.getByRole("button", { name: "Sort by Note" }));

    const titles = screen
      .getAllByRole("link")
      .filter((link) =>
        /^\/daily-notes\/note-[a-z]$/.test(link.getAttribute("href") ?? ""),
      )
      .map((link) => link.textContent);
    expect(titles).toEqual(["Zulu pinned note", "Alpha note", "Mike note"]);
  });

  it("renders and sorts legacy notes that have a missing title or created date, without crashing", () => {
    // Regression test: some real notes have a null title/createdAt (data
    // predating a stricter backend contract), which previously crashed
    // compareNotes's unconditional `.localeCompare` on those fields.
    store.setNotes([
      ...store.getNotes(),
      {
        id: "note-legacy",
        displayId: null,
        tenantId: fixtures.tenantId,
        projectId: null,
        moduleId: null,
        createdBy: "user-owner",
        title: null,
        content: null,
        visibility: "Private",
        followUpDate: null,
        createdAt: null,
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);

    renderPage();

    expect(
      screen.getByRole("link", { name: "Untitled note" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sort by Note" }));

    expect(
      screen.getByRole("link", { name: "Untitled note" }),
    ).toBeInTheDocument();
  });
});

vi.mock("@/components/time-tracking/work-timer-controls", () => ({
  WorkTimerControls: ({ targetId }: { targetId: string }) => <span data-testid={`timer-${targetId}`} />,
}));
