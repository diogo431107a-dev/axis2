// Scheduling conflicts: which events a new time overlaps, and the next free time of the same length.
// Only timed events with a length count: an all-day event (a birthday, a holiday) or one with no
// length (a deadline) doesn't keep anyone busy.

import { msOf } from "../../shared/zones.ts";

export interface Busy {
  id: string;
  title: string;
  /** the name of its calendar */
  calendar: string;
  allDay: boolean;
  /** instants (dates when allDay) */
  start: string;
  end: string;
}

/** How far ahead of the asked-for start the next free time is looked for. */
export const FREE_SEARCH_DAYS = 14;

/** The timed events with a length, other than the one being edited, as [start, end) in ms. */
const blockers = (events: Busy[], except: string | null) =>
  events
    .filter((e) => !e.allDay && e.id !== except)
    .map((e) => ({ e, start: msOf(e.start), end: msOf(e.end) }))
    .filter((b) => b.end > b.start);

/** The events that overlap [start, end), in order of start. None when the time has no length. */
export function overlapping(events: Busy[], start: number, end: number, except: string | null): Busy[] {
  if (end <= start) return [];
  return blockers(events, except)
    .filter((b) => b.start < end && start < b.end)
    .sort((a, b) => a.start - b.start)
    .map((b) => b.e);
}

/**
 * The first time at or after `start` when `length` ms fit without overlapping any event, looking
 * at most FREE_SEARCH_DAYS ahead; null when nothing fits that soon. `events` must cover the search.
 */
export function nextFree(events: Busy[], start: number, length: number, except: string | null): number | null {
  if (length <= 0) return start;
  const list = blockers(events, except);
  const limit = start + FREE_SEARCH_DAYS * 86_400_000;
  let at = start;
  while (at <= limit) {
    const end = at + length;
    const hit = list.filter((b) => b.start < end && at < b.end);
    if (hit.length === 0) return at;
    // Nothing that starts before the latest of these ends can be free; times are whole minutes.
    at = Math.ceil(Math.max(...hit.map((b) => b.end)) / 60_000) * 60_000;
  }
  return null;
}
