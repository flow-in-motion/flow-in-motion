import { useQuery } from "@tanstack/react-query";

import { authenticatedJson } from "@/api/client";
import type {
  ApiCalendarEvent,
  ApiFunding,
  ApiModule,
  ApiNote,
  ApiProject,
  ApiTask,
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

export function useCalendarRecords<
  Source extends keyof CalendarRecordsBySource,
>(tenantId: string, userId: string | undefined, source: Source) {
  type Row = CalendarRecordsBySource[Source];
  return useQuery({
    queryKey: ["api", "tenant", tenantId, source, "calendar-records", userId],
    enabled: Boolean(tenantId && userId),
    queryFn: async ({ signal }) => {
      const label = sourceLabels[source];
      const url = `/api/v1/tenant/${encodeURIComponent(tenantId)}/${source}`;
      const fetchPage = async (page: number) => {
        try {
          return await authenticatedJson<PaginatedResponse<Row>>(
            `${url}?page=${page}&pageSize=${requestedPageSize}`,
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
      const records = new Map<string, Row>();
      // Publish only a complete result. Offset pages can shift during edits.
      for (let page = 1; page <= totalPages; page++) {
        const response = page === 1 ? first : await fetchPage(page);
        const expectedRows = Math.min(
          pageSize,
          totalItems - (page - 1) * pageSize,
        );
        if (
          response?.meta?.page !== page ||
          response.meta.pageSize !== pageSize ||
          response.meta.totalItems !== totalItems ||
          response.meta.totalPages !== totalPages ||
          !Array.isArray(response.data) ||
          response.data.length !== expectedRows
        ) {
          throw incomplete();
        }
        for (const record of response.data) {
          if (!record?.id || records.has(record.id)) throw incomplete();
          records.set(record.id, record);
        }
      }
      return [...records.values()];
    },
  });
}
