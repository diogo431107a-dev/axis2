// The accounts: who they are, how to check them, and the rules for what a user may type.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { transaction } from "./db.ts";
import type { Tier } from "./tiers.ts";

export interface User {
  id: string;
  username: string;
  name: string;
  email: string;
  emailConfirmedAt: number | null;
  passwordHash: string | null;
  /** The plan in effect: the one given by an admin, or a higher one paid for in Draupnir. */
  tier: Tier;
  /** On the signed-in user: the plan an admin gave (users.tier), when tier is a paid one above it. */
  grantedTier?: Tier | undefined;
  /** ISO 3166-1 alpha-2 code, e.g. BR; null until given. */
  country: string | null;
  /** The currency they pay Draupnir in (BRL or USD), their own choice; null until chosen. */
  currency: string | null;
  createdAt: number;
}

interface Row {
  id: string;
  username: string;
  name: string;
  email: string;
  email_confirmed_at: number | null;
  password_hash: string | null;
  tier: Tier;
  country: string | null;
  currency: string | null;
  created_at: number;
}

export function toUser(r: Row): User {
  return {
    id: r.id,
    username: r.username,
    name: r.name,
    email: r.email,
    emailConfirmedAt: r.email_confirmed_at,
    passwordHash: r.password_hash,
    tier: r.tier,
    country: r.country,
    currency: r.currency,
    createdAt: r.created_at,
  };
}

export interface UserListEntry extends User {
  /** Last use of any of their sessions, or null if they have none. */
  lastSeenAt: number | null;
}

/** Unconfirmed accounts are deleted this long after registering. */
export const UNCONFIRMED_KEEP_MS = 7 * 24 * 60 * 60_000;

export class Users {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;

  constructor(db: DatabaseSync, clock: () => number = Date.now) {
    this.db = db;
    this.clock = clock;
  }

  byId(id: string): User | null {
    const r = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as Row | undefined;
    return r ? toUser(r) : null;
  }

  byUsername(username: string): User | null {
    const r = this.db.prepare("SELECT * FROM users WHERE username = ?").get(username.trim()) as Row | undefined;
    return r ? toUser(r) : null;
  }

