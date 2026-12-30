import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  useReview,
  useReviewDeadlines,
  useReviews,
  useSaveReview,
  useReviewNoteMutation,
} from "./reviews";

const fixture = vi.hoisted(() => ({ userId: "owner", json: vi.fn() }));
vi.mock("@/auth/auth-provider", () => ({
  useAuth: () => ({ user: { id: fixture.userId } }),
}));
vi.mock("@/api/client", () => ({
  authenticatedJson: (...args: unknown[]) => fixture.json(...args),
}));
let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
describe("Reviews API cache and request isolation", () => {
  beforeEach(() => {
    fixture.userId = "owner";
    fixture.json.mockReset();
    fixture.json.mockResolvedValue({
      data: [],
      meta: { page: 1 },
      id: "record",
    });
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
  });
  it("searches the requested table on the server without polling or fetching details", async () => {
    const { result } = renderHook(
      () =>
        useReviews("w", "journal", { page: 2, pageSize: 50, search: " Rare " }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fixture.json).toHaveBeenCalledTimes(1);
    expect(fixture.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/reviews/journal?page=2&pageSize=50&search=Rare",
    );
  });
  it("does not carry results between users or review types", async () => {
    let kind: "journal" | "examination" = "journal";
    const { result, rerender } = renderHook(
      () => useReviews("w", kind, { page: 1, pageSize: 20, search: "" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    fixture.json.mockImplementation(() => new Promise(() => {}));
    kind = "examination";
    rerender();
    expect(result.current.data).toBeUndefined();
    fixture.userId = "other";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(fixture.json).toHaveBeenCalledTimes(3));
  });
  it("loads dashboard deadlines once per owner/workspace and never carries another scope's results", async () => {
    let workspace = "w";
    const { result, rerender } = renderHook(
      () => useReviewDeadlines(workspace),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fixture.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/reviews/deadlines",
    );
    expect(fixture.json).toHaveBeenCalledTimes(1);
    fixture.json.mockImplementation(() => new Promise(() => {}));
    fixture.userId = "different-owner";
    rerender();
    expect(result.current.data).toBeUndefined();
    workspace = "other-workspace";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(fixture.json).toHaveBeenCalledTimes(3));
  });
  it("keeps completed calendar history separate from open dashboard deadlines", async () => {
    let scope: "active" | "all" = "active";
    const { result, rerender } = renderHook(() => useReviewDeadlines("w", scope), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    fixture.json.mockImplementation(() => new Promise(() => {}));
    scope = "all";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(fixture.json).toHaveBeenLastCalledWith("/api/v1/tenant/w/reviews/deadlines?scope=all"));
  });
  it("uses the window only for calendar deadlines", async () => {
    const range = { from: "2026-01-26", through: "2026-03-08" };
    const { result, rerender } = renderHook(
      ({ scope }: { scope: "all" | "active" }) => useReviewDeadlines("w", scope, true, range),
      { initialProps: { scope: "all" }, wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fixture.json).toHaveBeenLastCalledWith(
      "/api/v1/tenant/w/reviews/deadlines?scope=all&calendarFrom=2026-01-26&calendarThrough=2026-03-08",
    );
    rerender({ scope: "active" });
    await waitFor(() => expect(fixture.json).toHaveBeenLastCalledWith("/api/v1/tenant/w/reviews/deadlines"));
  });
  it("does not load a full record until requested", () => {
    renderHook(() => useReview("w", "examination"), { wrapper });
    expect(fixture.json).not.toHaveBeenCalled();
  });
  it("refreshes the corresponding review, dashboard deadlines and timer labels after an edit", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useSaveReview("w", "journal"), {
      wrapper,
    });
    await act(() =>
      result.current.mutateAsync({
        id: "record",
        input: { journalRanking: "Q1" },
      }),
    );
    expect(invalidate.mock.calls).toEqual([
      [{ queryKey: ["api", "tenant", "w", "reviews", "owner", "deadlines"] }],
      [{ queryKey: ["api", "work-time-entries"] }],
      [
        {
          queryKey: [
            "api",
            "tenant",
            "w",
            "academic-reviews",
            "owner",
            "journal",
            "list",
          ],
        },
      ],
      [
        {
          queryKey: [
            "api",
            "tenant",
            "w",
            "academic-reviews",
            "owner",
            "journal",
            "detail",
            "record",
          ],
        },
      ],
    ]);
    expect(JSON.parse(fixture.json.mock.calls[0][1].body)).toEqual({
      journalRanking: "Q1",
    });
  });
  it("saves notes only under their selected parent and refreshes its details", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(
      () => useReviewNoteMutation("w", "examination", "record"),
      { wrapper },
    );
    await act(() => result.current.mutateAsync({ content: "Private note" }));
    expect(fixture.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/reviews/examination/record/notes",
      { method: "POST", body: '{"content":"Private note"}' },
    );
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: [
        "api",
        "tenant",
        "w",
        "academic-reviews",
        "owner",
        "examination",
        "detail",
        "record",
      ],
    });
  });
  it("keeps active and completed pagination caches separate", async () => {
    let scope: "active" | "completed" = "active";
    const { result, rerender } = renderHook(
      () =>
        useReviews("w", "journal", {
          page: 2,
          pageSize: 50,
          search: " Rare ",
          scope,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fixture.json).toHaveBeenCalledWith(
      "/api/v1/tenant/w/reviews/journal?page=2&pageSize=50&scope=active&search=Rare",
    );
    fixture.json.mockImplementation(() => new Promise(() => {}));
    scope = "completed";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(fixture.json).toHaveBeenCalledTimes(2));
    expect(fixture.json).toHaveBeenLastCalledWith(
      "/api/v1/tenant/w/reviews/journal?page=2&pageSize=50&scope=completed&search=Rare",
    );
  });
});
