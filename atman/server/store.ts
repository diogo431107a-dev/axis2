// Atman's database: one document per user, holding their whole GTD system (workspaces, lists,
// projects, agendas, reference, horizons and reviews) as JSON, with a revision number so two tabs
// never overwrite each other's changes unseen. Mail sent to gtd@ waits in its own table until the
// user's page has put it in their Inbox.
//
// One SQLite file in the default rollback-journal mode (no WAL), so a backup is that one file.
// Every time is a Unix time in milliseconds (INTEGER).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** systemd sets STATE_DIRECTORY (/var/lib/axis2-atman); locally it falls back to ./data. */
export function defaultDbFile(): string {
  return join(process.env.STATE_DIRECTORY ?? "data", "atman.db");
}

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1
  (db) => {
    db.exec(`
      CREATE TABLE docs (
        user_id    TEXT PRIMARY KEY,   -- Heimdall's id for the user, never the username
        rev        INTEGER NOT NULL,   -- goes up by one with every save
        data       TEXT NOT NULL,      -- the whole system, as JSON
        updated_at INTEGER NOT NULL
      );

      -- Small values Atman keeps for itself, e.g. the last deleted-users seq handled.
      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  },
  // v2: mail sent to gtd@, waiting for the user's page to put it in their Inbox.
  (db) => {
    db.exec(`
      CREATE TABLE mail (
        id          TEXT PRIMARY KEY,  -- the Inbox item's id once the page adds it ("m-…")
        user_id     TEXT NOT NULL,     -- Heimdall's id for the sender
        title       TEXT NOT NULL,     -- the subject, #tags still in it: the page picks the workspace
        note        TEXT NOT NULL,     -- the body as plain text
        received_at INTEGER NOT NULL
      );
      CREATE INDEX mail_user ON mail (user_id, received_at);
    `);
  },
];

/** Opens (and creates or upgrades) the database. ":memory:" gives a throwaway one, for tests. */
export function openDb(file: string = defaultDbFile()): DatabaseSync {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 5000;");
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  for (let v = version; v < migrations.length; v++) {
    db.exec("BEGIN");
    try {
      migrations[v]!(db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return db;
}

export interface Doc {
  /** 0 for a user who has never saved anything. */
  rev: number;
  /** The JSON text, or null for a user who has never saved anything. */
  data: string | null;
}

export type PutResult = { ok: true; rev: number } | { ok: false; current: Doc };

/** The most mails waiting for one user's page; more are dropped until the page takes some. */
export const MAX_PENDING_MAIL = 200;

/** A mail sent to gtd@, waiting to become an Inbox item. */
export interface PendingMail {
  id: string;
  title: string;
  note: string;
  receivedAt: number;
}

export class Store {
  readonly db: DatabaseSync;
  private readonly now: () => number;

  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  get(userId: string): Doc {
    const row = this.db.prepare("SELECT rev, data FROM docs WHERE user_id = ?").get(userId) as
      { rev: number; data: string } | undefined;
    return row ? { rev: row.rev, data: row.data } : { rev: 0, data: null };
  }

  /**
   * Saves `data` if the stored revision is still `rev` (the one the browser last saw), and returns
   * the new revision. Otherwise saves nothing and returns what is stored now.
   */
  put(userId: string, rev: number, data: string): PutResult {
    return this.transaction(() => {
      const current = this.get(userId);
      if (current.rev !== rev) return { ok: false, current };
      const next = rev + 1;
      this.db
        .prepare(
          `INSERT INTO docs (user_id, rev, data, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at`,
        )
        .run(userId, next, data, this.now());
      return { ok: true, rev: next };
    });
  }

  /** Saves `data` whatever the stored revision (an import), and returns the new revision. */
  replace(userId: string, data: string): number {
    return this.transaction(() => {
      const next = this.get(userId).rev + 1;
      this.db
        .prepare(
          `INSERT INTO docs (user_id, rev, data, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at`,
        )
        .run(userId, next, data, this.now());
      return next;
    });
  }

  /**
   * Keeps a mail for the user's page. Returns "added", "known" when that id is already waiting (the
   * same mail read twice), or "full" when MAX_PENDING_MAIL are waiting already.
   */
  addMail(userId: string, mail: { id: string; title: string; note: string }): "added" | "known" | "full" {
    return this.transaction(() => {
      if (this.db.prepare("SELECT 1 FROM mail WHERE id = ?").get(mail.id)) return "known";
      const { n } = this.db.prepare("SELECT count(*) AS n FROM mail WHERE user_id = ?").get(userId) as { n: number };
      if (n >= MAX_PENDING_MAIL) return "full";
      this.db
        .prepare("INSERT INTO mail (id, user_id, title, note, received_at) VALUES (?, ?, ?, ?, ?)")
        .run(mail.id, userId, mail.title, mail.note, this.now());
      return "added";
    });
  }

  /** The user's waiting mail, oldest first. */
  pendingMail(userId: string): PendingMail[] {
    return (
      this.db
        .prepare("SELECT id, title, note, received_at FROM mail WHERE user_id = ? ORDER BY received_at, id")
        .all(userId) as { id: string; title: string; note: string; received_at: number }[]
    ).map((r) => ({ id: r.id, title: r.title, note: r.note, receivedAt: r.received_at }));
  }

  /** Forgets the user's waiting mail whose ids are among `itemIds`: their system holds them now. */
  ackMail(userId: string, itemIds: Iterable<string>): void {
    const ids = new Set(itemIds);
    const waiting = this.db.prepare("SELECT id FROM mail WHERE user_id = ?").all(userId) as { id: string }[];
    const done = waiting.filter((r) => ids.has(r.id));
    if (!done.length) return;
    this.transaction(() => {
      const del = this.db.prepare("DELETE FROM mail WHERE id = ? AND user_id = ?");
      for (const r of done) del.run(r.id, userId);
    });
  }

  /** The last seq of Heimdall's deleted-users feed that was handled (0 at first). */
  lastDeletedSeq(): number {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'deleted_seq'").get() as
      { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  /**
   * Deletes everything of users deleted in Heimdall, and remembers `seq`, in one transaction.
   * The only place Atman deletes a user's data.
   */
  deleteOwners(ids: string[], seq: number): void {
    this.transaction(() => {
      const del = this.db.prepare("DELETE FROM docs WHERE user_id = ?");
      const delMail = this.db.prepare("DELETE FROM mail WHERE user_id = ?");
      for (const id of ids) {
        del.run(id);
        delMail.run(id);
      }
      this.db
        .prepare(
          "INSERT INTO meta (key, value) VALUES ('deleted_seq', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        )
        .run(String(seq));
    });
  }
}
