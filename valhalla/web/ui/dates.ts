// Dates the suite's way: YYYY-MM-DD HH:MM on a 24-hour clock, in this device's time zone. Never
// toLocaleString: it follows the browser's language.

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-15 14:30" */
export function stamp(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
