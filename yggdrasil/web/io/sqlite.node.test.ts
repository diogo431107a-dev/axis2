// The reader against databases made by SQLite itself. Runs in Node, for node:sqlite.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { SqliteError, isSqlite, openSqlite } from "./sqlite.ts";

const dir = mkdtempSync(join(tmpdir(), "yggdrasil-sqlite-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
/** The bytes of a database `fill` makes. */
function database(fill: (db: DatabaseSync) => void): Uint8Array<ArrayBuffer> {
  const file = join(dir, `${++n}.db`);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY");
  fill(db);
  db.close();
  return new Uint8Array(readFileSync(file));
}

/** Rows with their bytes as text: comparing long arrays item by item is slow. */
const readable = (rows: Record<string, unknown>[]) =>
  rows.map((r) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v]),
    ),
  );

const noise = (length: number, seed: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + seed * 17) % 256);

describe("openSqlite", () => {
  it.each([512, 1024, 4096, 65536])("reads every row with %i-byte pages", (pageSize) => {
    const expected: Record<string, unknown>[] = [];
    const bytes = database((db) => {
      db.exec(`PRAGMA page_size = ${pageSize}; CREATE TABLE t (id INTEGER UNIQUE, name TEXT, data BLOB, x REAL)`);
      const insert = db.prepare("INSERT INTO t VALUES (?, ?, ?, ?)");
      db.exec("BEGIN");
      for (let i = 0; i < 3000; i++) {
        // Sizes around each page size's overflow limits, and a few far past them.
        const row = {
          id: i,
          name: `nó ${i} 🌳 ${"x".repeat(i % 700)}`,
          data: noise(i % 500 === 0 ? 200_000 : i % 90, i),
          x: i / 7,
        };
        insert.run(row.id, row.name, row.data, row.x);
        expected.push(row);
      }
      db.exec("COMMIT");
    });
    expect(bytes[16]! * 256 + bytes[17]!).toBe(pageSize === 65536 ? 1 : pageSize);
    expect(readable(openSqlite(bytes).rows("t"))).toEqual(readable(expected));
  });

  it("reads payloads of every size around the overflow limits", () => {
    const bytes = database((db) => {
      db.exec("PRAGMA page_size = 512; CREATE TABLE t (data BLOB)");
      for (let i = 0; i < 1600; i++) db.prepare("INSERT INTO t VALUES (?)").run(noise(i, i));
    });
    expect(readable(openSqlite(bytes).rows("t"))).toEqual(
      readable(Array.from({ length: 1600 }, (_, i) => ({ data: noise(i, i) }))),
    );
  });

  it("reads integers of every width, nulls and empty values", () => {
    const values = [0, 1, -1, 127, -128, 32767, -32768, 8388607, -8388608, 2147483647, -2147483648];
    values.push(140737488355327, -140737488355328, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER);
    const bytes = database((db) => {
      db.exec("CREATE TABLE t (v INTEGER, a TEXT, b BLOB, c TEXT)");
      for (const v of values) db.prepare("INSERT INTO t VALUES (?, '', x'', NULL)").run(v);
    });
    expect(openSqlite(bytes).rows("t")).toEqual(values.map((v) => ({ v, a: "", b: new Uint8Array(), c: null })));
  });

  it("gives null for a column added later, and the row's id for INTEGER PRIMARY KEY", () => {
    const bytes = database((db) => {
      db.exec(`CREATE TABLE "t" ("id" INTEGER PRIMARY KEY, [a b] TEXT DEFAULT ('x,y'), UNIQUE ("a b"))`);
      db.exec(`INSERT INTO t VALUES (7, 'old'); ALTER TABLE t ADD COLUMN master_id INTEGER`);
      db.exec(`INSERT INTO t VALUES (-3, 'new', 5)`);
    });
    expect(openSqlite(bytes).rows("t")).toEqual([
      { id: -3, "a b": "new", master_id: 5 },
      { id: 7, "a b": "old", master_id: null },
    ]);
  });

  it("reads UTF-16 databases, and says which tables there are", () => {
    const bytes = database((db) =>
      db.exec("PRAGMA encoding = 'UTF-16le'; CREATE TABLE T (a TEXT); INSERT INTO t VALUES ('árvore 🌳')"),
    );
    const db = openSqlite(bytes);
    expect(db.rows("t")).toEqual([{ a: "árvore 🌳" }]);
    expect(db.has("t")).toBe(true);
    expect(db.has("u")).toBe(false);
    expect(db.rows("u")).toEqual([]);
  });

  it("refuses what isn't a database, or is cut off", () => {
    expect(isSqlite(new TextEncoder().encode("<cherrytree/>"))).toBe(false);
    expect(() => openSqlite(new Uint8Array(200))).toThrow(SqliteError);
    const bytes = database((db) => {
      db.exec("CREATE TABLE t (a BLOB)");
      db.prepare("INSERT INTO t VALUES (?)").run(noise(50_000, 1));
    });
    expect(() => openSqlite(bytes.slice(0, 12_000)).rows("t")).toThrow(SqliteError);
  });

  it("ends with its own error, or an answer, whatever bytes are damaged", () => {
    const bytes = database((db) => {
      db.exec("PRAGMA page_size = 512; CREATE TABLE t (a TEXT, b BLOB)");
      for (let i = 0; i < 60; i++) db.prepare("INSERT INTO t VALUES (?, ?)").run("text", noise(i * 40, i));
    });
    let seed = 1;
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    for (let round = 0; round < 2000; round++) {
      const broken = bytes.slice();
      for (let i = 0; i < 8; i++) broken[16 + random(round % 2 ? 2000 : broken.length - 16)] = random(256);
      try {
        openSqlite(broken).rows("t");
      } catch (err) {
        expect(err).toBeInstanceOf(SqliteError);
      }
    }
  });
});
