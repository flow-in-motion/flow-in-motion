import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ json: vi.fn() }));
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  authenticatedJson: mocks.json,
}));
import {
  useConferences,
  useConferenceCalendar,
  type ConferenceListOptions,
} from "./hooks";
describe("Conference planning queries", () => {
  beforeEach(() => {
    mocks.json.mockReset();
  });
  function setup(retry: number | false = false) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry, retryDelay: 0 } },
    });
    return {
      client,
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    };
  }
  it("requests all calendar events in one request with an isolated cache entry", async () => {
    const { client, wrapper } = setup();
    const ordinary = ["api", "tenant", "w", "conferences", 1];
    client.setQueryData(ordinary, { data: [{ id: "page-one-only" }] });
    mocks.json.mockResolvedValue({ data: [{ id: "event-24" }] });
    const { result } = renderHook(() => useConferenceCalendar("w"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/conferences/calendar",
      { signal: expect.any(AbortSignal) },
    );
    expect(result.current.data?.data[0]?.id).toBe("event-24");
    expect(client.getQueryData(ordinary)).toEqual({
      data: [{ id: "page-one-only" }],
    });
  });
  it("requests the visible calendar window when supplied", async () => {
    const { wrapper } = setup();
    mocks.json.mockResolvedValue({ data: [] });
    const { result } = renderHook(
      () => useConferenceCalendar("w", true, { from: "2026-01-26", through: "2026-03-08" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/conferences/calendar?calendarFrom=2026-01-26&calendarThrough=2026-03-08",
      { signal: expect.any(AbortSignal) },
    );
  });
  it("sends the user's local date only for the dashboard query", async () => {
    const { wrapper } = setup();
    mocks.json.mockResolvedValue({ data: [] });
    const { result } = renderHook(
      () => useConferences("w", 2, true, { dashboardDate: "2026-11-30" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/conferences?page=2&dashboardDate=2026-11-30",
    );
  });

  it("keeps the exact global search URL", async () => {
    const { wrapper } = setup();
    mocks.json.mockResolvedValue({ data: [] });
    const { result } = renderHook(
      () => useConferences("w", 1, true, { search: "  Paper 1%  " }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.json).toHaveBeenCalledTimes(1);
    expect(mocks.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/conferences?page=1&search=Paper+1%25",
    );
  });

  it("sends repeated options and isolates each sorted request in the cache", async () => {
    const { client, wrapper } = setup();
    const legacyKey = ["api", "tenant", "w", "conferences", 1];
    client.setQueryData(legacyKey, { data: [{ id: "legacy" }] });
    mocks.json.mockResolvedValueOnce({ data: [{ id: "today" }] });
    mocks.json.mockResolvedValueOnce({ data: [{ id: "tomorrow" }] });
    const { result, rerender } = renderHook(
      ({ today }) =>
        useConferences("w", 1, true, {
          sortBy: "intent",
          sortDirection: "desc",
          today,
          eventTypes: ["Conference", "Research seminar"],
          types: ["Poster", "By invitation"],
          intents: ["Considering", "none"],
          deadlines: ["week", "past"],
          pageSearch: " Paper_10% ",
          pageSize: "all",
        }),
      { wrapper, initialProps: { today: "2026-12-14" } },
    );
    await waitFor(() => expect(result.current.data?.data[0]?.id).toBe("today"));
    const firstUrl =
      "/api/v1/tenant/w/conferences?page=1&sortBy=intent&sortDirection=desc&today=2026-12-14" +
      "&eventTypes=Conference&eventTypes=Research+seminar&types=Poster&types=By+invitation" +
      "&intents=Considering&intents=none&deadlines=week&deadlines=past&pageSearch=Paper_10%25&pageSize=all";
    expect(mocks.json).toHaveBeenCalledTimes(1);
    expect(mocks.json).toHaveBeenCalledWith(firstUrl);

    rerender({ today: "2026-12-15" });
    await waitFor(() =>
      expect(result.current.data?.data[0]?.id).toBe("tomorrow"),
    );
    expect(mocks.json).toHaveBeenNthCalledWith(
      2,
      firstUrl.replace("2026-12-14", "2026-12-15"),
    );
    expect(client.getQueryData(legacyKey)).toEqual({
      data: [{ id: "legacy" }],
    });
  });

  const sorted = { sortBy: "submissionDue" } as const;
  const dashboard = { dashboardDate: "2026-12-14" };
  const globalSearch = { search: "Paper" };

  it.each([
    ["across workspaces", sorted, "other-workspace", sorted],
    ["from dashboard to page", dashboard, "w", sorted],
    ["from global search to page", globalSearch, "w", sorted],
    ["from page to dashboard", sorted, "w", dashboard],
    ["from page to global search", sorted, "w", globalSearch],
  ] as const)(
    "does not carry rows %s",
    async (_label, before, tenantId, after) => {
      const { wrapper } = setup();
      mocks.json
        .mockResolvedValueOnce({ data: [{ id: "old" }] })
        .mockReturnValueOnce(new Promise(() => {}));
      const { result, rerender } = renderHook(
        ({
          tenantId,
          options,
        }: {
          tenantId: string;
          options: ConferenceListOptions;
        }) => useConferences(tenantId, 1, true, options),
        { wrapper, initialProps: { tenantId: "w", options: before } },
      );
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      rerender({ tenantId, options: after });
      await waitFor(() => expect(mocks.json).toHaveBeenCalledTimes(2));
      expect(result.current.isPending).toBe(true);
      expect(result.current.data).toBeUndefined();
    },
  );

  it("reports sorted page errors without retrying", async () => {
    const { wrapper } = setup(1);
    mocks.json.mockRejectedValue(new Error("Page size limit"));
    const { result } = renderHook(
      () => useConferences("w", 1, true, { ...sorted, pageSize: "all" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(mocks.json).toHaveBeenCalledTimes(1);
  });

  it("keeps the configured retries for legacy requests", async () => {
    const { wrapper } = setup(1);
    mocks.json
      .mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce({ data: [] });
    const { result } = renderHook(
      () => useConferences("w", 1, true, dashboard),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.json).toHaveBeenCalledTimes(2);
  });
});
