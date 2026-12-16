import { fireEvent, screen } from "@testing-library/react";
import { it, vi } from "vitest";

import { checkDialogDraft, renderDraftDialog } from "@/test/dialog-draft-check";
import { CalendarEventDialog } from "./calendar-event-dialog";

it("protects calendar event drafts until a successful save", async () => {
  const event = {
    id: "event", tenantId: "workspace", createdBy: "user",
    title: "Saved event", eventDate: "2026-12-09",
    createdAt: "2026-12-09T00:00:00Z", updatedAt: "2026-12-09T00:00:00Z",
  };
  const save = vi.fn().mockResolvedValue(undefined);
  const open = renderDraftDialog((isOpen, onOpenChange) => (
    <CalendarEventDialog open={isOpen} onOpenChange={onOpenChange} event={event} onSave={save} />
  ));
  await checkDialogDraft({
    open,
    field: () => screen.getByRole("textbox", { name: /Title/ }),
    submit: () => fireEvent.click(screen.getByRole("button", { name: "Save Changes" })),
    save,
  });
});