  byEmail(email: string): User | null {
    const r = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.trim()) as Row | undefined;
    return r ? toUser(r) : null;
  }

  /** By username, or by email when it contains "@". */
  byLogin(login: string): User | null {
    return login.includes("@") ? this.byEmail(login) : this.byUsername(login);
  }

  create(input: {
    username: string;
    name: string;
    email: string;
    passwordHash: string | null;
    tier: Tier;
    confirmed: boolean;
    country?: string | null;
    currency?: string | null;
  }): User {
    const now = this.clock();
    const user: User = {
      id: randomUUID(),
      username: input.username.toLowerCase(),
      name: input.name,
      email: input.email,
      emailConfirmedAt: input.confirmed ? now : null,
      passwordHash: input.passwordHash,
      tier: input.tier,
      country: input.country ?? null,
      currency: input.currency ?? null,
      createdAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO users (id, username, name, email, email_confirmed_at, password_hash, tier, country, currency, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        user.username,
        user.name,
        user.email,
        user.emailConfirmedAt,
        user.passwordHash,
        user.tier,
        user.country,
        user.currency,
        user.createdAt,
      );
    return user;
  }

  setPasswordHash(id: string, hash: string): void {
    this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, id);
  }

  setName(id: string, name: string): void {
    this.db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, id);
  }

  setEmail(id: string, email: string): void {
    this.db.prepare("UPDATE users SET email = ?, email_confirmed_at = ? WHERE id = ?").run(email, this.clock(), id);
  }

  confirmEmail(id: string): void {
    this.db
      .prepare("UPDATE users SET email_confirmed_at = ? WHERE id = ? AND email_confirmed_at IS NULL")
      .run(this.clock(), id);
  }

  setCountry(id: string, country: string): void {
    this.db.prepare("UPDATE users SET country = ? WHERE id = ?").run(country, id);
  }

  setCurrency(id: string, currency: string): void {
    this.db.prepare("UPDATE users SET currency = ? WHERE id = ?").run(currency, id);
  }

  setTier(id: string, tier: Tier): void {
    this.db.prepare("UPDATE users SET tier = ? WHERE id = ?").run(tier, id);
  }

  /**
   * Deletes the account, its sessions and links. A confirmed account goes on the feed the modules
   * read (GET /internal/deleted), so they delete its data too. One that was never confirmed was
   * never signed in, so no module has anything of it.
   */
  delete(id: string): boolean {
    return transaction(this.db, () => {
      const user = this.byId(id);
      if (!user) return false;
      this.db.prepare("DELETE FROM users WHERE id = ?").run(id);
      if (user.emailConfirmedAt !== null) {
        this.db.prepare("INSERT INTO deleted_users (user_id, deleted_at) VALUES (?, ?)").run(id, this.clock());
      }
      return true;
    });
  }

  /** Deletes accounts whose email was never confirmed within UNCONFIRMED_KEEP_MS. Returns their usernames. */
  purgeUnconfirmed(): string[] {
    const cutoff = this.clock() - UNCONFIRMED_KEEP_MS;
    const rows = this.db
      .prepare("DELETE FROM users WHERE email_confirmed_at IS NULL AND created_at < ? RETURNING username")
      .all(cutoff) as { username: string }[];
    return rows.map((r) => r.username);
  }

  list(search = ""): UserListEntry[] {
    const like = `%${search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = this.db
      .prepare(
        `SELECT u.*, (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at
         FROM users u
         WHERE u.username LIKE ?1 ESCAPE '\\' OR u.name LIKE ?1 ESCAPE '\\' OR u.email LIKE ?1 ESCAPE '\\'
         ORDER BY u.username`,
      )
      .all(like) as unknown as (Row & { last_seen_at: number | null })[];
    return rows.map((r) => ({ ...toUser(r), lastSeenAt: r.last_seen_at }));
  }

  admins(): User[] {
    return (
      this.db.prepare("SELECT * FROM users WHERE tier = 'admin' ORDER BY username").all() as unknown as Row[]
    ).map(toUser);
  }

  /** Deleted accounts after `seq`, oldest first, for the modules. */
  deletedSince(seq: number, limit = 1000): { seq: number; id: string; deletedAt: number }[] {
    return (
      this.db
        .prepare("SELECT seq, user_id, deleted_at FROM deleted_users WHERE seq > ? ORDER BY seq LIMIT ?")
        .all(seq, limit) as { seq: number; user_id: string; deleted_at: number }[]
    ).map((r) => ({ seq: r.seq, id: r.user_id, deletedAt: r.deleted_at }));
  }
}

// ---- What a user may type -------------------------------------------------------------------

/** Names nobody may register, to avoid look-alikes of the staff and the system. */
const RESERVED = new Set([
  "admin",
  "administrator",
  "root",
  "axis",
  "axis2",
  "accounts",
  "account",
  "support",
  "help",
  "system",
  "server",
  "staff",
  "moderator",
  "mod",
  "owner",
  "postmaster",
  "webmaster",
  "hostmaster",
  "abuse",
  "security",
  "noreply",
  "no-reply",
  "mailer-daemon",
  "info",
  "contact",
  "heimdall",
  "heimdall",
  "deleted",
  "unknown",
  "null",
  "undefined",
]);

/** An error message for the username, or null if it is acceptable. */
export function usernameProblem(username: string, { allowReserved = false } = {}): string | null {
  if (username.length < 3 || username.length > 32) return "A username has 3 to 32 characters.";
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return "A username may only use lower-case letters a–z, digits, dots, dashes and underscores.";
  }
  if (!/^[a-z0-9]/.test(username) || !/[a-z0-9]$/.test(username)) {
    return "A username starts and ends with a letter or a digit.";
  }
  if (!allowReserved && RESERVED.has(username)) return "That username is reserved. Please choose another.";
  return null;
}

// Control characters and the invisible ones that can disguise a name.
// oxlint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁤﻿]/;

export function nameProblem(name: string): string | null {
  if (name.length < 1) return "Please give a name.";
  if (name.length > 60) return "A name has at most 60 characters.";
  if (INVISIBLE.test(name)) return "The name has characters that can't be shown.";
  return null;
}

export function emailProblem(email: string): string | null {
  // No punctuation that means something around an address in a mail: what is stored is what is mailed.
  if (email.length > 254 || !/^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/.test(email))
    return "That doesn't look like an email address.";
  if (INVISIBLE.test(email)) return "The email address has characters that can't be used.";
  return null;
}

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 256;

export function passwordProblem(password: string, username: string): string | null {
  if (password.length < PASSWORD_MIN) return `A password has at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `A password has at most ${PASSWORD_MAX} characters.`;
  if (username && password.toLowerCase().includes(username.toLowerCase())) {
    return "The password can't contain the username.";
  }
  return null;
}
