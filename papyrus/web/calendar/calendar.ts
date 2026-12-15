// Calendar arithmetic: the weeks of a month (Monday first) and moods by day.
import { addDays, monthStart, weekday } from "../../shared/dates.ts";
import type { DaySummary, Mood } from "../../shared/protocol.ts";

/**
 * The weeks shown for a month: 7 days each, Monday first (the ISO way, the same in every module), from
 * the week of its 1st to the week of its last day.
 */
export function monthGrid(date: string): string[][] {
  const first = monthStart(date);
  let day = addDays(first, -((weekday(first) + 6) % 7));
  const weeks: string[][] = [];
  do {
    const week: string[] = [];
    for (let i = 0; i < 7; i++, day = addDays(day, 1)) week.push(day);
    weeks.push(week);
  } while (day.slice(0, 7) === first.slice(0, 7));
  return weeks;
}

/** Each day's pages. */
export function byDay(days: readonly DaySummary[]): Map<string, DaySummary[]> {
  const map = new Map<string, DaySummary[]>();
  for (const d of days) {
    const list = map.get(d.date);
    if (list) list.push(d);
    else map.set(d.date, [d]);
  }
  return map;
}

/** A day's mood across journals: the rounded average of those that have one. */
export function dayMood(pages: readonly DaySummary[] | undefined): Mood | null {
  const moods = (pages ?? []).map((p) => p.mood).filter((m) => m !== null);
  if (moods.length === 0) return null;
  return Math.round(moods.reduce((a, b) => a + b, 0) / moods.length) as Mood;
}
