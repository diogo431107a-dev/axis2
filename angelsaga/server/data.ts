// Your data: a player's heroes as one JSON file, to keep or read (see packages/data-exchange). The
// hero in play and every legacy (a hero they started over from), each with its Hall of Fame
// record and its saved game. It can't be imported back: the Hall of Fame stays fair only if games
// are played, not written.
import type { DatabaseSync } from "node:sqlite";
import { dataFile } from "@axis2/data-exchange/server";

interface PlayerRow {
  id: number;
  hero_name: string;
  avatar: string;
  created_at: string;
  retired_at: string | null;
  last_seen_at: string | null;
  level: number;
  fame: number;
  front_index: number;
  dragon_kills: number;
  dragon_kinds: number;
  loops: number;
  habit_count: number;
  revision: number | null;
  game_version: number | null;
  state: string | null;
  updated_at: string | null;
}

export function createDataExchange(db: DatabaseSync) {
  // The hero in play first, then legacies, newest first.
  const selectHeroes = db.prepare(`
    SELECT p.*, s.revision, s.game_version, s.state, s.updated_at FROM players p
    LEFT JOIN saves s ON s.player_id = p.id
    WHERE p.owner = ? ORDER BY p.retired_at IS NOT NULL, p.retired_at DESC, p.id DESC`);

  return {
    exportData(owner: string) {
      const heroes = (selectHeroes.all(owner) as unknown as PlayerRow[]).map((p) => ({
        name: p.hero_name,
        avatar: p.avatar,
        inPlay: p.retired_at === null,
        createdAt: p.created_at,
        retiredAt: p.retired_at,
        lastSeenAt: p.last_seen_at,
        record: {
          level: p.level,
          fame: p.fame,
          frontIndex: p.front_index,
          dragonKills: p.dragon_kills,
          dragonKinds: p.dragon_kinds,
          loops: p.loops,
          habits: p.habit_count,
        },
        save:
          p.state === null
            ? null
            : {
                revision: p.revision,
                gameVersion: p.game_version,
                savedAt: p.updated_at,
                game: JSON.parse(p.state) as unknown,
              },
      }));
      return dataFile("angelsaga", { heroes });
    },
  };
}
