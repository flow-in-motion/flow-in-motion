import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { Middleware } from "openapi-fetch";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { apiClient } from "./client";
import { apiKeys, useTasks } from "./hooks";

describe("useTasks request options", () => {
  const requests: URL[] = [];
  const middleware: Middleware = {
    onRequest({ request }) {
      requests.push(new URL(request.url));
      return Response.json({
        data: [],
        meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
      });
    },
  };
  let client: QueryClient;

  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }

  beforeEach(() => {
    requests.length = 0;
    client = new QueryClient();
    apiClient.use(middleware);
  });

  afterEach(() => {
    apiClient.eject(middleware);
    client.clear();
  });

  it("sends sort and due options in the URL and gives each variation its own cache entry", async () => {
    type Options = NonNullable<Parameters<typeof useTasks>[4]>;
    const options: Options = {
      sortBy: "due",
      sortDirection: "asc",
      due: "7",
      today: "2026-12-07",
    };
    const { rerender } = renderHook(
      (current: Options) => useTasks("tenant-a", undefined, 1, true, current),
      { wrapper, initialProps: options },
    );
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]?.pathname).toBe("/api/v1/tenant/tenant-a/tasks");
    expect(Object.fromEntries(requests[0]!.searchParams)).toEqual({
      page: "1", pageSize: "20", ...options,
    });

    const variants: Options[] = [
      { ...options, sortBy: "priority" },
      { ...options, sortDirection: "desc" },
      { ...options, due: "14" },
      { ...options, today: "2026-12-08" },
    ];
    for (const [index, variant] of variants.entries()) {
      rerender(variant);
      await waitFor(() => expect(requests).toHaveLength(index + 2));
      expect(Object.fromEntries(requests[index + 1]!.searchParams)).toEqual({
        page: "1", pageSize: "20", ...variant,
      });
    }
    expect(client.getQueryCache().getAll()).toHaveLength(5);
  });

  it("keeps the legacy query key and sends no new options for an unsorted caller", async () => {
    const { result } = renderHook(() => useTasks("tenant-a"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(Object.fromEntries(requests[0]!.searchParams)).toEqual({
      page: "1", pageSize: "20",
    });
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([
      [...apiKeys.tasks("tenant-a"), false, "", "", null],
    ]);
  });
});
