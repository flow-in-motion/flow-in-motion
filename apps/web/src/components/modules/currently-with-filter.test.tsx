import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CurrentlyWithFilter } from "./currently-with-filter";

describe("CurrentlyWithFilter", () => {
  it("counts the loading collaborator and then lists Me, the collaborator, and Journal in menu order", () => {
    const props = {
      selectedTypes: new Set(["journal", "me"]),
      selectedContactIds: new Set(["contact-1"]),
      onOpenChange: vi.fn(),
      onToggleType: vi.fn(),
      onToggleCollaborator: vi.fn(),
      onClear: vi.fn(),
    };
    const view = render(<CurrentlyWithFilter {...props} collaborators={[]} isLoading />);

    const loading = screen.getByRole("button", {
      name: "Filter by current holders: Me, Journal, 1 more selected",
    });
    expect(within(loading).getByText("Currently with: Me, Journal")).toBeVisible();
    expect(within(loading).getByText("+1 other")).toBeVisible();

    view.rerender(
      <CurrentlyWithFilter
        {...props}
        collaborators={[{
          id: "contact-1",
          displayName: "Alex Researcher",
          affiliation: null,
          userIds: [],
          invitationIds: [],
        }]}
        isLoading={false}
      />,
    );

    const loaded = screen.getByRole("button", {
      name: "Filter by current holders: Me, Alex Researcher, Journal",
    });
    expect(within(loaded).getByText("Currently with: Me, Alex Researcher")).toBeVisible();
    expect(within(loaded).getByText("+1 other")).toBeVisible();
  });
});
