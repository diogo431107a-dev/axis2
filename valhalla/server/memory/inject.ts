// What a chat shows the model of the companion's memory.
//
// All of it: every memory file, whole, after the memory policy, then the moments you pinned
// (pins.ts) and the topics to leave alone (quiet.ts) when there are any, then a line saying whether
// the chat is canon or a one-shot. The caps keep it small enough (a few thousand tokens), and it sits
// in the cached part of the prompt, so re-sending it costs a cache read.
//
// It is a snapshot, frozen in `chats.memory_snapshot`. The API ties the companion's thinking, and
// the prompt cache, to the exact system prompt; if memory changed under a chat mid-conversation
// (another chat finishing, this one being filed) every turn after would lose both. So a chat
// keeps the memory it started with and takes a fresh one only when its prefix changes anyway:
// when its oldest turns slide out of the window (history.ts), when its mode changes, and when it
// has sat longer than the cache lasts.
import type { DatabaseSync } from "node:sqlite";
import type { ChatMode, Companion, Pin, QuietTopic } from "../../shared/protocol.ts";
import { CHAT_MODE_LINES, promptOf } from "../../shared/prompts.ts";
import { pinsOf } from "../pins.ts";
import { quietOf } from "../quiet.ts";
import { renderFiles } from "./render.ts";
import type { Memory, MemoryFile } from "./store.ts";

/**
 * The pinned moments, word for word, one per line with who said it and in which chat. A pin that
 * runs over several lines keeps them, indented under its own.
 */
export function renderPins(companion: Companion, pins: Pin[]): string {
  const lines = pins.map(
    (pin) => `- [${pin.speaker}, in the chat "${pin.chatTitle}"]: "${pin.text.replaceAll("\n", "\n  ")}"`,
  );
  return `<pinned_moments>\n${promptOf(companion, "pins")}\n${lines.join("\n")}\n</pinned_moments>`;
}

/** The topics to leave alone, one per line, under their note. */
export function renderQuiet(companion: Companion, topics: QuietTopic[]): string {
  const lines = topics.map((topic) => `- ${topic.text}`);
  return `<leave_alone>\n${promptOf(companion, "quiet")}\n${lines.join("\n")}\n</leave_alone>`;
}

/** The memory block of the system prompt: memory, then any pins and topics to leave alone, then the chat's mode. */
export function renderMemory(
  companion: Companion,
  files: MemoryFile[],
  mode: ChatMode,
  pins: Pin[] = [],
  quiet: QuietTopic[] = [],
): string {
  return [
    promptOf(companion, "memoryPolicy"),
    `<memory>\n${renderFiles(files)}\n</memory>`,
    ...(pins.length > 0 ? [renderPins(companion, pins)] : []),
    ...(quiet.length > 0 ? [renderQuiet(companion, quiet)] : []),
    CHAT_MODE_LINES[mode],
  ].join("\n\n");
}

const TTL_MS = { "5m": 5 * 60_000, "1h": 60 * 60_000 } as const;

/**
 * How long the prompt cache holds a companion's chats. Only Claude's is chosen ("Keep the cache
 * for"). OpenAI's lasts half an hour; xAI doesn't say, so an hour is taken.
 */
const cacheLifetime = (companion: Companion): number => {
  if (companion.provider === "openai") return 30 * 60_000;
  if (companion.provider === "xai") return TTL_MS["1h"];
  return TTL_MS[companion.settings.cacheTtl];
};

/** Takes a fresh snapshot of the companion's memory for a chat, and keeps it there. */
export function refreshSnapshot(db: DatabaseSync, memory: Memory, chatId: string, companion: Companion): string {
  const { mode } = db.prepare("SELECT mode FROM chats WHERE id = ?").get(chatId) as { mode: ChatMode };
  const snapshot = renderMemory(
    companion,
    memory.files(companion.id),
    mode,
    pinsOf(db, companion.id),
    quietOf(db, companion.id),
  );
  db.prepare("UPDATE chats SET memory_snapshot = ? WHERE id = ?").run(snapshot, chatId);
  return snapshot;
}

/**
 * The memory a chat's next request carries: its snapshot, or a fresh one when it has none yet or
 * has sat longer than the prompt cache lasts (nothing cached is lost by changing it then).
 */
export function snapshotFor(
  db: DatabaseSync,
  memory: Memory,
  chatId: string,
  companion: Companion,
  now = Date.now(),
): string {
  const row = db.prepare("SELECT memory_snapshot, last_activity_at FROM chats WHERE id = ?").get(chatId) as {
    memory_snapshot: string | null;
    last_activity_at: string;
  };
  const idle = now - Date.parse(row.last_activity_at);
  if (row.memory_snapshot !== null && idle < cacheLifetime(companion)) return row.memory_snapshot;
  return refreshSnapshot(db, memory, chatId, companion);
}

/** The snapshot as it stands, or as it would be taken now, without keeping anything. For Inspect. */
export function peekSnapshot(db: DatabaseSync, memory: Memory, chatId: string, companion: Companion): string {
  const row = db.prepare("SELECT memory_snapshot, mode FROM chats WHERE id = ?").get(chatId) as {
    memory_snapshot: string | null;
    mode: ChatMode;
  };
  return (
    row.memory_snapshot ??
    renderMemory(companion, memory.files(companion.id), row.mode, pinsOf(db, companion.id), quietOf(db, companion.id))
  );
}
