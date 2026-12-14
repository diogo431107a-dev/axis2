import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { lastDayOf } from "../shared/days.ts";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-urd), keeping the sessions outside the app and private
// to the service; locally it falls back to ./data.
export const DB_FILE = join(process.env.STATE_DIRECTORY ?? "data", "urd.db");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1: projects, their estimates, sessions and their tags. Times that are summed are whole
  // seconds since 1970 (INTEGER), so a total is a plain sum.
  (db) => {
    db.exec(`
      CREATE TABLE projects (
        id          TEXT PRIMARY KEY,
        owner       TEXT NOT NULL,                    -- Heimdall 2 user id
        name        TEXT NOT NULL,
        estimate_s  INTEGER,                          -- seconds; NULL = no estimate
        archived_at TEXT,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
      CREATE UNIQUE INDEX projects_owner_name ON projects (owner, name COLLATE NOCASE);
      CREATE TABLE estimate_changes (
        id         INTEGER PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        at         INTEGER NOT NULL,
        from_s     INTEGER,
        to_s       INTEGER
      );
      CREATE INDEX estimate_changes_project ON estimate_changes (project_id, id);
      CREATE TABLE sessions (
        id         TEXT PRIMARY KEY,
        owner      TEXT NOT NULL,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        started_at INTEGER NOT NULL,
        ended_at   INTEGER,                           -- NULL while it runs
        cutoff_at  INTEGER NOT NULL,                  -- when it stops by itself (see shared/cutoff.ts)
        zone       TEXT NOT NULL,                     -- IANA zone it was started in
        day        TEXT NOT NULL,                     -- YYYY-MM-DD it started there: its time counts for it
        stop       TEXT CHECK (stop IN ('manual', 'auto')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX sessions_owner_day ON sessions (owner, day);
      CREATE INDEX sessions_project_day ON sessions (project_id, day);
      -- At most one running session per user.
      CREATE UNIQUE INDEX sessions_running ON sessions (owner) WHERE ended_at IS NULL;
      CREATE TABLE session_tags (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        position   INTEGER NOT NULL,
        tag        TEXT NOT NULL,                     -- lower case, without #
        PRIMARY KEY (session_id, tag)
      ) WITHOUT ROWID;
    `);
  },
  // v2: no automatic stop. A session runs until it is stopped, so cutoff_at goes; its time is split
  // at each local midnight (shared/days.ts), and end_day, the last day it has time in, finds the
  // sessions of a day without working the split out for every one. Sessions that stopped by
  // themselves before keep their stop ('auto').
  (db) => {
    db.exec(`
      ALTER TABLE sessions DROP COLUMN cutoff_at;
      ALTER TABLE sessions ADD COLUMN end_day TEXT;     -- NULL while it runs
      CREATE INDEX sessions_owner_end_day ON sessions (owner, end_day);
    `);
    const ended = db
      .prepare("SELECT id, started_at, ended_at, zone FROM sessions WHERE ended_at IS NOT NULL")
      .all() as {
      id: string;
      started_at: number;
      ended_at: number;
      zone: string;
    }[];
    const setEndDay = db.prepare("UPDATE sessions SET end_day = ? WHERE id = ?");
    for (const s of ended) setEndDay.run(lastDayOf(s.started_at * 1000, s.ended_at * 1000, s.zone), s.id);
  },
  // v3: tasks. A session's task is a name, in its project or without one; the sessions with the same
  // project and task (ignoring case) are that task.
  (db) => {
    db.exec(`
      ALTER TABLE sessions ADD COLUMN task TEXT;        -- NULL = no task
      CREATE INDEX sessions_task ON sessions (owner, project_id, task COLLATE NOCASE);
    `);
  },
  // v4: small values of the module's own. 'deleted_seq': the last Heimdall 2 user deletion handled.
  (db) => {
    db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL)");
  },
];

/**
 * Opens (creating if needed) the database at `file`, or ":memory:", at the latest schema; or, for
 * the tests of a migration, at an older `version`.
 */
export function openDatabase(file: string, version = migrations.length): DatabaseSync {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON");
  // Overwrite deleted rows with zeros instead of leaving them in free pages. The journal mode stays
  // the default: one file, nothing beside it to forget in a backup.
  db.exec("PRAGMA secure_delete = ON");

  const { user_version: current } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = current; v < version; v++) {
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
