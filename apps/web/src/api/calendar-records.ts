import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { authenticatedJson } from "@/api/client";
import { apiKeys } from "@/api/hooks";
import type {
  ApiCalendarEvent,
  ApiFunding,
  ApiModule,
  ApiNote,
  ApiProject,
  ApiTask,
  CalendarRange,
  PaginatedResponse,
} from "@/api/hooks";

interface CalendarRecordsBySource {
  projects: ApiProject;
  modules: ApiModule;
  tasks: ApiTask;
  notes: ApiNote;
  fundings: ApiFunding;
  "calendar-events": ApiCalendarEvent;
}

const sourceLabels: Record<keyof CalendarRecordsBySource, string> = {
  projects: "projects",
  modules: "papers",
  tasks: "tasks",
  notes: "notes",
  fundings: "funding records",
  "calendar-events": "calendar events",
};

const requestedPageSize = 100;
type CalendarDateField = "dueDate" | "followUpDate" | "eventDate" | "applicationDeadline";
const dateFields: Partial<Record<keyof CalendarRecordsBySource, CalendarDateField[]>> = {
  tasks: ["dueDate"],
  notes: ["followUpDate"],
  "calendar-events": ["eventDate"],
  fundings: ["applicationDeadline", "followUpDate"],
};

function listKey(
  source: keyof CalendarRecordsBySource,
  tenantId: string,
  size: 20 | "all",
) {
  switch (source) {
    case "projects":
      return apiKeys.projectsPage(tenantId, 1, size);
    case "modules":
      return apiKeys.modules(tenantId, undefined, 1, size);
    case "tasks":
      return [...apiKeys.tasks(tenantId, undefined, 1, size), false, "", "", null];
    case "notes":
      return [...apiKeys.notes(tenantId, undefined, 1, size), false, null];
    case "fundings":
      return [...apiKeys.fundings(tenantId, 1, size), "default", "default"];
    case "calendar-events":
      return apiKeys.calendarEvents(tenantId);
  }
}

function readPage<Row extends { id: string }>(
  response: PaginatedResponse<Row> | undefined,
  page: number,
  pageSize: number,
  totalItems: number,
  ids: Set<string>,
) {
  if (
    response?.meta?.page !== page ||
    response.meta.pageSize !== pageSize ||
    response.meta.totalItems !== totalItems ||
    response.meta.totalPages !== Math.max(1, Math.ceil(totalItems / pageSize)) ||
    !Array.isArray(response.data) ||
    response.data.length !== Math.min(pageSize, totalItems - (page - 1) * pageSize)
  ) {
    return undefined;
  }
  for (const record of response.data) {
    if (typeof record?.id !== "string" || !record.id || ids.has(record.id)) return undefined;
    ids.add(record.id);
  }
  return response.data;
}

export function useCalendarRecords<
  Source extends keyof CalendarRecordsBySource,
>(tenantId: string, userId: string | undefined, source: Source, enabled = true, range?: CalendarRange) {
  type Row = CalendarRecordsBySource[Source];
  const fields = dateFields[source];
  const { from, through } = fields ? range ?? {} : {};
  // The app gives each auth subject its own QueryClient. Only unfiltered first
  // pages can seed the planner, and only when they contain the whole list.
  const client = useQueryClient();
  const defaultPage = client.getQueryState<PaginatedResponse<Row>>(listKey(source, tenantId, 20));
  const allPage = client.getQueryState<PaginatedResponse<Row>>(listKey(source, tenantId, "all"));
  const seed = useMemo(() => {
    if (!userId) return undefined;
    for (const state of [allPage, defaultPage]) {
      const response = state?.data;
      if (state?.status !== "success" || state.isInvalidated || !response) continue;
      const meta = response.meta;
      if (
        !Number.isSafeInteger(meta?.pageSize) || meta.pageSize < 1 ||
        !Number.isSafeInteger(meta.totalItems) || meta.totalItems < 0 ||
        meta.totalItems > meta.pageSize
      ) continue;
      const data = readPage(response, 1, meta.pageSize, meta.totalItems, new Set());
      if (data) {
        return {
          data: from && through
            ? data.filter((row) => matchesRange(row, fields, from, through))
            : data,
          updatedAt: state.dataUpdatedAt,
        };
      }
    }
  }, [allPage, defaultPage, fields, from, through, userId]);

  return useQuery({
    queryKey: ["api", "tenant", tenantId, source, "calendar-records", userId, ...(from && through ? [from, through] : [])],
    enabled: Boolean(tenantId && userId) && enabled,
    initialData: seed?.data,
    initialDataUpdatedAt: seed?.updatedAt,
    retry: false,
    queryFn: async ({ signal }) => {
      const label = sourceLabels[source];
      const url = `/api/v1/tenant/${encodeURIComponent(tenantId)}/${source}`;
      const fetchPage = async (page: number) => {
        const params = new URLSearchParams({ page: String(page), pageSize: String(requestedPageSize) });
        if (from && through) {
          params.set("calendarFrom", from);
          params.set("calendarThrough", through);
        }
        try {
          return await authenticatedJson<PaginatedResponse<Row>>(
            `${url}?${params}`,
            { signal },
          );
        } catch (error) {
          if (signal.aborted) throw error;
          const detail = error instanceof Error ? ` ${error.message}` : "";
          throw new Error(`Could not load page ${page} of ${label}.${detail}`);
        }
      };

      const incomplete = () =>
        new Error(
          `Could not load all ${label}. The list changed or returned an incomplete page.`,
        );
      const first = await fetchPage(1);
      const { pageSize, totalItems } = first?.meta ?? {};
      if (
        pageSize === undefined ||
        !Number.isSafeInteger(pageSize) ||
        pageSize < 1 ||
        pageSize > requestedPageSize ||
        totalItems === undefined ||
        !Number.isSafeInteger(totalItems) ||
        totalItems < 0
      ) {
        throw incomplete();
      }

      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
      const ids = new Set<string>();
      const records: Row[] = [];
      // Publish only a complete result. Offset pages can shift during edits.
      for (let page = 1; page <= totalPages; page++) {
        const response = page === 1 ? first : await fetchPage(page);
        const rows = readPage(response, page, pageSize, totalItems, ids);
        if (!rows || (from && through && rows.some((row) => !matchesRange(row, fields, from, through)))) {
          throw incomplete();
        }
        records.push(...rows);
      }
      return records;
    },
  });
}

function matchesRange(
  row: CalendarRecordsBySource[keyof CalendarRecordsBySource],
  fields: CalendarDateField[] | undefined,
  from: string,
  through: string,
) {
  return !fields || fields.some((field) => {
    const date: unknown = Reflect.get(row, field);
    return typeof date === "string" && date >= from && date <= through;
  });
}
