import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SettingsPage from "@/pages/settings";
import type { TrialParticipantMaterials } from "@/data/trial-participant-materials";

const trialMaterials = vi.hoisted(() => ({
  current: null as TrialParticipantMaterials | null,
}));

vi.mock("@/data/trial-participant-materials", () => ({
  get trialParticipantMaterials() {
    return trialMaterials.current;
  },
}));

const mockMutate = vi.fn();
const mockMe = {
  id: "user-1",
  email: "researcher@example.com",
  displayName: "Avi Researcher",
  jobTitle: null,
  institution: null,
  department: null,
  phone: null,
  researchInterests: null,
  status: "active",
  profileComplete: false,
  missingProfileFields: ["jobTitle", "institution", "department"],
};

const mockSwitchWorkspace = vi.fn();
const mockCreateWorkspace = vi.fn();
const mockDeleteWorkspace = vi.fn();
const mockVerifyCurrentPassword = vi.fn();
const mockUpdatePassword = vi.fn();
const mockClearLocalSession = vi.fn();
const mockDeleteAccount = vi.fn();

vi.mock("@/auth/auth-provider", () => ({
  useAuth: () => ({
    verifyCurrentPassword: mockVerifyCurrentPassword,
    updatePassword: mockUpdatePassword,
    clearLocalSession: mockClearLocalSession,
  }),
}));

vi.mock("@/api/time-tracking", () => import("@/test/time-tracking-mock"));
vi.mock("@/components/reminders/due-reminder-settings", () => ({
  DueReminderSettingsCard: () => <p>Due-date reminder settings</p>,
}));
vi.mock("@/api/hooks", () => ({
  useAccountPreferences: () => ({ data: null, isSuccess: true }),
  useUpdateAccountPreferences: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useMe: () => ({
    data: mockMe,
    isPending: false,
    isError: false,
  }),
  useCurrentWorkspace: () => ({
    data: {
      id: "workspace-1",
      name: "Research Operations",
      slug: "research-operations",
      membershipRole: "owner",
    },
    isPending: false,
  }),
  useWorkspaces: () => ({
    data: {
      data: [
        {
          id: "workspace-1",
          name: "Research Operations",
          slug: "research-operations",
          membershipRole: "owner",
        },
      ],
      useWorkspaces: () => ({
        data: {
          data: [
            {
              id: "workspace-1",
              name: "Research Operations",
              slug: "research-operations",
              membershipRole: "owner",
            },
          ],
          meta: {
            page: 1,
            pageSize: 20,
            totalItems: 1,
            totalPages: 1,
          },
        },
        isPending: false,
        isError: false,
      }),
    },
    isPending: false,
    isError: false,
  }),
  useSwitchWorkspace: () => ({
    mutateAsync: mockSwitchWorkspace,
    isPending: false,
    isError: false,
  }),
  useCreateWorkspace: () => ({
    mutateAsync: mockCreateWorkspace,
    isPending: false,
    isError: false,
  }),
  useDeleteWorkspace: () => ({
    mutateAsync: mockDeleteWorkspace,
    isPending: false,
    isError: false,
    variables: undefined,
  }),
  useDeleteAccount: () => ({
    mutateAsync: mockDeleteAccount,
    isPending: false,
  }),
  useUpdateMe: () => ({
    mutate: mockMutate,
    isPending: false,
    isError: false,
    isSuccess: false,
  }),
  useModulePipelineStagePool: () => ({
    data: [],
    isPending: false,
    isError: false,
  }),
  useUpdateModulePipelineStage: () => ({ mutate: vi.fn() }),
  useReorderModulePipelineStages: () => ({ mutate: vi.fn() }),
  useResetModulePipelineStages: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/components/settings/workspace-members", () => ({
  WorkspaceMembers: () => null,
}));

const mockSetTheme = vi.hoisted(() => vi.fn());
const mockSetColorTheme = vi.hoisted(() => vi.fn());
const mockSetAppearanceTheme = vi.hoisted(() => vi.fn());
const mockSetTextSize = vi.hoisted(() => vi.fn());

