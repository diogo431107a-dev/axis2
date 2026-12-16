// Runar's database: the pages, every revision of them, who wrote them, and the wiki links between
// them. One SQLite file.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-runar); locally it falls back to ./data.
const STATE_DIR = process.env.STATE_DIRECTORY ?? "data";
export const DB_FILE = join(STATE_DIR, "runar.db");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1: authors, pages, revisions, links.
  (db) => {
    db.exec(`
      -- An author's name is their Heimdall display name at their first edit, kept as it was (the
      -- owner's choice). heimdall_id becomes NULL when the account is deleted in Heimdall: the
      -- revisions stay, under the name.
      CREATE TABLE authors (
        key         TEXT PRIMARY KEY,
        heimdall_id TEXT UNIQUE,
        name        TEXT NOT NULL,
        created_at  TEXT NOT NULL
      );

      -- slug is the page's address, fixed when it is made; the title may change. rev is the number
      -- of its current revision. deleted_at: deleted by an admin, and can be brought back for 30
      -- days; then it is purged with its history.
      CREATE TABLE pages (
        slug        TEXT PRIMARY KEY,
        title       TEXT NOT NULL,
        rev         INTEGER NOT NULL,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        deleted_at  TEXT,
        deleted_by  TEXT REFERENCES authors(key)
      );
      CREATE INDEX pages_updated ON pages (deleted_at, updated_at DESC);

      -- Every version ever saved, 1, 2, 3… per page. The newest is the page's text.
      CREATE TABLE revisions (
        page_slug   TEXT NOT NULL REFERENCES pages(slug) ON DELETE CASCADE,
        n           INTEGER NOT NULL,
        title       TEXT NOT NULL,
        body        TEXT NOT NULL,
        summary     TEXT NOT NULL DEFAULT '',
        author_key  TEXT NOT NULL REFERENCES authors(key),
        created_at  TEXT NOT NULL,
        PRIMARY KEY (page_slug, n)
      );
      CREATE INDEX revisions_recent ON revisions (created_at DESC);
      CREATE INDEX revisions_author ON revisions (author_key);

      -- The [[targets]] of each page's current text, as slugs, for "Linked from".
      CREATE TABLE links (
        from_slug   TEXT NOT NULL REFERENCES pages(slug) ON DELETE CASCADE,
        target      TEXT NOT NULL,
        PRIMARY KEY (from_slug, target)
      );
      CREATE INDEX links_target ON links (target);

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
