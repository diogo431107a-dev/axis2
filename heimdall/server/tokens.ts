// The links sent by email: confirm an address, reset a password, confirm a new address. Each
// works once and only until it expires. Only a hash of the token is stored.
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { hashToken } from "./sessions.ts";

export type Purpose = "confirm" | "reset" | "email";

export const CONFIRM_TTL_MS = 24 * 60 * 60_000;
export const RESET_TTL_MS = 60 * 60_000;
/** A new user made by an admin sets their password through a reset link; it lasts longer. */
export const WELCOME_TTL_MS = 7 * 24 * 60 * 60_000;
export const EMAIL_CHANGE_TTL_MS = 24 * 60 * 60_000;

export class Tokens {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;

  constructor(db: DatabaseSync, clock: () => number = Date.now) {
    this.db = db;
    this.clock = clock;
  }

  /** A new token. Earlier tokens of the same user and purpose stop working. */
  create(userId: string, purpose: Purpose, ttlMs: number, newEmail: string | null = null): string {
    const token = randomBytes(32).toString("base64url");
    const now = this.clock();
    this.db.prepare("DELETE FROM email_tokens WHERE user_id = ? AND purpose = ?").run(userId, purpose);
    this.db
      .prepare(
        "INSERT INTO email_tokens (token_hash, user_id, purpose, new_email, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(hashToken(token), userId, purpose, newEmail, now, now + ttlMs);
    return token;
  }

  /** Whether the token is valid, without using it up (to show the page a link opens). */
  peek(token: string, purpose: Purpose): { userId: string; newEmail: string | null } | null {
    const r = this.db
      .prepare("SELECT user_id, new_email, expires_at FROM email_tokens WHERE token_hash = ? AND purpose = ?")
      .get(hashToken(token), purpose) as { user_id: string; new_email: string | null; expires_at: number } | undefined;
    if (!r || r.expires_at <= this.clock()) return null;
    return { userId: r.user_id, newEmail: r.new_email };
  }

  /** Uses the token up. Returns what it was for, or null if it is unknown, used or expired. */
  consume(token: string, purpose: Purpose): { userId: string; newEmail: string | null } | null {
    const r = this.db
      .prepare("DELETE FROM email_tokens WHERE token_hash = ? AND purpose = ? RETURNING user_id, new_email, expires_at")
      .get(hashToken(token), purpose) as { user_id: string; new_email: string | null; expires_at: number } | undefined;
    if (!r || r.expires_at <= this.clock()) return null;
    return { userId: r.user_id, newEmail: r.new_email };
  }

  /** Makes the links of these kinds already sent to the user stop working. Returns how many did. */
  cancel(userId: string, ...purposes: Purpose[]): number {
    const stmt = this.db.prepare("DELETE FROM email_tokens WHERE user_id = ? AND purpose = ?");
    return purposes.reduce((n, purpose) => n + Number(stmt.run(userId, purpose).changes), 0);
  }

  sweep(): void {
    this.db.prepare("DELETE FROM email_tokens WHERE expires_at <= ?").run(this.clock());
  }
}
