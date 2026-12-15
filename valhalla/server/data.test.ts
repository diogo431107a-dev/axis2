import { describe, expect, it } from "vitest";
import { DataFileError } from "@axis2/data-exchange/server";
import { blockText } from "../shared/protocol.ts";
import { createChats } from "./chat/chats.ts";
import { createCompanions } from "./companions.ts";
import { config } from "./config.ts";
import { createDataExchange } from "./data.ts";
import { openDatabase } from "./db.ts";
import { withMemoryLock } from "./memory/lock.ts";
import { createMemory } from "./memory/store.ts";
import { createPins, pinsOf } from "./pins.ts";
import { quietOf } from "./quiet.ts";

interface Node {
  id?: number;
  role: string;
  text: string;
  active?: boolean;
  replies: Node[];
}
interface File {
  companions: {
    id?: string;
    name: string;
    memoryFiles?: { path: string; content: string }[];
    quiet: { id?: number; text: string }[];
    pins: { id?: number; speaker: string; text: string; chat?: string; message?: number }[];
    chats: { id?: string; title: string; mode?: string; messages: Node[] }[];
    pictures: { id: string; caption: string }[];
    [key: string]: unknown;
  }[];
}

function setup() {
  const db = openDatabase(":memory:");
  const companions = createCompanions(db, "odin", config.defaults);
  companions.save("comp-0001", { name: "Lina", profile: "A doll." });
  const chats = createChats(db, "odin", companions, 5);
  chats.create({ id: "chat-0001", companionId: "comp-0001", title: "The storm" });
  const tree = chats.tree("chat-0001");
  const greeting = tree.add({
    parentId: null,
    role: "assistant",
    content: [{ type: "text", text: "Hello." }],
    isGreeting: true,
  });
  const answer = tree.add({ parentId: greeting.id, role: "user", content: [{ type: "text", text: "Hi there." }] });
  const reply = tree.add({ parentId: answer.id, role: "assistant", content: [{ type: "text", text: "Tea?" }] });
  tree.setLeaf(reply.id);
  createPins(db, "odin", chats).add("chat-0001", { messageId: greeting.id, speaker: "Lina", text: "Hello." });
  db.prepare(
    "INSERT INTO quiet_topics (companion_id, text, created_at) VALUES ('comp-0001', 'Rain', '2026-12-01')",
  ).run();
  const memory = createMemory(db, config.memory);
  const gone: string[] = [];
  const data = createDataExchange(db, memory, {
    picturePath: (file) => `/pictures/${file}`,
    removePicture: (file) => gone.push(file),
    removeSpeech: (file) => gone.push(file),
  });
  const exported = () => JSON.parse(JSON.stringify(data.exportData("odin"))) as File;
  const apply = (file: unknown) => data.importData("odin", file, false).summary;
  const words = () =>
    chats
      .tree("chat-0001")
      .activePath()
      .map((m) => m.content.map(blockText).join(""));
  return { db, chats, memory, data, exported, apply, words, greeting, answer, reply, gone };
}

function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof DataFileError) return err.message;
    throw err;
  }
  throw new Error("expected a DataFileError");
}

