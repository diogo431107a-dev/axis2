// Skalds's database: the authors, their posts, and a few values of its own. One SQLite file.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-skalds); locally it falls back to ./data.
const STATE_DIR = process.env.STATE_DIRECTORY ?? "data";
export const DB_FILE = join(STATE_DIR, "skalds.db");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1: authors and posts.
  (db) => {
    db.exec(`
      -- An author's byline is their Heimdall display name at their first post, kept as it was
      -- (the owner's choice). key is public, in ?by=, so Heimdall ids never show. heimdall_id
      -- becomes NULL when the account is deleted in Heimdall: the posts stay, under the name.
      CREATE TABLE authors (
        key         TEXT PRIMARY KEY,
        heimdall_id TEXT UNIQUE,
        name        TEXT NOT NULL,
        created_at  TEXT NOT NULL
      );

      -- deleted_at: deleted, and can be brought back for a few minutes; purged a day later.
      CREATE TABLE posts (
        id          TEXT PRIMARY KEY,
        slug        TEXT NOT NULL UNIQUE,
        author_key  TEXT NOT NULL REFERENCES authors(key),
        title       TEXT NOT NULL,
        tag         TEXT NOT NULL,
        body        TEXT NOT NULL,
        pal         INTEGER NOT NULL,
        seed        INTEGER NOT NULL,
        created_at  TEXT NOT NULL,
        updated_at  TEXT,
        deleted_at  TEXT
      );
      CREATE INDEX posts_live ON posts (deleted_at, created_at DESC);
      CREATE INDEX posts_author ON posts (author_key, created_at DESC);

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
