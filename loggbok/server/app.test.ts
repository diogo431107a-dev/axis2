// Loggbok's API end to end, through HTTP, against a stand-in for Heimdall.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import type { Notes } from "./notes.ts";

// The stand-in Heimdall: the cookie heimdall2_sid=<username> signs that user in. "nan" has no
// plan that opens Loggbok (it is Free, so in real life everyone has it; the stand-in checks that
// the refusal reaches the page). "bob" has been deleted.
const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "free" },
  bob: { id: "id-bob", tier: "1" },
  dan: { id: "id-dan", tier: "free" },
  eve: { id: "id-eve", tier: "free" },
  fay: { id: "id-fay", tier: "free" },
  gil: { id: "id-gil", tier: "free" },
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

const heimdall = createServer((req, res) => {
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
  if (url.pathname === "/internal/user-lookup") {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const name = Object.keys(USERS).find((n) => q === n || q === `${n}@example.test`);
    res.writeHead(name ? 200 : 404, { "Content-Type": "application/json" });
    if (!name) return res.end(JSON.stringify({ error: "No such user", gone: true }));
    const u = USERS[name]!;
    return res.end(JSON.stringify({ id: u.id, username: name, name: name.toUpperCase(), allowed: u.tier !== "none" }));
  }
  if (url.pathname === "/internal/names") {
    const ids = (url.searchParams.get("ids") ?? "").split(",");
    const users = Object.entries(USERS)
      .filter(([, u]) => ids.includes(u.id))
      .map(([name, u]) => ({ id: u.id, username: name, name: name.toUpperCase() }));
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ users }));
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
  h2Url = await listen(heimdall);
  db = openDatabase(":memory:");
  const made = createApp({ db, heimdall: { internalUrl: h2Url, publicUrl: "https://heimdall.test" } });
  notes = made.notes;
  loggbok = createServer(made.app);
  base = await listen(loggbok);
});

