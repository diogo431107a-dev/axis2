// Atman's store: saving with a revision, and deleting the data of deleted users.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb, Store } from "./store.ts";

const store = () => new Store(openDb(":memory:"), () => 1_000);

test("a new database is at schema version 1, and a new user has nothing saved", () => {
  const s = store();
  assert.equal((s.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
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
  s.deleteOwners(["u1", "nobody"], 7);
  assert.equal(s.get("u1").data, null);
  assert.equal(s.get("u2").data, "{}");
  assert.equal(s.lastDeletedSeq(), 7);
  s.deleteOwners([], 9);
  assert.equal(s.lastDeletedSeq(), 9);
});
