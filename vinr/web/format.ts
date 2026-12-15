// Dates and times as the page shows them, the suite's way: YYYY-MM-DD, months as YYYY-MM, HH:MM on a
// 24-hour clock and English weekdays. Never Intl or toLocaleString: they follow the browser's language.
import { daysBetween, toUtc } from "../shared/dates.ts";

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "1986-10-13", or "--10-13" (the ISO way to write a day without a year) for --10-13. */
export const rememberedDate = (date: string): string => date;

/** "2026-10", for a YYYY-MM-DD in that month. */
export const monthName = (date: string) => date.slice(0, 7);

/** "10-13 Tue", for a YYYY-MM-DD. */
export const dayOfMonth = (date: string) => `${date.slice(5)} ${WEEKDAYS[toUtc(date).getUTCDay()]}`;

/** "Today", "Tomorrow", "in 5 days". */
export function whenFrom(date: string, today: string): string {
  const days = daysBetween(today, date);
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${days} days`;
}

/** A time from the server, with its date, on this device's clock: "2026-12-15 14:30". */
export function savedAt(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "1 contact", "3 contacts" */
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
