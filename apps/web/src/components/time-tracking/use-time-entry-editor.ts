import { useLayoutEffect, useState } from "react";

import type { ApiTimeEntry } from "@/api/time-tracking";
import { confirmDiscard } from "@/hooks/use-unsaved-changes-warning";

type TimeEntryEditor =
  | { mode: "add" }
  | { mode: "edit"; entry: ApiTimeEntry };

export interface TimeEntryDraftState {
  dirty: boolean;
  saving: boolean;
}

export const CLEAN_TIME_ENTRY_DRAFT: TimeEntryDraftState = {
  dirty: false,
  saving: false,
};

export function useTimeEntryEditor(
  saving: boolean,
  onDraftStateChange?: (state: TimeEntryDraftState) => void,
) {
  const [form, setForm] = useState<TimeEntryEditor | null>(null);
  const [dirty, setDirty] = useState(false);

  useLayoutEffect(() => {
    onDraftStateChange?.({ dirty, saving });
  }, [dirty, saving, onDraftStateChange]);

  function changeForm(next: TimeEntryEditor) {
    if (saving || !confirmDiscard(dirty)) return;
    setDirty(false);
    setForm(next);
  }

  function closeForm() {
    setDirty(false);
    setForm(null);
  }

  return { form, changeForm, closeForm, setDirty };
}
