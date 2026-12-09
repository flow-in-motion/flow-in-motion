import { checkDialogDraft } from "@/test/dialog-draft-check";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import HdrStudentsPage from "@/pages/hdr-students";

const fixture = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  note: vi.fn(),
  notes: vi.fn(),
  projects: vi.fn(),
  papers: vi.fn(),
  person: {
    id: "person",
    name: "Sample Student",
    createdAt: "2026-11-16T10:00:00Z",
    supervisionType: "Primary",
    type: "PhD",
    category: "Current",
    email: "sample@example.org",
    researchTopic: "Research topic",
    projects: [{ id: "project", title: "Existing project" }],
    papers: [
      {
        id: "paper",
        title: "Full paper title",
        shortTitle: "Existing paper",
        displayId: "P-24",
      },
    ],
  },
}));
vi.mock("@/api/hooks", () => ({
  useMe: () => ({ data: { id: "supervisor" }, isPending: false }),
  useCurrentWorkspace: () => ({ data: { id: "workspace" }, isPending: false }),
  useProjects: (...args: unknown[]) => fixture.projects(...args),
  useModules: (...args: unknown[]) => fixture.papers(...args),
}));
vi.mock("@/api/hdr", () => ({
  useHdrPeople: (...args: unknown[]) => {
    fixture.list(...args);
    return {
      data: {
        data: [fixture.person],
        counts: {
          currentStudents: 37,
          potentialStudents: 9,
          visitingScholars: 4,
        },
        meta: { page: 1, pageSize: 20, totalItems: 50, totalPages: 3 },
      },
      isPending: false,
      isError: false,
      isFetching: false,
    };
  },
  useHdrDiscussionNotes: (...args: unknown[]) => fixture.notes(...args),
  useHdrNoteMutation: () => ({ mutateAsync: fixture.note, isPending: false }),
  useSaveHdrPerson: () => ({ mutateAsync: fixture.save }),
  useDeleteHdrPerson: () => ({ mutateAsync: fixture.remove }),
}));

function showPage() {
  return render(
    <MemoryRouter>
      <HdrStudentsPage />
    </MemoryRouter>,
  );
}