vi.mock("@/theme/design-theme", () => ({
  DESIGN_THEMES: [
    {
      value: "modern",
      label: "Modern",
      description: "The default look.",
      layout: "sidebar",
    },
    {
      value: "minimal",
      label: "Minimal",
      description: "A compact icon rail.",
      layout: "sidebar-compact",
    },
    {
      value: "executive",
      label: "Executive",
      description: "A top navigation bar.",
      layout: "topnav",
    },
  ],
  useDesignTheme: () => ({
    theme: "modern",
    layout: "sidebar",
    setTheme: mockSetTheme,
  }),
}));

vi.mock("@/theme/color-theme", () => ({
  COLOR_THEMES: [
    { value: "ocean", label: "Ocean Blue" },
    { value: "violet", label: "Violet" },
    { value: "emerald", label: "Emerald" },
    { value: "rose", label: "Rose" },
  ],
  useColorTheme: () => ({ theme: "ocean", setTheme: mockSetColorTheme }),
}));

vi.mock("@/theme/appearance-theme", () => ({
  APPEARANCE_THEMES: [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ],
  useAppearanceTheme: () => ({
    theme: "light",
    setTheme: mockSetAppearanceTheme,
    toggleTheme: vi.fn(),
  }),
}));

vi.mock("@/theme/text-size", () => ({
  TEXT_SIZES: [
    { value: "small", label: "Small" },
    { value: "default", label: "Default" },
    { value: "large", label: "Large" },
  ],
  useTextSize: () => ({ size: "default", setSize: mockSetTextSize }),
}));

