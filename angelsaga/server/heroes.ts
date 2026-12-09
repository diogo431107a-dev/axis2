import type { DatabaseSync } from "node:sqlite";

// The heroes. Who a player is comes from Heimdall 2 (their user id, the owner); Angel Saga keeps
// the heroes they made. The owner is never shown: the Hall of Fame shows the hero's name, so a
// hero's name gives nothing away about anyone's sign-in.
//
// A player has one hero in play. Starting over makes a new one; a hero past the first boss may
// stay in the Hall of Fame as a legacy, frozen as it was, so a player can have any number of
// legacies. A record belongs to the Hall of Fame: nothing in Angel Saga deletes a legacy or renames
// it. When a user is deleted in Heimdall 2 their games go, and their heroes stay with no owner,
// apart from one in play that hadn't yet earned a legacy.

/** The hero looks a player can pick. Keep in step with AVATARS in web/data.js. */
export const AVATARS = ["knight", "ranger", "sage", "minstrel", "mystic", "envoy"] as const;
/** Room for a name and an epithet, e.g. "Prefsbs, Destroyer of Delayed Tasks". */
export const HERO_NAME_MAX = 40;
/**
 * The furthest foe a hero must have reached to leave a legacy: the seventh, so past Tier I's boss,
 * the sixth foe of the Cellar Meadows. Keeps the Hall of Fame from filling with heroes made to be
 * dropped. Keep in step with LEGACY_FRONT in web/data.js.
 */
export const LEGACY_FRONT = 6;
// Use is recorded at most this often, so playing doesn't write the players table every second.
const TOUCH_EVERY_MS = 60 * 60_000;

/** A request that can't be done, with the status and message the API answers with. */
export class HeroError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Hero {
  id: number;
  heroName: string;
  avatar: string;
}

interface PlayerRow {
  id: number;
  owner: string | null;
  retired_at: string | null;
  hero_name: string;
  avatar: string;
  last_seen_at: string | null;
  front_index: number;
}

/** What forgetting a user deleted in Heimdall 2 did to their heroes. */
export interface Forgotten {
  owner: string;
  kept: string[];
  deleted: string[];
}

const toHero = (r: PlayerRow): Hero => ({ id: r.id, heroName: r.hero_name, avatar: r.avatar });

/** A hero name with its spaces tidied, or the reason it can't be used. */
export function cleanHeroName(name: unknown): string {
  if (typeof name !== "string") throw new HeroError(400, "Give your hero a name.");
  const clean = name.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!clean) throw new HeroError(400, "Give your hero a name.");
  if ([...clean].length > HERO_NAME_MAX) throw new HeroError(400, `A hero name has at most ${HERO_NAME_MAX} letters.`);
  if (/\p{C}/u.test(clean)) throw new HeroError(400, "That hero name has characters that can't be shown.");
  return clean;
}

function checkAvatar(avatar: unknown): string {
  if (typeof avatar !== "string" || !(AVATARS as readonly string[]).includes(avatar)) {
    throw new HeroError(400, "Choose one of the looks.");
  }
  return avatar;
}

