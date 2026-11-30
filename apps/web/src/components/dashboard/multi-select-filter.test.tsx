import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MultiSelectFilter } from "./multi-select-filter";

describe("MultiSelectFilter", () => {
  it.each([
    { getOptionLabel: (value: string) => value === "project-1" ? "Genome Project" : value, label: "Genome Project" },
    { getOptionLabel: undefined, label: "project-1" },
  ])("shows $label on the button and in the menu", ({ getOptionLabel, label }) => {
    const onToggle = vi.fn();
    render(
      <MultiSelectFilter
        options={["project-1"]}
        selected={new Set(["project-1"])}
        label="Project"
        pluralLabel="projects"
        triggerClassName=""
        getOptionLabel={getOptionLabel}
        onToggle={onToggle}
        onClear={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: `Filter by projects: ${label}` });
    expect(trigger).toHaveTextContent(`Project: ${label}`);
    fireEvent.keyDown(trigger, { key: "Enter" });
    const option = screen.getByRole("menuitemcheckbox", { name: label });
    expect(option).toHaveAttribute("aria-checked", "true");
    fireEvent.click(option);
    expect(onToggle).toHaveBeenCalledWith("project-1");
  });

  it("keeps the count beside the truncating names in menu order", () => {
    const longName = "A very long project title about tracking collaborative research outcomes";
    render(
      <MultiSelectFilter
        options={[longName, "Second project", "Third project"]}
        selected={new Set(["Third project", "Second project", longName])}
        label="Project"
        pluralLabel="projects"
        triggerClassName="sm:min-w-48"
        onToggle={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: `Filter by projects: ${longName}, Second project, Third project`,
    });
    expect(trigger).toHaveClass("max-w-72", "sm:min-w-48");
    const names = within(trigger).getByText(`Project: ${longName}, Second project`);
    const count = within(trigger).getByText("+1 other");
    expect(names).toHaveClass("truncate");
    expect(count).toBeVisible();
    expect(count).toHaveClass("shrink-0");
    expect(names.nextElementSibling).toBe(count);
  });
});
