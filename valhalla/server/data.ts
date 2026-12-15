// Your data: a person's companions as one JSON file, and such a file imported back in their place
// (see packages/data-exchange). Each companion carries its topics to leave alone, its pins, its
// memory files, its chats (each a tree of messages) and its pictures.
//
// The file is the truth, by the app's own rules: a companion is saved as its form saves it, a
// message is edited and deleted as the chat does it (the old words kept, what memory already had
// marked for correction), and a memory file is written as a manual edit, with a version. What the
// file leaves out is deleted, a message by the same delete as on the page. Things without an id
// are added: a message under the one it sits under in the file. Ids stay where they are: a chat
// keeps its companion and a message its place. Pictures can be renamed (their caption) or deleted,
// never added, since their bytes aren't in the file; they come as a zip of their own. What the
// model and the memory runs keep for themselves (scenes, tones, read-aloud audio, likes, reasons
// for rejecting, the memory's versions and runs) isn't in the file.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  NO_CHANGES,
  changesAnything,
  dataFile,
  previewOrApply,
  readChoice,
  readDataFile,
  readList,
  readObject,
  type Counts,
  type ImportResult,
  type ImportSummary,
} from "@axis2/data-exchange/server";
import { CHAT_MODES, LIMITS, blockText, type ChatMode, type Companion, type Message } from "../shared/protocol.ts";
import { createChats } from "./chat/chats.ts";
import { messageOf } from "./chat/tree.ts";
import { createCompanions } from "./companions.ts";
import { config } from "./config.ts";
import { transaction } from "./db.ts";
import { StoreError } from "./errors.ts";
import { memoryBusy } from "./memory/lock.ts";
import { pagePath } from "./memory/service.ts";
import { MemoryError, type Memory } from "./memory/store.ts";
import { createPictures } from "./pictures/store.ts";
import { pinsOf } from "./pins.ts";
import { quietOf } from "./quiet.ts";
import { forgetDeletedSpeech, speechFilesOf } from "./speech/store.ts";

const ID = /^[A-Za-z0-9-]{8,64}$/;

/** What a message says, as the page shows it: its text blocks, without the thinking. */
const textOf = (content: Message["content"]): string => content.map(blockText).join("");

/** The same value whatever order its keys were written in, for comparing settings. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Runs a store check, saying where in the file it failed. */
function at<T>(where: string, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof StoreError || err instanceof MemoryError) {
      throw new DataFileError(where, err.message.replace(/^Error: /, ""));
    }
    throw err;
  }
}

function readKey(value: unknown, where: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !ID.test(value)) {
    throw new DataFileError(where, "must be an id of 8 to 64 letters, digits or dashes, or left out");
  }
  return value;
}

function readNumber(value: unknown, where: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new DataFileError(where, "must be the number it was exported with, or left out");
  }
  return value;
}

function readString(value: unknown, where: string, max: number, empty = false): string {
  if (value === undefined && empty) return "";
  if (typeof value !== "string") throw new DataFileError(where, "must be text");
  if (value.length > max) throw new DataFileError(where, `at most ${max} characters`);
  if (!empty && !value.trim()) throw new DataFileError(where, "can't be empty");
  return value;
}

interface InMessage {
  where: string;
  id: number | null;
  role: "user" | "assistant";
  text: string;
  active: boolean;
  children: InMessage[];
}

interface InChat {
  where: string;
  id: string | null;
  title: string;
  mode: ChatMode;
  messages: InMessage[];
}

interface InCompanion {
  where: string;
  id: string | null;
  body: Record<string, unknown>;
  quiet: { where: string; id: number | null; text: string }[];
  pins: {
    where: string;
    id: number | null;
    speaker: string;
    text: string;
    chat: string | null;
    message: number | null;
  }[];
  memoryFiles: { where: string; path: string; content: string }[] | null;
  chats: InChat[];
  pictures: { where: string; id: string; caption: string }[];
}

