// Sessions: one row per signed-in browser. The cookie holds a random token; the database holds
// only its SHA-256, so a copy of the database can't be used to sign in.
import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { DEFAULT_TIME_ZONE, addMonths, billingDay, type BillingDay } from "./billing.ts";
import { Usage } from "./usage.ts";
import { toUser, type User } from "./users.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

// The owner's rules (2026-12-06, changed 2026-12-31). The two kinds differ in how long they may go
// unused, in how long they last at most and in whether closing the browser ends them.
/** "Keep me signed in" unticked: the session ends after this long unused, and after SHORT_MAX at the latest. */
export const SHORT_IDLE_MS = 12 * HOUR;
export const SHORT_MAX_MS = 3 * DAY;
/** "Keep me signed in" ticked: the session ends after this long unused, and at longEnd() at the latest. */
export const LONG_IDLE_MS = 48 * HOUR;
/** The hour of the day a kept session ends at the latest: at night, so that it never cuts into the day. */
const LONG_END_HOUR = 4;
/** How long the password re-entered for the admin panel counts. */
export const SUDO_MS = 15 * 60_000;
// Use is written down at most this often, so most requests don't write to the database.
const TOUCH_INTERVAL_MS = 60_000;

export interface Session {
  id: string;
  userId: string;
  csrf: string;
  remember: boolean;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  sudoUntil: number;
  userAgent: string;
  ip: string;
}

interface Row {
  token_hash: string;
  id: string;
  user_id: string;
  csrf: string;
  remember: number;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  sudo_until: number;
  user_agent: string;
  ip: string;
}

