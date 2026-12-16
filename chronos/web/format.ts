// Every date and time the page shows is written here, the ISO 8601 way and nothing else:
// YYYY-MM-DD, HH:MM on a 24-hour clock, weeks as 2026-W42, days of the week as W42-2 Tue. Never toLocaleString: it follows the
// browser's language.
import { addDays, isoWeek, weekdayIndex, weekdayName } from "../shared/dates.ts";
import type { CalEvent, Person } from "../shared/protocol.ts";
import { daysTouched, fixedZone, msOf, toWall, zoneOffset } from "../shared/zones.ts";

/**
 * "2026-10-13 W42-2 Tue": the date, then its ISO week and day of the week (Monday is 1), then the day's
 * English name. The week has its year when it isn't the date's: "2027-01-01 2026-W53-5 Fri".
 */
export function dayHeading(date: string): string {
  const { year, week } = isoWeek(date);
  const w = `W${String(week).padStart(2, "0")}-${weekdayIndex(date) + 1} ${weekdayName(date)}`;
  return `${date} ${year === Number(date.slice(0, 4)) ? w : `${year}-${w}`}`;
}

/** HH:MM of an instant in a zone. */
export const timeOf = (instant: string, zone: string) => toWall(instant, zone).time;

/** An event's last day: all-day events end the day before their (exclusive) end. */
export function lastDay(e: Pick<CalEvent, "allDay" | "start" | "end">, zone: string): string {
  return e.allDay ? addDays(e.end, -1) : daysTouched(e.start, e.end, zone).last;
}

/** An event's first day in a zone. */
export const firstDay = (e: Pick<CalEvent, "allDay" | "start">, zone: string) =>
  e.allDay ? e.start : toWall(e.start, zone).date;

/** When an event is: "2026-11-08 14:00–16:00", "2026-11-08, all day", "2026-11-08 – 2026-11-10". */
export function whenText(e: Pick<CalEvent, "allDay" | "start" | "end">, zone: string): string {
  if (e.allDay) {
    const last = addDays(e.end, -1);
    return last === e.start ? `${e.start}, all day` : `${e.start} – ${last}`;
  }
  const s = toWall(e.start, zone);
  if (e.end === e.start) return `${s.date} ${s.time}`;
  const end = toWall(e.end, zone);
  if (end.date === s.date) return `${s.date} ${s.time}–${end.time}`;
  return `${s.date} ${s.time} – ${end.date} ${end.time}`;
}

/** The zone's offset now, "UTC-03:00". */
export const offsetText = (zone: string, now = Date.now()) => fixedZone(zoneOffset(now, zone));

/** "In Europe/London: 2026-11-08 17:00–19:00", for an event whose file gave another zone; null otherwise. */
export function sourceText(e: CalEvent, homeZone: string): string | null {
  if (e.allDay || !e.sourceZone || e.sourceZone === homeZone) return null;
  if (zoneOffset(msOf(e.start), e.sourceZone) === zoneOffset(msOf(e.start), homeZone)) return null;
  return `In ${e.sourceZone}: ${whenText(e, e.sourceZone)}`;
}

/** An ISO instant (createdAt, importedAt…) as YYYY-MM-DD HH:MM in a zone. */
export function stamp(iso: string, zone: string): string {
  const w = toWall(Date.parse(iso), zone);
  return `${w.date} ${w.time}`;
}

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Someone as Heimdall names them now: "Freya Njord (freya)", or "freya" when the name is the username. */
export function who(person: Person | null | undefined): string {
  if (!person) return "someone who no longer has an account";
  return person.name && person.name !== person.username ? `${person.name} (${person.username})` : person.username;
}