describe("your data", () => {
  it("exports companions with their chats as trees, and the same file back changes nothing", () => {
    const { exported, apply, reply } = setup();
    const file = exported();
    const lina = file.companions[0]!;
    expect(lina).toMatchObject({
      id: "comp-0001",
      name: "Lina",
      quiet: [{ text: "Rain" }],
      pins: [{ text: "Hello." }],
    });
    expect(lina.memoryFiles!.length).toBeGreaterThan(0);
    const [greeting] = lina.chats[0]!.messages;
    expect(greeting).toMatchObject({
      text: "Hello.",
      replies: [{ text: "Hi there.", replies: [{ id: reply.id, active: true }] }],
    });
    for (const counts of Object.values(apply(file))) expect(counts.added + counts.changed + counts.deleted).toBe(0);
    // A file exported before the rename still reads.
    for (const counts of Object.values(apply({ ...file, format: "valhalla2" }))) {
      expect(counts.added + counts.changed + counts.deleted).toBe(0);
    }
  });

  it("edits, deletes and adds messages the way the chat does", () => {
    const { db, exported, apply, words, answer, reply } = setup();
    const file = exported();
    const greeting = file.companions[0]!.chats[0]!.messages[0]!;
    greeting.text = "Hello, master.";
    // The reply goes; a new one takes its place on the path.
    greeting.replies[0]!.replies = [{ role: "assistant", text: "Coffee?", active: true, replies: [] }];
    expect(apply(file)).toMatchObject({ messages: { added: 1, changed: 1, deleted: 1, unchanged: 1 } });
    expect(words()).toEqual(["Hello, master.", "Hi there.", "Coffee?"]);
    const old = db.prepare("SELECT deleted_at FROM messages WHERE id = ?").get(reply.id) as {
      deleted_at: string | null;
    };
    expect(old.deleted_at).not.toBeNull();
    expect((db.prepare("SELECT count(*) AS n FROM message_revisions").get() as { n: number }).n).toBe(1);
    expect(answer.id).toBeGreaterThan(0);
  });

  it("changes topics, pins and memory files, and deletes a chat left out", () => {
    const { db, memory, exported, apply, chats } = setup();
    const file = exported();
    const lina = file.companions[0]!;
    lina.quiet = [{ text: "Thunder" }];
    lina.pins[0]!.text = "Hello!";
    lina.memoryFiles = [{ path: "notes.md", content: "Likes tea." }];
    lina.chats = [];
    const summary = apply(file);
    expect(summary).toMatchObject({
      quiet: { added: 1, deleted: 1 },
      pins: { changed: 1 },
      chats: { deleted: 1 },
      messages: { deleted: 3 },
      memoryFiles: { added: 1 },
    });
    expect(quietOf(db, "comp-0001").map((q) => q.text)).toEqual(["Thunder"]);
    expect(pinsOf(db, "comp-0001").map((p) => [p.text, p.chatId])).toEqual([["Hello!", null]]);
    expect(memory.files("comp-0001").map((f) => [f.path, f.content])).toEqual([["notes.md", "Likes tea."]]);
    expect(chats.list()).toEqual([]);
  });

  it("adds a companion with a chat, and deletes one left out", () => {
    const { exported, apply, chats } = setup();
    const file = exported();
    file.companions = [
      {
        name: "Bjorn",
        profile: "A bear.",
        quiet: [],
        pins: [],
        pictures: [],
        chats: [{ title: "Woods", messages: [{ role: "assistant", text: "Grr.", replies: [] }] }],
      },
    ];
    expect(apply(file)).toMatchObject({ companions: { added: 1, deleted: 1 }, chats: { added: 1, deleted: 1 } });
    const [woods] = chats.list();
    expect(woods).toMatchObject({ title: "Woods", companionName: "Bjorn" });
    expect(
      chats
        .tree(woods!.id)
        .activePath()
        .map((m) => m.role),
    ).toEqual(["assistant"]);
  });

  it("refuses a bad file, saying where, and changes nothing", () => {
    const { exported, apply, words, answer } = setup();
    const moved = exported();
    const greeting = moved.companions[0]!.chats[0]!.messages[0]!;
    moved.companions[0]!.chats[0]!.messages = [greeting, greeting.replies[0]!];
    greeting.replies = [];
    expect(refusal(() => apply(moved))).toBe(
      "companions[0].chats[0].messages[1]: a message stays where it is in the chat",
    );

    const unknown = exported();
    unknown.companions[0]!.chats[0]!.messages[0]!.id = 999;
    expect(refusal(() => apply(unknown))).toMatch(/messages\[0\]\.id: not a message of this chat/);

    const picture = exported();
    picture.companions[0]!.pictures = [{ id: "pict-0001", caption: "New" }];
    expect(refusal(() => apply(picture))).toMatch(/can't be added from a file/);

    const empty = exported();
    empty.companions[0]!.chats[0]!.messages[0]!.text = "";
    expect(refusal(() => apply(empty))).toBe("companions[0].chats[0].messages[0].text: can't be empty");

    expect(refusal(() => apply({ format: "valhalla", version: 1, companions: [] }))).toMatch(/old/i);
    expect(words()).toEqual(["Hello.", "Hi there.", "Tea?"]);
    expect(answer.id).toBeGreaterThan(0);
  });

  it("waits while a companion's memory is being written, and a preview writes nothing", async () => {
    const { data, exported, words } = setup();
    const file = exported();
    file.companions[0]!.chats[0]!.messages[0]!.text = "Hi.";
    expect(data.importData("odin", file, true).summary.messages).toMatchObject({ changed: 1 });
    expect(words()[0]).toBe("Hello.");
    let release!: () => void;
    const held = withMemoryLock("comp-0001", () => new Promise<void>((done) => (release = done)));
    await Promise.resolve();
    expect(refusal(() => data.importData("odin", file, false))).toMatch(/memory is being written/);
    release();
    await held;
    await new Promise((done) => setTimeout(done, 0));
    data.importData("odin", file, false);
    expect(words()[0]).toBe("Hi.");
  });
});
