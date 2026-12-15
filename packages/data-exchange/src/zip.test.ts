// The zip is read back by a small reader here and, where Python is installed, by its zipfile
// module, which checks every CRC and the ZIP64 records.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { crc32 } from "node:zlib";
import { writeZip } from "./zip.ts";

const dir = mkdtempSync(join(tmpdir(), "zip-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const hasPython = spawnSync("python3", ["-c", "import zipfile"]).status === 0;

/** Checks the zip with Python's zipfile: every CRC, and the names. */
function pythonCheck(file: string): string[] {
  const r = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      "import sys, zipfile, json\nz = zipfile.ZipFile(sys.argv[1])\nbad = z.testzip()\nprint(json.dumps({'bad': bad, 'names': z.namelist()}))",
      file,
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout) as { bad: string | null; names: string[] };
  assert.equal(out.bad, null);
  return out.names;
}

/** Reads the central directory of a small zip (no ZIP64) and each entry's bytes. */
function readSmallZip(file: string): { name: string; data: Buffer; crc: number }[] {
  const buf = readFileSync(file);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const offset = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const localName = buf.readUInt16LE(offset + 26);
    const localExtra = buf.readUInt16LE(offset + 28);
    const start = offset + 30 + localName + localExtra;
    out.push({ name, data: buf.subarray(start, start + size), crc });
    at += 46 + nameLen + extraLen;
  }
  return out;
}

test("writes files as stored entries with their CRCs, UTF-8 names and folders", async () => {
  const a = join(dir, "a.txt");
  const b = join(dir, "b.bin");
  const empty = join(dir, "empty");
  writeFileSync(a, "hello, zip\n");
  writeFileSync(b, Buffer.alloc(3 * 1024 * 1024 + 7, 0xab)); // more than one read chunk
  writeFileSync(empty, "");
  const zip = join(dir, "out.zip");
  await writeZip(
    [
      { name: "id-1/hello.txt", path: a, size: 11, modifiedAt: new Date(2026, 11, 14, 10, 30, 0) },
      { name: "id-2/fotos de férias.bin", path: b, size: 3 * 1024 * 1024 + 7 },
      { name: "id-3/empty", path: empty, size: 0 },
    ],
    zip,
  );
  const entries = readSmallZip(zip);
  assert.deepEqual(
    entries.map((e) => e.name),
    ["id-1/hello.txt", "id-2/fotos de férias.bin", "id-3/empty"],
  );
  assert.equal(entries[0]!.data.toString(), "hello, zip\n");
  for (const e of entries) assert.equal(e.crc, crc32(e.data));
  if (hasPython)
    assert.deepEqual(
      pythonCheck(zip),
      entries.map((e) => e.name),
    );
});

test("refuses a file whose size is not what was said", async () => {
  const a = join(dir, "short.txt");
  writeFileSync(a, "abc");
  await assert.rejects(writeZip([{ name: "x", path: a, size: 10 }], join(dir, "bad1.zip")), /became shorter/);
  await assert.rejects(writeZip([{ name: "x", path: a, size: 2 }], join(dir, "bad2.zip")), /grew/);
});

test("uses the ZIP64 records past 65,535 entries", { skip: !hasPython && "needs python3 to read ZIP64" }, async () => {
  const a = join(dir, "tiny");
  writeFileSync(a, "x");
  const n = 65_540;
  const entries = Array.from({ length: n }, (_, i) => ({ name: `f/${i}`, path: a, size: 1 }));
  const zip = join(dir, "many.zip");
  await writeZip(entries, zip);
  const names = pythonCheck(zip);
  assert.equal(names.length, n);
  assert.equal(names[n - 1], `f/${n - 1}`);
});
