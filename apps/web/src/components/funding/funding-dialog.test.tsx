import { fireEvent, screen } from "@testing-library/react";
import { it, vi } from "vitest";

import { checkDialogDraft, renderDraftDialog } from "@/test/dialog-draft-check";
import { FundingDialog } from "./funding-dialog";

vi.mock("@/api/hooks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/hooks")>();
  return {
    ...actual,
    useProjects: () => ({ data: { data: [] } }),
    useModules: () => ({ data: { data: [] } }),
  };
});

it("protects funding drafts until a successful save", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const open = renderDraftDialog((isOpen, onOpenChange) => (
    <FundingDialog open={isOpen} onOpenChange={onOpenChange} tenantId="workspace" onSave={save} />
  ));
  await checkDialogDraft({
    open,
    field: () => screen.getByRole("textbox", { name: /Funding body/ }),
    submit: () => fireEvent.click(screen.getByRole("button", { name: "Add Funding" })),
    save,
  });
});
