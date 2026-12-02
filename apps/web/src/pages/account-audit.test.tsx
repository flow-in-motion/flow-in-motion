import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AccountAuditPage from "@/pages/account-audit";
import { clearSessionListState } from "@/hooks/use-session-list-state";

vi.mock("@/api/hooks", () => ({
  useCurrentWorkspace: () => ({ data: { id: "workspace-1" } }),
  useMe: () => ({ data: { id: "user-owner" } }),
}));

beforeEach(() => {
  window.sessionStorage.clear();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <AccountAuditPage />
    </MemoryRouter>,
  );
}

describe("AccountAuditPage session selections", () => {
  it("restores search and filters after returning", () => {
    const first = renderPage();

    fireEvent.change(screen.getByPlaceholderText("Search audit log…"), {
      target: { value: "security" },
    });

    fireEvent.click(
      screen.getByRole("combobox", { name: "Filter by event type" }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Security" }));

    fireEvent.click(screen.getByRole("combobox", { name: "Filter by result" }));
    fireEvent.click(screen.getByRole("option", { name: "Blocked" }));

    first.unmount();
    renderPage();

    expect(screen.getByPlaceholderText("Search audit log…")).toHaveValue(
      "security",
    );
    expect(
      screen.getByRole("combobox", { name: "Filter by event type" }),
    ).toHaveTextContent("Security");
    expect(
      screen.getByRole("combobox", { name: "Filter by result" }),
    ).toHaveTextContent("Blocked");
  });

  it("clears the audit search while keeping the event type and result filters", () => {
    renderPage();

    const eventType = screen.getByRole("combobox", { name: "Filter by event type" });
    const result = screen.getByRole("combobox", { name: "Filter by result" });
    fireEvent.click(eventType);
    fireEvent.click(screen.getByRole("option", { name: "Security" }));
    fireEvent.click(result);
    fireEvent.click(screen.getByRole("option", { name: "Successful" }));

    const search = screen.getByPlaceholderText("Search audit log…");
    expect(screen.getByText("2 events")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Clear audit log search" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "authenticator" } });
    expect(screen.getByText("1 event")).toBeVisible();
    expect(screen.queryByText("Updated password")).not.toBeInTheDocument();
    const clearSearch = screen.getByRole("button", { name: "Clear audit log search" });
    clearSearch.focus();
    expect(clearSearch).toHaveFocus();
    fireEvent.click(clearSearch);

    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear audit log search" })).not.toBeInTheDocument();
    expect(eventType).toHaveTextContent("Security");
    expect(result).toHaveTextContent("Successful");
    expect(screen.getByText("2 events")).toBeVisible();
    expect(screen.getByText("Updated password")).toBeVisible();
    expect(screen.getByText("Enabled two-factor authentication")).toBeVisible();
    expect(screen.queryByText("Blocked sign-in attempt")).not.toBeInTheDocument();
  });

  it("resets search when session selections are cleared", () => {
    renderPage();

    fireEvent.change(screen.getByPlaceholderText("Search audit log…"), {
      target: { value: "security" },
    });

    act(() => clearSessionListState());

    expect(screen.getByPlaceholderText("Search audit log…")).toHaveValue("");
  });
});
