import { ReviewRecordDialog } from "@/components/reviews/review-record-dialog";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import ReviewsExaminationsPage from "./reviews-examinations";

const fixture = vi.hoisted(() => ({
  list: vi.fn(),
  detail: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  note: vi.fn(),
  noteSave: vi.fn(),
  record: {
    id: "exam",
    kind: "examination",
    status: "To do",
    completedAt: null as string | null,
    studentName: "Sample Student",
    studentNumber: "001234",
    supervisorName1: "Supervisor One",
    supervisorName2: "Supervisor Two",
    universityName: "Sample University",
    school: "Business School",
    country: "Australia",
    thesisTitle: "Sample thesis",
    degreeType: "PhD",
    fee: "AUD 500",
    abstract: "Thesis abstract",
    requestedOn: "2026-11-09",
    dueOn: "2027-02-01",
    journalName: null,
    manuscriptReference: null,
    manuscriptTitle: null,
    journalRanking: null,
    notes: [
      {
        id: "note-1",
        content: "Existing examination note",
        createdAt: "2026-11-09T10:00:00Z",
        updatedAt: "2026-11-09T10:00:00Z",
      },
    ],
  },
}));
vi.mock("@/api/hooks", () => ({
  useMe: () => ({ data: { id: "user" } }),
  useCurrentWorkspace: () => ({ data: { id: "workspace" } }),
}));
vi.mock("@/api/reviews", () => ({
  useReviews: (...args: unknown[]) => {
    fixture.list(...args);
    const kind = args[1];
    return {
      data: {
        data: [
          {
            ...fixture.record,
            ...((args[2] as { scope?: string }).scope === "completed"
              ? { status: "Complete", completedAt: "2026-11-16T12:00:00Z" }
              : {}),
            ...(kind === "journal"
              ? {
                  id: "journal",
                  kind,
                  studentName: null,
                  manuscriptTitle: "Sample Manuscript",
                  journalName: "Sample Journal",
                  manuscriptReference: "REF-123",
                  journalRanking: "Q1",
                  notes: [],
                }
              : {}),
          },
        ],
        meta: { page: 1, pageSize: 20, totalItems: 24, totalPages: 2 },
      },
      isPending: false,
      isFetching: false,
      isError: false,
    };
  },
  useReview: (...args: unknown[]) => {
    fixture.detail(...args);
    const kind = args[1];
    return {
      data: args[2]
        ? {
            ...fixture.record,
            ...(kind === "journal"
              ? {
                  id: "journal",
                  kind,
                  studentName: null,
                  manuscriptTitle: "Sample Manuscript",
                  journalName: "Sample Journal",
                  manuscriptReference: "REF-123",
                  journalRanking: "Q1",
                  abstract: null,
                  notes: [],
                }
              : {}),
          }
        : undefined,
      isPending: false,
      isError: false,
    };
  },
  useSaveReview: () => ({ mutateAsync: fixture.save, isPending: false }),
  useDeleteReview: () => ({ mutateAsync: fixture.remove, isPending: false }),
  useReviewNoteMutation: (...args: unknown[]) => {
    fixture.note(...args);
    return { mutateAsync: fixture.noteSave, isPending: false };
  },
}));
// Separate mock keeps the hook scope assertions distinct from note mutation calls.
const noteSave = fixture.noteSave;

