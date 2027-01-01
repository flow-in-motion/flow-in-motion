import { useEffect, useRef, useState } from "react";

import type { CalendarFilterView } from "@/api/hooks";
import { usePreferences } from "@/preferences/preferences-context";

/**
 * The categories ticked in a calendar view, kept in this browser and in the
 * signed-in user's workspace preferences. Nothing ticked means everything.
 */
export function useSavedCalendarFilter<T extends string>(
  view: CalendarFilterView,
  kinds: readonly T[],
  userId: string | undefined,
  workspaceId: string,
): [ReadonlySet<T>, (next: ReadonlySet<T>) => void] {
  const preferences = usePreferences();
  const key = userId && workspaceId
    ? `flow-calendar-filter:${workspaceId}:${userId}:${view}`
    : null;

  // Ignores anything that is not a current category, whatever was stored.
  const known = (value: unknown) =>
    new Set(Array.isArray(value) ? kinds.filter((kind) => value.includes(kind)) : []);
  function readLocal() {
    if (!key) return known(null);
    try {
      return known(JSON.parse(window.localStorage.getItem(key) ?? "[]"));
    } catch {
      return known(null);
    }
  }
  function writeLocal(value: ReadonlySet<T>) {
    if (!key) return;
    try {
      window.localStorage.setItem(key, JSON.stringify([...value]));
    } catch {
      // The selection still applies for this visit when storage is unavailable.
    }
  }

  const [state, setState] = useState(() => ({ key, selected: readLocal() }));
  let current = state;
  if (state.key !== key) {
    current = { key, selected: readLocal() };
    setState(current);
  }

  // The key whose saved preference has been applied or replaced.
  const synced = useRef<string | null>(null);
  // The key with a choice made before preferences loaded, still to be saved.
  const unsaved = useRef<string | null>(null);
  const saved = preferences?.workspaceId === workspaceId
    ? preferences.workspacePreferences
    : undefined;

  useEffect(() => {
    if (!key || saved === undefined || synced.current === key) return;
    synced.current = key;
    if (unsaved.current === key) {
      unsaved.current = null;
      preferences?.updateCalendarFilter(view, [...current.selected]);
      return;
    }
    const remote = saved?.calendarFilters?.[view];
    if (remote) {
      const selected = known(remote);
      writeLocal(selected);
      setState({ key, selected });
    }
    // Apply once per view and workspace; later changes are saved by `select`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, saved]);

  function select(next: ReadonlySet<T>) {
    const selected = new Set(next);
    writeLocal(selected);
    setState({ key, selected });
    // Saving before preferences load would cache a partial copy of them, which
    // the dashboard would read as "no saved layout" and overwrite.
    if (saved === undefined) {
      unsaved.current = key;
      return;
    }
    synced.current = key;
    preferences?.updateCalendarFilter(view, [...selected]);
  }

  return [current.selected, select];
}
