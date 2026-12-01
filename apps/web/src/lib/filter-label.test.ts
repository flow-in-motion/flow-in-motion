import { describe, expect, it } from "vitest";

import { filterLabel } from "./filter-label";

describe("filterLabel", () => {
  const status = { name: "Status", pluralName: "statuses" };
  const choices = ["Active", "Stalled", "Complete", "Parked", "Closed"];

  it("shows All with 0 picks", () => {
    expect(filterLabel({ ...status, chosen: [] })).toEqual({
      allText: "All statuses",
      accessibleName: "Filter by statuses",
    });
  });

  it.each([
    [1, "Status: Active", undefined],
    [2, "Status: Active, Stalled", undefined],
    [3, "Status: Active, Stalled", "+1 other"],
    [4, "Status: Active, Stalled", "+2 others"],
    [5, "Status: Active, Stalled", "+3 others"],
  ] as const)("summarizes %i picks and announces every name", (count, names, more) => {
    const chosen = choices.slice(0, count);
    expect(filterLabel({ ...status, chosen })).toEqual({
      names,
      more,
      accessibleName: `Filter by statuses: ${chosen.join(", ")}`,
    });
  });

  it("keeps the supplied menu order", () => {
    expect(filterLabel({ ...status, chosen: ["Stalled", "Active", "Closed"] })).toEqual({
      names: "Status: Stalled, Active",
      more: "+1 other",
      accessibleName: "Filter by statuses: Stalled, Active, Closed",
    });
  });

  it("counts a saved choice whose name is still loading", () => {
    expect(filterLabel({
      name: "Currently with",
      pluralName: "current holders",
      chosen: ["Me"],
      selectedCount: 2,
    })).toEqual({
      names: "Currently with: Me",
      more: "+1 other",
      accessibleName: "Filter by current holders: Me, 1 more selected",
    });
  });

  it.each([1, 3])("shows %i selected when no names have loaded", (selectedCount) => {
    expect(filterLabel({
      name: "Currently with",
      pluralName: "current holders",
      chosen: [],
      selectedCount,
    })).toEqual({
      names: `Currently with: ${selectedCount} selected`,
      accessibleName: `Filter by current holders: ${selectedCount} selected`,
    });
  });
});
