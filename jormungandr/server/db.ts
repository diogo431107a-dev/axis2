// Jörmungandr's database: the cards, their pictures and prompts, every player's game, and a few
// values of its own. One SQLite file; the pictures themselves are files beside it, in art/ and
// (the studio's takes) takes/.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-jormungandr), keeping the data outside the app and
// private to the service; locally it falls back to ./data.
export const STATE_DIR = process.env.STATE_DIRECTORY ?? "data";
export const DB_FILE = join(STATE_DIR, "jormungandr.db");
export const ART_DIR = join(STATE_DIR, "art");
export const TAKES_DIR = join(STATE_DIR, "takes");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1: the cards and their pictures, the players' games, and Jörmungandr's own values (the last
  // deleted-users seq handled, the cards' version).
  (db) => {
    db.exec(`
      CREATE TABLE cards (
        id         TEXT PRIMARY KEY,
        position   INTEGER NOT NULL,  -- the album's order within a rarity
        def        TEXT NOT NULL,     -- the CardDef as JSON
        retired    INTEGER NOT NULL DEFAULT 0,  -- 1: still owned and shown, never pulled or met
        updated_at TEXT NOT NULL
      );

      -- The picture a card shows at each stage: 0 base, 1 for +1, 2 for +2 and up.
      CREATE TABLE art (
        card_id    TEXT NOT NULL REFERENCES cards (id),
        stage      INTEGER NOT NULL CHECK (stage BETWEEN 0 AND 2),
        file       TEXT NOT NULL,  -- its name in art/
        type       TEXT NOT NULL,  -- image/jpeg, image/png or image/webp
        hash       TEXT NOT NULL,  -- of its bytes, so a new picture gets a new address
        updated_at TEXT NOT NULL,
        PRIMARY KEY (card_id, stage)
      );

      CREATE TABLE saves (
        owner      TEXT PRIMARY KEY,  -- Heimdall's id for the player; never their email
        revision   INTEGER NOT NULL,  -- goes up by one with every save
        game       TEXT NOT NULL,     -- the Game as JSON
        updated_at TEXT NOT NULL
      );

      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  },
  // v2: the card studio. Each card stage's prompt, and the takes: pictures asked of CivitAI, kept
  // in takes/ until one is made the card's picture or they are thrown away. The studio's settings
  // are a value in meta.
  (db) => {
    db.exec(`
      CREATE TABLE prompts (
        card_id    TEXT NOT NULL REFERENCES cards (id),
        stage      INTEGER NOT NULL CHECK (stage BETWEEN 0 AND 2),
        title      TEXT NOT NULL,
        note       TEXT NOT NULL,
        prompt     TEXT NOT NULL,
        negative   TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (card_id, stage)
      );

      CREATE TABLE takes (
        id          INTEGER PRIMARY KEY,
        card_id     TEXT NOT NULL REFERENCES cards (id),
        stage       INTEGER NOT NULL CHECK (stage BETWEEN 0 AND 2),
        status      TEXT NOT NULL CHECK (status IN ('working', 'done', 'failed')),
        job         TEXT NOT NULL,  -- the PictureJob as JSON; for an uploaded picture { uploaded: file name }
        workflow    TEXT,           -- CivitAI's id for it, once submitted
        file        TEXT,           -- its name in takes/, once done
        error       TEXT,
        created_at  TEXT NOT NULL,
        finished_at TEXT,
        used_at     TEXT            -- when it was made the card's picture
      );
      CREATE INDEX takes_by_card ON takes (card_id, stage);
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

/** Runs `fn` in one transaction: all of it is written, or none of it. */
export function inTransaction(db: DatabaseSync): <T>(fn: () => T) => T {
  return (fn) => {
    db.exec("BEGIN");
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
}
