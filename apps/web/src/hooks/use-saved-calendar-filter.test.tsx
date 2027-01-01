import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSavedCalendarFilter } from "@/hooks/use-saved-calendar-filter";
import {
  PreferencesContext,
  type PreferencesContextValue,
} from "@/preferences/preferences-context";

const KINDS = ["task", "note", "review"] as const;
const KEY = "flow-calendar-filter:workspace-1:user-1:calendar";

function setup(workspacePreferences: PreferencesContextValue["workspacePreferences"]) {
  const value: PreferencesContextValue = {
    workspaceId: "workspace-1",
    workspacePreferences,
    updateDashboardLayout: vi.fn(),
    updateTableColumns: vi.fn(),
    updatePipelineHiddenStages: vi.fn(),
    updateCalendarFilter: vi.fn(),
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
  );
  const view = renderHook(
    () => useSavedCalendarFilter("calendar", KINDS, "user-1", "workspace-1"),
    { wrapper },
  );
  const selected = () => [...view.result.current[0]];
  return { value, view, selected };
}

describe("useSavedCalendarFilter", () => {
  beforeEach(() => window.localStorage.clear());

  it("shows everything until something is chosen", () => {
    const { value, selected } = setup(null);
    expect(selected()).toEqual([]);
    expect(value.updateCalendarFilter).not.toHaveBeenCalled();
  });

  it("applies the saved preference over this browser and ignores unknown categories", () => {
    window.localStorage.setItem(KEY, JSON.stringify(["task"]));
    const { selected } = setup({ calendarFilters: { calendar: ["review", "retired"] } });
    expect(selected()).toEqual(["review"]);
    expect(window.localStorage.getItem(KEY)).toBe(JSON.stringify(["review"]));
  });

  it("saves changes, but never uploads this browser's copy on its own", () => {
    window.localStorage.setItem(KEY, JSON.stringify(["task"]));
    const { value, view, selected } = setup(null);
    expect(selected()).toEqual(["task"]);
    // "None saved" and "could not load" look alike here.
    expect(value.updateCalendarFilter).not.toHaveBeenCalled();
    act(() => view.result.current[1](new Set(["note"])));
    expect(selected()).toEqual(["note"]);
    expect(value.updateCalendarFilter).toHaveBeenLastCalledWith("calendar", ["note"]);
    expect(window.localStorage.getItem(KEY)).toBe(JSON.stringify(["note"]));
  });

  it("holds a choice made while preferences load, then saves it", () => {
    const { value, view, selected } = setup(undefined);
    act(() => view.result.current[1](new Set(["note"])));
    expect(value.updateCalendarFilter).not.toHaveBeenCalled();
    value.workspacePreferences = { calendarFilters: { calendar: ["task"] } };
    view.rerender();
    expect(selected()).toEqual(["note"]);
    expect(value.updateCalendarFilter).toHaveBeenCalledExactlyOnceWith("calendar", ["note"]);
  });

  it("survives damaged stored data", () => {
    window.localStorage.setItem(KEY, "{not json");
    expect(setup(null).selected()).toEqual([]);
  });
});
