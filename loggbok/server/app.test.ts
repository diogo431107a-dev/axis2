// Loggbok's API end to end, through HTTP, against a stand-in for Heimdall 2.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { watchDeletedUsers } from "@axis2/heimdall2-client/server";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import type { Notes } from "./notes.ts";

// The stand-in Heimdall 2: the cookie heimdall2_sid=<username> signs that user in. "nan" has no
// plan that opens Loggbok (it is Free, so in real life everyone has it; the stand-in checks that
// the refusal reaches the page). "bob" has been deleted.
const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "free" },
  bob: { id: "id-bob", tier: "1" },
  dan: { id: "id-dan", tier: "free" },
  eve: { id: "id-eve", tier: "free" },
  nan: { id: "id-nan", tier: "none" },
};
const DELETED = [
  { seq: 1, id: "id-gone" },
  { seq: 2, id: "id-bob" },
];
const asked: string[] = [];

function listen(server: Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

const heimdall2 = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/whoami") {
    asked.push(url.searchParams.get("module") ?? "");
    const name = /heimdall2_sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const u = USERS[name];
    if (!u) return res.writeHead(401).end();
    if (u.tier === "none") return res.writeHead(403).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    const tierLabel = u.tier === "free" ? "Free" : `Tier ${u.tier}`;
    return res.end(JSON.stringify({ id: u.id, username: name, name: name.toUpperCase(), tier: u.tier, tierLabel }));
  }
  if (url.pathname === "/internal/deleted") {
    const afterSeq = Number(url.searchParams.get("after"));
    const deleted = DELETED.filter((d) => d.seq > afterSeq);
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ deleted, last: deleted.at(-1)?.seq ?? afterSeq }));
  }
  res.writeHead(404).end();
});

let h2Url: string;
let base: string;
let db: DatabaseSync;
let notes: Notes;
let loggbok: Server;

before(async () => {
  h2Url = await listen(heimdall2);
  db = openDatabase(":memory:");
  const made = createApp({ db, heimdall2: { internalUrl: h2Url, publicUrl: "https://heimdall2.test" } });
  notes = made.notes;
  loggbok = createServer(made.app);
  base = await listen(loggbok);
});

after(() => {
  loggbok.close();
  heimdall2.close();
  db.close();
});

