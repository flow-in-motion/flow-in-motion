import { useState } from "react";
import { useUnsavedDialogClose } from "@/hooks/use-unsaved-changes-warning";
import type { WorkTimeTarget } from "@/api/work-time-tracking";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { WorkTimeCard } from "./work-time-card";
import { WorkTimerControls } from "./work-timer-controls";
import { CLEAN_TIME_ENTRY_DRAFT } from "./use-time-entry-editor";

export function WorkTimeDialog({
  kind,
  targetId,
  title,
  onClose,
}: WorkTimeTarget & { title: string; onClose: () => void }) {
  const [draft, setDraft] = useState(CLEAN_TIME_ENTRY_DRAFT);
  const handleOpenChange = useUnsavedDialogClose(
    draft.dirty,
    draft.saving,
    (open) => {
      if (!open) onClose();
    },
  );

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Review time logged on this record.
          </DialogDescription>
        </DialogHeader>
        <WorkTimerControls
          kind={kind}
          targetId={targetId}
          title={title}
          variant="button"
        />
        <WorkTimeCard kind={kind} targetId={targetId} onDraftStateChange={setDraft} />
      </DialogContent>
    </Dialog>
  );
}
