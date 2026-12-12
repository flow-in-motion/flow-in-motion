import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PaperStepProgress } from "@/components/modules/paper-step-progress";

const STEPS = ["Paper details", "Status and planning", "Publication targets"];

describe("PaperStepProgress", () => {
  it("marks the current step and the steps already completed", () => {
    render(<PaperStepProgress steps={STEPS} current={1} />);

    const items = within(screen.getByRole("list", { name: "Progress" })).getAllByRole(
      "listitem",
    );
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Step 1 of 3: Paper details (completed)");
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[1]).toHaveTextContent("Step 2 of 3: Status and planning (current)");
    expect(items[2]).not.toHaveAttribute("aria-current");
    expect(items[2]).toHaveTextContent("Step 3 of 3: Publication targets");
  });

  it("announces the step being shown", () => {
    const { rerender } = render(<PaperStepProgress steps={STEPS} current={0} />);
    expect(screen.getByText("Step 1 of 3: Paper details", { selector: "[aria-live]" })).toBeInTheDocument();

    rerender(<PaperStepProgress steps={STEPS} current={2} />);
    expect(
      screen.getByText("Step 3 of 3: Publication targets", { selector: "[aria-live]" }),
    ).toBeInTheDocument();
  });

  it("doesn't let the user jump between steps from the dots", () => {
    render(<PaperStepProgress steps={STEPS} current={0} />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
