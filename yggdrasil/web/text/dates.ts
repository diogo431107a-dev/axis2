// Dates as bullets write them (YYYY-MM-DD, in the browser's time zone) and as chips show them: the
// suite's way, ISO dates and English words, never the browser's language.

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Today in the browser's time zone, as YYYY-MM-DD. */
export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day after an ISO date. */
export function nextDay(iso: string): string {
  return addDays(iso, 1);
}

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** The date n days after (or before) a YYYY-MM-DD date. */
export function addDays(date: string, n: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Monday 0 … Sunday 6. */
const weekdayIndex = (date: string) => (utc(date).getUTCDay() + 6) % 7;

/**
 * "W42-2 Tue": a YYYY-MM-DD date's ISO week and day of the week (Monday is 1), then the day's English
 * name. The week has its year when it isn't the date's: 2027-01-01 is "2026-W53-5 Fri".
 */
export function isoWeekDay(date: string): string {
  const day = weekdayIndex(date);
  // The week belongs to the year its Thursday is in.
  const year = addDays(date, 3 - day).slice(0, 4);
  const text = `W${pad(isoWeek(date))}-${day + 1} ${WEEKDAYS[day]}`;
  return year === date.slice(0, 4) ? text : `${year}-${text}`;
}

/** "Today", "Tomorrow", "Yesterday", the ISO week and day ("W42-3 Wed") within the next week, or the date itself. */
export function dateLabel(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === nextDay(today)) return "Tomorrow";
  if (nextDay(date) === today) return "Yesterday";
  const days = daysBetween(today, date);
  if (days > 1 && days < 7) return isoWeekDay(date);
  return date;
}

/** The month a date is in, YYYY-MM. */
export const monthOf = (date: string) => date.slice(0, 7);

/** The month n months after (or before) a YYYY-MM month. */
export function addMonths(month: string, n: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${pad(Math.floor(total / 12), 4)}-${pad((total % 12) + 1)}`;
}

/** A date's ISO week number (week 1 holds the year's first Thursday). */
export function isoWeek(date: string): number {
  const thursday = addDays(date, 3 - weekdayIndex(date));
  return Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
}

/** The weeks a month shows, each 7 dates, Monday first. */
export function monthWeeks(month: string): string[][] {
  const first = `${month}-01`;
  const weeks: string[][] = [];
  for (let monday = addDays(first, -weekdayIndex(first)); monthOf(monday) <= month; monday = addDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  }
  return weeks;
}
