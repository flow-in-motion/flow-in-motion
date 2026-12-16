import { checkDialogDraft, renderDraftDialog } from "@/test/dialog-draft-check";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordDialog } from "./record-dialog";
import type { ProfessionalRecord } from "@/api/professional-records";
const fixtures = vi.hoisted(() => ({ projects: vi.fn(), papers: vi.fn() }));
vi.mock("@/auth/auth-provider", () => ({
  useAuth: () => ({ user: { id: "caller" } }),
}));
vi.mock("@/api/hooks", () => ({
  useProjects: (...args: unknown[]) => fixtures.projects(...args),
  useModules: (...args: unknown[]) => fixtures.papers(...args),
}));
const saved: ProfessionalRecord = {
  id: "record",
  kind: "ethics",
  name: "Research study",
  approvalNumber: "ABC123",
  applicationDate: "2026-11-30",
  dataSharingStatus: "Under embargo",
  expiryDate: "2027-12-01",
  notes: "Private notes",
  category: null,
  organisation: null,
  role: null,
  startDate: null,
  endDate: null,
  createdAt: "2026-12-04",
  updatedAt: "2026-12-04",
  documents: [{ name: "Approval", url: "https://example.org/approval" }],
  amendments: [
    {
      name: "Recruitment",
      date: "2026-12-04",
      documents: [
        { name: "Amended approval", url: "https://example.org/amendment" },
      ],
    },
  ],
  projects: [{ id: "project", title: "Linked project" }],
  papers: [{ id: "paper", title: "Linked paper", shortTitle: null }],
};
function show(
  kind: "service" | "ethics",
  record: ProfessionalRecord | null = null,
) {
  const save = vi.fn().mockResolvedValue({});
  const close = vi.fn();
  render(
    <MemoryRouter>
      <RecordDialog
        tenantId="tenant"
        kind={kind}
        record={record}
        onSave={save}
        onClose={close}
      />
    </MemoryRouter>,
  );
  return { save, close };
}
beforeEach(() => {
  vi.clearAllMocks();
  fixtures.projects.mockReturnValue({
    data: { data: [], meta: { page: 1, totalPages: 1 } },
    isFetching: false,
  });
  fixtures.papers.mockReturnValue({
    data: { data: [], meta: { page: 1, totalPages: 1 } },
    isFetching: false,
  });
});
describe("Service and ethics forms", () => {
  it("allows a service activity with only a name", async () => {
    const { save, close } = show("service");
    expect(screen.getByLabelText("Category")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Activity name *"), {
      target: { value: "University committee" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith({
      name: "University committee",
      notes: null,
      category: null,
      organisation: null,
      role: null,
      startDate: null,
      endDate: null,
    });
    expect(screen.queryByLabelText("Linked projects")).not.toBeInTheDocument();
  });
  it("allows an ethics entry before approval dates or numbers are known", async () => {
    const { save } = show("ethics");
    fireEvent.change(screen.getByLabelText("Record name *"), {
      target: { value: "Pending ethics application" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        name: "Pending ethics application",
        notes: null,
        approvalNumber: null,
        applicationDate: null,
        dataSharingStatus: null,
        expiryDate: null,
        documents: [],
        amendments: [],
        projectIds: [],
        paperIds: [],
      }),
    );
  });
  it("restores names, dates, amendments, file links and existing paper/project links after reopening", async () => {
    const { save } = show("ethics", saved);
    expect(screen.getByRole("link", { name: "Open Approval" })).toHaveAttribute(
      "href",
      "https://example.org/approval",
    );
    expect(
      screen.getByRole("link", { name: "Open Amended approval" }),
    ).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      screen.getByRole("link", { name: "Linked project" }),
    ).toHaveAttribute("href", "/projects/project");
    expect(screen.getByRole("link", { name: "Linked paper" })).toHaveAttribute(
      "href",
      "/modules/paper",
    );
    expect(screen.getByLabelText("Application date")).toHaveValue("30/11/2026");
    expect(screen.getByLabelText("Data sharing status")).toHaveValue(
      "Under embargo",
    );
    fireEvent.change(screen.getByLabelText("Notes", { exact: true }), {
      target: { value: "Updated note" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          notes: "Updated note",
          applicationDate: saved.applicationDate,
          dataSharingStatus: saved.dataSharingStatus,
          documents: saved.documents,
          amendments: saved.amendments,
          projectIds: ["project"],
          paperIds: ["paper"],
        }),
      ),
    );
  });
  it("supports adding amendment-specific document links and clearing them", () => {
    show("ethics");
    fireEvent.click(screen.getByRole("button", { name: "Add amendment" }));
    expect(screen.getByLabelText("Amendment name")).toBeRequired();
    const add = screen.getAllByRole("button", { name: "Add document link" });
    fireEvent.click(add[1]);
    expect(screen.getByLabelText("Amendment 1 document 1 URL")).toHaveAttribute(
      "type",
      "url",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Amendment 1 document 1" }),
    );
    expect(
      screen.queryByLabelText("Amendment 1 document 1 URL"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove amendment 1" }));
    expect(screen.queryByLabelText("Amendment name")).not.toBeInTheDocument();
  });
  it("saves incomplete document rows without requiring a name or URL", async () => {
    const { save } = show("ethics");
    fireEvent.change(screen.getByLabelText("Record name *"), {
      target: { value: "Study" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add document link" }));
    expect(
      screen.getByLabelText("Approval document 1 name"),
    ).not.toBeRequired();
    expect(screen.getByLabelText("Approval document 1 URL")).not.toBeRequired();
    fireEvent.change(screen.getByLabelText("Approval document 1 name"), {
      target: { value: "Awaiting document" },
    });
    fireEvent.change(screen.getByLabelText("Data sharing status"), {
      target: { value: "Not to be shared" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          documents: [{ name: "Awaiting document", url: "" }],
          dataSharingStatus: "Not to be shared",
        }),
      ),
    );
  });
  it("keeps the dialog open and preserves entered content if save fails", async () => {
    const save = vi.fn().mockRejectedValue(new Error("Cannot save"));
    const close = vi.fn();
    render(
      <MemoryRouter>
        <RecordDialog
          tenantId="tenant"
          kind="service"
          record={null}
          onSave={save}
          onClose={close}
        />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Activity name *"), {
      target: { value: "Committee" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot save");
    expect(screen.getByLabelText("Activity name *")).toHaveValue("Committee");
    expect(close).not.toHaveBeenCalled();
  });
  it("searches beyond the initial page using the existing global work picker", async () => {
    fixtures.papers.mockReturnValue({
      data: {
        data: [
          { id: "paper-24", title: "Twenty fourth paper", shortTitle: null },
        ],
        meta: { page: 1, totalPages: 1 },
      },
      isFetching: false,
    });
    show("ethics");
    fireEvent.change(screen.getByLabelText("Linked papers"), {
      target: { value: "Twenty fourth" },
    });
    expect(
      await screen.findByRole("button", { name: "Twenty fourth paper" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(fixtures.papers).toHaveBeenLastCalledWith(
        "tenant",
        undefined,
        1,
        true,
        { pageSize: 20, search: "Twenty fourth" },
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Twenty fourth paper" }),
    );
    expect(
      screen.getByRole("button", { name: "Remove Twenty fourth paper" }),
    ).toBeInTheDocument();
  });
});

it.each(["service", "ethics"] as const)("protects an unsaved %s record", async (kind) => {
  const save = vi.fn().mockResolvedValue({});
  const open = renderDraftDialog((isOpen, onOpenChange) => (
    isOpen ? (
      <MemoryRouter>
        <RecordDialog
          tenantId="tenant"
          kind={kind}
          record={null}
          onSave={save}
          onClose={() => onOpenChange(false)}
        />
      </MemoryRouter>
    ) : null
  ));
  await checkDialogDraft({
    open,
    field: () => screen.getByRole("textbox", { name: /^(Activity|Record) name/ }),
    submit: () => fireEvent.click(screen.getByRole("button", { name: "Add record" })),
    save,
  });
});
