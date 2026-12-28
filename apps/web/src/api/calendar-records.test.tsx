import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCalendarRecords } from "@/api/calendar-records";

const json = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", () => ({ authenticatedJson: json }));

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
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
