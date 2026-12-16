// Cultivation points: what a save earns, the limits, and keys that earn once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { award, candidates, isoWeek, pickDay, RULES, type Candidate, type Ledger } from "./points.ts";
import { openDb, Store } from "./store.ts";

const DAY = "2026-12-16";

type Item = { id: string; ws?: string; list: string; ctx?: string; proj?: string; done?: string };
const sys = (x: Record<string, unknown> = {}) => ({
  ws: [{ id: "w" }, { id: "p" }],
  items: [] as Item[],
  projects: [] as Record<string, unknown>[],
  agendas: [],
  refs: [],
  hz: {},
  review: {},
  ...x,
});
const item = (id: string, list: string, x: Partial<Item> = {}): Item => ({ id, ws: "w", list, ...x });
const kinds = (prev: unknown, next: unknown) =>
  candidates(JSON.stringify(prev), next, DAY).map((c) => `${c.kind} ${c.key}`);

const empty: Ledger = { count: () => 0, has: () => false };
const total = (cands: Candidate[], ledger = empty) => award(cands, ledger, DAY).reduce((s, e) => s + e.pts, 0);

/** A store and a user whose saves are scored, as PUT /api/state does. */
function scoredStore() {
  const s = new Store(openDb(":memory:"), () => 1_000);
  let rev = 0;
  const save = (data: unknown, day = DAY) => {
    rev = s.get("u").rev;
    const r = s.put("u", rev, JSON.stringify(data), { day, scorer: (prev) => candidates(prev, data, day) });
    assert.ok(r.ok);
    rev = r.rev;
    return r.points ?? [];
  };
  const pts = () => s.pointsByDay("u").reduce((sum, d) => sum + d.pts, 0);
  return { s, save, pts };
}

test("isoWeek names the ISO week, with its own year at the edges", () => {
  assert.equal(isoWeek("2026-12-16"), "2026-W51");
  assert.equal(isoWeek("2026-12-14"), "2026-W51");
  assert.equal(isoWeek("2027-01-01"), "2026-W53");
  assert.equal(isoWeek("2025-12-29"), "2026-W01");
});

test("the user's day counts when it is within a day of the server's, else the server's", () => {
  const now = Date.parse("2026-12-16T01:00:00Z");
  assert.equal(pickDay("2026-12-15", now), "2026-12-15");
  assert.equal(pickDay("2026-12-17", now), "2026-12-17");
  assert.equal(pickDay("2026-12-01", now), "2026-12-16");
  assert.equal(pickDay("2026-02-30", now), "2026-12-16");
  assert.equal(pickDay("yesterday", now), "2026-12-16");
  assert.equal(pickDay(undefined, now), "2026-12-16");
});

test("nothing on the first save, or to or from the sample data", () => {
  assert.deepEqual(candidates(null, sys({ items: [item("a", "inbox")] }), DAY), []);
  assert.deepEqual(kinds(sys({ sample: true }), sys({ items: [item("a", "inbox")] })), []);
  assert.deepEqual(kinds(sys(), sys({ items: [item("a", "inbox")], sample: true })), []);
});

test("capture, clarify, inbox zero and completion are seen", () => {
  assert.deepEqual(kinds(sys(), sys({ items: [item("a", "inbox")] })), ["capture capture:a"]);
  assert.deepEqual(kinds(sys({ items: [item("a", "inbox")] }), sys({ items: [item("a", "next")] })), [
    "clarify clarify:a",
    "zero zero:w:2026-12-16",
  ]);
  // Two minutes: clarified and done at once.
  assert.deepEqual(
    kinds(
      sys({ items: [item("a", "inbox"), item("b", "inbox")] }),
      sys({ items: [item("a", "done"), item("b", "inbox")] }),
    ),
    ["clarify clarify:a", "done done:a"],
  );
  // Filed in Reference or put on an agenda: the item is gone, and it counts as clarified.
  assert.deepEqual(kinds(sys({ items: [item("a", "inbox")] }), sys({ items: [], refs: [{ id: "r" }] })), [
    "clarify clarify:a",
    "zero zero:w:2026-12-16",
    "organize org:ref:r",
  ]);
  // Junk is clarified too.
  assert.ok(
    kinds(sys({ items: [item("a", "inbox")] }), sys({ items: [item("a", "trash")] })).includes("clarify clarify:a"),
  );
});

test("organizing earns: contexts, projects, moves between lists, planning, horizons", () => {
  const before = sys({ items: [item("a", "next")], projects: [{ id: "P", status: "active", bs: [], groups: [] }] });
  assert.deepEqual(kinds(before, sys({ items: [item("a", "next", { ctx: "@calls" })], projects: before.projects })), [
    "organize org:item:a:@calls|",
  ]);
  assert.deepEqual(kinds(before, sys({ items: [item("a", "someday")], projects: before.projects })), [
    "organize org:list:a:someday",
  ]);
  const planned = { id: "P", status: "active", outcome: "Done right", bs: [{ id: "b1" }], groups: ["Research"] };
  assert.deepEqual(kinds(before, sys({ items: before.items, projects: [planned, { id: "Q", status: "active" }] })), [
    "organize org:pf:P:outcome",
    "organize org:bs:b1",
    "organize org:grp:P:Research",
    "organize org:proj:Q",
  ]);
  assert.deepEqual(kinds(sys(), sys({ hz: { w: { areas: ["Health"], goals: [], vision: [], purpose: "Calm" } } })), [
    "organize org:hz:w:areas:Health",
    "organize org:hz:w:purpose",
  ]);
  assert.deepEqual(
    kinds(sys({ agendas: [{ id: "g", items: ["one"] }] }), sys({ agendas: [{ id: "g", items: ["one", "two"] }] })),
    ["organize org:ag:g:two"],
  );
});

