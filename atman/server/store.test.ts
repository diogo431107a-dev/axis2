// Atman's store: saving with a revision, mail waiting for the page, and deleting the data of
// deleted users.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PENDING_MAIL, openDb, Store } from "./store.ts";

const store = () => new Store(openDb(":memory:"), () => 1_000);

test("a new database is at schema version 2, and a new user has nothing saved", () => {
  const s = store();
  assert.equal((s.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 2);
  assert.deepEqual(s.get("u1"), { rev: 0, data: null });
});

test("a save with the current revision goes through and raises it by one", () => {
  const s = store();
  assert.deepEqual(s.put("u1", 0, '{"a":1}'), { ok: true, rev: 1 });
  assert.deepEqual(s.put("u1", 1, '{"a":2}'), { ok: true, rev: 2 });
  assert.deepEqual(s.get("u1"), { rev: 2, data: '{"a":2}' });
});

test("a save with an old revision is refused and returns what is stored", () => {
  const s = store();
  s.put("u1", 0, '{"a":1}');
  s.put("u1", 1, '{"a":2}');
  assert.deepEqual(s.put("u1", 1, '{"a":"stale"}'), { ok: false, current: { rev: 2, data: '{"a":2}' } });
  assert.deepEqual(s.put("u2", 5, "{}"), { ok: false, current: { rev: 0, data: null } });
  assert.equal(s.get("u1").data, '{"a":2}');
});

test("users are kept apart", () => {
  const s = store();
  s.put("u1", 0, '{"who":1}');
  s.put("u2", 0, '{"who":2}');
  assert.equal(s.get("u1").data, '{"who":1}');
  assert.equal(s.get("u2").data, '{"who":2}');
});

test("deleteOwners deletes only those users, and remembers the seq", () => {
  const s = store();
  s.put("u1", 0, "{}");
  s.put("u2", 0, "{}");
  assert.equal(s.lastDeletedSeq(), 0);
  s.addMail("u1", { id: "m-1", title: "t", note: "" });
  s.addMail("u2", { id: "m-2", title: "t", note: "" });
  s.deleteOwners(["u1", "nobody"], 7);
  assert.equal(s.get("u1").data, null);
  assert.deepEqual(s.pendingMail("u1"), []);
  assert.equal(s.pendingMail("u2").length, 1);
  assert.equal(s.get("u2").data, "{}");
  assert.equal(s.lastDeletedSeq(), 7);
  s.deleteOwners([], 9);
  assert.equal(s.lastDeletedSeq(), 9);
});

test("mail waits for its user's page, once, oldest first, until a save holds its id", () => {
  let now = 1;
  const s = new Store(openDb(":memory:"), () => now++);
  assert.equal(s.addMail("u1", { id: "m-b", title: "Second", note: "" }), "added");
  assert.equal(s.addMail("u1", { id: "m-a", title: "Third", note: "n" }), "added");
  assert.equal(s.addMail("u1", { id: "m-b", title: "Second", note: "" }), "known");
  assert.equal(s.addMail("u2", { id: "m-c", title: "Other", note: "" }), "added");
  assert.deepEqual(s.pendingMail("u1"), [
    { id: "m-b", title: "Second", note: "", receivedAt: 1 },
    { id: "m-a", title: "Third", note: "n", receivedAt: 2 },
  ]);
  s.ackMail("u1", ["m-b", "m-c", "x"]);
  assert.deepEqual(
    s.pendingMail("u1").map((m) => m.id),
    ["m-a"],
  );
  assert.equal(s.pendingMail("u2").length, 1, "another user's mail stays");
});

test("a user has at most MAX_PENDING_MAIL mails waiting", () => {
  const s = store();
  for (let i = 0; i < MAX_PENDING_MAIL; i++)
    assert.equal(s.addMail("u1", { id: `m-${i}`, title: "t", note: "" }), "added");
  assert.equal(s.addMail("u1", { id: "m-over", title: "t", note: "" }), "full");
  assert.equal(s.addMail("u2", { id: "m-other", title: "t", note: "" }), "added");
});
