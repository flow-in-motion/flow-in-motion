import { describe, expect, it } from "vitest";
import {
  conferenceEventCountdown,
  conferenceUrgencyClass,
  conferenceUrgencyLabel,
  matchesConferenceDeadline,
  matchesEventFilter,
  matchesIntentFilter,
} from "./conference-format";

describe("conference deadline urgency", () => {
  it.each([
    [null, "No deadline", "No deadline"],
    [-5, "Deadline passed", "Deadline passed"],
    [-1, "Deadline passed", "Deadline passed"],
    [0, "Due today", "Deadline today"],
    [1, "1 day left", "Deadline in 1 day"],
    [5, "5 days left", "Deadline in 5 days"],
  ] as const)(
    "describes %s days according to pending state",
    (days, pendingLabel, historicalLabel) => {
      expect(conferenceUrgencyLabel(days)).toBe(pendingLabel);
      expect(conferenceUrgencyLabel(days, true)).toBe(pendingLabel);
      expect(conferenceUrgencyLabel(days, false)).toBe(historicalLabel);
      expect(conferenceUrgencyClass(days, false)).toBe("text-muted-foreground");
    },
  );

  it("preserves deadline filters and future urgency without expired warnings", () => {
    expect(conferenceUrgencyClass(-5)).toBe("text-muted-foreground");
    expect(conferenceUrgencyClass(5)).toContain("text-orange-600");
    expect(matchesConferenceDeadline(-5, new Set(["Past"]))).toBe(true);
    expect(matchesConferenceDeadline(5, new Set(["This week"]))).toBe(true);
  });
});

describe("conference multi-select filters", () => {
  it("accepts any selected event type and treats a missing event type as Conference", () => {
    const selected = new Set(["Conference", "Research seminar"]);
    expect(matchesEventFilter(null, selected)).toBe(true);
    expect(matchesEventFilter("Research seminar", selected)).toBe(true);
    expect(matchesEventFilter("Workshop", selected)).toBe(false);
    expect(matchesEventFilter("Workshop", new Set())).toBe(true);
  });

  it("covers both deadline buckets when This week and This month are selected", () => {
    const selected = new Set(["This week", "This month"]);
    for (const days of [0, 7, 8, 30]) expect(matchesConferenceDeadline(days, selected)).toBe(true);
    for (const days of [-1, 31, null]) expect(matchesConferenceDeadline(days, selected)).toBe(false);
    expect(matchesConferenceDeadline(5, new Set(["This month"]))).toBe(false);
    expect(matchesConferenceDeadline(null, new Set())).toBe(true);
  });

  it("matches conferences with or without intent when the intent filter is empty", () => {
    const selected = new Set<string>();
    expect(matchesIntentFilter([], selected)).toBe(true);
    expect(matchesIntentFilter(["Considering"], selected)).toBe(true);
  });

  it("matches any selected intent and excludes unrelated or empty intents", () => {
    const selected = new Set(["Considering", "Presented"]);
    expect(matchesIntentFilter(["Considering"], selected)).toBe(true);
    expect(matchesIntentFilter(["Submitting", "Presented"], selected)).toBe(true);
    expect(matchesIntentFilter(["Attending"], selected)).toBe(false);
    expect(matchesIntentFilter([], selected)).toBe(false);
  });

  it("matches only conferences with no intent when Not specified is selected alone", () => {
    const selected = new Set(["Not specified"]);
    expect(matchesIntentFilter([], selected)).toBe(true);
    expect(matchesIntentFilter(["Considering"], selected)).toBe(false);
  });

  it("matches a missing intent or a selected intent when they are combined", () => {
    const selected = new Set(["Not specified", "Considering"]);
    expect(matchesIntentFilter([], selected)).toBe(true);
    expect(matchesIntentFilter(["Submitting", "Considering"], selected)).toBe(true);
    expect(matchesIntentFilter(["Presented"], selected)).toBe(false);
  });
});


describe("event start countdown", () => {
  const today = new Date(2026, 10, 22, 23, 45);
  it.each([
    [null, null], ["", null], ["not-a-date", null], ["2027-02-30", null],
    ["2026-11-21", null], ["2026-11-22", "Starts today"],
    ["2026-11-23", "1 day until event"], ["2026-12-02", "10 days until event"],
  ])("handles start date %s", (date, expected) => {
    expect(conferenceEventCountdown(date, today)).toBe(expected);
  });
  it("counts calendar days across month, year and daylight-saving boundaries", () => {
    expect(conferenceEventCountdown("2027-01-01", new Date(2026, 11, 31, 23, 59))).toBe("1 day until event");
    expect(conferenceEventCountdown("2026-10-05", new Date(2026, 9, 3, 23, 59))).toBe("2 days until event");
  });
});
