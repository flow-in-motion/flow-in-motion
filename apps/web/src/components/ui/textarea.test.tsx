import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Textarea } from "./textarea";

describe("Textarea limits", () => {
  it("describes the existing limit and preserves other help text", () => {
    render(
      <>
        <p id="help">Optional notes</p>
        <Textarea
          aria-label="Notes"
          aria-describedby="help"
          maxLength={20000}
        />
      </>,
    );
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription(
      "Optional notes Maximum 20,000 characters.",
    );
    expect(screen.getByRole("textbox")).toHaveAttribute("maxlength", "20000");
  });
  it("reports an API limit without adding truncation to the input", () => {
    const onChange = vi.fn();
    render(
      <Textarea
        aria-label="Funding description"
        characterLimit={5000}
        onChange={onChange}
      />,
    );
    const input = screen.getByRole("textbox");
    expect(input).toHaveAccessibleDescription("Maximum 5,000 characters.");
    expect(input).not.toHaveAttribute("maxlength");
    fireEvent.change(input, { target: { value: "a".repeat(5001) } });
    expect(input).toHaveValue("a".repeat(5001));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it("does not invent a field-specific limit for task descriptions or standard notes", () => {
    render(<Textarea aria-label="Task description" />);
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription(
      "No fixed character limit (3 MB maximum per save).",
    );
    expect(screen.getByRole("textbox")).not.toHaveAttribute("maxlength");
  });
});
