import { useEffect, useMemo } from "react";

import { CONFERENCE_INTENTS } from "@/api/hooks";
import { useSessionListState } from "@/hooks/use-session-list-state";
import {
  CONFERENCE_DEADLINE_FILTERS,
  CONFERENCE_EVENT_FILTERS,
  CONFERENCE_TYPE_FILTERS,
  UNSET_CONFERENCE_INTENT,
} from "@/lib/conference-format";

const EVENT_OPTIONS = CONFERENCE_EVENT_FILTERS.slice(1);
const TYPE_OPTIONS = CONFERENCE_TYPE_FILTERS.slice(1);
const INTENT_OPTIONS = [...CONFERENCE_INTENTS, UNSET_CONFERENCE_INTENT];
const DEADLINE_OPTIONS = CONFERENCE_DEADLINE_FILTERS.slice(1);
const UPCOMING_OPTIONS = DEADLINE_OPTIONS.filter((option) => option !== "Past");

function useConferenceFilter(
  userId: string | undefined,
  tenantId: string,
  key: string,
  options: readonly string[],
) {
  const [saved, setSaved] = useSessionListState<Set<string>>(
    userId, tenantId, key, () => new Set(),
  );
  const selected = useMemo(
    () => new Set(options.filter((option) => saved.has(option))),
    [options, saved],
  );
  useEffect(() => {
    if (selected.size !== saved.size) setSaved(selected);
  }, [saved, selected, setSaved]);

  function onToggle(value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setSaved(next);
  }

  return { options, selected, onToggle, onClear: () => setSaved(new Set()) };
}

export function useConferenceFilters(
  userId: string | undefined,
  tenantId: string,
  key: string,
  showPast = true,
) {
  return {
    event: useConferenceFilter(userId, tenantId, `${key}:event-types`, EVENT_OPTIONS),
    type: useConferenceFilter(userId, tenantId, `${key}:types`, TYPE_OPTIONS),
    intent: useConferenceFilter(userId, tenantId, `${key}:intents`, INTENT_OPTIONS),
    deadline: useConferenceFilter(
      userId, tenantId, `${key}:deadlines`, showPast ? DEADLINE_OPTIONS : UPCOMING_OPTIONS,
    ),
  };
}
