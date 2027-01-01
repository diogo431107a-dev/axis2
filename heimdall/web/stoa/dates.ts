// Dates the suite's way (CLAUDE.md, "Dates and language"): 2028-08-11, and with the day 2026-12-15 W51-2 Tue.

const p2 = (n: number) => String(n).padStart(2, "0");
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2028-08-11" */
export const iso = (d: Date): string =>
  `${String(d.getFullYear()).padStart(4, "0")}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

/** "2026-12-15 W51-2 Tue". When the week belongs to the other year it carries it: "2027-01-01 2026-W53-5 Fri". */
export function isoWithDay(d: Date): string {
  const day = d.getDay() || 7;
  // The week's Thursday decides the year it belongs to.
  const thursday = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + 4 - day));
  const year = thursday.getUTCFullYear();
  const week = Math.floor((+thursday - Date.UTC(year, 0, 1)) / 864e5 / 7) + 1;
  return `${iso(d)} ${year === d.getFullYear() ? "" : `${year}-`}W${p2(week)}-${day} ${NAMES[d.getDay()]}`;
}

/** What was typed as "YYYY-MM-DD" (19880514 works too), or null if it is no day of the calendar. */
export function parseDate(text: string): string | null {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${date}T00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === date ? date : null;
}

/** Whole years lived at `d` by someone born at `b`. */
export function ageAt(b: Date, d: Date): number {
  const before = d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate());
  return d.getFullYear() - b.getFullYear() - (before ? 1 : 0);
}
