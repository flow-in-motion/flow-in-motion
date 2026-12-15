import { fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { describe, expect, it, vi, type Mock } from "vitest";

import type { ApiModule } from "@/api/hooks";
import { ModuleDialog } from "@/components/modules/module-dialog";
import PaperSectionEditor from "@/components/modules/paper-section-editor";
import { SubmissionDialog } from "@/components/modules/submission-dialog";
import { NoteDialog } from "@/components/notes/note-dialog";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { TaskDialog } from "@/components/tasks/task-dialog";

vi.mock("@/api/hooks", () => ({
  useMe: () => ({ data: { id: "user-1" } }),
  useModules: () => ({ data: { data: [] } }),
  useTasks: () => ({ data: { data: [] } }),
  useNotes: () => ({ data: { data: [] } }),
  useProjects: () => ({ data: { data: [] } }),
  useUpdateModule: () => ({}),
  useUpdateTask: () => ({}),
  useUpdateNote: () => ({}),
  useCreatePaperSubmission: () => ({}),
  useModulePipelineStagePool: () => ({
    data: [{ id: "concept", value: "Concept, Ideation", sortOrder: 1, hidden: false }],
    isPending: false,
  }),
  usePaperVenueSuggestions: () => ({ data: { journals: [], conferences: [] } }),
  useUserSearch: () => ({ data: [] }),
}));

const paper = {
  id: "paper-1",
  tenantId: "workspace-1",
  abstract: "Saved abstract",
} as ApiModule;

interface DialogCase {
  name: string;
  field: string | RegExp;
  saveLabel: string;
  renderDialog: (
    open: boolean,
    onOpenChange: (open: boolean) => void,
    save: Mock,
  ) => ReactElement | null;
}

const dialogs: DialogCase[] = [
  {
    name: "Add project",
    field: /^Project title/,
    saveLabel: "Create Project",
    renderDialog: (open, onOpenChange, save) => (
      <NewProjectDialog
        open={open}
        onOpenChange={onOpenChange}
        tenantId="workspace-1"
        onCreate={save}
      />
    ),
  },
  {
    name: "Add task",
    field: /^Task title/,
    saveLabel: "Create Task",
    renderDialog: (open, onOpenChange, save) => (
      <TaskDialog
        open={open}
        onOpenChange={onOpenChange}
        tenantId="workspace-1"
        projects={[]}
        modules={[]}
        onSave={save}
      />
    ),
  },
  {
    name: "Add note",
    field: /^Note title/,
    saveLabel: "Create Note",
    renderDialog: (open, onOpenChange, save) => (
      <NoteDialog
        open={open}
        onOpenChange={onOpenChange}
        tenantId="workspace-1"
        projects={[]}
        modules={[]}
        onSave={save}
      />
    ),
  },
  {
    name: "Add paper",
    field: /^Short title/,
    saveLabel: "Create Paper",
    renderDialog: (open, onOpenChange, save) => (
      <ModuleDialog
        open={open}
        onOpenChange={onOpenChange}
        tenantId="workspace-1"
        projects={[]}
        members={[]}
        onSave={save}
      />
    ),
  },
  {
    name: "Edit paper section",
    field: "Abstract",
    saveLabel: "Save changes",
    renderDialog: (open, onOpenChange, save) =>
      open ? (
        <PaperSectionEditor
          paper={paper}
          tenantId="workspace-1"
          section="abstract"
          onSave={save}
          onClose={() => onOpenChange(false)}
        />
      ) : null,
  },
  {
    name: "Journal submission",
    field: /^Journal \/ venue/,
    saveLabel: "Save and move paper",
    renderDialog: (open, onOpenChange, save) => (
      <SubmissionDialog
        open={open}
        onOpenChange={onOpenChange}
        onSave={save}
        forStageChange
        defaultPaperTitle="Paper title"
      />
    ),
  },
];

function OpenDialog({ dialog, save }: { dialog: DialogCase; save: Mock }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      {dialog.renderDialog(open, setOpen, save)}
      {!open && <p>Dialog closed</p>}
    </>
  );
}

const closeMethods = ["Cancel", "Close", "Escape", "outside click"] as const;

async function requestClose(method: (typeof closeMethods)[number]) {
  if (method === "outside click") {
    // Radix installs its outside pointer listener on the next tick.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);
  } else if (method === "Escape") {
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  } else {
    fireEvent.click(screen.getByRole("button", { name: method }));
  }
}

describe.each(dialogs)("$name", (dialog) => {
  it.each(closeMethods)("keeps a draft on Stay when closing with %s", async (method) => {
    const confirm = vi.spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      const save = vi.fn();
      render(<OpenDialog dialog={dialog} save={save} />);
      const input = screen.getByRole("textbox", { name: dialog.field });
      fireEvent.change(input, { target: { value: "Keep this draft" } });

      await requestClose(method);
      expect(input).toBeVisible();
      expect(input).toHaveValue("Keep this draft");
      expect(confirm).toHaveBeenCalledTimes(1);

      await requestClose(method);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(save).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });

  it("closes a clean dialog silently", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      render(<OpenDialog dialog={dialog} save={vi.fn()} />);
      await requestClose("Cancel");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });

  it("keeps a failed save retryable and closes after a successful save without prompting", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      const save = vi.fn()
        .mockRejectedValueOnce(new Error("Save failed"))
        .mockResolvedValueOnce({ id: "saved-record" });
      render(<OpenDialog dialog={dialog} save={save} />);
      const input = screen.getByRole("textbox", { name: dialog.field });
      fireEvent.change(input, { target: { value: "Save this draft" } });

      fireEvent.click(screen.getByRole("button", { name: dialog.saveLabel }));
      expect(await screen.findByText("Save failed")).toBeVisible();
      expect(input).toHaveValue("Save this draft");
      expect(confirm).not.toHaveBeenCalled();

      await requestClose("Cancel");
      expect(input).toHaveValue("Save this draft");
      expect(confirm).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: dialog.saveLabel }));
      expect(await screen.findByText("Dialog closed")).toBeVisible();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(save).toHaveBeenCalledTimes(2);
      expect(confirm).toHaveBeenCalledTimes(1);
    } finally {
      confirm.mockRestore();
    }
  });
});
