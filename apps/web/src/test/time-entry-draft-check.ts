import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, vi } from "vitest";

export async function checkTimeEntryDraft() {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const add = () => fireEvent.click(screen.getByRole("button", { name: "Add time" }));
  const addForm = () => screen.getByRole("form", { name: "Add time" });
  const editForm = () => screen.getByRole("form", { name: "Edit time entry" });
  const note = (form: HTMLElement) => within(form).getByRole("textbox", { name: /What did you do/ });
  try {
    const [firstEntry] = await screen.findAllByRole("button", { name: /^Edit time logged/ });
    add();
    fireEvent.click(within(addForm()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Add time" })).not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();

    add();
    fireEvent.change(note(addForm()), { target: { value: "Unsaved new entry" } });
    fireEvent.click(firstEntry!);
    expect(note(addForm())).toHaveValue("Unsaved new entry");
    fireEvent.click(within(addForm()).getByRole("button", { name: "Cancel" }));
    expect(note(addForm())).toHaveValue("Unsaved new entry");
    expect(confirm).toHaveBeenCalledTimes(2);

    confirm.mockReturnValueOnce(true);
    fireEvent.click(firstEntry!);
    expect(note(editForm())).not.toHaveValue("Unsaved new entry");
    fireEvent.change(note(editForm()), { target: { value: "Unsaved existing entry" } });
    const secondEntry = screen.getByRole("button", { name: /^Edit time logged/ });
    fireEvent.click(secondEntry);
    expect(note(editForm())).toHaveValue("Unsaved existing entry");
    expect(confirm).toHaveBeenCalledTimes(4);

    confirm.mockReturnValueOnce(true);
    fireEvent.click(secondEntry);
    expect(note(editForm())).toHaveValue("Second entry");
    fireEvent.change(note(editForm()), { target: { value: "Saved second entry" } });
    fireEvent.click(within(editForm()).getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "Edit time entry" })).not.toBeInTheDocument(),
    );
    expect(confirm).toHaveBeenCalledTimes(5);
  } finally {
    confirm.mockRestore();
  }
}
