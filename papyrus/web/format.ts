// Dates and times as the page shows them, the suite's way: YYYY-MM-DD, months as YYYY-MM, HH:MM on a
// 24-hour clock and English day names. Never Intl or toLocaleString: they follow the browser's language.
import { addDays, daysBetween, weekday } from "../shared/dates.ts";

const pad = (n: number) => String(n).padStart(2, "0");
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const ISO_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * "W42-2 Tue": a YYYY-MM-DD date's ISO week and day of the week (Monday is 1), then the day's English
 * name. The week has its year when it isn't the date's: 2027-01-01 is "2026-W53-5 Fri".
 */
export function isoWeekDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  // The week belongs to the year its Thursday is in.
  d.setUTCDate(d.getUTCDate() + 3 - day);
  const year = d.getUTCFullYear();
  const week = Math.floor((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 / 7) + 1;
  const text = `W${String(week).padStart(2, "0")}-${day + 1} ${ISO_DAYS[day]}`;
  return year === Number(date.slice(0, 4)) ? text : `${year}-${text}`;
}

/** "2026-10-12 W42-1 Mon" */
export const longDate = (date: string) => `${date} ${isoWeekDay(date)}`;
/** "Monday" */
export const weekdayName = (date: string) => DAY_NAMES[weekday(date)]!;
/** "2026-10", for a YYYY-MM-DD in that month */
export const monthName = (date: string) => date.slice(0, 7);
/** "10" for a month 1–12 */
export const shortMonth = (month: number) => pad(month);

/** The names of the week's days, Monday first: "Mon" … "Sun". */
export function weekdayNames(): string[] {
  // 2026-10-12 is a Monday.
  return Array.from({ length: 7 }, (_, i) => weekdayName(addDays("2026-10-12", i)).slice(0, 3));
}

/** "Today", "Yesterday" or "Tomorrow", else null. */
export function nearDay(date: string, today: string): string | null {
  const days = daysBetween(today, date);
  return days === 0 ? "Today" : days === -1 ? "Yesterday" : days === 1 ? "Tomorrow" : null;
}

/** "1 year ago", "3 years ago" */
export function yearsAgo(date: string, today: string): string {
  const years = Number(today.slice(0, 4)) - Number(date.slice(0, 4));
  return years === 1 ? "1 year ago" : `${years} years ago`;
}

/** A time from the server: "14:32" today, else with its date. */
export function savedAt(iso: string): string {
  const d = new Date(iso);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === new Date().toDateString()) return time;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`;
}
