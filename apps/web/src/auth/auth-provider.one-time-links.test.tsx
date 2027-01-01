import { render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = {
  access_token: "access-token",
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: "user-1", email: "researcher@example.com" },
};
const mocks = vi.hoisted(() => ({
  listener: undefined as
    | ((event: string, session: unknown) => void)
    | undefined,
  verifyOtp: vi.fn(),
  current: null as unknown,
}));

vi.mock("@/api/client", () => ({ setApiAccessToken: vi.fn() }));
vi.mock("@/auth/supabase-client", () => ({
  supabase: {
    auth: {
      getSession: () =>
        Promise.resolve({ data: { session: mocks.current }, error: null }),
      onAuthStateChange: (listener: typeof mocks.listener) => {
        mocks.listener = listener;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      verifyOtp: mocks.verifyOtp,
    },
  },
}));

import { AppAuthProvider, useAuth } from "@/auth/auth-provider";
import AuthCallbackPage from "@/pages/auth-callback";
import ConfirmSignUpPage from "@/pages/confirm-sign-up";

/** Remounts everything when the signed-in person changes, as main.tsx does. */
function RemountingApp({ path }: { path: string }) {
  const auth = useAuth();
  return (
    <StrictMode key={auth.user?.id ?? "signed-out"}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/auth/confirm" element={<ConfirmSignUpPage />} />
        </Routes>
      </MemoryRouter>
    </StrictMode>
  );
}

describe("one-time email links", () => {
  beforeEach(() => {
    // Like Supabase: the first use signs the person in, any other use fails.
    const used = new Set<string>();
    mocks.current = null;
    mocks.verifyOtp.mockReset().mockImplementation(
      async ({ token_hash }: { token_hash: string }) => {
        await new Promise((resolve) => setTimeout(resolve)); // network
        if (used.has(token_hash)) {
          return {
            data: { user: null, session: null },
            error: new Error("Email link is invalid or has expired"),
          };
        }
        used.add(token_hash);
        mocks.current = session;
        mocks.listener?.("SIGNED_IN", session);
        return { data: { user: session.user, session }, error: null };
      },
    );
  });

  it.each([
    ["/auth/callback?token_hash=recover-1&type=recovery", "Choose your password"],
    ["/auth/confirm?token_hash=confirm-1&type=signup", "Email confirmed"],
  ])("verifies %s once and shows %s", async (path, heading) => {
    render(
      <AppAuthProvider>
        <RemountingApp path={path} />
      </AppAuthProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: heading }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mocks.verifyOtp).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/invalid or has expired/)).not.toBeInTheDocument();
  });

  it("does not accept a used link for the next person who signs in", async () => {
    const path = "/auth/callback?token_hash=recover-2&type=recovery";
    const open = () =>
      render(
        <AppAuthProvider>
          <RemountingApp path={path} />
        </AppAuthProvider>,
      );
    const first = open();
    await screen.findByLabelText("New password");
    first.unmount();
    mocks.current = {
      ...session,
      user: { id: "user-2", email: "someone-else@example.com" },
    };
    open();

    expect(
      await screen.findByText("This link has already been used."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it("tries the link again after a dropped connection", async () => {
    mocks.verifyOtp.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve)); // network
      return {
        data: { user: null, session: null },
        error: new Error("Failed to fetch"),
      };
    });
    const open = () =>
      render(
        <AppAuthProvider>
          <RemountingApp path="/auth/callback?token_hash=recover-3&type=recovery" />
        </AppAuthProvider>,
      );
    const first = open();
    await screen.findByText("Failed to fetch");
    first.unmount();
    open();

    expect(await screen.findByLabelText("New password")).toBeInTheDocument();
  });
});
