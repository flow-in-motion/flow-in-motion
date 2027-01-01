import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ apiJson: vi.fn() }));
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  apiJson: client.apiJson,
}));
vi.mock("@/auth/auth-provider", () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false }),
}));

import InvitationPage from "@/pages/invitation";

afterEach(() => vi.clearAllMocks());

it("confirms an accepted invitation after its link stops working", async () => {
  let accepted = false;
  client.apiJson.mockImplementation((_path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      accepted = true;
      return Promise.resolve({ type: "task", row: {} });
    }
    return accepted
      ? Promise.reject(new Error("This invitation is no longer pending"))
      : Promise.resolve({
          type: "task", taskId: "task-1", taskTitle: "Shared task", email: "member@example.invalid",
        });
  });
  const queryClient = new QueryClient();
  const otherQuery = vi.fn().mockResolvedValue([]);
  await queryClient.prefetchQuery({ queryKey: ["api", "tasks"], queryFn: otherQuery });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/invitations/token-1"]}>
        <Routes>
          <Route path="invitations/:token" element={<InvitationPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Accept invitation" }));

  expect(await screen.findByText("Invitation accepted")).toBeVisible();
  await waitFor(() =>
    expect(queryClient.getQueryState(["api", "tasks"])?.isInvalidated).toBe(true),
  );
  expect(screen.getByRole("button", { name: "Open task" })).toBeEnabled();
  expect(screen.queryByText("Invitation unavailable")).not.toBeInTheDocument();
});
