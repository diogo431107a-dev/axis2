// Dates the suite's way, whatever language the reader's browser uses: 2026-12-16 14:30.

/** "2026-12-16", in UTC, from an ISO timestamp or milliseconds. */
export function isoDate(value: string | number): string {
  return new Date(value).toISOString().slice(0, 10);
}

/** "2026-12-16 14:30", in UTC. */
export function isoDateTime(value: string | number): string {
  const iso = new Date(value).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}
