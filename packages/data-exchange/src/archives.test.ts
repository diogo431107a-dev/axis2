import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createAttachmentArchives, safeName, type AttachmentArchives, type AttachmentFile } from "./archives.ts";
import { ARCHIVE_LIFETIME_MS } from "./file.ts";
import { dataRoutes } from "./routes.ts";

const root = mkdtempSync(join(tmpdir(), "archives-test-"));
after(() => rmSync(root, { recursive: true, force: true }));

const filesDir = join(root, "files");
const files: Record<string, AttachmentFile[]> = {};
before(() => {
  mkdirSync(filesDir, { recursive: true });
  writeFileSync(join(filesDir, "1"), "first file");
  writeFileSync(join(filesDir, "2"), Buffer.alloc(5000, 7));
  files.ana = [
    { id: "f-1", name: "notes.txt", path: join(filesDir, "1") },
    { id: "f-2", name: "../../evil/photo.jpg", path: join(filesDir, "2") },
    { id: "f-3", name: "gone.pdf", path: join(filesDir, "missing") },
  ];
  files.bo = [];
});

let clock = Date.now();
function make(extra: Partial<Parameters<typeof createAttachmentArchives>[0]> = {}): AttachmentArchives {
  return createAttachmentArchives({
    dir: join(root, "exports"),
    module: "yggdrasil",
    list: (owner) => files[owner] ?? [],
    now: () => clock,
    freeBytes: () => 100 * 1024 ** 3,
    sweepEveryMs: 0,
    ...extra,
  });
}

test("safeName keeps a name to one path part", () => {
  assert.equal(safeName("../../evil/photo.jpg"), ".._.._evil_photo.jpg");
  assert.equal(safeName(".."), "file");
  assert.equal(safeName("  "), "file");
  assert.equal(safeName("a\u0000b"), "a_b");
});

test("builds a zip, reports it ready until it expires, then sweeps it away", async () => {
  clock = Date.now();
  const archives = make();
  assert.deepEqual(archives.status("ana"), { state: "none" });
  const started = archives.start("ana");
  assert.equal(started.state, "working");
  assert.equal(started.files, 2); // the missing file is left out
  await archives.idle();
  const ready = archives.status("ana");
  assert.equal(ready.state, "ready");
  assert.ok(ready.bytes! > 5000);
  assert.equal(Date.parse(ready.expiresAt!) - Date.parse(ready.readyAt!), ARCHIVE_LIFETIME_MS);

  // A sweep before expiry keeps it; after expiry, it goes.
  assert.equal(archives.sweep(), 0);
  clock += ARCHIVE_LIFETIME_MS + 1000;
  assert.equal(archives.sweep(), 1);
  assert.deepEqual(archives.status("ana"), { state: "none" });
  archives.stop();
});

test("refuses with no attachments and when the disk is short", () => {
  clock = Date.now();
  assert.throws(
    () => make().start("bo"),
    (err: { status?: number }) => err.status === 409,
  );
  assert.throws(
    () => make({ freeBytes: () => 1024 }).start("ana"),
    (err: { status?: number }) => err.status === 507,
  );
});

test("remove deletes a ready zip and drops a build under way; forgetOwners too", async () => {
  clock = Date.now();
  const archives = make();
  archives.start("ana");
  archives.remove("ana"); // before the build ran
  await archives.idle();
  assert.deepEqual(archives.status("ana"), { state: "none" });

  archives.start("ana");
  await archives.idle();
  assert.equal(archives.status("ana").state, "ready");
  archives.forgetOwners(["ana"]);
  assert.deepEqual(archives.status("ana"), { state: "none" });
  assert.deepEqual(
    readdirSync(join(root, "exports")).filter((n) => n.endsWith(".zip")),
    [],
  );
});

test("a sweep deletes the leftovers of an interrupted build", () => {
  clock = Date.now();
  const leftover = join(root, "exports", "0123456789abcdef0123456789abcdef.zip.tmp");
  writeFileSync(leftover, "half");
  make().stop(); // a fresh start sweeps
  assert.equal(existsSync(leftover), false);
});

test("the routes: status, build, download whole and in part", async () => {
  clock = Date.now();
  const archives = make();
  let server: Server | undefined;
  try {
    const routes = dataRoutes({
      module: "yggdrasil",
      owner: () => "ana",
      exportData: () => ({ format: "yggdrasil", version: 2 }),
      archives,
    });
    server = createServer((req, res) =>
      routes(req, res, (err) => {
        res.writeHead(err ? 500 : 404);
        res.end();
      }),
    );
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    let r = await fetch(`${base}/api/data/attachments.zip`);
    assert.equal(r.status, 404);
    r = await fetch(`${base}/api/data/attachments`, { method: "POST" });
    assert.equal(r.status, 202);
    await archives.idle();
    const status = (await (await fetch(`${base}/api/data/attachments`)).json()) as { state: string; bytes: number };
    assert.equal(status.state, "ready");

    r = await fetch(`${base}/api/data/attachments.zip`);
    assert.equal(r.status, 200);
    assert.match(
      r.headers.get("content-disposition")!,
      /^attachment; filename="yggdrasil-attachments-\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    const whole = Buffer.from(await r.arrayBuffer());
    assert.equal(whole.length, status.bytes);
    assert.equal(whole.readUInt32LE(0), 0x04034b50);
    assert.ok(whole.includes(Buffer.from("f-2/.._.._evil_photo.jpg")));

    r = await fetch(`${base}/api/data/attachments.zip`, { headers: { Range: "bytes=10-" } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get("content-range"), `bytes 10-${status.bytes - 1}/${status.bytes}`);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), whole.subarray(10));

    r = await fetch(`${base}/api/data/attachments.zip`, { headers: { Range: `bytes=${status.bytes + 5}-` } });
    assert.equal(r.status, 416);

    r = await fetch(`${base}/api/data/attachments`, { method: "DELETE" });
    assert.deepEqual(await r.json(), { state: "none" });

    r = await fetch(`${base}/api/data`, { method: "PUT" });
    assert.equal(r.status, 405); // no importData: export-only
    r = await fetch(`${base}/api/data`);
    assert.match(r.headers.get("content-disposition")!, /filename="yggdrasil-\d{4}-\d{2}-\d{2}\.json"/);
    assert.equal(await r.text(), '{\n  "format": "yggdrasil",\n  "version": 2\n}\n');
  } finally {
    archives.stop();
    server?.close();
  }
});
