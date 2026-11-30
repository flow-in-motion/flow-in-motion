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
});
