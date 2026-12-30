export const DUE_HORIZON_OPTIONS = [
  { value: "all", label: "All open items" },
  { value: "overdue", label: "Overdue" },
  { value: "7", label: "Next 7 days" },
  { value: "14", label: "Next 14 days" },
  { value: "30", label: "Next 30 days" },
  { value: "no-date", label: "No due date" },
] as const;

export type DueHorizon = (typeof DUE_HORIZON_OPTIONS)[number]["value"];

export function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// The window includes today, so seven days ends six calendar days from today.
export function dueHorizonEnd(today: Date, days: number) {
  return localDateKey(
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + days - 1),
  );
}
