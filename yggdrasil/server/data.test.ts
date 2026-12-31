import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import type { Node, Op } from "../shared/protocol.ts";
import { createDataExchange, type Applied, type DataBullet, type YggdrasilFile } from "./data.ts";
import { openDatabase } from "./db.ts";
import { createTree, type Tree } from "./tree.ts";

let db: DatabaseSync;
let tree: Tree;
let data: ReturnType<typeof createDataExchange>;
let applied: Applied[];

const ODIN = "odin";
const FREYA = "freya";
const [A, B, C, D] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];

beforeEach(() => {
  db = openDatabase(":memory:");
  tree = createTree(db);
  data = createDataExchange(db, tree);
  applied = [];
  // A(C D) B
  tree.applyOps(ODIN, [
    { op: "create", id: A, parentId: null, rank: "a0", content: "A" },
    { op: "create", id: B, parentId: null, rank: "a1", content: "B" },
    { op: "create", id: C, parentId: A, rank: "a0", content: "C" },
    { op: "create", id: D, parentId: A, rank: "a1", content: "D" },
  ] satisfies Op[]);
});

/** The user's visible tree as "content(children…)" text, siblings in order. */
function shape(nodes: Node[], parentId: string | null = null): string {
  return nodes
    .filter((n) => n.parentId === parentId)
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1))
    .map((n) => {
      const kids = shape(nodes, n.id);
      return kids ? `${n.content}(${kids})` : n.content;
    })
    .join(" ");
}
const visible = (owner = ODIN) => shape(tree.load(owner).nodes);
/** The export as its file would be read back. Not structuredClone: on Windows, a deep outline overflows its stack. */
const exported = (owner = ODIN) => JSON.parse(JSON.stringify(data.exportData(owner))) as YggdrasilFile;
const importFile = (file: unknown, owner = ODIN, preview = false) =>
  data.importData(owner, file, preview, (a) => applied.push(a)).summary;
const find = (list: DataBullet[], content: string): DataBullet => {
  for (const b of list) {
    if (b.content === content) return b;
    const below = b.children.length > 0 ? findOrNull(b.children, content) : null;
    if (below) return below;
  }
  throw new Error(`no bullet ${content}`);
};
const findOrNull = (list: DataBullet[], content: string): DataBullet | null => {
  try {
    return find(list, content);
  } catch {
    return null;
  }
};
const addFile = (id: string, owner = ODIN, name = "photo.jpg") =>
  tree.addFile({ id, owner, uploader: owner, name, type: "image/jpeg", size: 10 });