describe("HDR basics", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.clearAllMocks();
    fixture.save.mockResolvedValue({});
    fixture.note.mockResolvedValue({});
    fixture.notes.mockReturnValue({
      data: [
        {
          id: "discussion",
          content: "Existing discussion",
          createdAt: "2026-11-16T11:00:00Z",
        },
      ],
      isPending: false,
      isError: false,
    });
    fixture.remove.mockResolvedValue({});
    fixture.projects.mockReturnValue({
      data: {
        data: [],
        generalProject: null,
        meta: { page: 1, totalPages: 1 },
      },
      isFetching: false,
      isError: false,
    });
    fixture.papers.mockReturnValue({
      data: { data: [], meta: { page: 1, totalPages: 1 } },
      isFetching: false,
      isError: false,
    });
  });
  it("provides a larger resizable research topic field and saves text beyond the previous limit", async () => {
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Sample Student" }),
    );
    const field = screen.getByLabelText("Research topic (optional)");
    expect(field).toHaveAttribute("rows", "6");
    expect(field).toHaveClass("resize-y");
    const topic = "Detailed research topic. ".repeat(150);
    fireEvent.change(field, { target: { value: topic } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({ researchTopic: topic.trim() }),
        }),
      ),
    );
  });
  it("shows server-wide counts and real existing work links", () => {
    showPage();
    expect(screen.getByText("37")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Existing project" }),
    ).toHaveAttribute("href", "/projects/project");
    expect(
      screen.getByRole("link", { name: "Existing paper" }),
    ).toHaveAttribute("href", "/modules/paper");
    expect(screen.queryByText("Reviews waiting on me")).not.toBeInTheDocument();
  });
  it("protects the draft in the HDR person dialog", async () => {
    showPage();
    await checkDialogDraft({
      open: () => fireEvent.click(screen.getByRole("button", { name: "Add student / scholar" })),
      field: () => screen.getByRole("textbox", { name: /^Name/ }),
      submit: () => fireEvent.click(screen.getByRole("button", { name: "Add record" })),
      save: fixture.save,
    });
  });

  it("creates with only a name, leaving links and optional fields blank", async () => {
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Add student / scholar" }),
    );
    fireEvent.change(screen.getByLabelText(/Name/), {
      target: { value: "New student" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        personId: undefined,
        input: {
          name: "New student",
          type: "PhD",
          category: "Current",
          studentClassification: null,
          email: null,
          researchTopic: null,
          supervisionType: null,
          startDate: null,
          submissionDueDate: null,
          conferences: null,
          initialDiscussionNote: null,
          paperIds: [],
          projectIds: [],
        },
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
  it("preserves existing selected links while changing category", async () => {
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Sample Student" }),
    );
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Existing project")).toBeInTheDocument();
    expect(dialog.getByText("Existing paper")).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText("Category"), {
      target: { value: "Potential" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        personId: "person",
        input: expect.objectContaining({
          category: "Potential",
          paperIds: ["paper"],
          projectIds: ["project"],
        }),
      }),
    );
  });
  it("searches papers on the server and can select one beyond the first page", async () => {
    fixture.papers.mockImplementation((_tenant, _project, page, enabled) => ({
      data: {
        data: enabled
          ? [
              {
                id: "paper-24",
                title: "Rare paper number 24",
                shortTitle: null,
              },
            ]
          : [],
        meta: { page, totalPages: 2 },
      },
      isFetching: false,
      isError: false,
    }));
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Add student / scholar" }),
    );
    fireEvent.change(screen.getByLabelText("Linked papers"), {
      target: { value: "Rare paper" },
    });
    await waitFor(() =>
      expect(fixture.papers).toHaveBeenLastCalledWith(
        "workspace",
        undefined,
        1,
        true,
        { pageSize: 20, search: "Rare paper" },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Next results" }));
    await waitFor(() =>
      expect(fixture.papers).toHaveBeenLastCalledWith(
        "workspace",
        undefined,
        2,
        true,
        { pageSize: 20, search: "Rare paper" },
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Rare paper number 24" }),
    );
    fireEvent.change(screen.getByLabelText(/Name/), {
      target: { value: "Student" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({ paperIds: ["paper-24"] }),
        }),
      ),
    );
  });
  it("searches projects only while requested, and can select and detach a result", async () => {
    fixture.projects.mockImplementation((_tenant, page, enabled) => ({
      data: {
        data: enabled ? [{ id: "project-24", title: "Rare project" }] : [],
        generalProject: null,
        meta: { page, totalPages: 1 },
      },
      isFetching: false,
      isError: false,
    }));
    showPage();
    expect(fixture.projects).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Add student / scholar" }),
    );
    expect(fixture.projects).toHaveBeenLastCalledWith(
      "workspace",
      1,
      false,
      expect.any(Object),
    );
    fireEvent.change(screen.getByLabelText("Linked projects"), {
      target: { value: "Rare" },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Rare project" }),
      ).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Rare project" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Rare project" }),
    );
    expect(
      screen.queryByRole("button", { name: "Remove Rare project" }),
    ).not.toBeInTheDocument();
  });
  it("sends list filters and clears a search without changing existing work", async () => {
    showPage();
    fireEvent.change(screen.getByRole("combobox", { name: "Filter by type" }), {
      target: { value: "Visiting scholar" },
    });
    fireEvent.change(
      screen.getByRole("combobox", { name: "Filter by category" }),
      { target: { value: "Potential" } },
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Search students and scholars" }),
      { target: { value: "Sam" } },
    );
    await waitFor(() =>
      expect(fixture.list).toHaveBeenLastCalledWith(
        "workspace",
        expect.objectContaining({
          type: "Visiting scholar",
          category: "Potential",
          search: "Sam",
          page: 1,
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear HDR search" }));
    await waitFor(() =>
      expect(fixture.list).toHaveBeenLastCalledWith(
        "workspace",
        expect.objectContaining({ search: "" }),
      ),
    );
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it("retains entered values when a save fails", async () => {
    fixture.save.mockRejectedValue(new Error("Please try again"));
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Add student / scholar" }),
    );
    fireEvent.change(screen.getByLabelText(/Name/), {
      target: { value: "Student" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please try again",
    );
    expect(screen.getByLabelText(/Name/)).toHaveValue("Student");
  });
  it("requires confirmation before deleting an HDR record", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Delete Sample Student" }),
    );
    expect(fixture.remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Delete Sample Student" }),
    );
    await waitFor(() => expect(fixture.remove).toHaveBeenCalledWith("person"));
    expect(confirm).toHaveBeenLastCalledWith(
      expect.stringContaining("Linked papers and projects will not be deleted"),
    );
    confirm.mockRestore();
  });
  it("shows the automatic added date and supervision type without fetching notes for the list", async () => {
    showPage();
    expect(
      screen.getByRole("columnheader", { name: "Date added" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Supervision type" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Primary")).toBeInTheDocument();
    expect(
      document.querySelector('time[datetime="2026-11-16T10:00:00Z"]'),
    ).toBeInTheDocument();
    expect(fixture.notes).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Sample Student" }),
    );
    expect(fixture.notes).toHaveBeenCalledWith("workspace", "person");
    expect(screen.getByText("Existing discussion")).toBeInTheDocument();
    const textarea = screen.getByLabelText("New note");
    expect(textarea).toHaveAttribute("rows", "12");
    expect(textarea).toHaveClass("resize-y");
    fireEvent.change(textarea, { target: { value: "New dated discussion" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(fixture.note).toHaveBeenCalledWith({
        content: "New dated discussion",
        noteId: undefined,
      }),
    );
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it("formats Date added as day/month/year in the list and record dialog", () => {
    showPage();
    expect(document.querySelector('time[datetime="2026-11-16T10:00:00Z"]')).toHaveTextContent("16/11/2026");
    fireEvent.click(screen.getByRole("button", { name: "Edit Sample Student" }));
    expect(within(screen.getByRole("dialog")).getByText("16/11/2026")).toBeInTheDocument();
  });
  it("previews notes in three lines, searches their complete text and edits the original content", () => {
    const content = "First line\nSecond line\nThird line\nHidden fourth line with unique meeting detail";
    fixture.notes.mockReturnValue({ data: [
      { id: "long", content, createdAt: "2026-11-16T11:00:00Z" },
      { id: "other", content: "Unrelated earlier discussion", createdAt: "2026-11-15T11:00:00Z" },
    ], isPending: false, isError: false });
    showPage();
    fireEvent.click(screen.getByRole("button", { name: "Edit Sample Student" }));
    const preview = document.getElementById("hdr-note-long")!;
    expect(preview).toHaveClass("line-clamp-3");
    fireEvent.change(screen.getByRole("textbox", { name: "Search discussion notes" }), { target: { value: "UNIQUE MEETING" } });
    expect(screen.queryByText("Unrelated earlier discussion")).not.toBeInTheDocument();
    expect(document.getElementById("hdr-note-long")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read more" }));
    expect(preview).not.toHaveClass("line-clamp-3");
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(preview).toHaveClass("line-clamp-3");
    fireEvent.click(screen.getByRole("button", { name: "Edit note from 2026-11-16T11:00:00Z" }));
    expect(screen.getByLabelText("Edit note")).toHaveValue(content);
    fireEvent.change(screen.getByRole("textbox", { name: "Search discussion notes" }), { target: { value: "absent phrase" } });
    expect(screen.getByText("No matching discussion notes.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear discussion notes search" }));
    expect(screen.getByText("Unrelated earlier discussion")).toBeInTheDocument();
    expect(fixture.note).not.toHaveBeenCalled();
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it("saves optional supervision details and an initial discussion without changing the paper picker", async () => {
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Add student / scholar" }),
    );
    fireEvent.change(screen.getByLabelText(/Name/), {
      target: { value: "Student" },
    });
    fireEvent.change(screen.getByLabelText("Supervision type (optional)"), {
      target: { value: "Co-supervisor" },
    });
    fireEvent.change(screen.getByLabelText("Start date (optional)"), {
      target: { value: "2027-01-01" },
    });
    fireEvent.change(screen.getByLabelText("Submission due date (optional)"), {
      target: { value: "2030-01-01" },
    });
    fireEvent.change(screen.getByLabelText("Conferences (optional)"), {
      target: { value: "Conference 2027" },
    });
    fireEvent.change(screen.getByLabelText("Discussion notes (optional)"), {
      target: { value: "First discussion" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        personId: undefined,
        input: expect.objectContaining({
          supervisionType: "Co-supervisor",
          startDate: "2027-01-01",
          submissionDueDate: "2030-01-01",
          conferences: "Conference 2027",
          initialDiscussionNote: "First discussion",
          paperIds: [],
          projectIds: [],
        }),
      }),
    );
  });
  it("preserves a discussion draft when saving fails", async () => {
    fixture.note.mockRejectedValue(new Error("Save failed"));
    showPage();
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Sample Student" }),
    );
    fireEvent.change(screen.getByLabelText("New note"), {
      target: { value: "Keep my discussion" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Save failed"),
    );
    expect(screen.getByLabelText("New note")).toHaveValue("Keep my discussion");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("keeps classification optional and saves Did not proceed without changing linked work", async () => {
    showPage();
    fireEvent.click(screen.getByRole("button", { name:"Sample Student" }));
    expect(screen.getByLabelText(/Domestic \/ international/)).toHaveValue("");
    fireEvent.change(screen.getByLabelText(/Domestic \/ international/),{target:{value:"International"}});
    fireEvent.change(screen.getByLabelText("Category"),{target:{value:"Did not proceed"}});
    fireEvent.click(screen.getByRole("button",{name:"Save changes"}));
    await waitFor(()=>expect(fixture.save).toHaveBeenCalledWith(expect.objectContaining({input:expect.objectContaining({studentClassification:"International",category:"Did not proceed",projectIds:["project"],paperIds:["paper"]})})));
  });

});

vi.mock("@/components/time-tracking/work-timer-controls", () => ({
  WorkTimerControls: () => null,
}));

vi.mock("@/components/time-tracking/work-time-card", () => ({
  WorkTimeCard: ({ kind, targetId }: { kind: string; targetId: string }) => (
    <section aria-label={`Time for ${kind}:${targetId}`} />
  ),
}));