function toSession(r: Row): Session {
  return {
    id: r.id,
    userId: r.user_id,
    csrf: r.csrf,
    remember: r.remember === 1,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
    expiresAt: r.expires_at,
    sudoUntil: r.sudo_until,
    userAgent: r.user_agent,
    ip: r.ip,
  };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

const idleMs = (s: Pick<Session, "remember">) => (s.remember ? LONG_IDLE_MS : SHORT_IDLE_MS);

/**
 * The day a session kept since `from` ends: two weeks later in the first half of a month, and the
 * matching day of the next month in the second half. Signing in again on that day, month after
 * month, falls on the same two days: 5, 19, 5, 19… The 29th to the 31st lead to the 15th.
 */
export function longEndDay({ month, day }: BillingDay): BillingDay {
  if (day <= 14) return { month, day: day + 14 };
  return { month: addMonths(month, 1), day: Math.min(day - 14, 15) };
}

/** When a session kept since `now` ends at the latest: at 04:00 of that day in `timeZone`, 13 to 17 days on. */
export function longEnd(now: number, timeZone: string): number {
  const { month, day } = longEndDay(billingDay(now, timeZone));
  const [year = 0, m = 1] = month.split("-").map(Number);
  const wanted = Date.UTC(year, m - 1, day, LONG_END_HOUR);
  // The zone's clock at a moment, as if it were UTC's; the difference is its offset that day.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(wanted));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const shown = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
  return wanted - (shown - wanted);
}

/** When the session ends unless it is used again. */
export function endsAt(s: Session): number {
  return Math.min(s.lastSeenAt + idleMs(s), s.expiresAt);
}

export class Sessions {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  private readonly timeZone: string;
  private readonly usage: Usage;

  constructor(db: DatabaseSync, clock: () => number = Date.now, timeZone: string = DEFAULT_TIME_ZONE) {
    this.db = db;
    this.clock = clock;
    this.timeZone = timeZone;
    this.usage = new Usage(db, clock, timeZone);
  }

  create(userId: string, remember: boolean, userAgent: string, ip: string): { token: string; session: Session } {
    const token = randomBytes(32).toString("base64url");
    const now = this.clock();
    const session: Session = {
      id: randomBytes(9).toString("base64url"),
      userId,
      csrf: randomBytes(24).toString("base64url"),
      remember,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: remember ? longEnd(now, this.timeZone) : now + SHORT_MAX_MS,
      sudoUntil: 0,
      userAgent: userAgent.slice(0, 300),
      ip,
    };
    this.db
      .prepare(
        `INSERT INTO sessions (token_hash, id, user_id, csrf, remember, created_at, last_seen_at, expires_at, user_agent, ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        hashToken(token),
        session.id,
        userId,
        session.csrf,
        remember ? 1 : 0,
        now,
        now,
        session.expiresAt,
        session.userAgent,
        ip,
      );
    this.usage.active(userId);
    return { token, session };
  }

  /** The live session for this cookie value and its user, or null. An ended session is deleted. */
  get(token: string | undefined): { session: Session; user: User } | null {
    if (!token) return null;
    const r = this.db
      .prepare(
        `SELECT s.*, u.id AS u_id, u.username, u.name, u.email, u.email_confirmed_at, u.password_hash, u.tier,
                u.country, u.currency, u.created_at AS u_created_at
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      )
      .get(hashToken(token)) as
      | (Row & {
          u_id: string;
          username: string;
          name: string;
          email: string;
          email_confirmed_at: number | null;
          password_hash: string | null;
          tier: User["tier"];
          country: string | null;
          currency: string | null;
          u_created_at: number;
        })
      | undefined;
    if (!r) return null;
    const session = toSession(r);
    if (endsAt(session) <= this.clock()) {
      this.settle(session.userId);
      this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(r.token_hash);
      return null;
    }
    const user = toUser({ ...r, id: r.u_id, created_at: r.u_created_at });
    return { session, user };
  }

  /** Records that the session was used, which restarts its idle clock. */
  touch(session: Session): void {
    const now = this.clock();
    if (now - session.lastSeenAt < TOUCH_INTERVAL_MS) return;
    this.db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(now, session.id);
    session.lastSeenAt = now;
    this.usage.active(session.userId);
  }

  /** Counts the user's signed-in time up to now. Needed before any of their sessions is deleted. */
  private settle(userId: string): void {
    const rows = this.db.prepare("SELECT * FROM sessions WHERE user_id = ?").all(userId) as unknown as Row[];
    this.usage.settle(
      userId,
      rows.map(toSession).map((s) => ({ from: s.createdAt, to: endsAt(s) })),
    );
  }

  /** How long the user was signed in and active, for the main screen. */
  usageSummary(userId: string): ReturnType<Usage["summary"]> {
    this.settle(userId);
    return this.usage.summary(userId);
  }

  /** The user's active time in total, and since when it is counted. */
  activeTotal(userId: string): ReturnType<Usage["activeTotal"]> {
    return this.usage.activeTotal(userId);
  }

  /** Opens the admin panel for SUDO_MS, after the password was entered again. */
  grantSudo(session: Session): void {
    session.sudoUntil = this.clock() + SUDO_MS;
    this.db.prepare("UPDATE sessions SET sudo_until = ? WHERE id = ?").run(session.sudoUntil, session.id);
  }

  inSudo(session: Session): boolean {
    return session.sudoUntil > this.clock();
  }

  forUser(userId: string): Session[] {
    const now = this.clock();
    return (
      this.db
        .prepare("SELECT * FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC")
        .all(userId) as unknown as Row[]
    )
      .map(toSession)
      .filter((s) => endsAt(s) > now);
  }

  /** Ends one session by its cookie value. */
  end(token: string | undefined): void {
    if (!token) return;
    const hash = hashToken(token);
    const r = this.db.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").get(hash);
    if (!r) return;
    this.settle((r as { user_id: string }).user_id);
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
  }

  /** Ends one of a user's sessions by its public id. */
  endById(userId: string, id: string): boolean {
    this.settle(userId);
    return this.db.prepare("DELETE FROM sessions WHERE user_id = ? AND id = ?").run(userId, id).changes > 0;
  }

  /** Ends every session of a user, except the one with id `keepId`. Returns how many ended. */
  endAllForUser(userId: string, keepId?: string): number {
    this.settle(userId);
    return Number(
      this.db.prepare("DELETE FROM sessions WHERE user_id = ? AND id IS NOT ?").run(userId, keepId ?? null).changes,
    );
  }

  /** Deletes ended sessions. */
  sweep(): number {
    const now = this.clock();
    const ended = `expires_at <= ?1
             OR (remember = 1 AND last_seen_at + ?2 <= ?1)
             OR (remember = 0 AND last_seen_at + ?3 <= ?1)`;
    const users = this.db
      .prepare(`SELECT DISTINCT user_id FROM sessions WHERE ${ended}`)
      .all(now, LONG_IDLE_MS, SHORT_IDLE_MS) as { user_id: string }[];
    for (const u of users) this.settle(u.user_id);
    return Number(this.db.prepare(`DELETE FROM sessions WHERE ${ended}`).run(now, LONG_IDLE_MS, SHORT_IDLE_MS).changes);
  }
}

/** "Firefox on Windows", roughly, for the list of devices. */
export function describeDevice(userAgent: string): string {
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || "Unknown browser";
}
