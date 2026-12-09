import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { expect, vi, type Mock } from "vitest";

export function renderDraftDialog(renderDialog: (
  open: boolean,
  onOpenChange: (open: boolean) => void,
) => ReactNode) {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open editor</button>
        {renderDialog(open, setOpen)}
      </>
    );
  }
  render(<Harness />);
  return () => fireEvent.click(screen.getByRole("button", { name: "Open editor" }));
}

export async function checkDialogDraft({
  open,
  field,
  draftValue = "Keep my draft",
  submit,
  save,
}: {
  open: () => void;
  field: () => HTMLElement;
  draftValue?: string | number;
  submit: () => void;
  save: Mock;
}) {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const cancel = () => fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  try {
    open();
    cancel();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();

    open();
    const draft = field();
    fireEvent.change(draft, { target: { value: String(draftValue) } });
    const closeAttempts = [
      cancel,
      () => fireEvent.click(screen.getByRole("button", { name: "Close" })),
      () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }),
    ];
    for (const close of closeAttempts) {
      close();
      expect(draft).toBeVisible();
      expect(draft).toHaveValue(draftValue);
    }
    // Radix registers its outside pointer listener after mounting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);
    expect(draft).toBeVisible();
    expect(draft).toHaveValue(draftValue);
    expect(confirm).toHaveBeenCalledTimes(4);
    expect(save).not.toHaveBeenCalled();

    save.mockRejectedValueOnce(new Error("Save failed"));
    submit();
    expect(await screen.findByText("Save failed")).toBeVisible();
    expect(draft).toHaveValue(draftValue);
    cancel();
    expect(draft).toHaveValue(draftValue);
    expect(confirm).toHaveBeenCalledTimes(5);

    submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(save).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledTimes(5);
  } finally {
    confirm.mockRestore();
  }
}
