// When a letter may be delivered, and how big it may be. The server enforces these; the page shows
// them. "Today" is always the server's, in its time zone, so both agree.
import { addMonthsToDate, addYears } from "./dates.ts";

/** Letters go out at this time of day, in the server's time zone, on the day chosen. */
export const SEND_HOUR = 9;
export const SEND_TIME = "09:00";

export const LIMITS = {
  subjectChars: 200,
  bodyChars: 100_000,
  /** Letters waiting to be sent, per user. */
  scheduled: 100,
};

/** The dates a letter written today may be delivered on, and the one suggested. */
export function deliveryWindow(today: string): { earliest: string; suggested: string; latest: string } {
  return {
    earliest: addMonthsToDate(today, 1),
    suggested: addMonthsToDate(today, 6),
    latest: addYears(today, 10),
  };
}

/** Why a delivery date can't be chosen today, or null if it can. */
export function deliveryProblem(date: string, today: string): string | null {
  const { earliest, latest } = deliveryWindow(today);
  if (date < earliest) return `The earliest delivery date is ${earliest}, a month from today.`;
  if (date > latest) return `The latest delivery date is ${latest}, ten years from today.`;
  return null;
}
