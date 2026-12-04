import { describe, expect, it } from "vitest";

import { getSortHint } from "./sort-hints";

describe("getSortHint", () => {
  it.each([
    ["text", "A–Z", "Z–A"],
    ["due", "Soonest first", "Latest first"],
    ["created", "Oldest first", "Newest first"],
    ["number", "Low–high", "High–low"],
    ["count", "Fewest first", "Most first"],
    ["priorityLowFirst", "Low first", "Critical first"],
    ["priorityCriticalFirst", "Critical first", "Low first"],
    ["order", "Workflow order", "Reverse order"],
    ["conferenceOrder", "Conference order*", "Reverse order*"],
  ] as const)("gives the %s wording in both directions", (kind, asc, desc) => {
    expect(getSortHint(kind, "asc")).toBe(asc);
    expect(getSortHint(kind, "desc")).toBe(desc);
  });
});
