import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ json: vi.fn() }));
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  authenticatedJson: mocks.json,
}));
import { useConferences, useConferenceCalendar } from "./hooks";
describe("Conference planning queries", () => {
  beforeEach(() => mocks.json.mockReset());
  function setup() {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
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
    );
    expect(result.current.data?.data[0]?.id).toBe("event-24");
    expect(client.getQueryData(ordinary)).toEqual({
      data: [{ id: "page-one-only" }],
    });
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
});
