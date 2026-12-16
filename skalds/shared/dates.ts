// Dates the suite's way, whatever language the reader's browser uses: 2026-12-16.

/** "2026-12-16", in UTC, from an ISO timestamp or milliseconds. */
export function isoDate(value: string | number): string {
  return new Date(value).toISOString().slice(0, 10);
}
