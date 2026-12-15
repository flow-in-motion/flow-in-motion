import { useId, type ReactNode, type Ref } from "react";

interface PaperFormStepProps {
  number: number;
  title: string;
  description?: string;
  optional?: boolean;
  /** Only the active step is shown; the others stay mounted but hidden so their fields keep what was typed. */
  active: boolean;
  panelRef?: Ref<HTMLElement>;
  /** The heading can take focus, so focus can move to it when the step changes. */
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}

/** One step of the new paper modal: a numbered heading followed by its fields. */
export function PaperFormStep({
  number,
  title,
  description,
  optional = false,
  active,
  panelRef,
  headingRef,
  children,
}: PaperFormStepProps) {
  const headingId = useId();

  return (
    // No display class on the section itself: a utility like `grid` would
    // override the `hidden` attribute and show inactive steps.
    <section ref={panelRef} aria-labelledby={headingId} hidden={!active}>
      <div className="grid content-start gap-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-primary">
            {number}
          </span>
          <h3
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold focus:outline-none"
          >
            {title}
          </h3>
          {description ? (
            <span className="text-sm text-muted-foreground">{description}</span>
          ) : null}
          {optional ? (
            <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
              Optional
            </span>
          ) : null}
        </div>
        <div className="grid gap-4">{children}</div>
      </div>
    </section>
  );
}
