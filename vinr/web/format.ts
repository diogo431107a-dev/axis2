// Dates and times as the page shows them, the suite's way: YYYY-MM-DD, months as YYYY-MM, HH:MM on a
// 24-hour clock and English weekdays. Never Intl or toLocaleString: they follow the browser's language.
import { daysBetween } from "../shared/dates.ts";
import type { Person } from "../shared/protocol.ts";

const pad = (n: number) => String(n).padStart(2, "0");

/** "1986-10-13", or "--10-13" (the ISO way to write a day without a year) for --10-13. */
export const rememberedDate = (date: string): string => date;

/** "2026-10", for a YYYY-MM-DD in that month. */
export const monthName = (date: string) => date.slice(0, 7);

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

/** "2026-10-13 W42-2 Tue", for a YYYY-MM-DD. */
export const dayOfMonth = (date: string) => `${date} ${isoWeekDay(date)}`;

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

/** Someone as Heimdall names them now: "Freya Njord (freya)", or "freya" when the name is the username. */
export function who(person: Person | null | undefined): string {
  if (!person) return "someone who no longer has an account";
  return person.name && person.name !== person.username ? `${person.name} (${person.username})` : person.username;
}