describe("your data", () => {
  it("exports the outline nested, with ids, and the same file imports as no change", () => {
    const file = exported();
    expect(file).toMatchObject({ format: "yggdrasil", version: 2, files: [] });
    expect(file.bullets.map((b) => b.content)).toEqual(["A", "B"]);
    expect(file.bullets[0]).toMatchObject({ id: A, children: [{ id: C }, { id: D }], starred: false });
    expect(importFile(file)).toEqual({
      bullets: { added: 0, changed: 0, deleted: 0, unchanged: 4 },
      files: { added: 0, changed: 0, deleted: 0, unchanged: 0 },
    });
    expect(applied).toEqual([]);
  });

  it("overwrites, moves, adds and deletes as the file says; a preview changes nothing", () => {
    const file = exported();
    const a = file.bullets[0]!;
    const [c, d] = a.children as [DataBullet, DataBullet];
    c.content = "C, edited";
    a.children = [c]; // D goes
    file.bullets[1]!.children.push({ content: "New", children: [{ content: "Newer" }] } as never);
    file.bullets.reverse(); // B before A

    const before = tree.currentRev();
    expect(importFile(file, ODIN, true).bullets).toEqual({ added: 2, changed: 3, deleted: 1, unchanged: 0 });
    expect(visible()).toBe("A(C D) B");
    expect(tree.currentRev()).toBe(before);
    expect(applied).toEqual([]);

    importFile(file);
    expect(visible()).toBe("B(New(Newer)) A(C, edited)");
    // D is in the recycle bin, not gone; and the page must load the tree again.
    expect(tree.changesSince(ODIN, before)).toEqual({ reset: true });
    expect(applied).toEqual([{ rev: before + 1, notify: [ODIN], removedFiles: [] }]);
    const restored = exported();
    restored.bullets[1]!.children.push({ ...d, content: "D, back" });
    expect(importFile(restored).bullets!.added).toBe(1);
    expect(visible()).toBe("B(New(Newer)) A(C, edited D, back)");
  });

  it("counts only real moves: deleting a bullet doesn't change its siblings", () => {
    const file = exported();
    file.bullets[0]!.children.shift(); // C goes; D is now first
    expect(importFile(file).bullets).toEqual({ added: 0, changed: 0, deleted: 1, unchanged: 3 });
    expect(visible()).toBe("A(D) B");
  });

  it("deletes only the topmost bullet the file leaves out", () => {
    const file = exported();
    file.bullets.shift(); // A, with C and D under it
    expect(importFile(file).bullets!.deleted).toBe(3);
    expect(visible()).toBe("B");
    const deleted = db.prepare("SELECT content FROM nodes WHERE deleted_at IS NOT NULL").all();
    expect(deleted).toEqual([{ content: "A" }]);
  });

  it("renames and deletes files, but never adds one", () => {
    const [f, g] = [randomUUID(), randomUUID()];
    addFile(f);
    addFile(g, ODIN, "scan.pdf");
    const file = exported();
    expect(file.files.map((x) => x.name).sort()).toEqual(["photo.jpg", "scan.pdf"]);
    file.files = [{ ...file.files.find((x) => x.id === f)!, name: "holiday.jpg" }];
    expect(importFile(file).files).toEqual({ added: 0, changed: 1, deleted: 1, unchanged: 0 });
    expect(exported().files.map((x) => x.name)).toEqual(["holiday.jpg"]);
    expect(applied.at(-1)!.removedFiles).toEqual([g]);

    const extra = exported();
    extra.files.push({ ...extra.files[0]!, id: randomUUID() });
    expect(() => importFile(extra)).toThrow(/^files\[1\]\.id: isn't one of your files/);
    extra.files[1] = { name: "x.jpg" } as never;
    expect(() => importFile(extra)).toThrow(/^files\[1\]\.id: is missing/);
    extra.files = [{ ...extra.files[0]!, name: "a/b" }];
    expect(() => importFile(extra)).toThrow(/^files\[0\]\.name: can't hold slashes/);
  });

  it("refuses a bad file whole, saying where, and someone else's ids", () => {
    const file = exported();
    find(file.bullets, "D").completedAt = "yesterday";
    expect(() => importFile(file)).toThrow(/^bullets\[0\]\.children\[1\]: completedAt must be a timestamp/);
    expect(() => importFile(exported(), FREYA)).toThrow(/belongs to someone else/);
    const twice = exported();
    twice.bullets.push(twice.bullets[1]!);
    expect(() => importFile(twice)).toThrow(/twice|more than once/);
    expect(() => importFile({ format: "yggdrasil", version: 1, bullets: [] })).toThrow(/old backup/);
    expect(() => importFile({ ...exported(), format: "valkyrie" })).toThrow();
    expect(visible()).toBe("A(C D) B");
    expect(visible(FREYA)).toBe("");
  });

  it("imports deep outlines without running out of stack", () => {
    let deep: unknown = { content: "leaf" };
    for (let i = 0; i < 999; i++) deep = { content: `level ${i}`, children: [deep] };
    const file: YggdrasilFile = { ...exported(), bullets: [deep as DataBullet] };
    expect(importFile(file).bullets).toMatchObject({ added: 1000, deleted: 4 });
    expect(exported().bullets[0]!.content).toBe("level 998");
    const deeper = { ...file, bullets: [{ content: "top", children: [deep] }] };
    expect(() => importFile(deeper)).toThrow(/nest at most 1000 deep/);
  });
});
