import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { generateKeyBetween } from "fractional-indexing";
import { LIMITS, type DataFile, type MapData, type NewMaps, type Op, type Side } from "../shared/protocol.ts";
import { createDataExchange } from "./data.ts";
import { openDatabase } from "./db.ts";
import { StoreError } from "./errors.ts";
import { createMaps, type Maps } from "./maps.ts";

/** The StoreError a call throws (fails the test if it doesn't throw one). */
function refusal(fn: () => unknown): StoreError {
  try {
    fn();
  } catch (err) {
    if (err instanceof StoreError) return err;
    throw err;
  }
  throw new Error("expected a StoreError");
}

let db: DatabaseSync;
let maps: Maps;
let map: MapData;
let root: string;

beforeEach(() => {
  db = openDatabase(":memory:");
  maps = createMaps(db);
  map = maps.create("odin", { text: "Plans" });
  root = map.nodes[0]!.id;
});

const apply = (ops: Op[], owner = "odin", mapId = map.map.id) => maps.applyOps(owner, mapId, { ops });

/** A create of a new node; its id is returned with it. */
function create(parentId: string, text: string, side: Side | null = null, rank = "a0"): [Op, string] {
  const id = randomUUID();
  return [{ op: "create", id, parentId, rank, side, text }, id];
}

/** The live tree of a map as indented text: "Plans\n  [right] Work\n    Mail". */
function outline(owner = "odin", mapId = map.map.id): string {
  const data = maps.load(owner, mapId);
  const kids = new Map<string | null, typeof data.nodes>();
  for (const n of data.nodes) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  const lines: string[] = [];
  const walk = (id: string | null, depth: number) => {
    const list = (kids.get(id) ?? []).sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
    for (const n of list) {
      lines.push(`${"  ".repeat(depth)}${n.side ? `[${n.side}] ` : ""}${n.text}`);
      walk(n.id, depth + 1);
    }
  };
  walk(null, 0);
  return lines.join("\n");
}

describe("maps", () => {
  it("creates a map with its root, named after the root's first line", () => {
    expect(map.nodes).toHaveLength(1);
    expect(map.nodes[0]).toMatchObject({ parentId: null, side: null, text: "Plans" });
    apply([{ op: "update", id: root, text: "Holidays 2027\nand more" }]);
    expect(maps.list("odin").map((m) => m.name)).toEqual(["Holidays 2027"]);
    maps.create("odin", {});
    expect(maps.list("odin").map((m) => m.name)).toEqual(["Holidays 2027", "Untitled map"]);
  });

  it("keeps each user's maps to themselves", () => {
    expect(maps.list("freya")).toEqual([]);
    expect(refusal(() => maps.load("freya", map.map.id)).status).toBe(404);
    expect(refusal(() => apply([], "freya")).status).toBe(404);
    expect(refusal(() => maps.remove("freya", map.map.id)).status).toBe(404);
    expect(refusal(() => maps.changes("freya", map.map.id, 0)).status).toBe(404);
  });

  it("reorders maps in the sidebar", () => {
    const b = maps.create("odin", { text: "B" }).map.id;
    const c = maps.create("odin", { text: "C" }).map.id;
    expect(maps.move("odin", c, { afterId: null }).map((m) => m.name)).toEqual(["C", "Plans", "B"]);
    expect(maps.move("odin", map.map.id, { afterId: b }).map((m) => m.name)).toEqual(["C", "B", "Plans"]);
    expect(refusal(() => maps.move("odin", c, { afterId: c })).status).toBe(400);
  });

  it("deletes a map with a branch 2,000 levels deep", () => {
    let parent = root;
    const ops: Op[] = [];
    for (let i = 0; i < 2_000; i++) {
      const [op, id] = create(parent, `level ${i}`, i === 0 ? "right" : null);
      ops.push(op);
      parent = id;
    }
    expect(apply(ops).rejected).toEqual([]);
    maps.remove("odin", map.map.id);
    expect(maps.list("odin")).toEqual([]);
    expect(db.prepare("SELECT count(*) AS n FROM nodes").get()).toEqual({ n: 0 });
  });

  it("refuses more maps than the limit", () => {
    for (let i = 1; i < LIMITS.maps; i++) maps.create("odin", {});
    expect(refusal(() => maps.create("odin", {})).code).toBe("too-many");
  });
});

