import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SortableHeader } from "./sortable-header";

describe("SortableHeader", () => {
  it("shows the text hint only when the column is active", () => {
    const props = {
      label: "Name",
      column: "name",
      onSort: vi.fn(),
    };
    const { rerender } = render(
      <SortableHeader {...props} sortColumn="due" sortDirection="asc" hint="A–Z" />,
    );

    expect(screen.queryByText("A–Z")).not.toBeInTheDocument();
    rerender(
      <SortableHeader {...props} sortColumn="name" sortDirection="asc" hint="A–Z" />,
    );
    expect(screen.getByText("A–Z")).toBeVisible();

    rerender(
      <SortableHeader {...props} sortColumn="name" sortDirection="desc" hint="Z–A" />,
    );
    expect(screen.getByText("Z–A")).toBeVisible();
    expect(screen.queryByText("A–Z")).not.toBeInTheDocument();
  });

  it("keeps an interactive hint separate from the sort button", () => {
    const onSort = vi.fn();
    const onHintClick = vi.fn();
    const props = {
      label: "Intent",
      column: "intent",
      sortDirection: "asc" as const,
      onSort,
      hint: <button type="button" onClick={onHintClick}>Conference order*</button>,
    };
    const { rerender } = render(<SortableHeader {...props} sortColumn="intent" />);

    const sortButton = screen.getByRole("button", { name: "Sort by Intent" });
    const hintButton = screen.getByRole("button", { name: "Conference order*" });
    expect(sortButton).not.toContainElement(hintButton);
    fireEvent.click(hintButton);
    expect(onHintClick).toHaveBeenCalledOnce();
    expect(onSort).not.toHaveBeenCalled();
    fireEvent.click(sortButton);
    expect(onSort).toHaveBeenCalledWith("intent");

    rerender(<SortableHeader {...props} sortColumn="due" />);
    expect(screen.queryByRole("button", { name: "Conference order*" })).not.toBeInTheDocument();
  });

  it("supports an active column with no hint", () => {
    const onSort = vi.fn();
    render(
      <SortableHeader label="Due" column="due" sortColumn="due" sortDirection="asc" onSort={onSort} />,
    );

    const button = screen.getByRole("button", { name: "Sort by Due" });
    expect(button).toHaveTextContent(/^Due$/);
    fireEvent.click(button);
    expect(onSort).toHaveBeenCalledWith("due");
  });
});
