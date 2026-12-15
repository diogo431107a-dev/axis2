import { describe, expect, it } from "vitest";
import type { DaySummary } from "../../shared/protocol.ts";
import { promptFor } from "../prompts/prompts.ts";
import { longDate } from "../format.ts";
import { dayMood, monthGrid } from "./calendar.ts";

describe("monthGrid", () => {
  it("starts weeks on Monday", () => {
    const weeks = monthGrid("2026-10-12");
    expect(weeks).toHaveLength(5);
    expect(weeks[0]![0]).toBe("2026-09-28");
    expect(weeks.at(-1)![6]).toBe("2026-11-01");
  });
  it("has six weeks when the month needs them", () => {
    // August 2026 starts on a Saturday and has 31 days.
    expect(monthGrid("2026-08-01")).toHaveLength(6);
    expect(monthGrid("2027-02-01")).toHaveLength(4);
  });
  it("is whole weeks of consecutive days", () => {
    const days = monthGrid("2024-02-10").flat();
    expect(days).toContain("2024-02-29");
    expect(days.length % 7).toBe(0);
  });
});

describe("longDate", () => {
  it("gives the ISO week and day of the week, with the week's year near New Year", () => {
    expect(longDate("2026-12-15")).toBe("2026-12-15 W51-2 Tue");
    expect(longDate("2027-01-01")).toBe("2027-01-01 2026-W53-5 Fri");
    expect(longDate("2024-12-30")).toBe("2024-12-30 2025-W01-1 Mon");
  });
});

describe("dayMood", () => {
  const page = (mood: DaySummary["mood"]): DaySummary => ({
    journalId: "j",
    date: "d",
    mood,
    words: 0,
    tags: [],
    preview: "",
  });
  it("averages the moods of a day's pages", () => {
    expect(dayMood([page(5), page(2), page(null)])).toBe(4);
    expect(dayMood([page(null)])).toBeNull();
    expect(dayMood(undefined)).toBeNull();
  });
});

describe("prompts", () => {
  const prompts = ["a", "b", "c", "d"];
  it("gives a day the same prompt every time, and others with Another", () => {
    expect(promptFor("2026-10-12", prompts)).toBe(promptFor("2026-10-12", prompts));
    const seen = new Set([0, 1, 2, 3].map((skip) => promptFor("2026-10-12", prompts, skip)));
    expect(seen.size).toBe(4);
  });
  it("gives different days different prompts", () => {
    const days = ["2026-10-12", "2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16"];
    expect(new Set(days.map((d) => promptFor(d, prompts))).size).toBeGreaterThan(1);
  });
});
