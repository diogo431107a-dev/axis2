// Angel Saga's database: the heroes, one saved game for each hero in play, and a few values of its
// own. One SQLite file in the default rollback-journal mode (no WAL), so a backup is that one file.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// systemd sets STATE_DIRECTORY (/var/lib/axis2-angelsaga), keeping the heroes and their games
// outside the app and private to the service; locally it falls back to ./data.
export const STATE_DIR = process.env.STATE_DIRECTORY ?? "data";
export const DB_FILE = join(STATE_DIR, "angelsaga.db");

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1. A row of players is a hero. A user has one hero in play (retired_at NULL) and any number
  // of legacies, kept when they started over. A hero whose user was deleted in Heimdall 2 keeps its
  // row with no owner. The record the Hall of Fame shows lives on the hero, so it outlives the game.
  // The game itself is a JSON blob, so changes to the game never need a migration here.
  (db) => {
    db.exec(`
      CREATE TABLE players (
        id           INTEGER PRIMARY KEY,
        owner        TEXT,                                         -- Heimdall 2's id for the user, never shown; NULL once deleted
        retired_at   TEXT,                                         -- NULL for the hero in play; when it became a legacy
        hero_name    TEXT NOT NULL UNIQUE COLLATE NOCASE,          -- the name the Hall of Fame shows
        avatar       TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        last_seen_at TEXT,
        level        INTEGER NOT NULL DEFAULT 1,
        fame         INTEGER NOT NULL DEFAULT 0,
        front_index  INTEGER NOT NULL DEFAULT 0,                   -- the furthest foe reached
        dragon_kills INTEGER NOT NULL DEFAULT 0,
        dragon_kinds INTEGER NOT NULL DEFAULT 0,
        loops        INTEGER NOT NULL DEFAULT 0,
        habit_count  INTEGER NOT NULL DEFAULT 0
      );
      CREATE UNIQUE INDEX players_in_play ON players (owner) WHERE retired_at IS NULL;
      CREATE INDEX players_by_fame ON players (fame DESC, level DESC);
      CREATE INDEX players_by_level ON players (level DESC, fame DESC);

      CREATE TABLE saves (
        player_id    INTEGER PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
        revision     INTEGER NOT NULL,                             -- +1 on every save
        game_version INTEGER NOT NULL,                             -- the game's state.v
        state        TEXT NOT NULL,                                -- the game as JSON
        updated_at   TEXT NOT NULL
      );

      -- Small values Angel Saga keeps for itself, e.g. the last deleted-users seq handled.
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
  const { user_version: current } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  // Foreign keys are off while a migration rebuilds tables (SQLite's own procedure for it: they
  // can't be switched inside a transaction), so dropping an old table doesn't take rows that
  // point at it along. They are checked before each step is kept.
  db.exec("PRAGMA foreign_keys = OFF");
  for (let v = current; v < migrations.length; v++) {
    db.exec("BEGIN");
    try {
      migrations[v]!(db);
      const broken = db.prepare("PRAGMA foreign_key_check").all();
      if (broken.length > 0) throw new Error(`Migration ${v + 1} left rows pointing at nothing`);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}