after(() => {
  loggbok.close();
  heimdall.close();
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
  test("nobody signed in gets 401 with Heimdall's sign-in address", async () => {
    const res = await api("nobody", "GET", "/api/notes");
    assert.equal(res.status, 401);
    assert.match(String(res.body?.loginUrl), /^https:\/\/heimdall\.test/);
  });

  test("a plan without Loggbok gets 401 noAccess, and Heimdall is asked about loggbok", async () => {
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

describe("sharing", () => {
  type Listed = { id: string; role: string; shared: boolean; ownerPerson?: { username: string } | null };
  const list = async (user: string) => (await api(user, "GET", "/api/notes")).body as unknown as Listed[];

  test("the owner shares a note by exact username or email; it shows up for them at once", async () => {
    const id = String((await api("fay", "POST", "/api/notes", { title: "Recipes", content: "soup" })).body?.id);
    const added = await api("fay", "POST", `/api/notes/${id}/shares`, { q: "GIL", permission: "read" });
    assert.equal(added.status, 200);
    assert.deepEqual(added.body?.added, { id: "id-gil", username: "gil", name: "GIL", allowed: true });
    assert.deepEqual(added.body?.shares, [
      { username: "id-gil", permission: "read", person: { username: "gil", name: "GIL" } },
    ]);
    const theirs = (await list("gil")).find((n) => n.id === id)!;
    assert.equal(theirs.role, "viewer");
    assert.equal(theirs.shared, false);
    assert.deepEqual(theirs.ownerPerson, { username: "fay", name: "FAY" });
    assert.equal((await list("fay")).find((n) => n.id === id)!.shared, true);
    assert.equal((await api("gil", "GET", `/api/notes/${id}`)).body?.content, "soup");

    const byEmail = await api("fay", "POST", `/api/notes/${id}/shares`, { q: "nan@example.test", permission: "read" });
    assert.equal((byEmail.body as unknown as { added: { allowed: boolean } }).added.allowed, false);
    for (const q of ["gi", "example.test", "nobody"]) {
      const miss = await api("fay", "POST", `/api/notes/${id}/shares`, { q, permission: "read" });
      assert.equal(miss.status, 404, q);
      assert.equal(miss.body?.error, "No user by that name or address.");
    }
    assert.equal((await api("fay", "POST", `/api/notes/${id}/shares`, { q: "fay", permission: "read" })).status, 400);
    assert.equal((await api("fay", "POST", `/api/notes/${id}/shares`, { q: "gil", permission: "all" })).status, 400);
    assert.equal((await api("dan", "GET", `/api/notes/${id}`)).status, 404);
    assert.equal(
      (await list("dan")).some((n) => n.id === id),
      false,
    );
  });

  test("a reader only reads; a writer changes it, with the same conflict check; only the owner deletes or shares", async () => {
    const made = await api("fay", "POST", "/api/notes", { title: "Plan", content: "one" });
    const id = String(made.body?.id);
    await api("fay", "POST", `/api/notes/${id}/shares`, { q: "gil", permission: "read" });
    const read = await api("gil", "PUT", `/api/notes/${id}`, { title: "Plan", content: "mine" });
    assert.equal(read.status, 403);
    assert.equal((await api("gil", "DELETE", `/api/notes/${id}`)).status, 403);
    assert.equal((await api("gil", "POST", `/api/notes/${id}/shares`, { q: "dan", permission: "read" })).status, 403);
    assert.equal((await api("gil", "GET", `/api/notes/${id}/shares`)).status, 403);

    const changed = await api("fay", "PUT", `/api/notes/${id}/shares/id-gil`, { permission: "write" });
    assert.deepEqual(
      (changed.body as unknown as { permission: string }[]).map((s) => s.permission),
      ["write"],
    );
    const saved = await api("gil", "PUT", `/api/notes/${id}`, {
      title: "Plan",
      content: "two",
      baseUpdatedAt: made.body?.updatedAt,
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body?.role, "editor");
    assert.equal(notes.findNote(id, "id-fay")?.content, "two");
    // The owner's tab still has the first version: their save is refused, with Gil's.
    const late = await api("fay", "PUT", `/api/notes/${id}`, {
      title: "Plan",
      content: "three",
      baseUpdatedAt: made.body?.updatedAt,
    });
    assert.equal(late.status, 409);
    assert.equal((late.body as unknown as { note: { content: string } }).note.content, "two");
    assert.equal((await api("fay", "PUT", `/api/notes/${id}/shares/id-dan`, { permission: "read" })).status, 404);
  });

  test("someone takes a shared note off their list; the owner stops sharing; a deleted note takes its shares", async () => {
    const id = String((await api("fay", "POST", "/api/notes", { title: "Trip", content: "" })).body?.id);
    await api("fay", "POST", `/api/notes/${id}/shares`, { q: "gil", permission: "write" });
    await api("fay", "POST", `/api/notes/${id}/shares`, { q: "dan", permission: "read" });
    assert.equal((await api("gil", "DELETE", `/api/notes/${id}/shares/me`)).status, 204);
    assert.equal(
      (await list("gil")).some((n) => n.id === id),
      false,
    );
    assert.equal((await api("gil", "DELETE", `/api/notes/${id}/shares/me`)).status, 404);
    assert.equal((await api("dan", "DELETE", `/api/notes/${id}/shares/id-fay`)).status, 403);
    assert.equal((await api("fay", "DELETE", `/api/notes/${id}/shares/id-dan`)).status, 204);
    assert.equal((await list("fay")).find((n) => n.id === id)!.shared, false);

    await api("fay", "POST", `/api/notes/${id}/shares`, { q: "dan", permission: "read" });
    assert.equal((await api("fay", "DELETE", `/api/notes/${id}`)).status, 204);
    assert.equal(db.prepare("SELECT count(*) AS n FROM note_shares WHERE note_id = ?").get(id)?.n, 0);
  });

  test("a note is shared with at most 50 people, and the file of Your data holds only one's own notes", async () => {
    const id = String((await api("fay", "POST", "/api/notes", { title: "Popular", content: "" })).body?.id);
    for (let i = 0; i < 50; i++) notes.putShare("id-fay", id, `id-many-${i}`, "read");
    assert.throws(() => notes.putShare("id-fay", id, "id-one-more", "read"), /at most 50/);
    await api("fay", "POST", `/api/notes/${id}/shares`, { q: "gil", permission: "read" }).then((r) =>
      assert.equal(r.status, 400),
    );
    const file = (await api("gil", "GET", "/api/data")).body as unknown as { notes: { id: string }[] };
    assert.equal(
      file.notes.some((n) => n.id === id),
      false,
    );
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

  test("nothing stays shared with them", async () => {
    const id = String((await api("ana", "POST", "/api/notes", { title: "For Ivo", content: "" })).body?.id);
    notes.putShare("id-ana", id, "id-ivo", "read");
    notes.forgetOwners(["id-ivo"], 3);
    assert.deepEqual(notes.shares("id-ana", id), []);
  });
});