describe("Reviews and HDR examinations page", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
    fixture.save.mockResolvedValue({ id: "saved" });
    fixture.remove.mockResolvedValue({});
    noteSave.mockResolvedValue({});
  });
  it("opens a review deadline link directly into the corresponding private record", () => {
    render(<MemoryRouter initialEntries={["/future/reviews-hdr-examinations?kind=examination&record=exam"]}><ReviewsExaminationsPage/></MemoryRouter>);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("region",{name:"Time for examination:exam"})).toBeInTheDocument();
  });
  it("opens a dashboard edit link directly in the existing editor", () => {
    render(<MemoryRouter initialEntries={["/future/reviews-hdr-examinations?kind=examination&record=exam&edit=true"]}><ReviewsExaminationsPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Edit HDR examination" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Student name/)).toHaveValue("Sample Student");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });
  it("shows two independently labelled tables and addition controls, with no HDR students controls", () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    expect(
      screen.getByRole("table", { name: "HDR examinations" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Reviews" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add examination" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add review" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Current students")).not.toBeInTheDocument();
    expect(fixture.detail).not.toHaveBeenCalled();
  });
  it("provides every examination field, accepts name-only creation and keeps IDs as text", async () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Add examination" }));
    const dialog = within(screen.getByRole("dialog"));
    for (const label of [
      "Student ID number",
      "Supervisor name 1",
      "Supervisor name 2",
      "University name",
      "School/Business Unit",
      "Country",
      "Title of thesis",
      "Degree type",
      "Date request received",
      "Due date for review",
      "Fee",
      "Abstract",
      "Notes",
    ])
      expect(dialog.getByLabelText(label)).toBeInTheDocument();
    expect(dialog.queryByLabelText("Journal name")).not.toBeInTheDocument();
    expect(dialog.getByLabelText("Student ID number")).toHaveAttribute(
      "type",
      "text",
    );
    fireEvent.change(dialog.getByLabelText(/Student name/), {
      target: { value: "New Student" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Add examination" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        id: undefined,
        input: expect.objectContaining({
          studentName: "New Student",
          degreeType: null,
          dueOn: null,
          initialNote: null,
        }),
      }),
    );
    const input = fixture.save.mock.calls[0][0].input;
    expect(input).not.toHaveProperty("journalName");
    expect(input).not.toHaveProperty("projectIds");
  });
  it("uses a separate journal form with only manuscript title required", async () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Add review" }));
    const dialog = within(screen.getByRole("dialog"));
    for (const label of [
      "Journal name",
      "Manuscript reference",
      "Date request received",
      "Due date",
      "Journal ranking",
      "Notes",
    ])
      expect(dialog.getByLabelText(label)).toBeInTheDocument();
    expect(
      dialog.queryByLabelText("Student ID number"),
    ).not.toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText(/Manuscript title/), {
      target: { value: "New Manuscript" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Add review" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        id: undefined,
        input: {
          manuscriptTitle: "New Manuscript",
          journalName: null,
          manuscriptReference: null,
          requestedOn: null,
          dueOn: null,
          journalRanking: null,
          initialNote: null,
          status: "To do",
        },
      }),
    );
  });
  it("opens full details and notes from the student name and preserves fields on editing", async () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Sample Student" }));
    expect(fixture.detail).toHaveBeenLastCalledWith(
      "workspace",
      "examination",
      "exam",
    );
    expect(screen.getByText("001234")).toBeInTheDocument();
    expect(screen.getByText("Thesis abstract")).toBeInTheDocument();
    expect(screen.getByText("Existing examination note")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit examination" }));
    expect(screen.getByLabelText("Fee")).toHaveValue("AUD 500");
    expect(screen.getByLabelText("Due date for review")).toHaveValue(
      "2027-02-01",
    );
    fireEvent.change(screen.getByLabelText("Student ID number"), {
      target: { value: "001235" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        id: "exam",
        input: expect.objectContaining({
          studentNumber: "001235",
          fee: "AUD 500",
          abstract: "Thesis abstract",
        }),
      }),
    );
    expect(fixture.save.mock.calls[0][0].input).not.toHaveProperty(
      "initialNote",
    );
  });
  it("saves and edits notes under the correct parent, without saving metadata", async () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Sample Student" }));
    fireEvent.change(screen.getByLabelText("New note"), {
      target: { value: "Next steps\nCheck methods" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(noteSave).toHaveBeenCalledWith({
        noteId: undefined,
        content: "Next steps\nCheck methods",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Edit note from/ }));
    expect(screen.getByLabelText("Edit note")).toHaveValue(
      "Existing examination note",
    );
    fireEvent.change(screen.getByLabelText("Edit note"), {
      target: { value: "Updated note" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() =>
      expect(noteSave).toHaveBeenLastCalledWith({
        noteId: "note-1",
        content: "Updated note",
      }),
    );
    expect(fixture.note).toHaveBeenCalledWith(
      "workspace",
      "examination",
      "exam",
    );
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it("guards the review draft and returns to the record view after Cancel or save", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const close = vi.fn();
    fixture.save.mockResolvedValue({ id: "journal" });
    try {
      render(
        <MemoryRouter>
          <ReviewRecordDialog tenantId="workspace" kind="journal" id="journal" edit onClose={close} />
        </MemoryRouter>,
      );
      const cancel = () => fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      const edit = () => screen.getByRole("button", { name: "Edit review" });
      cancel();
      expect(edit()).toBeVisible();
      expect(confirm).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();

      fireEvent.click(edit());
      const title = screen.getByRole("textbox", { name: /Manuscript title/ });
      fireEvent.change(title, { target: { value: "Draft manuscript" } });
      cancel();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      // Radix registers the outside pointer listener on the next tick.
      await new Promise((resolve) => setTimeout(resolve, 0));
      fireEvent.pointerDown(document.body);
      expect(title).toHaveValue("Draft manuscript");
      expect(confirm).toHaveBeenCalledTimes(4);
      expect(close).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      expect(await screen.findByRole("button", { name: "Edit review" })).toBeVisible();
      expect(fixture.save).toHaveBeenCalledWith(expect.objectContaining({
        input: expect.objectContaining({ manuscriptTitle: "Draft manuscript" }),
      }));
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(close).toHaveBeenCalledTimes(1);
      expect(confirm).toHaveBeenCalledTimes(4);
    } finally {
      confirm.mockRestore();
    }
  });

  it("retains inputs and note text after failed saves", async () => {
    fixture.save.mockRejectedValue(new Error("Save failed"));
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Add review" }));
    fireEvent.change(screen.getByLabelText(/Manuscript title/), {
      target: { value: "Keep this title" },
    });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Add review",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
    expect(screen.getByLabelText(/Manuscript title/)).toHaveValue(
      "Keep this title",
    );
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.getByLabelText(/Manuscript title/)).toHaveValue("Keep this title");
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(confirm).toHaveBeenCalledTimes(2);
    } finally {
      confirm.mockRestore();
    }
    fireEvent.click(screen.getByRole("button", { name: "Sample Student" }));
    noteSave.mockRejectedValue(new Error("Note failed"));
    fireEvent.change(screen.getByLabelText("New note"), {
      target: { value: "Keep this note" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Note failed");
    expect(screen.getByLabelText("New note")).toHaveValue("Keep this note");
  });
  it("searches only the selected table and sends pagination to its server endpoint", async () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.change(screen.getByRole("textbox", { name: "Search reviews" }), {
      target: { value: "Rare Manuscript" },
    });
    await waitFor(() =>
      expect(fixture.list).toHaveBeenCalledWith(
        "workspace",
        "journal",
        expect.objectContaining({ search: "Rare Manuscript", page: 1 }),
      ),
    );
    expect(fixture.list).toHaveBeenCalledWith(
      "workspace",
      "examination",
      expect.objectContaining({ search: "" }),
    );
    const section = within(screen.getByRole("region", { name: "Reviews" }));
    fireEvent.click(section.getByRole("button", { name: "Next" }));
    expect(fixture.list).toHaveBeenLastCalledWith(
      "workspace",
      "journal",
      expect.objectContaining({ page: 2 }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Clear reviews search" }),
    );
    await waitFor(() =>
      expect(fixture.list).toHaveBeenLastCalledWith(
        "workspace",
        "journal",
        expect.objectContaining({ search: "", page: 1 }),
      ),
    );
  });
  it("confirms deletion and removes only the chosen record", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(
      screen.getByRole("button", { name: "Delete Sample Manuscript" }),
    );
    expect(fixture.remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Delete Sample Manuscript" }),
    );
    await waitFor(() => expect(fixture.remove).toHaveBeenCalledWith("journal"));
    confirm.mockRestore();
  });

  it("loads completed panels only when opened, independently for each kind", () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    expect(
      fixture.list.mock.calls.every((call) => call[2].scope === "active"),
    ).toBe(true);
    expect(
      screen.queryByRole("table", { name: "Completed reviews" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Completed reviews" }));
    expect(
      screen.getByRole("table", { name: "Completed reviews" }),
    ).toBeInTheDocument();
    expect(fixture.list).toHaveBeenCalledWith(
      "workspace",
      "journal",
      expect.objectContaining({ scope: "completed", page: 1 }),
    );
    expect(
      fixture.list.mock.calls.some(
        (call) => call[1] === "examination" && call[2].scope === "completed",
      ),
    ).toBe(false);
    const panel = within(
      screen.getByRole("region", { name: "Completed reviews" }),
    );
    fireEvent.click(panel.getByRole("button", { name: "Next" }));
    expect(fixture.list).toHaveBeenLastCalledWith(
      "workspace",
      "journal",
      expect.objectContaining({ scope: "completed", page: 2 }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Completed HDR examinations" }),
    );
    expect(
      screen.getByRole("table", { name: "Completed HDR examinations" }),
    ).toBeInTheDocument();
  });
  it("changes only review status inline and restores the status if saving fails", async () => {
    fixture.save.mockRejectedValue(new Error("Permission denied"));
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    const field = screen.getByRole("combobox", {
      name: "Change status for Sample Manuscript",
    });
    fireEvent.click(field);
    for (const value of ["To do", "Underway", "Waiting", "Complete"])
      expect(screen.getByRole("option", { name: value })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Complete" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Permission denied"),
    );
    expect(fixture.save).toHaveBeenCalledWith({
      id: "journal",
      input: { status: "Complete" },
    });
    expect(field).toHaveTextContent("To do");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("allows an examination to be marked complete from its record without entering edit", async () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Sample Student" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(
      dialog.getByRole("combobox", {
        name: "Change status for Sample Student",
      }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Complete" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        id: "exam",
        input: { status: "Complete" },
      }),
    );
    expect(
      dialog.getByRole("button", { name: "Edit examination" }),
    ).toBeInTheDocument();
    expect(
      dialog.queryByRole("button", { name: "Save changes" }),
    ).not.toBeInTheDocument();
  });
  it("reopens completed reviews using the same status control", async () => {
    render(<MemoryRouter><ReviewsExaminationsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Completed reviews" }));
    const completed = within(
      screen.getByRole("region", { name: "Completed reviews" }),
    );
    const field = completed.getByRole("combobox", {
      name: "Change status for Sample Manuscript",
    });
    expect(field).toHaveTextContent("Complete");
    expect(
      completed.getByRole("columnheader", { name: "Completed" }),
    ).toBeInTheDocument();
    fireEvent.click(field);
    fireEvent.click(screen.getByRole("option", { name: "Underway" }));
    await waitFor(() =>
      expect(fixture.save).toHaveBeenCalledWith({
        id: "journal",
        input: { status: "Underway" },
      }),
    );
    expect(
      completed.queryByRole("button", { name: "Add review" }),
    ).not.toBeInTheDocument();
  });
});

vi.mock("@/components/time-tracking/work-timer-controls", () => ({ WorkTimerControls: ({kind,targetId,title}: {kind:string;targetId:string;title:string}) => <button type="button" data-kind={kind} data-target={targetId}>Start timer for {title}</button> }));
vi.mock("@/components/time-tracking/work-time-card", () => ({ WorkTimeCard: ({kind,targetId}: {kind:string;targetId:string}) => <section aria-label={`Time for ${kind}:${targetId}`} /> }));