describe("ops", () => {
  it("adds, edits, moves, deletes and restores nodes", () => {
    const [a, work] = create(root, "Work", "right", "a1");
    const [b, home] = create(root, "Home", "left", "a0");
    const [c, mail] = create(work, "Mail");
    expect(apply([a, b, c])).toEqual({ rev: 1, rejected: [] });
    expect(outline()).toBe("Plans\n  [left] Home\n  [right] Work\n    Mail");

    expect(apply([{ op: "move", id: mail, parentId: home, rank: "a0", side: null }]).rev).toBe(2);
    expect(apply([{ op: "update", id: work, text: "Job", collapsed: true }]).rev).toBe(3);
    expect(outline()).toBe("Plans\n  [left] Home\n    Mail\n  [right] Job");
    expect(maps.load("odin", map.map.id).nodes.find((n) => n.id === work)?.collapsed).toBe(true);

    apply([{ op: "delete", id: home }]);
    expect(outline()).toBe("Plans\n  [right] Job");
    apply([{ op: "restore", id: home }]);
    expect(outline()).toBe("Plans\n  [left] Home\n    Mail\n  [right] Job");
  });

  it("can apply the same batch twice", () => {
    const [a] = create(root, "Work", "right");
    expect(apply([a]).rev).toBe(1);
    expect(apply([a])).toEqual({ rev: null, rejected: [] });
    expect(apply([{ op: "update", id: a.id, text: "Work" }]).rev).toBe(null);
  });

  it("gives main branches a side and no other node one", () => {
    const [a, work] = create(root, "Work", "right");
    apply([a]);
    const [noSide] = create(root, "No side", null);
    const [sided] = create(work, "Sided", "left");
    expect(apply([noSide, sided]).rejected.map((r) => r.reason)).toEqual([
      "a main branch needs a side",
      "only main branches have a side",
    ]);
    expect(apply([{ op: "move", id: work, parentId: root, rank: "a1", side: "left" }]).rejected).toEqual([]);
    expect(outline()).toBe("Plans\n  [left] Work");
  });

  it("keeps the centre in place", () => {
    const [a, work] = create(root, "Work", "right");
    apply([a]);
    const reasons = apply([
      { op: "move", id: root, parentId: work, rank: "a0", side: null },
      { op: "delete", id: root },
      { op: "update", id: root, collapsed: true },
    ]).rejected.map((r) => r.reason);
    expect(reasons).toEqual([
      "the centre of a map can't be moved or deleted",
      "the centre of a map can't be moved or deleted",
      "the centre of a map can't be folded",
    ]);
  });

  it("refuses to put a node inside itself", () => {
    const [a, work] = create(root, "Work", "right");
    const [b, mail] = create(work, "Mail");
    apply([a, b]);
    expect(apply([{ op: "move", id: work, parentId: mail, rank: "a0", side: null }]).rejected[0]?.reason).toBe(
      "would put a node inside itself",
    );
  });

  it("keeps nodes and arrows inside their map", () => {
    const other = maps.create("odin", { text: "Other" });
    const otherRoot = other.nodes[0]!.id;
    const [a, work] = create(root, "Work", "right");
    apply([a]);
    const reasons = apply(
      [
        { op: "create", id: work, parentId: otherRoot, rank: "a0", side: "right" },
        { op: "update", id: work, text: "stolen" },
        { op: "move", id: work, parentId: otherRoot, rank: "a0", side: "right" },
        { op: "createArrow", id: randomUUID(), fromId: work, toId: otherRoot },
      ],
      "odin",
      other.map.id,
    ).rejected.map((r) => r.reason);
    expect(reasons).toEqual(["id already in use", "unknown node", "unknown node", "unknown node"]);
  });

  it("adds, labels, deletes and restores arrows", () => {
    const [a, work] = create(root, "Work", "right");
    const [b, home] = create(root, "Home", "left");
    const arrow = randomUUID();
    apply([a, b, { op: "createArrow", id: arrow, fromId: work, toId: home, label: "pays for" }]);
    expect(maps.load("odin", map.map.id).arrows).toEqual([
      { id: arrow, fromId: work, toId: home, label: "pays for", deletedAt: null },
    ]);
    apply([{ op: "updateArrow", id: arrow, label: "funds" }]);
    expect(maps.load("odin", map.map.id).arrows[0]?.label).toBe("funds");
    apply([{ op: "deleteArrow", id: arrow }]);
    expect(maps.load("odin", map.map.id).arrows).toEqual([]);
    apply([{ op: "restoreArrow", id: arrow }]);
    expect(maps.load("odin", map.map.id).arrows).toHaveLength(1);
    const bad = apply([
      { op: "createArrow", id: randomUUID(), fromId: work, toId: work },
      { op: "updateArrow", id: arrow, label: "two\nlines" },
    ]).rejected.map((r) => r.reason);
    expect(bad).toEqual(["an arrow needs two different nodes", "label must be one line"]);
  });

  it("refuses more nodes than a map holds, counting deleted ones until they are purged", () => {
    // One short of full, in one step: filling it op by op is slow.
    const children = Array.from({ length: LIMITS.mapNodes - 2 }, (_, i) => ({ text: `n${i}`, side: "right" }));
    const [mapId] = maps.addMaps("odin", { maps: [{ root: { text: "Full", children } }] }).ids;
    const nodes = maps.load("odin", mapId!).nodes;
    const fullRoot = nodes.find((n) => n.parentId === null)!.id;
    const last = nodes.reduce((max, n) => (n.rank > max ? n.rank : max), "");

    const [filling] = create(fullRoot, "the last one", "right", generateKeyBetween(last, null));
    expect(apply([filling], "odin", mapId).rejected).toEqual([]);
    apply([{ op: "delete", id: filling.id }], "odin", mapId);
    const [one] = create(fullRoot, "one too many", "left");
    expect(apply([one], "odin", mapId).rejected[0]?.reason).toBe(`a map holds at most ${LIMITS.mapNodes} nodes`);
  });

  it("refuses text over the limit and malformed ops", () => {
    const [a] = create(root, "x".repeat(LIMITS.textChars + 1), "right");
    const reasons = apply([a, { op: "fly", id: randomUUID() } as unknown as Op]).rejected.map((r) => r.reason);
    expect(reasons).toEqual([`text is longer than ${LIMITS.textChars} characters`, "unknown op"]);
    expect(refusal(() => maps.applyOps("odin", map.map.id, { ops: "nope" })).status).toBe(400);
  });
});

