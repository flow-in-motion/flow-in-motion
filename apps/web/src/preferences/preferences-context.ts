import { createContext, useContext } from "react";

import type {
  CalendarFilterView,
  DashboardLayoutPreference,
  WorkspacePreferences,
} from "@/api/hooks";

export interface PreferencesContextValue {
  workspaceId: string;
  workspacePreferences: WorkspacePreferences | null | undefined;
  updateDashboardLayout: (layout: DashboardLayoutPreference) => void;
  updateTableColumns: (table: string, columns: string[]) => void;
  updatePipelineHiddenStages: (pipeline: string, stages: string[]) => void;
  updateCalendarFilter: (view: CalendarFilterView, kinds: string[]) => void;
}

export const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function usePreferences() {
  return useContext(PreferencesContext);
}
