import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SignUpPage from "@/pages/sign-up";
import type { TrialParticipantMaterials } from "@/data/trial-participant-materials";

const signUpWithPassword = vi.fn();
const trialMaterials = vi.hoisted(() => ({
  current: null as TrialParticipantMaterials | null,
}));

vi.mock("@/data/trial-participant-materials", () => ({
  get trialParticipantMaterials() {
    return trialMaterials.current;
  },
}));

vi.mock("@/auth/auth-provider", () => ({
  useAuth: () => ({
    error: null,
    isLoading: false,
    signUpWithPassword,
  }),
}));

beforeEach(() => {
  signUpWithPassword.mockReset();
  trialMaterials.current = null;
});

function renderPage() {
  return render(
    <MemoryRouter>
      <SignUpPage />
    </MemoryRouter>,
  );
}

function fillForm(password: string, confirmation: string) {
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "new.user@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: confirmation },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
}

describe("SignUpPage", () => {
  it("omits trial materials when publication has not been enabled", () => {
    const { container } = renderPage();
    expect(screen.queryByText("Trial participant materials")).not.toBeInTheDocument();
    expect(container.querySelector("details")).toBeNull();
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  it("offers configured materials in a closed disclosure after the form", () => {
    trialMaterials.current = {
      participantInformationUrl: "/synthetic/participant-information.html",
      consentFormUrl: "/synthetic/consent.html",
      privacyUrl: "/synthetic/privacy.html",
      termsUrl: "/synthetic/terms.html",
      ethicsInformationUrl: "/synthetic/ethics.html",
    };
    const { container } = renderPage();
    const summary = screen.getByText("Trial participant materials");
    const submit = screen.getByRole("button", { name: "Create account" });
    expect(submit.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    expect(screen.getByText(/Taking part in research is optional/)).not.toBeVisible();

    fireEvent.click(summary);

    expect(screen.getByText(/Creating an account does not mean you agree to take part/)).toBeVisible();
    for (const [label, href] of [
      ["Participant information", trialMaterials.current.participantInformationUrl],
      ["Consent form", trialMaterials.current.consentFormUrl],
      ["Trial privacy notice", trialMaterials.current.privacyUrl],
      ["Trial terms", trialMaterials.current.termsUrl],
      ["Ethics information", trialMaterials.current.ethicsInformationUrl],
    ]) {
      const link = screen.getByRole("link", { name: `${label} (opens in a new tab)` });
      expect(link).toBeVisible();
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noreferrer");
    }
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(signUpWithPassword).not.toHaveBeenCalled();
  });

  it("rejects a seven-character password before calling auth", () => {
    renderPage();

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "new.user@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Ab3!xyZ" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "Ab3!xyZ" },
    });

    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Use at least 8 characters for your password.",
    );
    expect(signUpWithPassword).not.toHaveBeenCalled();
  });

  it("does not submit passwords that do not match", () => {
    renderPage();
    fillForm("a-secure-password", "a-different-password");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The passwords do not match.",
    );
    expect(signUpWithPassword).not.toHaveBeenCalled();
  });

  it.each(["Ab3!xyZ9", "a-secure-password"])(
    "creates an account with an eight-character or longer password: %s",
    async (password) => {
      signUpWithPassword.mockResolvedValue({
        requiresEmailConfirmation: true,
      });
      renderPage();

      expect(screen.getByLabelText("Password")).toHaveAttribute(
        "minlength",
        "8",
      );
      expect(screen.getByLabelText("Confirm password")).toHaveAttribute(
        "minlength",
        "8",
      );

      fillForm(password, password);

      await waitFor(() =>
        expect(signUpWithPassword).toHaveBeenCalledWith(
          "new.user@example.com",
          password,
          "/",
        ),
      );

      expect(
        await screen.findByRole("heading", { name: "Check your email" }),
      ).toBeInTheDocument();
    },
  );
});