/** A request to Loggbok as `user`, from Loggbok's own origin. */
async function api(user: string, method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: {
      Cookie: `heimdall2_sid=${user}`,
      Origin: base,
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

describe("sign-in", () => {
  test("nobody signed in gets 401 with Heimdall 2's sign-in address", async () => {
    const res = await api("nobody", "GET", "/api/notes");
    assert.equal(res.status, 401);
    assert.match(String(res.body?.loginUrl), /^https:\/\/heimdall2\.test/);
  });

  test("a plan without Loggbok gets 401 noAccess, and Heimdall 2 is asked about loggbok", async () => {
    const res = await api("nan", "GET", "/api/notes");
    assert.equal(res.status, 401);
    assert.equal(res.body?.noAccess, true);
    assert.ok(asked.includes("loggbok"));
  });

  test("/api/me gives the user's id, plan and account link", async () => {
    const res = await api("ana", "GET", "/api/me");
    assert.equal(res.status, 200);
    assert.equal(res.body?.id, "id-ana");
    assert.equal(res.body?.tierLabel, "Free");
    assert.ok(res.body?.accountUrl);
  });

  test("/healthz needs no session", async () => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(await res.text(), "ok");
  });
});

describe("notes", () => {
  test("create, read, search, update, delete", async () => {
    const made = await api("ana", "POST", "/api/notes", { title: "Shopping", content: "milk, bread" });
    assert.equal(made.status, 201);
    const id = String(made.body?.id);

    assert.equal((await api("ana", "GET", `/api/notes/${id}`)).body?.content, "milk, bread");
    const found = await api("ana", "GET", "/api/notes?q=bread");
    assert.deepEqual(
      (found.body as unknown as { id: string }[]).map((n) => n.id),
      [id],
    );
    assert.equal((await api("ana", "GET", "/api/notes?q=cheese")).body?.length, 0);

    const updated = await api("ana", "PUT", `/api/notes/${id}`, {
      title: "Shopping",
      content: "milk, bread, eggs",
      baseUpdatedAt: made.body?.updatedAt,
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body?.content, "milk, bread, eggs");

    // A save from an older version is refused, with the newer one.
    const stale = await api("ana", "PUT", `/api/notes/${id}`, {
      title: "Shopping",
      content: "old",
      baseUpdatedAt: "2000-01-01T00:00:00.000Z",
    });
    assert.equal(stale.status, 409);
    assert.equal((stale.body?.note as { content?: string } | undefined)?.content, "milk, bread, eggs");

    assert.equal((await api("ana", "DELETE", `/api/notes/${id}`)).status, 204);
    assert.equal((await api("ana", "GET", `/api/notes/${id}`)).status, 404);
  });

  test("a note is its owner's alone", async () => {
    const made = await api("ana", "POST", "/api/notes", { title: "Mine", content: "secret" });
    const id = String(made.body?.id);
    assert.equal((await api("bob", "GET", `/api/notes/${id}`)).status, 404);
    assert.equal((await api("bob", "PUT", `/api/notes/${id}`, { title: "x", content: "y" })).status, 404);
    assert.equal((await api("bob", "DELETE", `/api/notes/${id}`)).status, 404);
    assert.equal((await api("bob", "GET", "/api/notes")).body?.length, 0);
    assert.equal((await api("ana", "GET", `/api/notes/${id}`)).body?.content, "secret");
  });

  test("bad bodies and other origins are refused", async () => {
    assert.equal((await api("ana", "POST", "/api/notes", { title: 1 })).status, 400);
    const res = await fetch(`${base}/api/notes`, {
      method: "POST",
      headers: { Cookie: "heimdall2_sid=ana", Origin: "https://evil.test", "Content-Type": "application/json" },
      body: JSON.stringify({ title: "x", content: "y" }),
    });
    assert.equal(res.status, 403);
  });
});

describe("your data", () => {
  type File = { format: string; version: number; notes: { id?: string | null; title: string; content: string }[] };
  const exported = async (user: string) => (await api(user, "GET", "/api/data")).body as unknown as File;
  const titles = async (user: string) =>
    ((await api(user, "GET", "/api/notes")).body as unknown as { title: string }[]).map((n) => n.title).sort();

  test("export, edit, preview, import: the file becomes the notes", async () => {
    await api("dan", "POST", "/api/notes", { title: "Keep", content: "same" });
    await api("dan", "POST", "/api/notes", { title: "Edit me", content: "old" });
    await api("dan", "POST", "/api/notes", { title: "Delete me", content: "" });

    const res = await fetch(`${base}/api/data`, { headers: { Cookie: "heimdall2_sid=dan" } });
    assert.match(res.headers.get("content-disposition") ?? "", /filename="loggbok-\d{4}-\d{2}-\d{2}\.json"/);
    const file = (await res.json()) as File;
    assert.equal(file.format, "loggbok");
    assert.equal(file.version, 2);
    assert.equal(file.notes.length, 3);

    // A tool corrects the file: one note edited, one dropped, one added without an id.
    file.notes = file.notes
      .filter((n) => n.title !== "Delete me")
      .map((n) => (n.title === "Edit me" ? { ...n, content: "new" } : n));
    file.notes.push({ title: "Added", content: "by a script" });

    const preview = await api("dan", "PUT", "/api/data?preview=1", file);
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.body, {
      preview: true,
      summary: { notes: { added: 1, changed: 1, deleted: 1, unchanged: 1 } },
    });
    assert.deepEqual(await titles("dan"), ["Delete me", "Edit me", "Keep"]); // a preview writes nothing

    const applied = await api("dan", "PUT", "/api/data", file);
    assert.equal(applied.body?.preview, false);
    assert.deepEqual(await titles("dan"), ["Added", "Edit me", "Keep"]);
    const after = await exported("dan");
    assert.equal(after.notes.find((n) => n.title === "Edit me")?.content, "new");

    // The same file again changes nothing.
    const again = await api("dan", "PUT", "/api/data?preview=1", after);
    assert.deepEqual(again.body?.summary, { notes: { added: 0, changed: 0, deleted: 0, unchanged: 3 } });
  });

  test("an old export brings a deleted note back with its id", async () => {
    const file = await exported("dan");
    const gone = file.notes[0]!;
    await api("dan", "DELETE", `/api/notes/${gone.id}`);
    await api("dan", "PUT", "/api/data", file);
    assert.equal((await api("dan", "GET", `/api/notes/${gone.id}`)).status, 200);
  });

  test("someone else's id, a bad field and another module's file are refused, changing nothing", async () => {
    await api("eve", "POST", "/api/notes", { title: "Eve's", content: "secret" });
    const eveId = (await exported("eve")).notes[0]!.id;
    const before = await titles("dan");

    const theirs = await api("dan", "PUT", "/api/data", {
      format: "loggbok",
      version: 2,
      notes: [{ id: eveId, title: "Mine now", content: "" }],
    });
    assert.equal(theirs.status, 400);
    assert.match(String(theirs.body?.error), /notes\[0\]: the id .* belongs to someone else/);

    const bad = await api("dan", "PUT", "/api/data", { format: "loggbok", version: 2, notes: [{ title: 5 }] });
    assert.equal(bad.status, 400);
    assert.equal(bad.body?.where, "notes[0].title");

    assert.equal((await api("dan", "PUT", "/api/data", { format: "chronos", version: 2 })).status, 400);
    assert.equal((await api("dan", "PUT", "/api/data", { format: "loggbok", version: 1, notes: [] })).status, 400);

    assert.deepEqual(await titles("dan"), before);
    assert.equal((await exported("eve")).notes[0]!.title, "Eve's");
  });
});

describe("deleted users", () => {
  test("their notes go, everyone else's stay, and the seq is kept", async () => {
    await api("bob", "POST", "/api/notes", { title: "Bob's", content: "" });
    const before = (await api("ana", "GET", "/api/notes")).body?.length;

    const watcher = watchDeletedUsers({
      internalUrl: h2Url,
      intervalMs: 3_600_000,
      lastSeq: () => notes.lastDeletedSeq(),
      onDeleted: (ids, seq) => void notes.forgetOwners(ids, seq),
    });
    await watcher.check();
    watcher.stop();

    assert.equal(notes.lastDeletedSeq(), 2);
    assert.equal((await api("bob", "GET", "/api/notes")).body?.length, 0);
    assert.equal((await api("ana", "GET", "/api/notes")).body?.length, before);
  });
});