function readMessages(value: unknown, where: string): InMessage[] {
  return readList(value, where, { optional: true }).map((v, i) => {
    const at_ = `${where}[${i}]`;
    const o = readObject(v, at_);
    if (o.active !== undefined && typeof o.active !== "boolean") {
      throw new DataFileError(`${at_}.active`, "must be true or false");
    }
    return {
      where: at_,
      id: readNumber(o.id, `${at_}.id`),
      role: readChoice(o.role, `${at_}.role`, ["user", "assistant"] as const),
      text: readString(o.text, `${at_}.text`, LIMITS.message),
      active: o.active === true,
      children: readMessages(o.replies, `${at_}.replies`),
    };
  });
}

// Files exported before the rename (2026-12-15) say "valhalla2": they are read the same.
const asRenamed = (input: unknown): unknown =>
  input !== null && typeof input === "object" && (input as { format?: unknown }).format === "valhalla2"
    ? { ...input, format: "valhalla" }
    : input;

function readFile(input: unknown): InCompanion[] {
  const body = readDataFile(asRenamed(input), "valhalla");
  return readList(body.companions, "companions", { max: LIMITS.companions }).map((v, i) => {
    const where = `companions[${i}]`;
    const o = readObject(v, where);
    const companionBody: Record<string, unknown> = {
      name: o.name,
      profile: o.profile,
      settings: o.settings,
      prompts: o.prompts,
      voice: o.voice,
      voiceFeeling: o.voiceFeeling,
      voiceTuning: o.voiceTuning,
      ...(o.memory === undefined ? {} : { memory: o.memory }),
    };
    return {
      where,
      id: readKey(o.id, `${where}.id`),
      body: companionBody,
      quiet: readList(o.quiet, `${where}.quiet`, { optional: true, max: LIMITS.quiet }).map((q, j) => {
        const w = `${where}.quiet[${j}]`;
        const t = readObject(q, w);
        return {
          where: w,
          id: readNumber(t.id, `${w}.id`),
          text: readString(t.text, `${w}.text`, LIMITS.quietText).trim(),
        };
      }),
      pins: readList(o.pins, `${where}.pins`, { optional: true, max: LIMITS.pins }).map((p, j) => {
        const w = `${where}.pins[${j}]`;
        const t = readObject(p, w);
        return {
          where: w,
          id: readNumber(t.id, `${w}.id`),
          speaker: readString(t.speaker, `${w}.speaker`, LIMITS.pinSpeaker).trim(),
          text: readString(t.text, `${w}.text`, LIMITS.pinText).trim(),
          chat: readKey(t.chat, `${w}.chat`),
          message: readNumber(t.message, `${w}.message`),
        };
      }),
      memoryFiles:
        o.memoryFiles === undefined
          ? null
          : readList(o.memoryFiles, `${where}.memoryFiles`).map((f, j) => {
              const w = `${where}.memoryFiles[${j}]`;
              const t = readObject(f, w);
              const path = at(`${w}.path`, () => pagePath(t.path));
              if (typeof t.content !== "string") throw new DataFileError(`${w}.content`, "must be text");
              return { where: w, path, content: t.content };
            }),
      chats: readList(o.chats, `${where}.chats`, { optional: true, max: LIMITS.chats }).map((c, j) => {
        const w = `${where}.chats[${j}]`;
        const t = readObject(c, w);
        return {
          where: w,
          id: readKey(t.id, `${w}.id`),
          title: readString(t.title, `${w}.title`, LIMITS.title, true).trim(),
          mode: readChoice(t.mode, `${w}.mode`, CHAT_MODES, "canon"),
          messages: readMessages(t.messages, `${w}.messages`),
        };
      }),
      pictures: readList(o.pictures, `${where}.pictures`, { optional: true, max: LIMITS.pictures }).map((p, j) => {
        const w = `${where}.pictures[${j}]`;
        const t = readObject(p, w);
        const id = readKey(t.id, `${w}.id`);
        if (id === null) throw new DataFileError(`${w}.id`, "a picture can't be added from a file; make it in the app");
        return { where: w, id, caption: readString(t.caption, `${w}.caption`, LIMITS.pictureCaption, true).trim() };
      }),
    };
  });
}

