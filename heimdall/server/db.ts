// Heimdall's database: users, their sessions, the links sent by email, the feed of deleted
// users for the modules, Bifrost's counts and favorites, how long each user was signed in and active,
// their answers in Stoa, the record of admin actions, and Draupnir's payments.
//
// One SQLite file in the default rollback-journal mode (no WAL), so a backup is that one file.
// Every time is a Unix time in milliseconds (INTEGER), compared as numbers.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** systemd sets STATE_DIRECTORY (/var/lib/axis2-heimdall); locally it falls back to ./data. */
export function defaultDbFile(): string {
  return join(process.env.STATE_DIRECTORY ?? "data", "heimdall.db");
}

// Each entry upgrades the schema by one version; PRAGMA user_version records how far we got.
// Add new steps to the end, never edit old ones.
const migrations: ((db: DatabaseSync) => void)[] = [
  // v1
  (db) => {
    db.exec(`
      CREATE TABLE users (
        id                 TEXT PRIMARY KEY,                     -- random, never changes; what modules store
        username           TEXT NOT NULL UNIQUE COLLATE NOCASE,  -- lower case, may be changed
        name               TEXT NOT NULL,                        -- display name
        email              TEXT NOT NULL UNIQUE COLLATE NOCASE,
        email_confirmed_at INTEGER,                              -- NULL until the link is followed
        password_hash      TEXT,                                 -- NULL until a password is set
        tier               TEXT NOT NULL CHECK (tier IN ('free', '1', '2', '3', 'admin')),
        created_at         INTEGER NOT NULL
      );

      CREATE TABLE sessions (
        token_hash   TEXT PRIMARY KEY,             -- SHA-256 of the cookie value; the value itself is never stored
        id           TEXT NOT NULL UNIQUE,         -- public handle, for "sign out this device"
        user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        csrf         TEXT NOT NULL,                -- token every form of this session must carry
        remember     INTEGER NOT NULL,             -- 1: "Keep me signed in"
        created_at   INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        expires_at   INTEGER NOT NULL,             -- the hard limit, however active
        sudo_until   INTEGER NOT NULL DEFAULT 0,   -- password re-entered for the admin panel until then
        user_agent   TEXT NOT NULL DEFAULT '',
        ip           TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX sessions_user ON sessions (user_id);

      -- Links sent by email. Only a hash of the token is kept.
      CREATE TABLE email_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        purpose    TEXT NOT NULL CHECK (purpose IN ('confirm', 'reset', 'email')),
        new_email  TEXT,                           -- for purpose 'email'
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX email_tokens_user ON email_tokens (user_id);

      -- Every deleted account, in order. Modules read it (GET /internal/deleted) and delete
      -- those users' data. Never emptied: a module that was stopped for a month still catches up.
      CREATE TABLE deleted_users (
        seq        INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    TEXT NOT NULL,
        deleted_at INTEGER NOT NULL
      );

      -- How often each user opened each module from Bifrost, so their most used come first.
      CREATE TABLE app_visits (
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        module  TEXT NOT NULL,
        count   INTEGER NOT NULL,
        PRIMARY KEY (user_id, module)
      );

      -- What admins did, in the panel or with the server command.
      CREATE TABLE audit (
        id     INTEGER PRIMARY KEY AUTOINCREMENT,
        at     INTEGER NOT NULL,
        actor  TEXT NOT NULL,                      -- the admin's username, or 'server' for the command
        action TEXT NOT NULL,
        target TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT ''
      );
    `);
  },
  // v2: switches set in the admin panel. Registration starts closed; an admin opens it.
  (db) => {
    db.exec(`
      CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      INSERT INTO settings (key, value) VALUES ('registration', 'closed');
    `);
  },
  // v3: Draupnir. Payments through PayPal, and the months they paid for.
  (db) => {
    db.exec(`
      -- Every payment started, kept after the account is deleted: it is a record of money received.
      CREATE TABLE payments (
        id              TEXT PRIMARY KEY,           -- random; PayPal's custom_id
        user_id         TEXT NOT NULL,
        tier            TEXT NOT NULL CHECK (tier IN ('1', '2', '3')),
        months          TEXT NOT NULL,              -- JSON list of 'YYYY-MM' it pays for
        amount_cents    INTEGER NOT NULL,           -- hundredths of the currency (column added in v4)
        paypal_order_id TEXT UNIQUE,                -- NULL until PayPal made the order
        status          TEXT NOT NULL CHECK (status IN ('pending', 'captured', 'expired', 'failed')),
        created_at      INTEGER NOT NULL,
        captured_at     INTEGER
      );
      CREATE INDEX payments_user ON payments (user_id, created_at);
      CREATE INDEX payments_status ON payments (status);

      -- The tier each user paid for, per calendar month ('YYYY-MM' in the billing time zone).
      CREATE TABLE paid_months (
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        month   TEXT NOT NULL,
        tier    TEXT NOT NULL CHECK (tier IN ('1', '2', '3')),
        PRIMARY KEY (user_id, month)
      );
    `);
  },
  // v4: plans are charged in reais. Payments made before this were in US dollars.
  (db) => {
    db.exec(`ALTER TABLE payments ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD';`);
  },
  // v5: each user's country (ISO 3166-1 alpha-2). NULL: not given yet.
  (db) => {
    db.exec(`ALTER TABLE users ADD COLUMN country TEXT;`);
  },
  // v6: the currency each user pays Draupnir in (BRL or USD), chosen by them, apart from their country.
  (db) => {
    db.exec(`ALTER TABLE users ADD COLUMN currency TEXT;`);
  },
  // v7: Valhalla 2 is renamed Valhalla, so Bifrost's counts move to its new key.
  (db) => {
    db.exec("UPDATE app_visits SET module = 'valhalla' WHERE module = 'valhalla2'");
  },
  // v8: the modules each user marked as a favorite in Bifrost, listed before the others.
  (db) => {
    db.exec(`
      CREATE TABLE app_favorites (
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        module  TEXT NOT NULL,
        PRIMARY KEY (user_id, module)
      );
    `);
  },
  // v9: how long each user was signed in and active, per day in the billing time zone. Sums only.
  (db) => {
    db.exec(`
      CREATE TABLE usage_days (
        user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        day       TEXT NOT NULL,                    -- 'YYYY-MM-DD'
        signed_ms INTEGER NOT NULL DEFAULT 0,
        active_ms INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, day)
      );

      -- Up to when each user's time is in usage_days.
      CREATE TABLE usage_marks (
        user_id      TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        signed_until INTEGER NOT NULL DEFAULT 0,
        active_at    INTEGER NOT NULL DEFAULT 0     -- the last request
      );
    `);
  },
  // v10: what each user answered in Stoa, as JSON. Never the health and orgasm answers (stoa.ts).
  (db) => {
    db.exec(`
      CREATE TABLE stoa_answers (
        user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        answers TEXT NOT NULL
      );
    `);
  },
];

/** Opens (and creates or upgrades) the database. ":memory:" gives a throwaway one, for tests. */
export function openDb(file: string = defaultDbFile()): DatabaseSync {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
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

/** Runs fn in one transaction. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
