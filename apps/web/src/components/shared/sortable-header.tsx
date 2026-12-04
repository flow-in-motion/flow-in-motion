import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export const SORT_HINT_CLASS = "whitespace-nowrap text-[10px] font-normal normal-case text-muted-foreground";

export interface SortableHeaderProps<TColumn extends string> {
  label: string;
  column: TColumn;
  sortColumn: TColumn | null;
  sortDirection: "asc" | "desc";
  onSort: (column: TColumn) => void;
  hint?: ReactNode;
}

export function SortableHeader<TColumn extends string>({
  label,
  column,
  sortColumn,
  sortDirection,
  onSort,
  hint,
}: SortableHeaderProps<TColumn>) {
  const active = column === sortColumn;
  const Icon = active
    ? sortDirection === "asc"
      ? ArrowUp
      : ArrowDown
    : ArrowUpDown;
  const sortButton = (
    <button
      type="button"
      onClick={() => onSort(column)}
      aria-label={`Sort by ${label}`}
      className={cn(
        "flex items-center gap-1 text-left transition-colors",
        active ? "text-foreground" : "hover:text-foreground",
      )}
    >
      {label}
      <Icon className={cn("h-3 w-3", active ? "text-primary" : "opacity-30")} />
    </button>
  );

  if (hint == null) return sortButton;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {sortButton}
      {active && (
        typeof hint === "string" ? <span className={SORT_HINT_CLASS}>{hint}</span> : hint
      )}
    </div>
  );
}
