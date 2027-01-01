import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AuthCallbackPage from "@/pages/auth-callback";

const confirmEmail = vi.fn();
const updatePassword = vi.fn();
const mockUseAuth = vi.fn();

vi.mock("@/auth/auth-provider", () => ({
  useAuth: () => mockUseAuth(),
}));

beforeEach(() => {
  confirmEmail.mockReset().mockResolvedValue(undefined);
  updatePassword.mockReset().mockResolvedValue(undefined);
  mockUseAuth.mockReturnValue({
    error: null,
    isLoading: false,
    isAuthenticated: false,
    confirmEmail,
    updatePassword,
  });
});

function renderPage(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/" element={<p>Workspace home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AuthCallbackPage", () => {
  it("rejects a seven-character password before calling auth", async () => {
    mockUseAuth.mockReturnValue({
      error: null,
      isLoading: false,
      isAuthenticated: true,
      confirmEmail,
      updatePassword,
    });

    renderPage("/auth/callback?token_hash=def456&type=recovery");

    fireEvent.change(await screen.findByLabelText("New password"), {
      target: { value: "Ab3!xyZ" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "Ab3!xyZ" },
    });

    fireEvent.submit(screen.getByLabelText("New password").closest("form")!);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Use at least 8 characters.",
    );
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it("verifies a recovery link's token_hash through supabase-js instead of relying on a raw Supabase redirect", async () => {
    renderPage("/auth/callback?token_hash=def456&type=recovery");

    await waitFor(() =>
      expect(confirmEmail).toHaveBeenCalledWith("def456", "recovery"),
    );
  });

  it("verifies an invitation link's token_hash with the invite OTP type", async () => {
    renderPage("/auth/callback?token_hash=inv789&type=invite");

    await waitFor(() =>
      expect(confirmEmail).toHaveBeenCalledWith("inv789", "invite"),
    );
  });

  it("does nothing when the link carries no token_hash, deferring to detectSessionInUrl", () => {
    renderPage("/auth/callback?code=some-pkce-code");

    expect(confirmEmail).not.toHaveBeenCalled();
  });

  it("does nothing when a token_hash is present without a type", () => {
    renderPage("/auth/callback?token_hash=def456");

    expect(confirmEmail).not.toHaveBeenCalled();
  });

  it("waits for the link before offering a password change to whoever is signed in", async () => {
    let verified!: () => void;
    confirmEmail.mockReturnValue(
      new Promise<void>((resolve) => (verified = resolve)),
    );
    mockUseAuth.mockReturnValue({
      error: null,
      isLoading: false,
      isAuthenticated: true,
      user: { email: "owner@example.com" },
      confirmEmail,
      updatePassword,
    });
    renderPage("/auth/callback?token_hash=slow&type=recovery");

    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    verified();
    expect(await screen.findByLabelText("New password")).toBeInTheDocument();
    expect(screen.getByText(/owner@example\.com/)).toBeInTheDocument();
  });

  it("does not offer a password change when the link's code was never accepted", () => {
    window.history.replaceState(null, "", "/auth/callback?code=someone-elses");
    mockUseAuth.mockReturnValue({
      error: null,
      isLoading: false,
      isAuthenticated: true,
      confirmEmail,
      updatePassword,
    });
    renderPage("/auth/callback?code=someone-elses");
    window.history.replaceState(null, "", "/");

    expect(screen.getByText("Sign-in failed")).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it("does not offer a password change on an expired link to whoever is signed in", () => {
    mockUseAuth.mockReturnValue({
      error: null,
      isLoading: false,
      isAuthenticated: true,
      confirmEmail,
      updatePassword,
    });
    renderPage("/auth/callback#error=access_denied&error_code=otp_expired");

    expect(screen.getByText("Sign-in failed")).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it.each([
    "/auth/callback#error=access_denied&error_code=otp_expired",
    "/auth/callback?code=opened-in-another-browser",
  ])("reports a dead link instead of waiting forever: %s", (path) => {
    renderPage(path);

    expect(
      screen.getByText("This link has expired or was already used."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Return to sign in" }),
    ).toHaveAttribute("href", "/sign-in");
  });

  it("keeps the form open when the new password is rejected", async () => {
    updatePassword.mockRejectedValue(new Error("Choose a different password."));
    mockUseAuth.mockReturnValue({
      error: new Error("Choose a different password."),
      isLoading: false,
      isAuthenticated: true,
      confirmEmail,
      updatePassword,
    });
    renderPage("/auth/callback?token_hash=def456&type=recovery");

    await screen.findByLabelText("New password");
    for (const label of ["New password", "Confirm password"]) {
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: "a-strong-password" },
      });
    }
    fireEvent.submit(screen.getByLabelText("New password").closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose a different password.",
    );
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
  });

  it("shows a failed link even when another session is signed in", async () => {
    confirmEmail.mockRejectedValue(new Error("Link expired."));
    mockUseAuth.mockReturnValue({
      error: new Error("Link expired."),
      isLoading: false,
      isAuthenticated: true,
      confirmEmail,
      updatePassword,
    });
    renderPage("/auth/callback?token_hash=def456&type=recovery");

    expect(await screen.findByText("Sign-in failed")).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it("shows the sign-in-failed state when verification errors", () => {
    mockUseAuth.mockReturnValue({
      error: new Error("This link has already been used."),
      isLoading: false,
      isAuthenticated: false,
      confirmEmail,
      updatePassword,
    });

    renderPage("/auth/callback?token_hash=def456&type=recovery");

    expect(screen.getByText("Sign-in failed")).toBeInTheDocument();
    expect(
      screen.getByText("This link has already been used."),
    ).toBeInTheDocument();
  });

  it.each(["Ab3!xyZ9", "a-strong-password"])(
    "accepts an eight-character or longer recovery password: %s",
    async (password) => {
      mockUseAuth.mockReturnValue({
        error: null,
        isLoading: false,
        isAuthenticated: true,
        confirmEmail,
        updatePassword,
      });

      renderPage("/auth/callback?token_hash=def456&type=recovery");

      expect(await screen.findByLabelText("New password")).toHaveAttribute(
        "minlength",
        "8",
      );
      expect(screen.getByLabelText("Confirm password")).toHaveAttribute(
        "minlength",
        "8",
      );

      fireEvent.change(screen.getByLabelText("New password"), {
        target: { value: password },
      });
      fireEvent.change(screen.getByLabelText("Confirm password"), {
        target: { value: password },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Save password and continue" }),
      );

      await waitFor(() =>
        expect(updatePassword).toHaveBeenCalledWith(password),
      );
      expect(await screen.findByText("Workspace home")).toBeInTheDocument();
    },
  );
});
