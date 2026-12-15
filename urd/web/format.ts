// Times and dates as the page shows them. Whole seconds only.
import { pad, today } from "../shared/dates.ts";

/** A running clock: 5415 → "1:30:15"; hours go past 24 ("312:05:41"). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/** A total: 5415 → "1h 30m", 7200 → "2h", 900 → "15m", 30 → "0m". */
export function hours(seconds: number): string {
  const m = Math.floor(Math.max(0, seconds) / 60);
  const h = Math.floor(m / 60);
  if (h === 0) return `${m}m`;
  return m % 60 ? `${h}h ${pad(m % 60)}m` : `${h}h`;
}

// Dates the suite's way: YYYY-MM-DD and HH:MM on a 24-hour clock, English day names. Never Intl or
// toLocaleString: they follow the browser's language.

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

/** "2026-10-15 W42-4 Thu" for a YYYY-MM-DD day. */
export const dayTitle = (day: string) => `${day} ${isoWeekDay(day)}`;

/** "2026-10-15" for a YYYY-MM-DD day. */
export const dayShort = (day: string) => day;

/** "09:12": an instant on this computer's clock. */
export function timeOfDay(instant: string): string {
  const d = new Date(Date.parse(instant));
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "2026-10-15": an instant's date on this computer's clock. */
export const localDay = (instant: string) => today(new Date(Date.parse(instant)));

/** "2026-10-15": an instant's date on this computer's clock. */
export const dateOf = localDay;

/** An instant as the start and end fields show it, on this computer's clock: "2026-10-15 09:12:03". */
export function localInput(instant: string): string {
  const d = new Date(Date.parse(instant));
  return (
    `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    ` ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

/**
 * What was typed in a start or end field → milliseconds since 1970 on this computer's clock, or null
 * if it isn't a date and time. "2026-10-15 09:12:03", "2026-10-15 09:12" and "2026-10-15T09:12" work.
 */
export function fromLocalInput(value: string): number | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, day, h, min, sec] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number) as number[];
  if (mo! < 1 || mo! > 12 || h! > 23 || min! > 59 || sec! > 59) return null;
  const d = new Date(y!, mo! - 1, day!, h!, min!, sec!);
  // 2026-02-30 would roll over into March.
  if (d.getDate() !== day) return null;
  return d.getTime();
}

/** "1 session", "3 sessions". */
export const sessionsText = (n: number) => `${n.toLocaleString("en-US")} session${n === 1 ? "" : "s"}`;

/** "1 interruption", "3 interruptions": every play/stop. */
export const interruptionsText = (n: number) => `${n.toLocaleString("en-US")} interruption${n === 1 ? "" : "s"}`;

/** What a session is about, from its task and project: "Mount printhead · Assemble printer", "Unnamed". */
export function sessionName({ project, task }: { project: string | null; task: string | null }): string {
  if (task && project) return `${task} · ${project}`;
  return task ?? project ?? "Unnamed";
}
