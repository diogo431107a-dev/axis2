import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-yggdrasil), keeping the tree outside the app and
// private to the service; locally it falls back to ./data.
export const DB_FILE = join(process.env.STATE_DIRECTORY ?? "data", "tree.db");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1: every user's bullets in one table, and the revision counter.
  (db) => {
    db.exec(`
      CREATE TABLE nodes (
        id           TEXT PRIMARY KEY,            -- made by the browser (creation is optimistic)
        owner        TEXT NOT NULL,               -- Heimdall user id
        parent_id    TEXT REFERENCES nodes(id) ON DELETE CASCADE,   -- NULL = top level
        rank         TEXT NOT NULL,               -- fractional index among siblings
        content      TEXT NOT NULL DEFAULT '',    -- one line, inline markdown
        note         TEXT NOT NULL DEFAULT '',    -- multi-line
        completed_at TEXT,
        collapsed    INTEGER NOT NULL DEFAULT 0,  -- synced across devices, like Workflowy
        starred      INTEGER NOT NULL DEFAULT 0,
        deleted_at   TEXT,                        -- soft delete; hides the whole subtree
        rev          INTEGER NOT NULL,            -- revision of the last change to this row
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
      CREATE INDEX nodes_owner_rev ON nodes (owner, rev);
      CREATE INDEX nodes_parent    ON nodes (parent_id, rank);
      -- 'rev': the latest revision. 'purged_rev': the revision of the last purge.
      -- 'deleted_seq' (added when first needed): the last Heimdall user deletion handled.
      CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
      INSERT INTO meta (key, value) VALUES ('rev', 0), ('purged_rev', 0);
    `);
  },
  // v2: sharing. The people a bullet is shared with (everything under it comes along); each
  // one's own collapsed and starred for the bullets shared with them; and, per user, the latest
  // revision after which their pages must load the whole tree again (what they may see changed).
  (db) => {
    db.exec(`
      CREATE TABLE shares (
        node_id    TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        username   TEXT NOT NULL,                 -- Heimdall user id of the person it's shared with
        permission TEXT NOT NULL CHECK (permission IN ('read', 'write')),
        PRIMARY KEY (node_id, username)
      );
      CREATE INDEX shares_username ON shares (username);
      CREATE TABLE node_views (
        node_id   TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        username  TEXT NOT NULL,                  -- someone the bullet is shared with
        collapsed INTEGER,                        -- NULL: as its owner has it
        starred   INTEGER NOT NULL DEFAULT 0,
        rev       INTEGER NOT NULL,
        PRIMARY KEY (node_id, username)
      );
      CREATE INDEX node_views_username_rev ON node_views (username, rev);
      CREATE TABLE resets (username TEXT PRIMARY KEY, rev INTEGER NOT NULL);
    `);
  },
  // v3: uploaded files. The bytes are in the files folder next to the database (see files.ts);
  // here is what they are, whose tree they belong to, and which bullets' text refers to them.
  (db) => {
    db.exec(`
      CREATE TABLE files (
        id          TEXT PRIMARY KEY,             -- a UUID made by the server; the name on disk
        owner       TEXT NOT NULL,                -- owner of the tree it was uploaded into
        uploader    TEXT NOT NULL,                -- who uploaded it (an editor, or the owner)
        name        TEXT NOT NULL,
        type        TEXT NOT NULL,                -- read from its first bytes, never from the browser
        size        INTEGER NOT NULL,
        has_preview INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        unref_at    TEXT                          -- when its last reference went; NULL while referred to
      );
      CREATE INDEX files_owner ON files (owner);
      -- Which bullets' text refers to which files. Only a bullet of the file's own tree counts.
      CREATE TABLE file_refs (
        file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        PRIMARY KEY (file_id, node_id)
      );
      CREATE INDEX file_refs_node ON file_refs (node_id);
    `);
  },
  // v4: the username columns of shares, node_views and resets become person. They always held
  // Heimdall's id for the person, never a username; the old name invited storing one.
  (db) => {
    db.exec(`
      ALTER TABLE shares RENAME COLUMN username TO person;
      DROP INDEX shares_username;
      CREATE INDEX shares_person ON shares (person);
      ALTER TABLE node_views RENAME COLUMN username TO person;
      DROP INDEX node_views_username_rev;
      CREATE INDEX node_views_person_rev ON node_views (person, rev);
      ALTER TABLE resets RENAME COLUMN username TO person;
    `);
  },
];

/** Opens (creating if needed) the database at `file`, or ":memory:", at the latest schema. */
export function openDatabase(file: string): DatabaseSync {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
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