describe("SettingsPage", () => {
  it("shows trial materials in Account and security only when configured", () => {
    const accountSettings = (
      <MemoryRouter initialEntries={["/settings#account"]}>
        <SettingsPage />
      </MemoryRouter>
    );
    const { rerender } = render(accountSettings);
    expect(screen.queryByRole("region", { name: "Trial participant materials" })).not.toBeInTheDocument();

    trialMaterials.current = {
      participantInformationUrl: "/synthetic/participant-information.html",
      consentFormUrl: "/synthetic/consent.html",
      privacyUrl: "/synthetic/privacy.html",
      termsUrl: "/synthetic/terms.html",
    };
    rerender(
      <MemoryRouter initialEntries={["/settings#account"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    const region = within(screen.getByRole("region", { name: "Trial participant materials" }));
    expect(region.getByRole("link", { name: "Participant information (opens in a new tab)" })).toHaveAttribute("href", trialMaterials.current.participantInformationUrl);
    expect(region.getByRole("link", { name: "Consent form (opens in a new tab)" })).toHaveAttribute("href", trialMaterials.current.consentFormUrl);
    expect(region.getByRole("link", { name: "Trial privacy notice (opens in a new tab)" })).toHaveAttribute("href", trialMaterials.current.privacyUrl);
    expect(region.getByRole("link", { name: "Trial terms (opens in a new tab)" })).toHaveAttribute("href", trialMaterials.current.termsUrl);
    expect(region.queryByRole("link", { name: "Ethics information (opens in a new tab)" })).not.toBeInTheDocument();
    expect(region.getByText(/Creating an account does not mean you agree to take part/)).toBeInTheDocument();
    expect(region.getByRole("link", { name: "Consent form (opens in a new tab)" })).toHaveAttribute("target", "_blank");
    expect(region.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  beforeEach(() => {
    trialMaterials.current = null;
    mockMutate.mockClear();
    mockSetTheme.mockClear();
    mockSetColorTheme.mockClear();
    mockSetAppearanceTheme.mockClear();
    mockSetTextSize.mockClear();
    mockSwitchWorkspace.mockReset().mockResolvedValue({ id: "workspace-1" });
    mockCreateWorkspace.mockReset().mockResolvedValue({ id: "workspace-2" });
    mockDeleteWorkspace.mockReset().mockResolvedValue({ id: "workspace-1" });
    mockVerifyCurrentPassword.mockReset().mockResolvedValue(undefined);
    mockUpdatePassword.mockReset().mockResolvedValue(undefined);
    mockClearLocalSession.mockReset().mockResolvedValue(undefined);
    mockDeleteAccount.mockReset().mockResolvedValue(undefined);
  });

  it("opens the paper stages section when linked in with a hash", () => {
    render(
      <MemoryRouter initialEntries={["/settings#paper-pipeline-stages"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    const menu = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(menu).getByRole("link", { name: "Paper stages" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("region", { name: "Paper stages" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Profile" })).toBeNull();
  });

  it("shows one section at a time, starting with Profile", () => {
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    const menu = screen.getByRole("navigation", { name: "Settings sections" });
    expect(
      within(menu)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([
      "Profile",
      "Appearance",
      "Due-date reminders",
      "Break reminders",
      "Activity nudges",
      "Workspaces",
      "Paper stages",
      "Account & security",
      "Account Audit",
    ]);
    expect(within(menu).getByRole("link", { name: "Account Audit" })).toHaveAttribute("href", "/settings/account-audit");
    // This user hasn't finished their profile, so the menu flags it.
    expect(
      within(menu).getByRole("link", { name: "Profile Needs your details" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "Profile" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Appearance" })).toBeNull();

    fireEvent.click(within(menu).getByRole("link", { name: "Break reminders" }));

    expect(screen.getByRole("region", { name: "Break reminders" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Profile" })).toBeNull();
    expect(
      within(menu).getByRole("link", { name: "Break reminders" }),
    ).toHaveAttribute("aria-current", "page");

    fireEvent.click(within(menu).getByRole("link", { name: "Activity nudges" }));
    expect(screen.getByRole("region", { name: "Activity nudges" })).toBeInTheDocument();
  });

  it("reminds an incomplete user and saves their professional profile", () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Complete your profile",
    );
    expect(screen.getByLabelText(/Job title/)).toBeRequired();
    expect(screen.getByLabelText(/Institution/)).toBeRequired();
    expect(screen.getByLabelText(/Department/)).toBeRequired();
    expect(screen.getByLabelText("Phone")).not.toBeRequired();

    fireEvent.change(screen.getByLabelText(/Job title/), {
      target: { value: "Research Fellow" },
    });
    fireEvent.change(screen.getByLabelText(/Institution/), {
      target: { value: "University of Sydney" },
    });
    fireEvent.change(screen.getByLabelText(/Department/), {
      target: { value: "Medical Sciences" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));

    expect(mockMutate).toHaveBeenCalledWith({
      displayName: "Avi Researcher",
      jobTitle: "Research Fellow",
      institution: "University of Sydney",
      department: "Medical Sciences",
      phone: "",
      researchInterests: "",
    });
  });

  it("selects a design theme from the preview picker", () => {
    render(
      <MemoryRouter initialEntries={["/settings#appearance"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Executive/ }));

    expect(mockSetTheme).toHaveBeenCalledWith("executive");
  });

  it("selects dark appearance independently of design and color themes", () => {
    render(
      <MemoryRouter initialEntries={["/settings#appearance"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(mockSetAppearanceTheme).toHaveBeenCalledWith("dark");
  });

  it("selects a larger text size", () => {
    render(
      <MemoryRouter initialEntries={["/settings#appearance"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Large" }));
    expect(mockSetTextSize).toHaveBeenCalledWith("large");
  });

  it("selects a color theme independently of the design theme", () => {
    render(
      <MemoryRouter initialEntries={["/settings#appearance"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Theme" }));
    fireEvent.click(screen.getByRole("option", { name: "Violet" }));

    expect(mockSetColorTheme).toHaveBeenCalledWith("violet");
  });

  it.each(["Ab3!xyZ9", "new-secure-password"])(
    "changes the password to an eight-character or longer value: %s",
    async (password) => {
      render(
        <MemoryRouter initialEntries={["/settings#account"]}>
          <SettingsPage />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole("button", { name: "Change password" }));
      fireEvent.change(screen.getByLabelText("Current password"), {
        target: { value: "current-password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));

      await screen.findByRole("heading", { name: "Choose a new password" });

      fireEvent.change(screen.getByLabelText("New password"), {
        target: { value: password },
      });
      fireEvent.change(screen.getByLabelText("Confirm new password"), {
        target: { value: password },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Save new password" }),
      );

      await waitFor(() =>
        expect(mockUpdatePassword).toHaveBeenCalledWith(password),
      );
      expect(await screen.findByRole("status")).toHaveTextContent(
        "Password changed successfully.",
      );
    },
  );

  it("rejects a seven-character new password", async () => {
    render(
      <MemoryRouter initialEntries={["/settings#account"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "current-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByRole("heading", { name: "Choose a new password" });

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "Ab3!xyZ" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "Ab3!xyZ" },
    });

    fireEvent.submit(screen.getByLabelText("New password").closest("form")!);

    expect(
      await screen.findByText(
        "Use at least 8 characters for your new password.",
      ),
    ).toBeInTheDocument();
    expect(mockUpdatePassword).not.toHaveBeenCalled();
  });

  it("does not change the password when the new passwords do not match", async () => {
    render(
      <MemoryRouter initialEntries={["/settings#account"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "current-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByRole("heading", { name: "Choose a new password" });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new-secure-password" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "different-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));

    expect(
      await screen.findByText("The new passwords do not match."),
    ).toBeInTheDocument();
    expect(mockUpdatePassword).not.toHaveBeenCalled();
  });

  it("keeps the first password dialog open when the current password is wrong", async () => {
    mockVerifyCurrentPassword.mockRejectedValueOnce(
      new Error("Invalid login credentials"),
    );
    render(
      <MemoryRouter initialEntries={["/settings#account"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(
      await screen.findByText("Invalid login credentials"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Confirm current password" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it("permanently deletes the account after password and typed confirmation", async () => {
    render(
      <MemoryRouter initialEntries={["/settings#account"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    expect(
      screen.getByRole("heading", { name: "Permanently delete your account?" }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "current-password" },
    });
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), {
      target: { value: "DELETE" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Permanently delete account" }),
    );

    await waitFor(() =>
      expect(mockVerifyCurrentPassword).toHaveBeenCalledWith(
        "current-password",
      ),
    );
    expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
    expect(mockClearLocalSession).toHaveBeenCalledTimes(1);
  });

  it("requires DELETE to be typed exactly before deleting the account", async () => {
    render(
      <MemoryRouter initialEntries={["/settings#account"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "current-password" },
    });
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), {
      target: { value: "delete" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Permanently delete account" }),
    );

    expect(
      await screen.findByText('Type "DELETE" exactly to confirm.'),
    ).toBeInTheDocument();
    expect(mockVerifyCurrentPassword).not.toHaveBeenCalled();
    expect(mockDeleteAccount).not.toHaveBeenCalled();
  });

  it("shows the workspace list and creates a new workspace, all from Settings", async () => {
    render(
      <MemoryRouter initialEntries={["/settings#workspaces"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { name: "Workspaces" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Research Operations")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Active workspace/ }),
    ).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText("Workspace name"), {
      target: { value: "New Lab" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    await waitFor(() =>
      expect(mockCreateWorkspace).toHaveBeenCalledWith("New Lab"),
    );
  });

  it("deletes a workspace after the user confirms", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <MemoryRouter initialEntries={["/settings#workspaces"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Delete workspace/ }));

    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining("Research Operations"),
    );
    await waitFor(() =>
      expect(mockDeleteWorkspace).toHaveBeenCalledWith("workspace-1"),
    );
  });

  it("does not delete a workspace when the user cancels the confirmation", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <MemoryRouter initialEntries={["/settings#workspaces"]}>
        <SettingsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Delete workspace/ }));

    expect(mockDeleteWorkspace).not.toHaveBeenCalled();
  });
});
