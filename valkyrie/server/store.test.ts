import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { LIMITS, type BoardData } from "../shared/protocol.ts";
import { openDatabase } from "./db.ts";
import { freshRanks, rankAfter } from "./ranks.ts";
import { StoreError, createStore, type Store } from "./store.ts";
import { createDataExchange } from "./data.ts";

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
let store: Store;
let board: BoardData;
/** The template's lists: To do, Doing, Done. */
let todo: string, doing: string, done: string;

beforeEach(() => {
  db = openDatabase(":memory:");
  store = createStore(db);
  const id = store.createBoard("odin", { name: "Work", color: "blue" }).id;
  board = store.board("odin", id);
  [todo, doing, done] = board.lists.map((l) => l.id) as [string, string, string];
});

/** The titles in each list of a board, "To do: A, B | Doing: … ". */
function layout(owner = "odin", boardId = board.board.id): string {
  const data = store.board(owner, boardId);
  return data.lists
    .map(
      (l) =>
        `${l.name}: ${data.cards
          .filter((c) => c.listId === l.id)
          .map((c) => c.title)
          .join(", ")}`,
    )
    .join(" | ");
}

const add = (listId: string, title: string, afterId?: string | null) =>
  store.createCard("odin", { listId, title, ...(afterId === undefined ? {} : { afterId }) }).id;

describe("ranks", () => {
  it("places between neighbours, first and last", () => {
    const [a, b] = freshRanks(2) as [string, string];
    const sibs = [
      { id: "a", rank: a },
      { id: "b", rank: b },
    ];
    const first = rankAfter(sibs, null)!;
    const middle = rankAfter(sibs, "a")!;
    const last = rankAfter(sibs, "b")!;
    expect(first < a && a < middle && middle < b && b < last).toBe(true);
  });

  it("gives up between equal ranks", () => {
    expect(
      rankAfter(
        [
          { id: "a", rank: "a0" },
          { id: "b", rank: "a0" },
        ],
        "a",
      ),
    ).toBeNull();
  });
});

