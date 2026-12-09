import type { DatabaseSync } from "node:sqlite";

// Each hero's saved game and the ranking. The browser runs the game and sends all of it
// on every save, with a summary of the numbers the ranking sorts by. The game is played on trust
// (an attack is "I did this habit"), so the server checks only the shape of what it gets.

export const RANKING_SIZE = 100;
const MAX_NUMBER = 1_000_000_000;

/** The numbers the ranking is made of, worked out by the game from its state. */
export interface Summary {
  level: number;
  fame: number;
  front: number;
  dragonKills: number;
  dragonKinds: number;
  loops: number;
  habits: number;
}
const SUMMARY_KEYS = ["level", "fame", "front", "dragonKills", "dragonKinds", "loops", "habits"] as const;

export interface Save {
  revision: number;
  state: Record<string, unknown>;
}

/** A refused save hands back the game that was saved instead, or null when there is none. */
export type SaveResult = { ok: true; revision: number } | { ok: false; current: Save | null };

export interface RankRow {
  rank: number;
  heroName: string;
  avatar: string;
  level: number;
  fame: number;
  front: number;
  dragonKills: number;
  dragonKinds: number;
  loops: number;
  /** The hero the player has in play. */
  you: boolean;
  /** One of the player's legacies. */
  yours: boolean;
}

/** The summary from a request body, or null if any number is missing or out of range. */
export function parseSummary(body: unknown): Summary | null {
  if (!body || typeof body !== "object") return null;
  const out: Partial<Summary> = {};
  for (const key of SUMMARY_KEYS) {
    const v = (body as Record<string, unknown>)[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > MAX_NUMBER) return null;
    out[key] = v;
  }
  return out as Summary;
}

/** The game state from a request body: an object with a numeric version, `v`. */
export function parseState(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const v = (body as { v?: unknown }).v;
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? (body as Record<string, unknown>) : null;
}

export function createSaves(db: DatabaseSync, now: () => number = Date.now) {
  function load(playerId: number): Save | null {
    const row = db.prepare("SELECT revision, state FROM saves WHERE player_id = ?").get(playerId) as
      { revision: number; state: string } | undefined;
    return row ? { revision: row.revision, state: JSON.parse(row.state) as Record<string, unknown> } : null;
  }

  /**
   * Saves the game if `baseRevision` is the revision it was loaded or last saved at (0 for a
   * first save), and copies its numbers onto the hero's record. Otherwise another tab or device
   * saved in between, or the player started over there, and the newer game (or none) is returned
   * instead of being overwritten.
   */
  function save(playerId: number, baseRevision: number, state: Record<string, unknown>, s: Summary): SaveResult {
    const json = JSON.stringify(state);
    const at = new Date(now()).toISOString();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result =
        baseRevision === 0
          ? db
              .prepare(
                `INSERT INTO saves (player_id, revision, game_version, state, updated_at)
                 VALUES (?, 1, ?, ?, ?) ON CONFLICT (player_id) DO NOTHING`,
              )
              .run(playerId, state.v as number, json, at)
          : db
              .prepare(
                `UPDATE saves SET revision = revision + 1, game_version = ?, state = ?, updated_at = ?
                 WHERE player_id = ? AND revision = ?`,
              )
              .run(state.v as number, json, at, playerId, baseRevision);
      if (result.changes !== 1) {
        db.exec("ROLLBACK");
        return { ok: false, current: load(playerId) };
      }
      db.prepare(
        `UPDATE players SET level = ?, fame = ?, front_index = ?, dragon_kills = ?, dragon_kinds = ?, loops = ?,
           habit_count = ?
         WHERE id = ?`,
      ).run(s.level, s.fame, s.front, s.dragonKills, s.dragonKinds, s.loops, s.habits, playerId);
      db.exec("COMMIT");
      return { ok: true, revision: baseRevision + 1 };
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  /**
   * The best heroes by fame (ties by level) or by level (ties by fame); on a full tie, whichever
   * was made first. Every hero is listed, legacies and those without habits too. With `owner`,
   * their hero in play is marked `you` and comes too, even when it is below the top, and their
   * legacies are marked `yours`. Only the hero is shown, never whose it is.
   */
  function ranking(by: "fame" | "level", owner?: string): { rows: RankRow[]; you: RankRow | null } {
    const order = by === "level" ? "level DESC, fame DESC" : "fame DESC, level DESC";
    const rows = db
      .prepare(
        `WITH ranked AS (
           SELECT ROW_NUMBER() OVER (ORDER BY ${order}, created_at, id) AS rank,
                  hero_name, avatar, level, fame, front_index, dragon_kills, dragon_kinds, loops,
                  coalesce(owner = $owner, 0) AS mine, retired_at IS NULL AS in_play
           FROM players
         )
         SELECT * FROM ranked WHERE rank <= $size OR (mine AND in_play) ORDER BY rank`,
      )
      .all({ $owner: owner ?? null, $size: RANKING_SIZE }) as {
      rank: number;
      hero_name: string;
      avatar: string;
      level: number;
      fame: number;
      front_index: number;
      dragon_kills: number;
      dragon_kinds: number;
      loops: number;
      mine: number;
      in_play: number;
    }[];
    const all = rows.map((r): RankRow => ({
      rank: r.rank,
      heroName: r.hero_name,
      avatar: r.avatar,
      level: r.level,
      fame: r.fame,
      front: r.front_index,
      dragonKills: r.dragon_kills,
      dragonKinds: r.dragon_kinds,
      loops: r.loops,
      you: !!r.mine && !!r.in_play,
      yours: !!r.mine && !r.in_play,
    }));
    return { rows: all.filter((r) => r.rank <= RANKING_SIZE), you: all.find((r) => r.you) ?? null };
  }

  return { load, save, ranking };
}

export type Saves = ReturnType<typeof createSaves>;