/** Every message of a chat in the file, top down, each with the message it sits under. */
function flatten(
  messages: InMessage[],
  parent: InMessage | null = null,
): { message: InMessage; parent: InMessage | null }[] {
  return messages.flatMap((message) => [{ message, parent }, ...flatten(message.children, message)]);
}

const count = (counts: Counts, kind: keyof Counts, n = 1) => {
  counts[kind] += n;
};

export interface DataFiles {
  /** Where a picture's bytes are, for the zip. */
  picturePath(file: string): string;
  /** Deletes the bytes of pictures and audio whose rows an import took away. */
  removePicture(file: string): void;
  removeSpeech(file: string): void;
}

export function createDataExchange(db: DatabaseSync, memory: Memory, files: DataFiles) {
  const liveMessages = db.prepare(
    `SELECT id, parent_id, role, content, instruction, is_greeting, reply, created_at, edited_at
     FROM messages WHERE chat_id = ? AND deleted_at IS NULL ORDER BY id`,
  );
  const chatRows = db.prepare(
    `SELECT c.id, c.companion_id, c.title, c.mode, c.active_leaf_id, c.memory_paused, c.created_at,
            c.last_activity_at
     FROM chats c JOIN companions p ON p.id = c.companion_id WHERE p.owner = ? ORDER BY c.created_at, c.id`,
  );
  const pictureRows = db.prepare(
    `SELECT p.id, p.companion_id, p.kind, p.chat_id, p.message_id, p.prompt, p.negative_prompt, p.orientation,
            p.caption, p.engine, p.status, p.file, p.bytes, p.created_at
     FROM pictures p JOIN companions o ON o.id = p.companion_id WHERE o.owner = ? ORDER BY p.created_at, p.id`,
  );
  const companionOwner = db.prepare("SELECT owner FROM companions WHERE id = ?");
  const chatOwner = db.prepare("SELECT p.owner FROM chats c JOIN companions p ON p.id = c.companion_id WHERE c.id = ?");

  interface ChatRow {
    id: string;
    companion_id: string;
    title: string;
    mode: ChatMode;
    active_leaf_id: number | null;
    memory_paused: number;
    created_at: string;
    last_activity_at: string;
  }
  interface PictureRow {
    id: string;
    companion_id: string;
    kind: string;
    chat_id: string | null;
    message_id: number | null;
    prompt: string;
    negative_prompt: string;
    orientation: string;
    caption: string;
    engine: string;
    status: string;
    file: string | null;
    bytes: number | null;
    created_at: string;
  }

  const messagesOf = (chatId: string): Message[] =>
    (liveMessages.all(chatId) as unknown as Parameters<typeof messageOf>[0][]).map(messageOf);

  function exportTree(messages: Message[], activeLeaf: number | null) {
    const below = new Map<number | null, Message[]>();
    for (const m of messages) below.set(m.parentId, [...(below.get(m.parentId) ?? []), m]);
    const node = (m: Message): Record<string, unknown> => ({
      id: m.id,
      role: m.role,
      text: textOf(m.content),
      ...(m.id === activeLeaf ? { active: true } : {}),
      greeting: m.isGreeting,
      instruction: m.instruction,
      at: m.at,
      editedAt: m.editedAt,
      replies: (below.get(m.id) ?? []).map(node),
    });
    return (below.get(null) ?? []).map(node);
  }

  return {
    /** The pictures with bytes, for the zip: `<id>/<file>`. */
    pictureFiles(owner: string) {
      return (pictureRows.all(owner) as unknown as PictureRow[])
        .filter((p) => p.file !== null)
        .map((p) => ({ id: p.id, name: p.file!, path: files.picturePath(p.file!) }));
    },

    exportData(owner: string) {
      const companions = createCompanions(db, owner, config.defaults).list();
      const chats = chatRows.all(owner) as unknown as ChatRow[];
      const pictures = pictureRows.all(owner) as unknown as PictureRow[];
      return dataFile("valhalla", {
        companions: companions.map((c) => ({
          id: c.id,
          name: c.name,
          profile: c.profile,
          provider: c.provider,
          memory: c.memory,
          settings: c.settings,
          prompts: c.prompts,
          voice: c.voice,
          voiceFeeling: c.voiceFeeling,
          voiceTuning: c.voiceTuning,
          createdAt: c.createdAt,
          quiet: quietOf(db, c.id).map((q) => ({ id: q.id, text: q.text })),
          pins: pinsOf(db, c.id).map((p) => ({
            id: p.id,
            speaker: p.speaker,
            text: p.text,
            chat: p.chatId,
            message: p.messageId,
            chatTitle: p.chatTitle,
          })),
          ...(c.memory ? { memoryFiles: memory.files(c.id).map((f) => ({ path: f.path, content: f.content })) } : {}),
          chats: chats
            .filter((chat) => chat.companion_id === c.id)
            .map((chat) => ({
              id: chat.id,
              title: chat.title,
              mode: chat.mode,
              memoryPaused: chat.memory_paused === 1,
              createdAt: chat.created_at,
              lastActivityAt: chat.last_activity_at,
              messages: exportTree(messagesOf(chat.id), chat.active_leaf_id),
            })),
          pictures: pictures
            .filter((p) => p.companion_id === c.id)
            .map((p) => ({
              id: p.id,
              caption: p.caption,
              kind: p.kind,
              prompt: p.prompt,
              negativePrompt: p.negative_prompt,
              orientation: p.orientation,
              chat: p.chat_id,
              message: p.message_id,
              engine: p.engine,
              status: p.status,
              file: p.file === null ? null : `${p.id}/${p.file}`,
              bytes: p.bytes,
              createdAt: p.created_at,
            })),
        })),
      });
    },

    /** Makes the owner's companions what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const incoming = readFile(input);
      // The bytes of what goes are deleted only once the import is saved.
      const gonePictures: string[] = [];
      const goneSpeech: string[] = [];

      const result = previewOrApply(
        (fn) => transaction(db, fn),
        preview,
        (): ImportSummary => {
          const companions = createCompanions(db, owner, config.defaults);
          const chats = createChats(db, owner, companions, config.swipeAsk);
          const pictures = createPictures(db, owner);
          const savedCompanions = new Map(companions.list().map((c) => [c.id, c]));
          const savedChats = new Map((chatRows.all(owner) as unknown as ChatRow[]).map((c) => [c.id, c]));
          const savedPictures = new Map((pictureRows.all(owner) as unknown as PictureRow[]).map((p) => [p.id, p]));

          const summary = {
            companions: { ...NO_CHANGES },
            chats: { ...NO_CHANGES },
            messages: { ...NO_CHANGES },
            memoryFiles: { ...NO_CHANGES },
            quiet: { ...NO_CHANGES },
            pins: { ...NO_CHANGES },
            pictures: { ...NO_CHANGES },
          };

          // Ids: once each in the file, and never someone else's.
          const seen = { companions: new Set<string>(), chats: new Set<string>(), pictures: new Set<string>() };
          for (const c of incoming) {
            if (c.id !== null) {
              if (seen.companions.has(c.id)) throw new DataFileError(`${c.where}.id`, `"${c.id}" is used twice`);
              seen.companions.add(c.id);
              const other = companionOwner.get(c.id) as { owner: string } | undefined;
              if (other && other.owner !== owner) {
                throw new DataFileError(
                  `${c.where}.id`,
                  `"${c.id}" belongs to someone else; leave it out to add a new companion`,
                );
              }
            }
            for (const chat of c.chats) {
              if (chat.id === null) continue;
              if (seen.chats.has(chat.id)) throw new DataFileError(`${chat.where}.id`, `"${chat.id}" is used twice`);
              seen.chats.add(chat.id);
              const saved = savedChats.get(chat.id);
              if (saved && saved.companion_id !== c.id) {
                throw new DataFileError(`${chat.where}`, "a chat stays with its companion");
              }
              const other = chatOwner.get(chat.id) as { owner: string } | undefined;
              if (!saved && other) {
                throw new DataFileError(
                  `${chat.where}.id`,
                  `"${chat.id}" belongs to someone else; leave it out to add a new chat`,
                );
              }
            }
            for (const p of c.pictures) {
              if (seen.pictures.has(p.id)) throw new DataFileError(`${p.where}.id`, `"${p.id}" is used twice`);
              seen.pictures.add(p.id);
              const saved = savedPictures.get(p.id);
              if (!saved)
                throw new DataFileError(`${p.where}.id`, "no such picture; a picture can't be added from a file");
              if (saved.companion_id !== c.id) throw new DataFileError(p.where, "a picture stays with its companion");
            }
          }

          // Counting, before anything is written.
          const removedCompanions = [...savedCompanions.keys()].filter((id) => !seen.companions.has(id));
          for (const id of removedCompanions) {
            count(summary.companions, "deleted");
            const own = [...savedChats.values()].filter((chat) => chat.companion_id === id);
            count(summary.chats, "deleted", own.length);
            for (const chat of own) count(summary.messages, "deleted", messagesOf(chat.id).length);
            count(summary.quiet, "deleted", quietOf(db, id).length);
            count(summary.pins, "deleted", pinsOf(db, id).length);
            count(summary.memoryFiles, "deleted", memory.files(id).length);
            count(summary.pictures, "deleted", [...savedPictures.values()].filter((p) => p.companion_id === id).length);
          }

          const sameCompanion = (saved: Companion, body: Record<string, unknown>) =>
            saved.name === (typeof body.name === "string" ? body.name.trim() : body.name) &&
            saved.profile === (typeof body.profile === "string" ? body.profile.trim() : (body.profile ?? "")) &&
            canonical(saved.settings) === canonical(body.settings) &&
            canonical(saved.prompts) === canonical(body.prompts ?? {}) &&
            saved.voice === (body.voice ?? null) &&
            saved.voiceFeeling === (body.voiceFeeling !== false) &&
            canonical(saved.voiceTuning) === canonical(body.voiceTuning ?? { rate: 0, pitch: 0, style: null }) &&
            (body.memory === undefined || body.memory === saved.memory);

          // Anything of a companion whose memory is being written to now would be overwritten when
          // that finishes, so such an import waits.
          const touched = new Set<string>(removedCompanions);
          const total = () =>
            Object.values(summary).reduce((n, counts) => n + counts.added + counts.changed + counts.deleted, 0);

          for (const c of incoming) {
            const saved = c.id === null ? undefined : savedCompanions.get(c.id);
            const totalBefore = total();
            if (!saved) count(summary.companions, "added");
            else if (sameCompanion(saved, c.body)) count(summary.companions, "unchanged");
            else count(summary.companions, "changed");
            const companionId = saved?.id ?? null;

            // Topics and pins: numbered by the app, so a number must be one of the companion's.
            const quietNow = companionId ? quietOf(db, companionId) : [];
            const quietSeen = new Set<number>();
            for (const q of c.quiet) {
              if (q.id === null) {
                count(summary.quiet, "added");
                continue;
              }
              const was = quietNow.find((t) => t.id === q.id);
              if (!was || quietSeen.has(q.id)) {
                throw new DataFileError(`${q.where}.id`, "not one of this companion's topics; leave it out to add one");
              }
              quietSeen.add(q.id);
              count(summary.quiet, was.text === q.text ? "unchanged" : "changed");
            }
            count(summary.quiet, "deleted", quietNow.filter((t) => !quietSeen.has(t.id)).length);

            const pinsNow = companionId ? pinsOf(db, companionId) : [];
            const pinSeen = new Set<number>();
            for (const p of c.pins) {
              if (p.id === null) {
                if (p.chat === null || p.message === null) {
                  throw new DataFileError(p.where, "a new pin names the chat and the message it comes from");
                }
                count(summary.pins, "added");
                continue;
              }
              const was = pinsNow.find((n) => n.id === p.id);
              if (!was || pinSeen.has(p.id)) {
                throw new DataFileError(`${p.where}.id`, "not one of this companion's pins; leave it out to add one");
              }
              pinSeen.add(p.id);
              count(summary.pins, was.text === p.text && was.speaker === p.speaker ? "unchanged" : "changed");
            }
            count(summary.pins, "deleted", pinsNow.filter((n) => !pinSeen.has(n.id)).length);

            if (c.memoryFiles !== null) {
              const filesNow = new Map(companionId ? memory.files(companionId).map((f) => [f.path, f.content]) : []);
              const paths = new Set<string>();
              for (const f of c.memoryFiles) {
                if (paths.has(f.path)) throw new DataFileError(`${f.where}.path`, "this file is in the file twice");
                paths.add(f.path);
                const was = filesNow.get(f.path);
                count(summary.memoryFiles, was === undefined ? "added" : was === f.content ? "unchanged" : "changed");
              }
              count(summary.memoryFiles, "deleted", [...filesNow.keys()].filter((p) => !paths.has(p)).length);
            }

            const chatsNow = [...savedChats.values()].filter((chat) => chat.companion_id === companionId);
            for (const chat of chatsNow) {
              if (!seen.chats.has(chat.id)) {
                count(summary.chats, "deleted");
                count(summary.messages, "deleted", messagesOf(chat.id).length);
              }
            }
            for (const chat of c.chats) {
              const was = chat.id === null ? undefined : savedChats.get(chat.id);
              const nodes = flatten(chat.messages);
              const actives = nodes.filter((n) => n.message.active);
              if (actives.length > 1)
                throw new DataFileError(actives[1]!.message.where, "only one message ends the chat's path");
              const live = new Map(was ? messagesOf(was.id).map((m) => [m.id, m]) : []);
              const kept = new Set<number>();
              for (const { message, parent } of nodes) {
                if (message.id === null) {
                  count(summary.messages, "added");
                  continue;
                }
                const m = live.get(message.id);
                if (!m || kept.has(message.id)) {
                  throw new DataFileError(`${message.where}.id`, "not a message of this chat; leave it out to add one");
                }
                kept.add(message.id);
                if (m.parentId !== (parent?.id ?? null)) {
                  throw new DataFileError(message.where, "a message stays where it is in the chat");
                }
                if (m.role !== message.role)
                  throw new DataFileError(`${message.where}.role`, "a message's role can't change");
                if (textOf(m.content) === message.text) count(summary.messages, "unchanged");
                else count(summary.messages, "changed");
              }
              const removed = [...live.keys()].filter((id) => !kept.has(id)).length;
              count(summary.messages, "deleted", removed);
              const leafMoves =
                actives.length === 1 &&
                (actives[0]!.message.id === null || actives[0]!.message.id !== was?.active_leaf_id);
              if (!was) count(summary.chats, "added");
              else if (was.title === (chat.title || was.title) && was.mode === chat.mode && !leafMoves) {
                count(summary.chats, "unchanged");
              } else count(summary.chats, "changed");
            }

            for (const p of c.pictures) {
              count(summary.pictures, savedPictures.get(p.id)!.caption === p.caption ? "unchanged" : "changed");
            }
            const picturesNow = [...savedPictures.values()].filter((p) => p.companion_id === companionId);
            count(summary.pictures, "deleted", picturesNow.filter((p) => !seen.pictures.has(p.id)).length);

            if (companionId && total() > totalBefore) touched.add(companionId);
          }
          if (!changesAnything(summary)) return summary;

          for (const id of touched) {
            if (memoryBusy(id)) {
              const name = savedCompanions.get(id)?.name ?? id;
              throw new DataFileError(
                "companions",
                `${name}'s memory is being written right now; import again in a minute`,
              );
            }
          }

          // Writing. Companions that go first, with every file of theirs.
          for (const id of removedCompanions) {
            for (const file of pictures.filesOf(id)) gonePictures.push(file);
            goneSpeech.push(...speechFilesOf(db, { companionId: id }));
            companions.remove(id);
          }

          for (const c of incoming) {
            const id = c.id ?? randomUUID();
            const kept = savedCompanions.get(id);
            const companion =
              kept && sameCompanion(kept, c.body) ? kept : at(c.where, () => companions.save(id, c.body));

            // Topics.
            const quietNow = quietOf(db, id);
            const quietKept = new Set(c.quiet.map((q) => q.id));
            let quietChanged = false;
            for (const t of quietNow) {
              if (!quietKept.has(t.id)) {
                db.prepare("DELETE FROM quiet_topics WHERE id = ?").run(t.id);
                quietChanged = true;
              }
            }
            for (const q of c.quiet) {
              if (!q.text) throw new DataFileError(`${q.where}.text`, "can't be empty");
              if (q.id === null) {
                db.prepare("INSERT INTO quiet_topics (companion_id, text, created_at) VALUES (?, ?, ?)").run(
                  id,
                  q.text,
                  new Date().toISOString(),
                );
                quietChanged = true;
              } else if (quietNow.find((t) => t.id === q.id)!.text !== q.text) {
                db.prepare("UPDATE quiet_topics SET text = ? WHERE id = ?").run(q.text, q.id);
                quietChanged = true;
              }
            }
            // The companion is told its topics with its memory: its chats take a fresh look.
            if (quietChanged) db.prepare("UPDATE chats SET memory_snapshot = NULL WHERE companion_id = ?").run(id);

            // Memory files, as edits on the Memory page. Without a list, memory stays as it is (and
            // a new companion keeps its starting files).
            if (c.memoryFiles !== null) {
              if (!companion.memory && c.memoryFiles.length > 0) {
                throw new DataFileError(`${c.where}.memoryFiles`, "this companion has no memory");
              }
              const listed = new Set(c.memoryFiles.map((f) => f.path));
              const change = { op: "manual_edit", source: "manual" };
              for (const f of memory.files(id)) {
                if (!listed.has(f.path)) memory.remove(id, f.path, change);
              }
              for (const f of c.memoryFiles) {
                if (memory.read(id, f.path)?.content !== f.content) {
                  at(f.where, () => memory.write(id, f.path, f.content, change));
                }
              }
            }

            // Chats.
            for (const chat of [...savedChats.values()].filter((s) => s.companion_id === id)) {
              if (seen.chats.has(chat.id)) continue;
              goneSpeech.push(...speechFilesOf(db, { chatId: chat.id }));
              chats.remove(chat.id);
            }
            const newIds = new Map<InMessage, number>();
            for (const chat of c.chats) {
              const chatId = chat.id ?? randomUUID();
              if (!savedChats.has(chatId)) {
                at(chat.where, () => chats.create({ id: chatId, companionId: id, mode: chat.mode, title: chat.title }));
              } else {
                at(chat.where, () => chats.change(chatId, { title: chat.title, mode: chat.mode }));
              }
              const tree = chats.tree(chatId);
              const nodes = flatten(chat.messages);
              const kept = new Set(nodes.map((n) => n.message.id).filter((n): n is number => n !== null));
              // Deleting the highest message that goes takes everything under it.
              const live = messagesOf(chatId);
              let removedAny = false;
              for (const m of live) {
                if (kept.has(m.id)) continue;
                if (m.parentId !== null && !kept.has(m.parentId)) continue;
                tree.remove(m.id);
                removedAny = true;
              }
              const saved = new Map(live.map((m) => [m.id, m]));
              for (const { message, parent } of nodes) {
                if (message.id !== null) {
                  if (textOf(saved.get(message.id)!.content) !== message.text) {
                    at(message.where, () => tree.edit(message.id!, message.text));
                  }
                  continue;
                }
                const parentId = parent === null ? null : (parent.id ?? newIds.get(parent)!);
                const added = at(message.where, () =>
                  tree.add({ parentId, role: message.role, content: [{ type: "text", text: message.text }] }),
                );
                newIds.set(message, added.id);
              }
              if (removedAny) goneSpeech.push(...forgetDeletedSpeech(db, chatId));
              const active = nodes.find((n) => n.message.active)?.message;
              if (active) {
                const leaf = active.id ?? newIds.get(active)!;
                if (tree.activeLeaf() !== leaf) tree.setLeaf(leaf);
              } else if (!savedChats.has(chatId) && nodes.length > 0) {
                // A new chat follows its newest line.
                tree.setLeaf(newIds.get(nodes.at(-1)!.message)!);
              }
            }

            // Pins, now that their messages are where they will be.
            const pinsNow = pinsOf(db, id);
            const pinsKept = new Set(c.pins.map((p) => p.id));
            const fresh = new Set<string | null>();
            for (const p of pinsNow) {
              if (!pinsKept.has(p.id)) {
                db.prepare("DELETE FROM pins WHERE id = ?").run(p.id);
                fresh.add(p.chatId);
              }
            }
            for (const p of c.pins) {
              if (!p.text || !p.speaker) throw new DataFileError(p.where, "a pin needs its words and who said them");
              if (p.id === null) {
                const chat = at(`${p.where}.chat`, () => chats.get(p.chat!));
                if (chat.companionId !== id)
                  throw new DataFileError(`${p.where}.chat`, "must be a chat of this companion");
                at(`${p.where}.message`, () => chats.tree(chat.id).get(p.message!));
                db.prepare(
                  `INSERT INTO pins (companion_id, chat_id, message_id, speaker, chat_title, text, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)`,
                ).run(id, chat.id, p.message, p.speaker, chat.title, p.text, new Date().toISOString());
                fresh.add(chat.id);
                continue;
              }
              const was = pinsNow.find((n) => n.id === p.id)!;
              if (was.text !== p.text || was.speaker !== p.speaker) {
                db.prepare("UPDATE pins SET speaker = ?, text = ? WHERE id = ?").run(p.speaker, p.text, p.id);
                fresh.add(was.chatId);
              }
            }
            for (const chatId of fresh) {
              if (chatId !== null) db.prepare("UPDATE chats SET memory_snapshot = NULL WHERE id = ?").run(chatId);
            }

            // Pictures: a new caption, or gone.
            for (const p of [...savedPictures.values()].filter((s) => s.companion_id === id)) {
              if (seen.pictures.has(p.id)) continue;
              const file = pictures.remove(p.id);
              if (file) gonePictures.push(file);
            }
            for (const p of c.pictures) {
              if (savedPictures.get(p.id)!.caption !== p.caption) {
                db.prepare("UPDATE pictures SET caption = ? WHERE id = ?").run(p.caption, p.id);
              }
            }
          }

          const { n } = db.prepare("SELECT count(*) AS n FROM companions WHERE owner = ?").get(owner) as { n: number };
          if (n > LIMITS.companions) throw new DataFileError("companions", `at most ${LIMITS.companions}`);
          return summary;
        },
      );

      if (!result.preview) {
        for (const file of gonePictures) files.removePicture(file);
        for (const file of goneSpeech) files.removeSpeech(file);
      }
      return result;
    },
  };
}
