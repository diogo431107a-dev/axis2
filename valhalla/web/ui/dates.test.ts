import { describe, expect, it } from "vitest";
import { day, isoDay } from "./dates.ts";

// Local noon, so the day is the same in any time zone the tests run in.
const at = (date: string) => new Date(`${date}T12:00:00`).toISOString();

describe("isoDay", () => {
  it("gives the date, the ISO week and day number and the day's name", () => {
    expect(isoDay(at("2026-12-15"))).toBe("2026-12-15 W51-2 Tue");
    expect(isoDay(at("2026-11-14"))).toBe("2026-11-14 W46-6 Sat");
    expect(isoDay(at("2026-01-05"))).toBe("2026-01-05 W02-1 Mon");
  });

  it("gives a week that belongs to the other year with that year", () => {
    expect(isoDay(at("2027-01-01"))).toBe("2027-01-01 2026-W53-5 Fri");
    expect(isoDay(at("2024-12-30"))).toBe("2024-12-30 2025-W01-1 Mon");
  });

  it("starts the week on Monday and ends it on Sunday", () => {
    expect(isoDay(at("2026-12-20"))).toBe("2026-12-20 W51-7 Sun");
    expect(isoDay(at("2026-12-21"))).toBe("2026-12-21 W52-1 Mon");
  });
});

describe("day", () => {
  it("gives the date alone", () => {
    expect(day(at("2026-03-09"))).toBe("2026-03-09");
  });
});
