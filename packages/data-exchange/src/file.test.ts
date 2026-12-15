import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { DataFileError, dataFile, mirror, previewOrApply, readDataFile, readId, readText } from "./file.ts";

test("dataFile wraps the body in the envelope", () => {
  const f = dataFile("loggbok", { notes: [] }, new Date("2026-12-14T10:00:00Z"));
  assert.deepEqual(f, { format: "loggbok", version: 2, exportedAt: "2026-12-14T10:00:00.000Z", notes: [] });
});

test("readDataFile refuses other modules, old backups and non-files", () => {
  assert.throws(() => readDataFile([], "loggbok"), /not an Axis 2 data file/);
  assert.throws(() => readDataFile({ format: "chronos", version: 2 }, "loggbok"), /a chronos file, not a loggbok file/);
  assert.throws(() => readDataFile({ format: "loggbok", version: 1 }, "loggbok"), /old backup \(version 1\)/);
  assert.throws(() => readDataFile({ format: "loggbok", version: 3 }, "loggbok"), /version 3/);
  assert.deepEqual(readDataFile({ format: "loggbok", version: 2, notes: [] }, "loggbok").notes, []);
});

test("field readers say where the problem is", () => {
  assert.throws(
    () => readText("x".repeat(11), "notes[3].title", { max: 10 }),
    (err: unknown) => err instanceof DataFileError && err.message === "notes[3].title: at most 10 characters",
  );
  assert.equal(readId(undefined, "a"), null);
  assert.equal(readId("abc-1_2", "a"), "abc-1_2");
  assert.throws(() => readId("a/b", "notes[0].id"), /notes\[0\]\.id/);
  assert.throws(() => readId("abc", "x", (id) => id.length > 5), /isn't one this module makes/);
});

const saved = new Map([
  ["a", { text: "one" }],
  ["b", { text: "two" }],
  ["c", { text: "three" }],
]);
const same = (s: { text: string }, i: { text: string }) => s.text === i.text;

test("mirror: unchanged, changed, added (with and without id) and deleted", () => {
  const plan = mirror({
    existing: saved,
    incoming: [
      { id: "a", where: "notes[0]", text: "one" },
      { id: "b", where: "notes[1]", text: "TWO" },
      { id: null, where: "notes[2]", text: "new" },
      { id: "z", where: "notes[3]", text: "brought back" },
    ],
    same,
    usedElsewhere: () => false,
  });
  assert.deepEqual(plan.counts, { added: 2, changed: 1, deleted: 1, unchanged: 1 });
  assert.deepEqual(
    plan.add.map((i) => i.id),
    [null, "z"],
  );
  assert.equal(plan.change[0]!.item.id, "b");
  assert.deepEqual(plan.change[0]!.saved, { text: "two" });
  assert.deepEqual(plan.remove, ["c"]);
});

test("mirror refuses an id twice and someone else's id", () => {
  assert.throws(
    () =>
      mirror({
        existing: saved,
        incoming: [
          { id: "a", where: "notes[0]", text: "one" },
          { id: "a", where: "notes[1]", text: "one" },
        ],
        same,
        usedElsewhere: () => false,
      }),
    /notes\[1\]: the id "a" is used twice/,
  );
  assert.throws(
    () =>
      mirror({
        existing: saved,
        incoming: [{ id: "theirs", where: "notes[0]", text: "x" }],
        same,
        usedElsewhere: (id) => id === "theirs",
      }),
    /notes\[0\]: the id "theirs" belongs to someone else/,
  );
});

test("mirror of an empty file deletes everything", () => {
  const plan = mirror({ existing: saved, incoming: [], same, usedElsewhere: () => false });
  assert.deepEqual(plan.counts, { added: 0, changed: 0, deleted: 3, unchanged: 0 });
});

test("previewOrApply rolls a preview back and keeps a real import", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE t (x TEXT)");
  const transaction = <T>(fn: () => T): T => {
    db.exec("BEGIN");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  const work = () => {
    db.prepare("INSERT INTO t VALUES ('row')").run();
    return { rows: { added: 1, changed: 0, deleted: 0, unchanged: 0 } };
  };
  const count = () => (db.prepare("SELECT count(*) AS n FROM t").get() as { n: number }).n;

  const preview = previewOrApply(transaction, true, work);
  assert.equal(preview.preview, true);
  assert.equal(preview.summary.rows!.added, 1);
  assert.equal(count(), 0);

  const applied = previewOrApply(transaction, false, work);
  assert.equal(applied.preview, false);
  assert.equal(count(), 1);

  assert.throws(() =>
    previewOrApply(transaction, false, () => {
      db.prepare("INSERT INTO t VALUES ('half')").run();
      throw new DataFileError("x", "bad");
    }),
  );
  assert.equal(count(), 1);
});
