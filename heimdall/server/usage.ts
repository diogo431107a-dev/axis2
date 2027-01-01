// How long each user was signed in and active, per day, for the main screen. This is not
// worked time: that is tracked in Urd. Only these two sums are kept, never which module was used or at what hour.
//
// Signed in: at least one session was live, whether or not anything was open. It is added up from
// the sessions themselves, so it has to be settled before a session is deleted.
// Active: Heimdall was asked about the user (each request to a module asks it) at most ACTIVE_GAP_MS
// after the time before. Sessions on several devices count once in both.
import type { DatabaseSync } from "node:sqlite";
import { DEFAULT_TIME_ZONE, billingDay } from "./billing.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** Two requests at most this far apart are one stretch of activity. Further apart, the time between is not counted. */
export const ACTIVE_GAP_MS = 5 * 60_000;

export interface UsageSum {
  signedMs: number;
  activeMs: number;
}

/** A period of whole days, both included, "YYYY-MM-DD". */
export interface Period {
  label: string;
  /** Which days it is, as shown next to the label. */
  shown: string;
  /** `shown` is only its first day. */
  since: boolean;
  from: string;
  to: string;
}

/** The day it is at `at` in `timeZone`, "YYYY-MM-DD". */
function dayAt(at: number, timeZone: string): string {
  const { month, day } = billingDay(at, timeZone);
  return `${month}-${String(day).padStart(2, "0")}`;
}

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

/** Cuts [from, to) at the midnights of `timeZone`: how long it lasted on each day. */
export function splitByDay(from: number, to: number, timeZone: string): [day: string, ms: number][] {
  const out: [string, number][] = [];
  while (from < to) {
    const day = dayAt(from, timeZone);
    // The first moment of another day, found by halving: right on days of 23 and 25 hours too.
    let same = from;
    let other = Math.min(to, from + 26 * HOUR);
    if (dayAt(other, timeZone) !== day) {
      while (other - same > 1) {
        const middle = Math.floor((same + other) / 2);
        if (dayAt(middle, timeZone) === day) same = middle;
        else other = middle;
      }
    }
    out.push([day, other - from]);
    from = other;
  }
  return out;
}

/** The periods the main screen shows, besides the total. */
export function periods(today: string): Period[] {
  const weekAgo = addDays(today, -6);
  const month = today.slice(0, 7);
  return [
    { label: "Today", shown: today, since: false, from: today, to: today },
    { label: "Last 7 days", shown: weekAgo, since: true, from: weekAgo, to: today },
    { label: "This month", shown: month, since: false, from: `${month}-01`, to: today },
  ];
}

export class Usage {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  private readonly timeZone: string;

  constructor(db: DatabaseSync, clock: () => number = Date.now, timeZone: string = DEFAULT_TIME_ZONE) {
    this.db = db;
    this.clock = clock;
    this.timeZone = timeZone;
  }

  private marks(userId: string): { signed_until: number; active_at: number } {
    const r = this.db.prepare("SELECT signed_until, active_at FROM usage_marks WHERE user_id = ?").get(userId);
    return (r as { signed_until: number; active_at: number } | undefined) ?? { signed_until: 0, active_at: 0 };
  }

  private add(userId: string, column: "signed_ms" | "active_ms", from: number, to: number): void {
    for (const [day, ms] of splitByDay(from, to, this.timeZone)) {
      this.db
        .prepare(
          `INSERT INTO usage_days (user_id, day, ${column}) VALUES (?, ?, ?)
           ON CONFLICT (user_id, day) DO UPDATE SET ${column} = ${column} + excluded.${column}`,
        )
        .run(userId, day, ms);
    }
  }

  /** All or nothing, also inside another transaction. */
  private atomic(fn: () => void): void {
    this.db.exec("SAVEPOINT usage");
    try {
      fn();
      this.db.exec("RELEASE usage");
    } catch (err) {
      this.db.exec("ROLLBACK TO usage; RELEASE usage");
      throw err;
    }
  }

  /** The user did something now. Sessions calls it at most once a minute per session. */
  active(userId: string): void {
    const now = this.clock();
    const last = this.marks(userId).active_at;
    if (now <= last) return;
    this.atomic(() => {
      if (now - last <= ACTIVE_GAP_MS) this.add(userId, "active_ms", last, now);
      this.db
        .prepare(
          `INSERT INTO usage_marks (user_id, active_at) VALUES (?, ?)
           ON CONFLICT (user_id) DO UPDATE SET active_at = excluded.active_at`,
        )
        .run(userId, now);
    });
  }

  /**
   * Adds the signed-in time since it was last settled, up to now. `sessions` are all of the user's
   * that are still in the database, also those that ended meanwhile: when each began and ends.
   */
  settle(userId: string, sessions: readonly { from: number; to: number }[]): void {
    const now = this.clock();
    let done = this.marks(userId).signed_until;
    if (now <= done) return;
    const spans = sessions.map((s) => ({ from: s.from, to: Math.min(s.to, now) })).sort((a, b) => a.from - b.from);
    this.atomic(() => {
      for (const { from, to } of spans) {
        if (to <= done) continue;
        this.add(userId, "signed_ms", Math.max(from, done), to);
        done = to;
      }
      this.db
        .prepare(
          `INSERT INTO usage_marks (user_id, signed_until) VALUES (?, ?)
           ON CONFLICT (user_id) DO UPDATE SET signed_until = excluded.signed_until`,
        )
        .run(userId, now);
    });
  }

  /** Active time in total, and the first day any was counted (today if there is none yet), for Stoa. */
  activeTotal(userId: string): { ms: number; since: string } {
    const r = this.db
      .prepare("SELECT SUM(active_ms) AS ms, MIN(day) AS since FROM usage_days WHERE user_id = ? AND active_ms > 0")
      .get(userId) as { ms: number | null; since: string | null };
    return { ms: r.ms ?? 0, since: r.since ?? dayAt(this.clock(), this.timeZone) };
  }

  /** The sums for the main screen. Settle first. */
  summary(userId: string): (Omit<Period, "from" | "to"> & UsageSum)[] {
    const sum = (from: string, to: string) =>
      this.db
        .prepare(
          `SELECT COALESCE(SUM(signed_ms), 0) AS signedMs, COALESCE(SUM(active_ms), 0) AS activeMs, MIN(day) AS first
           FROM usage_days WHERE user_id = ? AND day BETWEEN ? AND ?`,
        )
        .get(userId, from, to) as unknown as UsageSum & { first: string | null };
    const today = dayAt(this.clock(), this.timeZone);
    const total = sum("", "9999-12-31");
    return [
      ...periods(today).map((p) => {
        const { signedMs, activeMs } = sum(p.from, p.to);
        return { label: p.label, shown: p.shown, since: p.since, signedMs, activeMs };
      }),
      {
        label: "Total",
        shown: total.first ?? today,
        since: true,
        signedMs: total.signedMs,
        activeMs: total.activeMs,
      },
    ];
  }
}
