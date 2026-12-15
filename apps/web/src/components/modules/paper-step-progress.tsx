import { cn } from "@/lib/utils";

interface PaperStepProgressProps {
  /** Step titles, in order. */
  steps: readonly string[];
  /** Zero-based index of the step being shown. */
  current: number;
}

/**
 * Dots showing how far through the new paper steps the user is. The dots
 * aren't buttons, so steps can only be reached through Next and Back, which
 * check each step's fields first.
 */
export function PaperStepProgress({ steps, current }: PaperStepProgressProps) {
  const total = steps.length;

  return (
    <>
      <ol aria-label="Progress" className="flex items-center gap-3.5">
        {steps.map((title, index) => {
          const isCurrent = index === current;
          return (
            <li
              key={title}
              aria-current={isCurrent ? "step" : undefined}
              className="flex"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2 w-2 rounded-full transition-colors",
                  index <= current ? "bg-primary" : "bg-muted-foreground/30",
                  isCurrent && "ring-4 ring-accent",
                )}
              />
              <span className="sr-only">
                {`Step ${index + 1} of ${total}: ${title}${
                  index < current ? " (completed)" : isCurrent ? " (current)" : ""
                }`}
              </span>
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="sr-only">
        {`Step ${current + 1} of ${total}: ${steps[current] ?? ""}`}
      </p>
    </>
  );
}
