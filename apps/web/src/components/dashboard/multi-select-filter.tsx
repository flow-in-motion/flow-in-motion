import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { filterLabel } from "@/lib/filter-label";
import { cn } from "@/lib/utils";

export interface MultiSelectFilterProps {
  options: readonly string[];
  selected: ReadonlySet<string>;
  label: string;
  pluralLabel: string;
  triggerClassName: string;
  contentClassName?: string;
  getOptionLabel?: (value: string) => string;
  /** Richer menu row, such as a colour key. The trigger still uses the label. */
  renderOption?: (value: string) => ReactNode;
  onToggle: (value: string) => void;
  onClear: () => void;
}

/**
 * A filter where several options can be ticked at once. Nothing ticked
 * means "All". The menu stays open while ticking.
 */
export function MultiSelectFilter({
  options,
  selected,
  label,
  pluralLabel,
  triggerClassName,
  contentClassName,
  getOptionLabel = (value) => value,
  renderOption = getOptionLabel,
  onToggle,
  onClear,
}: MultiSelectFilterProps) {
  const summary = filterLabel({
    name: label,
    pluralName: pluralLabel,
    chosen: options.filter((option) => selected.has(option)).map(getOptionLabel),
    selectedCount: selected.size,
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("max-w-72 justify-between gap-2", triggerClassName)}
          aria-label={summary.accessibleName}
        >
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate">{summary.allText ?? summary.names}</span>
            {summary.more && <span className="shrink-0">{summary.more}</span>}
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 opacity-50"
            aria-hidden="true"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={cn("max-h-72 min-w-64 overflow-y-auto", contentClassName)}
      >
        <DropdownMenuCheckboxItem
          checked={selected.size === 0}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={onClear}
        >
          All {pluralLabel}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {options.map((option) => (
          <DropdownMenuCheckboxItem
            key={option}
            checked={selected.has(option)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={() => onToggle(option)}
          >
            {renderOption(option)}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
