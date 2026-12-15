// Hermod's database: every user's letters, and a few values of its own. One SQLite file.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-hermod), keeping letters outside the app and
// private to the service; locally it falls back to ./data.
const STATE_DIR = process.env.STATE_DIRECTORY ?? "data";
export const DB_FILE = join(STATE_DIR, "hermod.db");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1: letters, each owned by a Heimdall user, and Hermod's own values (the last deleted-users
  // seq handled).
  (db) => {
    db.exec(`
      CREATE TABLE letters (
        id          TEXT PRIMARY KEY,
        owner       TEXT NOT NULL,  -- Heimdall's id for the user; never their email
        subject     TEXT NOT NULL DEFAULT '',
        body        TEXT NOT NULL DEFAULT '',
        deliver_on  TEXT NOT NULL,  -- YYYY-MM-DD; sent at SEND_TIME, server time
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        sent_at     TEXT,           -- null until it went out
        attempts    INTEGER NOT NULL DEFAULT 0,
        next_try_at TEXT,           -- after a failed attempt: not before then
        last_error  TEXT
      );
      CREATE INDEX letters_owner ON letters (owner, deliver_on);
      CREATE INDEX letters_due ON letters (deliver_on) WHERE sent_at IS NULL;

      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  },
];

/** Opens (creating if needed) the database at `file` and brings its schema up to date. */
export function openDatabase(file: string = DB_FILE): DatabaseSync {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");
  const { user_version: current } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = current; v < migrations.length; v++) {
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
