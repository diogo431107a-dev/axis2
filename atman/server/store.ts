// Atman's database: one document per user, holding their whole GTD system (workspaces, lists,
// projects, agendas, reference, horizons and reviews) as JSON, with a revision number so two tabs
// never overwrite each other's changes unseen. Mail sent to gtd@ waits in its own table until the
// user's page has put it in their Inbox. Cultivation points (points.ts) are kept as one row per
// event, scored as each save goes in.
//
// One SQLite file in the default rollback-journal mode (no WAL), so a backup is that one file.
// Every time is a Unix time in milliseconds (INTEGER).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { award, KINDS, type Candidate, type Kind, type Ledger, type PointEvent, type Stage } from "./points.ts";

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
  // v3: cultivation points, one row per event a save earned (see points.ts).
  (db) => {
    db.exec(`
      CREATE TABLE points (
        user_id TEXT NOT NULL,     -- Heimdall's id for the user
        day     TEXT NOT NULL,     -- the user's own day, YYYY-MM-DD
        at      INTEGER NOT NULL,
        stage   TEXT NOT NULL,     -- capture, clarify, organize, reflect, engage
        kind    TEXT NOT NULL,     -- capture, clarify, organize, review, zero, step, done, project
        key     TEXT NOT NULL,     -- what earned it: each key earns once ("done:<item id>")
        pts     INTEGER NOT NULL   -- 0 when over a limit: still counted in the statistics
      );
      CREATE UNIQUE INDEX points_key ON points (user_id, key);
      CREATE INDEX points_day ON points (user_id, day, kind);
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

export type PutResult = { ok: true; rev: number; points?: PointEvent[] } | { ok: false; current: Doc };

/** What a save may have earned, from the stored JSON (null before the first save). */
export type Scorer = (prevData: string | null) => Candidate[];

/** One kind of point event on one day: how many, and the points they earned. */
export interface PointDay {
  day: string;
  stage: Stage;
  kind: Kind;
  n: number;
  pts: number;
}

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
   * the new revision. Otherwise saves nothing and returns what is stored now. With `score`, the
   * points the save earned on `day` are recorded in the same transaction, and returned.
   */
  put(userId: string, rev: number, data: string, score?: { day: string; scorer: Scorer }): PutResult {
    return this.transaction(() => {
      const current = this.get(userId);
      if (current.rev !== rev) return { ok: false, current };
      const next = rev + 1;
      const points = score ? this.addPoints(userId, score.day, score.scorer(current.data)) : undefined;
      this.db
        .prepare(
          `INSERT INTO docs (user_id, rev, data, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at`,
        )
        .run(userId, next, data, this.now());
      return points ? { ok: true, rev: next, points } : { ok: true, rev: next };
    });
  }

  /** Records what the candidates earn, after each kind's limits. Call inside a transaction. */
  private addPoints(userId: string, day: string, cands: Candidate[]): PointEvent[] {
    if (!cands.length) return [];
    const count = this.db.prepare(
      "SELECT count(*) AS n FROM points WHERE user_id = ? AND kind = ? AND day >= ? AND day <= ?",
    );
    const has = this.db.prepare("SELECT 1 FROM points WHERE user_id = ? AND key = ?");
    const ledger: Ledger = {
      count: (kind, since) => (count.get(userId, kind, since, day) as { n: number }).n,
      has: (key) => has.get(userId, key) !== undefined,
    };
    const events = award(cands, ledger, day);
    const ins = this.db.prepare(
      "INSERT OR IGNORE INTO points (user_id, day, at, stage, kind, key, pts) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    const at = this.now();
    for (const e of events) ins.run(userId, day, at, e.stage, e.kind, e.key, e.pts);
    return events;
  }

  /** The user's point events from `fromDay` on (all of them by default), grouped by day and kind. */
  pointsByDay(userId: string, fromDay = "0000-00-00"): PointDay[] {
    const rows = this.db
      .prepare(
        `SELECT day, kind, count(*) AS n, sum(pts) AS pts FROM points
         WHERE user_id = ? AND day >= ? GROUP BY day, kind ORDER BY day, kind`,
      )
      .all(userId, fromDay) as { day: string; kind: string; n: number; pts: number }[];
    return rows.flatMap((r) =>
      r.kind in KINDS
        ? [{ day: r.day, stage: KINDS[r.kind as Kind].stage, kind: r.kind as Kind, n: r.n, pts: r.pts }]
        : [],
    );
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
      const delPoints = this.db.prepare("DELETE FROM points WHERE user_id = ?");
      for (const id of ids) {
        del.run(id);
        delMail.run(id);
        delPoints.run(id);
      }
      this.db
        .prepare(
          "INSERT INTO meta (key, value) VALUES ('deleted_seq', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        )
        .run(String(seq));
    });
  }
}
