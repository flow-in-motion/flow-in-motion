import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DUE_HORIZON_OPTIONS,
  type DueHorizon,
} from "@/lib/task-due-filter";

export function TaskDueFilter({
  value,
  onChange,
}: {
  value: DueHorizon;
  onChange: (value: DueHorizon) => void;
}) {
  const label = DUE_HORIZON_OPTIONS.find((option) => option.value === value)?.label;

  return (
    <Select value={value} onValueChange={(next) => onChange(next as DueHorizon)}>
      <SelectTrigger className="sm:w-44" aria-label="Filter by due date">
        <SelectValue>{label && value !== "all" ? `Due: ${label}` : label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {DUE_HORIZON_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
