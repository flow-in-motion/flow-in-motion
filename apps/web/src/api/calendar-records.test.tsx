import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCalendarRecords } from "@/api/calendar-records";
import { apiKeys, useCalendarMilestones } from "@/api/hooks";

const json = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", () => ({ authenticatedJson: json }));

function setup(client = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: 0 } },
})) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

function resultPage(page: number, totalItems: number, pageSize = 100) {
  const start = (page - 1) * pageSize;
  return {
    data: Array.from(
      { length: Math.min(pageSize, totalItems - start) },
      (_, index) => ({ id: `record-${start + index + 1}` }),
    ),
    meta: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
    },
  };
}

function pageNumber(url: string) {
  return Number(new URL(url, "http://localhost").searchParams.get("page"));
}

describe("Calendar record pagination", () => {
  beforeEach(() => json.mockReset());

  const sources = [
    "projects",
    "modules",
    "tasks",
    "notes",
    "fundings",
    "calendar-events",
  ] as const;
  it.each(sources)("reads every page of %s", async (source) => {
    json.mockImplementation(async (url: string) =>
      resultPage(pageNumber(url), 101),
    );
    const { result } = renderHook(
      () => useCalendarRecords("workspace", "caller", source),
      {
        wrapper: setup(),
      },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(101);
    expect(result.current.data?.[100].id).toBe("record-101");
    expect(json.mock.calls.map(([url]) => url)).toEqual([
      `/api/v1/tenant/workspace/${source}?page=1&pageSize=100`,
      `/api/v1/tenant/workspace/${source}?page=2&pageSize=100`,
    ]);
  });

  it("includes a deadline after the former 5,000-record limit", async () => {
    json.mockImplementation(async (url: string) => {
      const response = resultPage(pageNumber(url), 5001);
      if (response.meta.page !== 51) return response;
      return {
        ...response,
        data: [
          {
            id: "late-event",
            title: "Protocol deadline",
            eventDate: "2026-01-22",
          },
        ],
      };
    });
    const { result } = renderHook(
      () => useCalendarRecords("workspace", "caller", "calendar-events"),
      {
        wrapper: setup(),
      },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(json).toHaveBeenCalledTimes(51);
    expect(result.current.data).toHaveLength(5001);
    expect(result.current.data?.[5000]).toMatchObject({
      id: "late-event",
      eventDate: "2026-01-22",
    });
  });

  it("accepts a genuinely empty source", async () => {
    json.mockResolvedValue(resultPage(1, 0));
    const { result } = renderHook(
      () => useCalendarRecords("workspace", "caller", "fundings"),
      {
        wrapper: setup(),
      },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([]);
    expect(json).toHaveBeenCalledTimes(1);
  });

  it("reuses a complete unfiltered workspace list with its original fetch time", () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    const projects = resultPage(1, 1, 5000);
    const updatedAt = Date.now() - 1000;
    client.setQueryData(apiKeys.projectsPage("workspace", 1, "all"), projects, { updatedAt });

    const { result } = renderHook(() => useCalendarRecords("workspace", "caller", "projects"), { wrapper: setup(client) });

    expect(result.current.data).toEqual(projects.data);
    expect(result.current.dataUpdatedAt).toBe(updatedAt);
    expect(json).not.toHaveBeenCalled();
  });

  it.each([
    ["tasks", "dueDate"],
    ["notes", "followUpDate"],
    ["calendar-events", "eventDate"],
    ["fundings", "applicationDeadline"],
    ["fundings", "followUpDate"],
  ] as const)("requests every page within the visible %s window", async (source, field) => {
    const range = { from: "2026-01-01", through: "2026-01-31" };
    json.mockImplementation(async (url: string) => {
      const response = resultPage(pageNumber(url), 101);
      return { ...response, data: response.data.map((row) => ({ ...row, [field]: "2026-01-31" })) };
    });
    const { result, rerender } = renderHook(
      ({ range }) => useCalendarRecords("workspace", "caller", source, true, range),
      { wrapper: setup(), initialProps: { range } },
    );

    await waitFor(() => expect(result.current.data).toHaveLength(101));
    expect(json.mock.calls.map(([url]) => url)).toEqual([1, 2].map(
      (page) => `/api/v1/tenant/workspace/${source}?page=${page}&pageSize=100&calendarFrom=2026-01-01&calendarThrough=2026-01-31`,
    ));

    json.mockResolvedValue(resultPage(1, 0));
    rerender({ range: { from: "2026-02-01", through: "2026-02-28" } });
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it("only seeds task deadlines within the current range from a complete standard list", () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    const standardKey = [...apiKeys.tasks("workspace"), false, "", "", null];
    client.setQueryData(standardKey, {
      ...resultPage(1, 3, 20),
      data: [
        { id: "outside", dueDate: "2025-12-31" },
        { id: "inside", dueDate: "2026-01-01" },
        { id: "undated", dueDate: null },
      ],
    });
    const { result } = renderHook(
      () => useCalendarRecords("workspace", "caller", "tasks", true, { from: "2026-01-01", through: "2026-01-31" }),
      { wrapper: setup(client) },
    );
    expect(result.current.data?.map((row) => row.id)).toEqual(["inside"]);
    expect(json).not.toHaveBeenCalled();
  });

  it("uses the visible window for research milestones", async () => {
    json.mockResolvedValue({ supervision: [], registers: [], requests: [], journals: [], submissions: [] });
    const { result } = renderHook(
      () => useCalendarMilestones("workspace", "caller", true, { from: "2026-01-01", through: "2026-02-11" }),
      { wrapper: setup() },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(json).toHaveBeenCalledWith(
      "/api/v1/tenant/workspace/calendar-events/milestones?calendarFrom=2026-01-01&calendarThrough=2026-02-11",
      { signal: expect.any(AbortSignal) },
    );
  });

  it.each(["incomplete", "invalidated", "filtered"])("reads from the API when the cached page is %s", async (variant) => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    const baseKey = apiKeys.projectsPage("workspace", 1, 20, variant === "filtered" ? "a subset" : "");
    client.setQueryData(baseKey, resultPage(1, variant === "incomplete" ? 21 : 1, 20));
    if (variant === "invalidated") await client.invalidateQueries({ queryKey: baseKey });
    json.mockResolvedValue(resultPage(1, 31));

    const { result } = renderHook(() => useCalendarRecords("workspace", "caller", "projects"), { wrapper: setup(client) });

    await waitFor(() => expect(result.current.data).toHaveLength(31));
    expect(json).toHaveBeenCalledTimes(1);
  });

  it.each([
    { variant: "truncated", error: /Could not load all tasks/ },
    { variant: "failed", error: /Could not load page 2 of tasks/ },
  ])(
    "withholds partial results and can reload after a $variant page",
    async ({ variant, error }) => {
      json.mockResolvedValueOnce(resultPage(1, 101));
      if (variant === "truncated") {
        json.mockResolvedValueOnce({ ...resultPage(2, 101), data: [] });
      } else {
        json.mockRejectedValueOnce(new Error("Connection lost"));
      }
      const { result } = renderHook(
        () => useCalendarRecords("workspace", "caller", "tasks"),
        {
          wrapper: setup(),
        },
      );

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.error?.message).toMatch(error);
      expect(result.current.data).toBeUndefined();

      json.mockImplementation(async (url: string) =>
        resultPage(pageNumber(url), 101),
      );
      await act(async () => {
        await result.current.refetch();
      });
      await waitFor(() => expect(result.current.data).toHaveLength(101));
    },
  );

  it("reports shifting pages that repeat a record instead of omitting another", async () => {
    json.mockResolvedValueOnce(resultPage(1, 2, 1));
    json.mockResolvedValueOnce({
      ...resultPage(2, 2, 1),
      data: [{ id: "record-1" }],
    });
    const { result } = renderHook(
      () => useCalendarRecords("workspace", "caller", "notes"),
      {
        wrapper: setup(),
      },
    );

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toMatch(/Could not load all notes/);
    expect(result.current.data).toBeUndefined();
  });
});
