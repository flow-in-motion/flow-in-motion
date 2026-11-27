import { fireEvent, render, screen } from "@testing-library/react";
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
        pluralLabel="projects"
        triggerClassName=""
        getOptionLabel={getOptionLabel}
        onToggle={onToggle}
        onClear={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Filter by projects" });
    expect(trigger).toHaveTextContent(label);
    fireEvent.keyDown(trigger, { key: "Enter" });
    const option = screen.getByRole("menuitemcheckbox", { name: label });
    expect(option).toHaveAttribute("aria-checked", "true");
    fireEvent.click(option);
    expect(onToggle).toHaveBeenCalledWith("project-1");
  });
});