export function createHeroes(db: DatabaseSync, now: () => number = Date.now) {
  const iso = (ms = now()) => new Date(ms).toISOString();

  const inPlay = db.prepare("SELECT * FROM players WHERE owner = ? AND retired_at IS NULL");
  const heroWithName = db.prepare("SELECT id FROM players WHERE hero_name = ?");

  function rowOf(owner: string): PlayerRow | undefined {
    return inPlay.get(owner) as PlayerRow | undefined;
  }

  function requireRow(owner: string): PlayerRow {
    const row = rowOf(owner);
    if (!row) throw new HeroError(404, "You have no hero yet.");
    return row;
  }

  /** Refuses a name another hero has, a legacy's included; `own` is the hero that may keep its name. */
  function checkHeroFree(heroName: string, own?: number) {
    const taken = heroWithName.get(heroName) as { id: number } | undefined;
    if (taken && taken.id !== own) throw new HeroError(409, `There is already a hero called ${heroName}.`);
  }

  function transaction<T>(fn: () => T): T {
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

  /** The owner's hero in play, or null before they have made one. Counts as use. */
  function heroOf(owner: string): Hero | null {
    const row = rowOf(owner);
    if (!row) return null;
    const t = now();
    if (!row.last_seen_at || t - Date.parse(row.last_seen_at) > TOUCH_EVERY_MS) {
      db.prepare("UPDATE players SET last_seen_at = ? WHERE id = ?").run(iso(t), row.id);
    }
    return toHero(row);
  }

  function insertHero(owner: string, heroName: string, look: string) {
    const at = iso();
    db.prepare("INSERT INTO players (owner, hero_name, avatar, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)").run(
      owner,
      heroName,
      look,
      at,
      at,
    );
  }

  /** The owner's first hero. */
  function createHero(owner: string, name: unknown, avatar: unknown): Hero {
    const heroName = cleanHeroName(name);
    const look = checkAvatar(avatar);
    if (rowOf(owner)) throw new HeroError(409, "You already have a hero.");
    checkHeroFree(heroName);
    insertHero(owner, heroName, look);
    return toHero(requireRow(owner));
  }

  /**
   * Starting over: a new hero, with a new name and look and no saved game, takes the owner's place.
   * With `keepLegacy`, the old hero stays in the Hall of Fame as it is, and the new one gets a row
   * of its own; only a hero past the first boss can. Otherwise the new hero takes the old one's row,
   * from nothing, and the old name is free for anyone. The new hero counts as made now, for ranking
   * ties.
   */
  function startOver(owner: string, name: unknown, avatar: unknown, keepLegacy: boolean): Hero {
    const heroName = cleanHeroName(name);
    const look = checkAvatar(avatar);
    return transaction(() => {
      const row = requireRow(owner);
      db.prepare("DELETE FROM saves WHERE player_id = ?").run(row.id);
      if (keepLegacy) {
        if (row.front_index < LEGACY_FRONT) {
          throw new HeroError(409, `${row.hero_name} hasn't beaten the first boss yet, so it can't stay as a legacy.`);
        }
        checkHeroFree(heroName);
        db.prepare("UPDATE players SET retired_at = ? WHERE id = ?").run(iso(), row.id);
        insertHero(owner, heroName, look);
      } else {
        checkHeroFree(heroName, row.id);
        db.prepare(
          `UPDATE players SET hero_name = ?, avatar = ?, created_at = ?, level = 1, fame = 0, front_index = 0,
             dragon_kills = 0, dragon_kinds = 0, loops = 0, habit_count = 0
           WHERE id = ?`,
        ).run(heroName, look, iso(), row.id);
      }
      return toHero(requireRow(owner));
    });
  }

  /** The last seq of Heimdall 2's deleted-users feed that was handled (0 at first). */
  function lastDeletedSeq(): number {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'deleted_seq'").get() as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  /**
   * Forgets users deleted in Heimdall 2, and remembers `seq`, in one transaction. Their games go
   * (they hold their habits and tasks), and so does a hero in play that isn't past the first boss.
   * Every other hero of theirs stays in the Hall of Fame as a legacy, with no owner. The only place
   * Angel Saga deletes a user's data. Returns what was done, for the log.
   */
  function forgetOwners(ids: readonly string[], seq: number): Forgotten[] {
    return transaction(() => {
      const byOwner = new Map<string, Forgotten>();
      const heroesOf = db.prepare("SELECT * FROM players WHERE owner = ? ORDER BY created_at, id");
      for (const owner of new Set(ids)) {
        const rows = heroesOf.all(owner) as unknown as PlayerRow[];
        if (rows.length === 0) continue;
        const f: Forgotten = { owner, kept: [], deleted: [] };
        byOwner.set(owner, f);
        for (const row of rows) {
          db.prepare("DELETE FROM saves WHERE player_id = ?").run(row.id);
          if (row.retired_at === null && row.front_index < LEGACY_FRONT) {
            db.prepare("DELETE FROM players WHERE id = ?").run(row.id);
            f.deleted.push(row.hero_name);
          } else {
            db.prepare("UPDATE players SET owner = NULL, retired_at = coalesce(retired_at, ?) WHERE id = ?").run(
              iso(),
              row.id,
            );
            f.kept.push(row.hero_name);
          }
        }
      }
      db.prepare(
        "INSERT INTO meta (key, value) VALUES ('deleted_seq', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      ).run(String(seq));
      return [...byOwner.values()];
    });
  }

  return { heroOf, createHero, startOver, lastDeletedSeq, forgetOwners };
}

export type Heroes = ReturnType<typeof createHeroes>;
