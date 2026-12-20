// Loggbok's database: every user's notes, and a few values of its own. One SQLite file.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-loggbok), keeping notes outside the app and private
// to the service; locally it falls back to ./data.
const STATE_DIR = process.env.STATE_DIRECTORY ?? "data";
export const DB_FILE = join(STATE_DIR, "notes.db");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1: notes, each owned by a Heimdall user, and Loggbok's own values (the last deleted-users
  // seq handled).
  (db) => {
    db.exec(`
      CREATE TABLE notes (
        id         TEXT PRIMARY KEY,
        owner      TEXT NOT NULL,  -- Heimdall's id for the user
        title      TEXT NOT NULL DEFAULT '',
        content    TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX notes_owner_updated ON notes (owner, updated_at DESC);

      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  },
  // v2: sharing. The people a note is shared with, by Heimdall id, each to read it or also to
  // change it. A share goes with its note.
  (db) => {
    db.exec(`
      CREATE TABLE note_shares (
        note_id    TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        username   TEXT NOT NULL,  -- Heimdall's id for the person it's shared with
        permission TEXT NOT NULL CHECK (permission IN ('read', 'write')),
        created_at TEXT NOT NULL,
        PRIMARY KEY (note_id, username)
      );
      CREATE INDEX note_shares_username ON note_shares (username);
    `);
  },
  // v3: note_shares.username becomes person. It always held Heimdall's id for the person, never a
  // username; the old name invited storing one.
  (db) => {
    db.exec(`
      ALTER TABLE note_shares RENAME COLUMN username TO person;
      DROP INDEX note_shares_username;
      CREATE INDEX note_shares_person ON note_shares (person);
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
