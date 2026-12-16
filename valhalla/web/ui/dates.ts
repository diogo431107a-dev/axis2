// Dates the suite's way: YYYY-MM-DD HH:MM on a 24-hour clock, in this device's time zone. Never
// toLocaleString: it follows the browser's language.

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-15 14:30" */
export function stamp(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** "2026-12-15", this device's day. */
export function day(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * "2026-12-15 W51-2 Tue": the day, its ISO week and weekday (Monday is 1) and the weekday's name.
 * A week that belongs to the other year carries it: "2027-01-01 2026-W53-5 Fri".
 */
export function isoDay(iso: string): string {
  const d = new Date(iso);
  const weekday = ((d.getDay() + 6) % 7) + 1;
  // The ISO week is the one its Thursday falls in.
  const thursday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 4 - weekday);
  const weekYear = thursday.getFullYear();
  const firstDay = new Date(weekYear, 0, 1);
  const week = Math.floor(Math.round((thursday.getTime() - firstDay.getTime()) / 86_400_000) / 7) + 1;
  const weekText = `W${pad(week)}-${weekday} ${DAY_NAMES[weekday - 1]}`;
  return `${day(iso)} ${weekYear === d.getFullYear() ? weekText : `${weekYear}-${weekText}`}`;
}
