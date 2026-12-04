const SORT_HINTS = {
  text: { asc: "A–Z", desc: "Z–A" },
  due: { asc: "Soonest first", desc: "Latest first" },
  created: { asc: "Oldest first", desc: "Newest first" },
  number: { asc: "Low–high", desc: "High–low" },
  count: { asc: "Fewest first", desc: "Most first" },
  priorityLowFirst: { asc: "Low first", desc: "Critical first" },
  priorityCriticalFirst: { asc: "Critical first", desc: "Low first" },
  order: { asc: "Workflow order", desc: "Reverse order" },
  conferenceOrder: { asc: "Conference order*", desc: "Reverse order*" },
} as const;

export type SortHintKind = keyof typeof SORT_HINTS;

export function getSortHint(kind: SortHintKind, direction: "asc" | "desc") {
  return SORT_HINTS[kind][direction];
}