describe("boards", () => {
  it("start from the template, or empty", () => {
    expect(board.lists.map((l) => l.name)).toEqual(["To do", "Doing", "Done"]);
    expect(board.labels.map((l) => l.color)).toEqual(["green", "yellow", "orange", "red", "purple", "blue"]);
    const empty = store.createBoard("odin", { name: "Empty", color: "red", template: false });
    expect(store.board("odin", empty.id)).toMatchObject({ lists: [], labels: [], cards: [] });
  });

  it("are the owner's alone", () => {
    expect(store.boards("freya")).toEqual([]);
    expect(refusal(() => store.board("freya", board.board.id)).status).toBe(404);
    expect(refusal(() => store.createCard("freya", { listId: todo, title: "x" })).status).toBe(404);
    expect(refusal(() => store.deleteBoard("freya", board.board.id)).status).toBe(404);
    expect(store.boards("odin")).toHaveLength(1);
  });

  it("have unique names, ignoring case", () => {
    expect(refusal(() => store.createBoard("odin", { name: "work", color: "red" })).code).toBe("exists");
    store.createBoard("freya", { name: "Work", color: "red" });
  });

  it("check their fields", () => {
    expect(refusal(() => store.createBoard("odin", { name: " ", color: "red" })).code).toBe("invalid");
    expect(refusal(() => store.createBoard("odin", { name: "X", color: "chartreuse" })).code).toBe("invalid");
    expect(refusal(() => store.createBoard("odin", { name: "x".repeat(101), color: "red" })).code).toBe("invalid");
  });

  it("reorder", () => {
    const b = store.createBoard("odin", { name: "B", color: "red" }).id;
    const c = store.createBoard("odin", { name: "C", color: "red" }).id;
    expect(store.moveBoard("odin", c, { afterId: null }).map((x) => x.name)).toEqual(["C", "Work", "B"]);
    expect(store.moveBoard("odin", board.board.id, { afterId: b }).map((x) => x.name)).toEqual(["C", "B", "Work"]);
  });

  it("delete with everything on them", () => {
    const card = add(todo, "A");
    store.createItem("odin", card, { text: "step" });
    store.patchCard("odin", card, { rev: store.card("odin", card).rev, labelIds: [board.labels[0]!.id] });
    store.deleteBoard("odin", board.board.id);
    for (const table of ["lists", "labels", "cards", "card_labels", "checklist_items"]) {
      expect((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n).toBe(0);
    }
  });
});

describe("cards", () => {
  it("are added last, first, or after one", () => {
    const a = add(todo, "A");
    add(todo, "C");
    add(todo, "First", null);
    add(todo, "B", a);
    expect(layout()).toBe("To do: First, A, B, C | Doing:  | Done: ");
  });

  it("move within a list and between lists", () => {
    const a = add(todo, "A");
    const b = add(todo, "B");
    const c = add(todo, "C");
    store.moveCard("odin", a, { listId: todo, afterId: c });
    expect(layout()).toBe("To do: B, C, A | Doing:  | Done: ");
    store.moveCard("odin", c, { listId: todo, afterId: null });
    expect(layout()).toBe("To do: C, B, A | Doing:  | Done: ");
    // Into an empty list, then after a card there.
    store.moveCard("odin", b, { listId: doing, afterId: null });
    store.moveCard("odin", a, { listId: doing, afterId: b });
    expect(layout()).toBe("To do: C | Doing: B, A | Done: ");
  });

  it("refuse odd moves", () => {
    const a = add(todo, "A");
    const b = add(doing, "B");
    expect(refusal(() => store.moveCard("odin", a, { listId: todo, afterId: a })).code).toBe("invalid");
    // b isn't in To do.
    expect(refusal(() => store.moveCard("odin", a, { listId: todo, afterId: b })).code).toBe("invalid");
    expect(refusal(() => store.moveCard("odin", a, { listId: "nope", afterId: null })).status).toBe(404);
    expect(refusal(() => store.moveCard("odin", a, { listId: todo })).code).toBe("invalid");
  });

  it("re-rank a list whose neighbours have equal ranks", () => {
    const a = add(todo, "A");
    const b = add(todo, "B");
    const c = add(todo, "C");
    db.prepare("UPDATE cards SET rank = 'a0'").run();
    // A, B and C tie; ids decide their order. Put C right after the first of them.
    const order = store.board("odin", board.board.id).cards.map((x) => x.id);
    const [first, second] = order.filter((id) => id !== c) as [string, string];
    store.moveCard("odin", c, { listId: todo, afterId: first });
    const after = store.board("odin", board.board.id).cards.map((x) => x.id);
    expect(after).toEqual([first, c, second]);
    const ranks = (db.prepare("SELECT rank FROM cards ORDER BY rank").all() as { rank: string }[]).map((r) => r.rank);
    expect(new Set(ranks).size).toBe(3);
    expect([a, b]).toContain(first);
  });

  it("move to another board, taking matching labels", () => {
    const other = store.createBoard("odin", { name: "Home", color: "green" });
    const home = store.board("odin", other.id);
    const card = add(todo, "A");
    const named = store.createLabel("odin", { boardId: board.board.id, name: "Urgent", color: "red" });
    const green = board.labels[0]!; // unnamed green: Home has one too
    const card0 = store.card("odin", card);
    store.patchCard("odin", card, { rev: card0.rev, labelIds: [named.id, green.id] });

    const moved = store.moveCard("odin", card, { listId: home.lists[0]!.id, afterId: null });
    expect(moved.droppedLabels).toBe(1);
    expect(moved.card.labelIds).toEqual([home.labels[0]!.id]);
    const full = store.card("odin", card);
    expect(full.boardId).toBe(other.id);
    expect(full.rev).toBeGreaterThan(card0.rev);
    expect(store.boards("odin").map((b) => b.cards)).toEqual([0, 1]);
    // Labels from another board can't be put on it.
    expect(refusal(() => store.patchCard("odin", card, { rev: full.rev, labelIds: [named.id] })).code).toBe("invalid");
  });

  it("edit with rev, and refuse a stale one", () => {
    const id = add(todo, "A");
    const { rev } = store.card("odin", id);
    const saved = store.patchCard("odin", id, {
      rev,
      title: " New\ntitle ",
      description: "line 1\nline 2  ",
      dueDate: "2026-10-20",
    });
    expect(saved).toMatchObject({ title: "New title", description: "line 1\nline 2", dueDate: "2026-10-20" });
    expect(saved.rev).toBeGreaterThan(rev);
    const err = refusal(() => store.patchCard("odin", id, { rev, title: "Old" }));
    expect(err.code).toBe("conflict");
    expect(err.card?.title).toBe("New title");
    expect(refusal(() => store.patchCard("odin", id, { rev: saved.rev, dueDate: "2026-02-30" })).code).toBe("invalid");
    expect(refusal(() => store.patchCard("odin", id, { rev: saved.rev, title: "" })).code).toBe("invalid");
    expect(store.patchCard("odin", id, { rev: saved.rev, dueDate: null }).dueDate).toBeNull();
  });

  it("show on the board with their labels, checklist and description", () => {
    const id = add(todo, "A");
    const [green, , , red] = board.labels;
    store.patchCard("odin", id, { rev: store.card("odin", id).rev, labelIds: [red!.id, green!.id], description: "x" });
    const one = store.createItem("odin", id, { text: "one" });
    store.createItem("odin", id, { text: "two" });
    store.updateItem("odin", one.id, { done: true });
    expect(store.board("odin", board.board.id).cards[0]).toMatchObject({
      labelIds: [green!.id, red!.id],
      hasDescription: true,
      checklist: { done: 1, total: 2 },
    });
  });

  it("keep within the limits", () => {
    const insert = db.prepare(
      `INSERT INTO cards (id, owner, board_id, list_id, rank, title, description, rev, created_at, updated_at)
       VALUES (?, 'odin', ?, ?, 'a0', 't', '', 1, '', '')`,
    );
    for (let i = 0; i < LIMITS.boardCards; i++) insert.run(`c${i}`, board.board.id, done);
    expect(refusal(() => add(todo, "one too many")).code).toBe("too-many");
  });
});

describe("lists", () => {
  it("are added, renamed, moved and deleted with their cards", () => {
    const later = store.createList("odin", { boardId: board.board.id, name: "Later" });
    store.updateList("odin", later.id, { name: "Someday" });
    expect(store.moveList("odin", later.id, { afterId: null }).map((l) => l.name)).toEqual([
      "Someday",
      "To do",
      "Doing",
      "Done",
    ]);
    add(later.id, "A");
    store.deleteList("odin", later.id);
    expect(store.board("odin", board.board.id).cards).toEqual([]);
  });
});

describe("checklist", () => {
  it("adds, ticks, moves and deletes items", () => {
    const card = add(todo, "A");
    const a = store.createItem("odin", card, { text: "a" });
    const b = store.createItem("odin", card, { text: "b" });
    expect(store.moveItem("odin", b.id, { afterId: null }).map((i) => i.text)).toEqual(["b", "a"]);
    expect(store.updateItem("odin", a.id, { done: true, text: "A" })).toMatchObject({ text: "A", done: true });
    store.deleteItem("odin", b.id);
    expect(store.card("odin", card).items).toEqual([{ id: a.id, text: "A", done: true }]);
    expect(refusal(() => store.updateItem("freya", a.id, { done: false })).status).toBe(404);
  });
});

describe("your data", () => {
  const data = () => createDataExchange(db);
  const exported = (owner = "odin") => data().exportData(owner);
  const apply = (file: unknown, owner = "odin") => data().importData(owner, file, false).summary;

  it("exports every board in order, with ids, and the same file imports as no change", () => {
    const a = add(todo, "A");
    add(doing, "B");
    store.patchCard("odin", a, {
      rev: store.card("odin", a).rev,
      labelIds: [board.labels[3]!.id],
      dueDate: "2026-11-01",
      description: "notes",
    });
    store.createItem("odin", a, { text: "step" });
    const file = exported();
    expect(file).toMatchObject({ format: "valkyrie", version: 2 });
    const card = file.boards[0]!.lists[0]!.cards[0]!;
    expect(card).toMatchObject({ id: a, title: "A", dueDate: "2026-11-01", labels: [board.labels[3]!.id] });
    expect(card.items).toEqual([{ id: expect.any(String), text: "step", done: false }]);
    const summary = data().importData("odin", file, true).summary;
    for (const counts of Object.values(summary)) expect(counts).toMatchObject({ added: 0, changed: 0, deleted: 0 });
  });

  it("overwrites, moves, adds and deletes as the file says; a preview changes nothing", () => {
    const a = add(todo, "A");
    const b = add(todo, "B");
    add(doing, "C");
    const file = exported();
    const lists = file.boards[0]!.lists;
    const [cardA, cardB] = lists[0]!.cards;
    cardA!.title = "A, renamed";
    lists[2]!.cards.push(cardB!); // B moves to Done
    lists[0]!.cards = [cardA!];
    lists[1]!.cards = []; // C goes
    lists[1]!.cards.push({ title: "New", labels: ["green"] } as never); // a new card, its label by name
    file.boards.push({ name: "Home", color: "teal", labels: [], lists: [{ name: "Chores", cards: [] }] } as never);

    const before = layout();
    const preview = data().importData("odin", file, true);
    expect(preview.summary.cards).toEqual({ added: 1, changed: 2, deleted: 1, unchanged: 0 });
    expect(preview.summary.boards).toEqual({ added: 1, changed: 0, deleted: 0, unchanged: 1 });
    expect(layout()).toBe(before);

    apply(file);
    expect(layout()).toBe("To do: A, renamed | Doing: New | Done: B");
    expect(store.card("odin", b).listId).toBe(done);
    expect(store.card("odin", a).title).toBe("A, renamed");
    const newCard = store.board("odin", board.board.id).cards.find((c) => c.title === "New")!;
    expect(newCard.labelIds).toEqual([board.labels.find((l) => l.color === "green")!.id]);
    expect(store.boards("odin").map((x) => x.name)).toEqual(["Work", "Home"]);

    // Leaving a board out deletes it, with everything on it.
    const again = exported();
    again.boards = again.boards.filter((x) => x.name !== "Work");
    expect(apply(again).cards!.deleted).toBe(3);
    expect(store.boards("odin").map((x) => x.name)).toEqual(["Home"]);
  });

  it("counts only real moves: deleting or adding a card doesn't change the cards after it", () => {
    add(todo, "A");
    add(todo, "B");
    add(todo, "C");
    const file = exported();
    const cards = file.boards[0]!.lists[0]!.cards;
    cards.shift(); // A goes
    cards.unshift({ title: "First" } as never);
    expect(apply(file).cards).toEqual({ added: 1, changed: 0, deleted: 1, unchanged: 2 });
    expect(layout()).toBe("To do: First, B, C | Doing:  | Done: ");
  });

  it("reorders lists and checklist items by their place in the file", () => {
    const a = add(todo, "A");
    store.createItem("odin", a, { text: "one" });
    store.createItem("odin", a, { text: "two" });
    const file = exported();
    const lists = file.boards[0]!.lists;
    file.boards[0]!.lists = [lists[2]!, lists[0]!, lists[1]!];
    const card = file.boards[0]!.lists[1]!.cards[0]!;
    card.items.reverse();
    const summary = apply(file);
    expect(summary.lists!.changed).toBe(3);
    expect(store.board("odin", board.board.id).lists.map((l) => l.name)).toEqual(["Done", "To do", "Doing"]);
    expect(store.card("odin", a).items.map((i) => i.text)).toEqual(["two", "one"]);
  });

  it("refuses a bad file whole, saying where, and someone else's ids", () => {
    add(todo, "A");
    const file = exported();
    file.boards[0]!.lists[0]!.cards[0]!.title = "";
    expect(() => apply(file)).toThrow(/^boards\[0\]\.lists\[0\]\.cards\[0\]\.title: The card's title is empty/);
    expect(() =>
      apply({ ...exported(), boards: [...exported().boards, { ...exported().boards[0], id: null }] }),
    ).toThrow(/boards\[1\]\.name: boards\[0\] is also called Work/);
    const theirs = exported();
    expect(() => apply(theirs, "freya")).toThrow(/belongs to someone else/);
    expect(() => apply({ format: "valkyrie", version: 1, boards: [] })).toThrow(/old backup/);
    expect(layout()).toBe("To do: A | Doing:  | Done: ");
    expect(store.boards("freya")).toEqual([]);
  });
});

it("removes the boards of users deleted from Heimdall", () => {
  add(todo, "A");
  store.createBoard("loki", { name: "Mischief", color: "red" });
  expect(store.lastDeletedSeq()).toBe(0);
  expect(store.forgetOwners(["loki", "baldr"], 2)).toEqual([{ owner: "loki", cards: 0 }]);
  expect(store.lastDeletedSeq()).toBe(2);
  expect(store.boards("loki")).toEqual([]);
  expect(store.boards("odin")).toHaveLength(1);
  expect(store.forgetOwners(["loki"], 3)).toEqual([]);
});

describe("sharing a board", () => {
  const share = (person: string, permission: "read" | "write") =>
    store.putShare("odin", board.board.id, person, permission);

  it("shows a shared board after the user's own, and to nobody else", () => {
    store.createBoard("freya", { name: "Home", color: "green" });
    share("freya", "read");
    expect(store.boards("freya").map((b) => [b.name, b.role, b.owner])).toEqual([
      ["Home", "owner", "freya"],
      ["Work", "viewer", "odin"],
    ]);
    expect(store.boards("odin")[0]).toMatchObject({ role: "owner", shared: true });
    expect(store.board("freya", board.board.id).board).toMatchObject({ role: "viewer", shared: false });
    expect(refusal(() => store.board("thor", board.board.id)).status).toBe(404);
    expect(store.boards("thor")).toEqual([]);
  });

  it("lets a reader look, and nothing else", () => {
    const card = add(todo, "Plan");
    share("freya", "read");
    expect(layout("freya")).toBe("To do: Plan | Doing:  | Done: ");
    expect(store.card("freya", card).title).toBe("Plan");
    const label = board.labels[0]!.id;
    const item = store.createItem("odin", card, { text: "step" }).id;
    for (const fn of [
      () => store.createCard("freya", { listId: todo, title: "Mine" }),
      () => store.patchCard("freya", card, { title: "X" }),
      () => store.deleteCard("freya", card),
      () => store.moveCard("freya", card, { listId: doing, afterId: null }),
      () => store.createList("freya", { boardId: board.board.id, name: "More" }),
      () => store.updateList("freya", todo, { name: "Later" }),
      () => store.createLabel("freya", { boardId: board.board.id, name: "x", color: "red" }),
      () => store.updateLabel("freya", label, { name: "x" }),
      () => store.createItem("freya", card, { text: "more" }),
      () => store.updateItem("freya", item, { done: true }),
    ]) {
      expect(refusal(fn).code).toBe("forbidden");
    }
  });

  it("lets a writer work on lists, cards, checklists and labels, as the owner's; the board stays the owner's", () => {
    share("freya", "write");
    const card = store.createCard("freya", { listId: todo, title: "Hers" }).id;
    store.moveCard("freya", card, { listId: doing, afterId: null });
    const item = store.createItem("freya", card, { text: "step" }).id;
    store.updateItem("freya", item, { done: true });
    const list = store.createList("freya", { boardId: board.board.id, name: "Later" }).id;
    store.updateList("freya", list, { name: "Someday" });
    store.createLabel("freya", { boardId: board.board.id, name: "urgent", color: "red" });
    expect(layout("odin")).toBe("To do:  | Doing: Hers | Done:  | Someday: ");
    expect(store.card("odin", card).items).toEqual([{ id: item, text: "step", done: true }]);
    // What she made is Odin's: it goes with his file, not hers.
    const data = createDataExchange(db);
    expect(JSON.stringify(data.exportData("freya"))).not.toContain("Hers");
    expect(JSON.stringify(data.exportData("odin"))).toContain("Hers");

    expect(refusal(() => store.updateBoard("freya", board.board.id, { name: "Ours" })).status).toBe(403);
    expect(refusal(() => store.deleteBoard("freya", board.board.id)).status).toBe(403);
    expect(refusal(() => store.moveBoard("freya", board.board.id, { afterId: null })).status).toBe(404);
    expect(refusal(() => store.shares("freya", board.board.id)).status).toBe(403);
    expect(refusal(() => store.putShare("freya", board.board.id, "thor", "read")).status).toBe(403);
  });

  it("refuses to move a card between one person's board and another's", () => {
    share("freya", "write");
    const card = add(todo, "Plan");
    const mine = store.createBoard("freya", { name: "Home", color: "green" });
    const myList = store.board("freya", mine.id).lists[0]!.id;
    expect(refusal(() => store.moveCard("freya", card, { listId: myList, afterId: null })).code).toBe("invalid");
    const hers = store.createCard("freya", { listId: myList, title: "Hers" }).id;
    expect(refusal(() => store.moveCard("freya", hers, { listId: todo, afterId: null })).code).toBe("invalid");
    // The owner can still move cards between their own boards.
    const other = store.createBoard("odin", { name: "Side", color: "red" });
    store.moveCard("odin", card, { listId: store.board("odin", other.id).lists[0]!.id, afterId: null });
    expect(layout("freya")).toBe("To do:  | Doing:  | Done: ");
  });

  it("checks each share, changes what someone may do, and stops at 50", () => {
    expect(refusal(() => share("odin", "read")).code).toBe("invalid");
    expect(refusal(() => store.putShare("odin", board.board.id, "freya", "all")).code).toBe("invalid");
    share("freya", "read");
    expect(share("freya", "write")).toEqual([{ username: "freya", permission: "write" }]);
    for (let i = 1; i < LIMITS.sharesPerBoard; i++) share(`user-${i}`, "read");
    expect(refusal(() => share("one-more", "read")).code).toBe("invalid");
  });

  it("lets someone take a shared board off their list, and the owner stop sharing", () => {
    share("freya", "read");
    share("thor", "read");
    store.removeShare("freya", board.board.id, "freya");
    expect(store.boards("freya")).toEqual([]);
    expect(refusal(() => store.removeShare("freya", board.board.id, "freya")).status).toBe(404);
    expect(refusal(() => store.removeShare("thor", board.board.id, "odin")).status).toBe(403);
    store.removeShare("odin", board.board.id, "thor");
    expect(store.boards("odin")[0]!.shared).toBe(false);
  });

  it("ends shares with deleted boards and deleted users", () => {
    share("freya", "read");
    store.forgetOwners(["freya"], 1);
    expect(store.shares("odin", board.board.id)).toEqual([]);
    share("thor", "read");
    store.deleteBoard("odin", board.board.id);
    expect(db.prepare("SELECT count(*) AS n FROM board_shares").get()).toEqual({ n: 0 });
  });
});
