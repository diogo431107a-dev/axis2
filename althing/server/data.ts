// Your data: what a user has in Althing as one JSON file, to keep or read (see
// packages/data-exchange). Althing is on record, so it can't be imported back. The file holds the
// user's profile and every nickname they have had, the rooms they have been in with their visits
// and the messages they wrote there, and their direct conversations whole (both sides: they are
// one of the two). Other people's messages in rooms are theirs, not the user's, and stay out.
// People are named by their current nickname, never their Heimdall 2 id.
import type { DatabaseSync } from "node:sqlite";
import { dataFile } from "@axis2/data-exchange/server";
import { LOBBY_ID } from "../shared/protocol.ts";

interface RoomRow {
  id: number;
  name: string;
  created_by: string | null;
  created_at: string;
  closed_at: string | null;
}

interface MessageRow {
  id: number;
  author: string | null;
  body: string;
  created_at: string;
}

export function createDataExchange(db: DatabaseSync) {
  const selectProfile = db.prepare("SELECT nickname, about, avatar, created_at FROM profiles WHERE username = ?");
  const selectNicknames = db.prepare("SELECT nickname, from_at FROM nicknames WHERE username = ? ORDER BY from_at");
  const nicknameOf = db.prepare("SELECT nickname FROM profiles WHERE username = ?");
  // The lobby, and every room the user has been in or written in.
  const selectRooms = db.prepare(`
    SELECT id, name, created_by, created_at, closed_at FROM rooms
    WHERE id = $lobby OR id IN (SELECT room_id FROM room_visits WHERE username = $me)
      OR id IN (SELECT room_id FROM messages WHERE author = $me AND room_id IS NOT NULL)
    ORDER BY id`);
  const selectVisits = db.prepare(
    "SELECT joined_at, left_at FROM room_visits WHERE room_id = ? AND username = ? ORDER BY joined_at, id",
  );
  const selectOwnRoomMessages = db.prepare(
    "SELECT id, author, body, created_at FROM messages WHERE room_id = ? AND author = ? ORDER BY id",
  );
  const selectDms = db.prepare(
    "SELECT id, user_a, user_b, created_at FROM dms WHERE user_a = $me OR user_b = $me ORDER BY id",
  );
  const selectDmMessages = db.prepare("SELECT id, author, body, created_at FROM messages WHERE dm_id = ? ORDER BY id");

  const nickname = (username: string | null) =>
    username === null ? null : ((nicknameOf.get(username) as { nickname: string } | undefined)?.nickname ?? null);

  return {
    exportData(me: string) {
      const p = selectProfile.get(me) as
        { nickname: string; about: string; avatar: string; created_at: string } | undefined;
      const profile = p && {
        nickname: p.nickname,
        about: p.about,
        avatar: p.avatar,
        createdAt: p.created_at,
        nicknames: (selectNicknames.all(me) as { nickname: string; from_at: string }[]).map((n) => ({
          nickname: n.nickname,
          from: n.from_at,
        })),
      };
      const rooms = (selectRooms.all({ $lobby: LOBBY_ID, $me: me }) as unknown as RoomRow[]).map((r) => ({
        id: r.id,
        name: r.name,
        createdAt: r.created_at,
        closedAt: r.closed_at,
        openedByYou: r.created_by === me,
        visits: (selectVisits.all(r.id, me) as { joined_at: string; left_at: string | null }[]).map((v) => ({
          joinedAt: v.joined_at,
          leftAt: v.left_at,
        })),
        yourMessages: (selectOwnRoomMessages.all(r.id, me) as unknown as MessageRow[]).map((m) => ({
          id: m.id,
          at: m.created_at,
          text: m.body,
        })),
      }));
      const directMessages = (
        selectDms.all({ $me: me }) as { id: number; user_a: string | null; user_b: string | null; created_at: string }[]
      ).map((d) => {
        const other = d.user_a === me ? d.user_b : d.user_a;
        return {
          id: d.id,
          with: nickname(other),
          createdAt: d.created_at,
          messages: (selectDmMessages.all(d.id) as unknown as MessageRow[]).map((m) => ({
            id: m.id,
            at: m.created_at,
            from: m.author === me ? "you" : m.author === null ? null : nickname(m.author),
            text: m.body,
          })),
        };
      });
      return dataFile("althing", { profile: profile ?? null, rooms, directMessages });
    },
  };
}