describe("changes and purging", () => {
  it("lists what changed after a revision, deleted nodes included", () => {
    const [a, work] = create(root, "Work", "right");
    apply([a]);
    const [b] = create(work, "Mail");
    apply([b, { op: "delete", id: work }]);
    const changes = maps.changes("odin", map.map.id, 1);
    if (changes.reset) throw new Error("unexpected reset");
    expect(changes.rev).toBe(2);
    expect(changes.nodes.map((n) => n.text).sort()).toEqual(["Mail", "Work"]);
    expect(changes.nodes.find((n) => n.id === work)?.deletedAt).not.toBeNull();
  });

  it("purges branches deleted long ago, 2,000 levels deep, and makes older pages reload", () => {
    let parent = root;
    const ops: Op[] = [];
    for (let i = 0; i < 2_000; i++) {
      const [op, id] = create(parent, `level ${i}`, i === 0 ? "right" : null);
      ops.push(op);
      parent = id;
    }
    const top = ops[0]!.id;
    apply(ops);
    const arrow = randomUUID();
    apply([{ op: "createArrow", id: arrow, fromId: root, toId: parent }]);
    apply([{ op: "delete", id: top }]);
    const before = maps.load("odin", map.map.id).rev;

    expect(maps.purge(new Date())).toBe(0);
    expect(maps.purge(new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    expect(db.prepare("SELECT count(*) AS n FROM nodes").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT count(*) AS n FROM arrows").get()).toEqual({ n: 0 });
    expect(maps.changes("odin", map.map.id, before)).toEqual({ reset: true });
    const after = maps.load("odin", map.map.id).rev;
    expect(after).toBe(before + 1);
    expect(maps.changes("odin", map.map.id, after)).toEqual({ rev: after, nodes: [], arrows: [] });
  });
});

describe("adding maps (OPML)", () => {
  it("gives main branches without a side the shorter side, and drops bad arrows", () => {
    const file: NewMaps = {
      maps: [
        {
          root: {
            text: "From OPML",
            children: [{ text: "A", children: [{ text: "a1" }, { text: "a2" }] }, { text: "B" }, { text: "C" }],
          },
          arrows: [
            { from: 1, to: 1 },
            { from: 0, to: 99 },
            { from: 2, to: 4, label: "x" },
          ],
        },
      ],
    };
    const result = maps.addMaps("odin", file);
    expect(result).toMatchObject({ maps: 1, nodes: 6, droppedArrows: 2 });
    expect(outline("odin", result.ids[0])).toBe("From OPML\n  [right] A\n    a1\n    a2\n  [left] B\n  [left] C");
    expect(maps.load("odin", result.ids[0]!).arrows).toHaveLength(1);
    expect(maps.addMaps("odin", file).ids[0]).not.toBe(result.ids[0]);
  });

  it("refuses a bad map, changing nothing", () => {
    const bad = { maps: [{ root: { text: "ok" } }, { root: { text: 5 } }] };
    expect(refusal(() => maps.addMaps("odin", bad)).message).toBe("Map 2: A node's text must be a string");
    expect(maps.list("odin")).toHaveLength(1);
  });
});

describe("your data", () => {
  let data: ReturnType<typeof createDataExchange>;
  beforeEach(() => {
    data = createDataExchange(db);
  });
  const exported = (owner = "odin"): DataFile => structuredClone(data.exportData(owner));
  const save = (file: unknown, owner = "odin", preview = false) => data.importData(owner, file, preview).summary;
  const none = { added: 0, changed: 0, deleted: 0 };

  function fill() {
    const [a, work] = create(root, "Work", "right", "a1");
    const [b, home] = create(root, "Home", "left", "a0");
    const [c, mail] = create(work, "Mail");
    const [d, garden] = create(home, "Garden");
    apply([a, b, c, d, { op: "update", id: home, collapsed: true }]);
    const arrow = randomUUID();
    apply([{ op: "createArrow", id: arrow, fromId: mail, toId: home, label: "about" }]);
    return { work, home, mail, garden, arrow };
  }

  it("exports every map with ids, nested; the same file changes nothing", () => {
    const { work, home, mail, garden, arrow } = fill();
    const file = exported();
    expect(file).toMatchObject({ format: "mimir", version: 2 });
    expect(file.maps[0]).toEqual({
      id: map.map.id,
      root: {
        id: root,
        text: "Plans",
        children: [
          { id: home, text: "Home", side: "left", collapsed: true, children: [{ id: garden, text: "Garden" }] },
          { id: work, text: "Work", side: "right", children: [{ id: mail, text: "Mail" }] },
        ],
      },
      arrows: [{ id: arrow, from: mail, to: home, label: "about" }],
    });
    expect(save(file)).toEqual({
      maps: { ...none, unchanged: 1 },
      nodes: { ...none, unchanged: 5 },
      arrows: { ...none, unchanged: 1 },
    });
  });

  it("edits, moves, adds and deletes as the file says; open pages load the map again", () => {
    const { work, home, mail, garden } = fill();
    const rev = maps.load("odin", map.map.id).rev;
    const file = exported();
    const [homeNode, workNode] = file.maps[0]!.root.children!;
    workNode!.text = "Job";
    // Mail moves under Home, after Garden; Work gets a new child; the arrow goes.
    homeNode!.children!.push(workNode!.children![0]!);
    workNode!.children = [{ text: "Meetings" } as never];
    file.maps[0]!.arrows = [];
    // A new map, with an arrow between nodes the file names.
    const a = randomUUID();
    const b = randomUUID();
    file.maps.unshift({
      root: {
        text: "New",
        children: [
          { id: a, text: "x" },
          { id: b, text: "y" },
        ],
      },
      arrows: [{ from: a, to: b, label: "" }],
    } as never);

    expect(save(file, "odin", true)).toEqual({
      maps: { added: 1, changed: 0, deleted: 0, unchanged: 1 },
      nodes: { added: 4, changed: 2, deleted: 0, unchanged: 3 },
      arrows: { added: 1, changed: 0, deleted: 1, unchanged: 0 },
    });
    expect(maps.load("odin", map.map.id).rev).toBe(rev);

    save(file);
    expect(maps.list("odin").map((m) => m.name)).toEqual(["New", "Plans"]);
    expect(outline()).toBe("Plans\n  [left] Home\n    Garden\n    Mail\n  [right] Job\n    Meetings");
    const after = maps.load("odin", map.map.id);
    expect(after.arrows).toEqual([]);
    expect(maps.changes("odin", map.map.id, rev)).toEqual({ reset: true });
    expect(outline("odin", maps.list("odin")[0]!.id)).toBe("New\n  [right] x\n  [left] y");
    expect([work, home, mail, garden].every((id) => after.nodes.some((n) => n.id === id))).toBe(true);
  });

  it("deletes left-out nodes as the editor does, and brings them back by id; left-out maps go", () => {
    const { work, mail } = fill();
    const other = maps.create("odin", { text: "Other" }).map.id;
    const before = exported();
    const file = exported();
    file.maps = file.maps.filter((m) => m.id !== other);
    file.maps[0]!.root.children = file.maps[0]!.root.children!.filter((c) => c.id !== work);
    file.maps[0]!.arrows = []; // its arrow starts at Mail, inside Work
    expect(save(file)).toEqual({
      maps: { ...none, deleted: 1, unchanged: 1 },
      nodes: { ...none, deleted: 3, unchanged: 3 },
      arrows: { ...none, deleted: 1, unchanged: 0 },
    });
    expect(outline()).toBe("Plans\n  [left] Home\n    Garden");
    expect(maps.list("odin").map((m) => m.name)).toEqual(["Plans"]);
    // Work and Mail are deleted, not gone: the older file brings them back with the same ids.
    expect(save(before).nodes).toMatchObject({ added: 3 });
    const back = maps.load("odin", map.map.id).nodes;
    expect(back.some((n) => n.id === mail && n.deletedAt === null)).toBe(true);
  });

  it("refuses a bad file whole, saying where, and someone else's ids", () => {
    fill();
    let file = exported();
    file.maps[0]!.root.children![0]!.text = 5 as never;
    expect(() => save(file)).toThrow(/^maps\[0\]\.root\.children\[0\]\.text: text must be a string/);
    file = exported();
    file.maps[0]!.arrows[0]!.to = randomUUID();
    expect(() => save(file)).toThrow(/^maps\[0\]\.arrows\[0\]\.to: must be the id of a node in this map/);
    file = exported();
    file.maps[0]!.root.id = file.maps[0]!.root.children![0]!.id;
    expect(() => save(file)).toThrow(/the centre of a map keeps its id/);
    expect(() => save(exported(), "freya")).toThrow(/belongs to someone else/);
    expect(() => save({ format: "mimir", version: 1, maps: [] })).toThrow(/old backup/);
    expect(outline()).toBe("Plans\n  [left] Home\n    Garden\n  [right] Work\n    Mail");
    expect(maps.list("freya")).toEqual([]);
  });
});

describe("removed users", () => {
  it("deletes the maps of users deleted from Heimdall", () => {
    maps.create("freya", { text: "Hers" });
    maps.create("freya", { text: "Hers too" });
    expect(maps.lastDeletedSeq()).toBe(0);
    expect(maps.forgetOwners(["freya", "loki"], 5)).toEqual([{ owner: "freya", maps: 2 }]);
    expect(maps.lastDeletedSeq()).toBe(5);
    expect(maps.list("freya")).toEqual([]);
    expect(maps.list("odin")).toHaveLength(1);
  });
});

describe("sharing a map", () => {
  const share = (person: string, permission: "read" | "write") => maps.putShare("odin", map.map.id, person, permission);

  it("shows a shared map to those it is shared with, after their own", () => {
    const own = maps.create("freya", { text: "Mine" });
    share("freya", "read");
    expect(maps.list("freya").map((m) => [m.name, m.role, m.owner])).toEqual([
      ["Mine", "owner", "freya"],
      ["Plans", "viewer", "odin"],
    ]);
    expect(maps.list("odin")[0]).toMatchObject({ role: "owner", shared: true });
    expect(maps.load("freya", map.map.id).map).toMatchObject({ role: "viewer", shared: false });
    expect(refusal(() => maps.load("thor", map.map.id)).status).toBe(404);
    expect(maps.list("thor")).toEqual([]);
    void own;
  });

  it("lets a reader look and catch up, and nothing else", () => {
    share("freya", "read");
    const [op] = create(root, "Work", "right");
    apply([op]);
    expect(outline("freya")).toBe("Plans\n  [right] Work");
    expect(maps.changes("freya", map.map.id, 0)).toMatchObject({ rev: 1 });
    expect(refusal(() => apply([create(root, "Mine", "left")[0]], "freya")).code).toBe("forbidden");
    expect(refusal(() => maps.remove("freya", map.map.id)).status).toBe(403);
    expect(refusal(() => maps.move("freya", map.map.id, { afterId: null })).status).toBe(404);
  });

  it("lets a writer change nodes and arrows, counted against the owner; the map itself stays the owner's", () => {
    share("freya", "write");
    const [a, aId] = create(root, "Work", "right");
    const [b, bId] = create(root, "Home", "left");
    expect(apply([a, b], "freya").rejected).toEqual([]);
    expect(apply([{ op: "createArrow", id: randomUUID(), fromId: aId, toId: bId }], "freya").rejected).toEqual([]);
    expect(outline("odin")).toBe("Plans\n  [right] Work\n  [left] Home");
    expect(maps.load("odin", map.map.id).arrows).toHaveLength(1);
    expect(maps.list("freya")).toHaveLength(1);
    expect(refusal(() => maps.remove("freya", map.map.id)).status).toBe(403);
    expect(refusal(() => maps.shares("freya", map.map.id)).status).toBe(403);
    expect(refusal(() => maps.putShare("freya", map.map.id, "thor", "read")).status).toBe(403);
    // What she added is in the owner's file, not hers.
    const data = createDataExchange(db);
    expect(data.exportData("freya").maps).toEqual([]);
    expect(JSON.stringify(data.exportData("odin"))).toContain("Home");
  });

  it("checks each share, changes what someone may do, and stops at 50", () => {
    expect(refusal(() => share("odin", "read")).code).toBe("invalid");
    expect(refusal(() => maps.putShare("odin", map.map.id, "freya", "all")).code).toBe("invalid");
    share("freya", "read");
    expect(share("freya", "write")).toEqual([{ username: "freya", permission: "write" }]);
    for (let i = 1; i < LIMITS.sharesPerMap; i++) share(`user-${i}`, "read");
    expect(refusal(() => share("one-more", "read")).code).toBe("invalid");
  });

  it("lets someone take a shared map off their list, and the owner stop sharing", () => {
    share("freya", "read");
    share("thor", "read");
    maps.removeShare("freya", map.map.id, "freya");
    expect(maps.list("freya")).toEqual([]);
    expect(refusal(() => maps.removeShare("freya", map.map.id, "freya")).status).toBe(404);
    expect(refusal(() => maps.removeShare("thor", map.map.id, "odin")).status).toBe(403);
    maps.removeShare("odin", map.map.id, "thor");
    expect(maps.list("odin")[0]!.shared).toBe(false);
  });

  it("ends shares with deleted maps and deleted users", () => {
    share("freya", "read");
    maps.forgetOwners(["freya"], 1);
    expect(maps.shares("odin", map.map.id)).toEqual([]);
    share("thor", "read");
    maps.remove("odin", map.map.id);
    expect(db.prepare("SELECT count(*) AS n FROM map_shares").get()).toEqual({ n: 0 });
  });
});