test("the weekly review: steps and finishing it", () => {
  const prev = sys({ review: { w: { done: { inbox: true }, last: "2026-12-01" } } });
  const next = sys({ review: { w: { done: { inbox: true, next: true }, last: "2026-12-01" } } });
  assert.deepEqual(kinds(prev, next), ["step step:w:2026-W51:next"]);
  assert.deepEqual(kinds(next, sys({ review: { w: { done: {}, last: DAY } } })), ["review review:w:2026-W51"]);
});

test("a hundred completions in a day earn 35, no more than a solid day", () => {
  const cands: Candidate[] = Array.from({ length: 100 }, (_, n) => ({ kind: "done", key: `done:${n}` }));
  assert.equal(total(cands), 35);
  assert.equal(total(cands.slice(0, 5)), 25);
  // The limit counts what was already earned today.
  assert.equal(total(cands.slice(0, 5), { count: () => 5, has: () => false }), 5);
  // Over the limit, events are kept at 0 points so the statistics still count them.
  assert.equal(award(cands, empty, DAY).length, 100);
});

test("adding tasks earns little, and only up to its limit", () => {
  const caps: Candidate[] = Array.from({ length: 50 }, (_, n) => ({ kind: "capture", key: `capture:${n}` }));
  assert.equal(total(caps), RULES.capture.perDay);
});

test("a finished project earns more than its actions added together", () => {
  const items = [item("a", "done", { proj: "P" }), item("b", "done", { proj: "P" }), item("c", "next", { proj: "P" })];
  const cands = candidates(
    JSON.stringify(sys({ items, projects: [{ id: "P", status: "active" }] })),
    sys({ items, projects: [{ id: "P", status: "done" }] }),
    DAY,
  );
  assert.deepEqual(cands, [{ kind: "project", key: "project:P", pts: 20 }]);
  assert.ok(total(cands) > 2 * 5);
  // A project with no completed action earns nothing for finishing.
  assert.deepEqual(
    candidates(
      JSON.stringify(sys({ projects: [{ id: "Q", status: "active" }] })),
      sys({ projects: [{ id: "Q", status: "done" }] }),
      DAY,
    ),
    [],
  );
});

test("the weekly review earns most, then inbox zero", () => {
  assert.ok(RULES.review.pts > RULES.zero.pts);
  assert.ok(RULES.zero.pts >= RULES.project.max / 2);
  assert.ok(RULES.review.pts > RULES.project.max);
});

test("undo and redo, or a restore from Trash, never earn twice", () => {
  const { save, pts } = scoredStore();
  save(sys({ items: [item("a", "next")] }));
  save(sys({ items: [item("a", "done")] }));
  assert.equal(pts(), 5);
  save(sys({ items: [item("a", "next")] })); // undo
  save(sys({ items: [item("a", "done")] })); // redo
  save(sys({ items: [item("a", "trash")] }));
  save(sys({ items: [item("a", "done")] }));
  assert.equal(pts(), 5);
});

test("inbox zero once per workspace per day; reviews once per workspace per week", () => {
  const { save, pts } = scoredStore();
  save(sys()); // the first save earns nothing
  save(sys({ items: [item("a", "inbox")] })); // capture 1
  save(sys({ items: [item("a", "next")] })); // clarify 2 + zero 25
  save(sys({ items: [item("a", "next"), item("b", "inbox")] })); // capture 1
  save(sys({ items: [item("a", "next"), item("b", "someday")] })); // clarify 2, no second zero today
  assert.equal(pts(), 1 + 2 + 25 + 1 + 2);
  save(sys({ items: [item("a", "next"), item("b", "someday")], review: { w: { done: {}, last: DAY } } }));
  save(
    sys({ items: [item("a", "next"), item("b", "someday")], review: { w: { done: {}, last: "2026-12-17" } } }),
    "2026-12-17",
  );
  assert.equal(pts(), 31 + 60);
  save(
    sys({ items: [item("a", "next"), item("b", "someday")], review: { w: { done: {}, last: "2026-12-21" } } }),
    "2026-12-21",
  );
  assert.equal(pts(), 31 + 120);
});

test("an import earns nothing, and a deleted user's points go with them", () => {
  const { s, save } = scoredStore();
  save(sys());
  s.replace("u", JSON.stringify(sys({ items: [item("a", "done")] })));
  assert.deepEqual(s.pointsByDay("u"), []);
  save(sys({ items: [item("a", "done"), item("b", "inbox")] }));
  assert.equal(s.pointsByDay("u").length, 1);
  s.deleteOwners(["u"], 1);
  assert.deepEqual(s.pointsByDay("u"), []);
});
