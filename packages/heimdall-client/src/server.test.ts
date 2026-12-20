// The middleware against a stand-in for Heimdall that answers what the real one does.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { findUser, forgetUserNames, heimdallAuth, userEmail, userNames, watchDeletedUsers } from "./server.ts";

let fake: Server;
let fakeUrl: string;
const deleted = [
  { seq: 1, id: "u-1", deletedAt: 1 },
  { seq: 2, id: "u-2", deletedAt: 2 },
  { seq: 3, id: "u-3", deletedAt: 3 },
];
let whoamiModule: string | null = null;
const namesAsked: string[][] = [];

before(async () => {
  fake = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/whoami") {
      whoamiModule = url.searchParams.get("module");
      if (whoamiModule === "calendr") return json(400, { error: "No such module: calendr", module: "calendr" });
      const cookie = req.headers.cookie ?? "";
      if (cookie.includes("heimdall2_sid=ok"))
        return json(200, { id: "u-9", username: "ana", name: "Ana", tier: "2", tierLabel: "Tier 2", expiresAt: 1 });
      // An older Heimdall, which doesn't send the tier.
      if (cookie.includes("heimdall2_sid=old"))
        return json(200, { id: "u-8", username: "bo", name: "Bo", expiresAt: 1 });
      if (cookie.includes("heimdall2_sid=free")) return json(403, { error: "No access", noAccess: true });
      return json(401, { error: "Not signed in" });
    }
    if (url.pathname === "/internal/deleted") {
      const afterSeq = Number(url.searchParams.get("after"));
      const page = deleted.filter((d) => d.seq > afterSeq).slice(0, 2);
      return json(200, { deleted: page, last: page.at(-1)?.seq ?? afterSeq });
    }
    if (url.pathname === "/internal/email") {
      const id = url.searchParams.get("id");
      if (id === "u-9") return json(200, { id, email: "ana@example.com", name: "Ana" });
      if (id === "u-broken") return json(500, { error: "Oops" });
      // An older Heimdall, without this endpoint, answers a plain 404.
      if (id === "u-old") return json(404, {});
      return json(404, { error: "No such user", gone: true });
    }
    if (url.pathname === "/internal/user-lookup") {
      const q = url.searchParams.get("q")?.toLowerCase();
      const allowed = url.searchParams.get("module") !== "studio";
      if (q === "ana" || q === "ana@example.com")
        return json(200, { id: "u-9", username: "ana", name: "Ana", allowed });
      if (q === "broken") return json(500, { error: "Oops" });
      // An older Heimdall, without this endpoint, answers a plain 404.
      if (q === "old") return json(404, {});
      return json(404, { error: "No such user", gone: true });
    }
    if (url.pathname === "/internal/names") {
      const ids = (url.searchParams.get("ids") ?? "").split(",");
      namesAsked.push(ids);
      if (ids.includes("u-broken")) return json(500, { error: "Oops" });
      const known: Record<string, { username: string; name: string }> = {
        "u-9": { username: "ana", name: "Ana" },
        "u-8": { username: "bo", name: "Bo" },
      };
      return json(200, { users: ids.filter((id) => known[id]).map((id) => ({ id, ...known[id] })) });
    }
    json(404, {});
  });
  await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve));
  fakeUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((resolve) => fake.close(() => resolve())));

/** Runs a middleware against a fake request; returns the status and body, or "next". */
async function run(
  mw: (req: IncomingMessage, res: ServerResponse, next: () => void) => void | Promise<void>,
  headers: Record<string, string>,
  method = "GET",
): Promise<{ status: number; body: unknown } | "next"> {
  const req = { headers, method } as unknown as IncomingMessage;
  let out: { status: number; body: unknown } | "next" = "next";
  const res = {
    statusCode: 200,
    setHeader() {},
    end(text: string) {
      out = { status: this.statusCode, body: JSON.parse(text) };
    },
  } as unknown as ServerResponse;
  await mw(req, res, () => {});
  return out;
}

test("requireUser lets a signed-in user through and names the module", async () => {
  const auth = heimdallAuth({ internalUrl: fakeUrl, publicUrl: "https://acc.test", module: "calendar" });
  const req = { headers: { cookie: "heimdall2_sid=ok" }, method: "GET" } as unknown as IncomingMessage;
  let passed = false;
  await auth.requireUser(req, {} as ServerResponse, () => {
    passed = true;
  });
  assert.equal(passed, true);
  assert.equal(whoamiModule, "calendar");
  assert.deepEqual(auth.user(req), { id: "u-9", username: "ana", name: "Ana", tier: "2", tierLabel: "Tier 2" });
});

test("requireUser still works with a Heimdall that doesn't send the tier", async () => {
  const auth = heimdallAuth({ internalUrl: fakeUrl, module: "calendar" });
  const req = { headers: { cookie: "heimdall2_sid=old" }, method: "GET" } as unknown as IncomingMessage;
  await auth.requireUser(req, {} as ServerResponse, () => {});
  assert.deepEqual(auth.user(req), { id: "u-8", username: "bo", name: "Bo" });
});

test("requireUser answers 401 with where to sign in, and marks a plan without the module", async () => {
  const auth = heimdallAuth({ internalUrl: fakeUrl, publicUrl: "https://acc.test", module: "calendar" });
  assert.deepEqual(await run(auth.requireUser, {}), {
    status: 401,
    body: { error: "Not signed in", loginUrl: "https://acc.test" },
  });
  assert.deepEqual(await run(auth.requireUser, { cookie: "heimdall2_sid=free" }), {
    status: 401,
    body: { error: "No access to this module", loginUrl: "https://acc.test", noAccess: true },
  });
});

test("requireUser answers 503 when Heimdall can't be reached", async () => {
  const auth = heimdallAuth({ internalUrl: "http://127.0.0.1:1", module: "calendar", timeoutMs: 500 });
  const out = await run(auth.requireUser, { cookie: "heimdall2_sid=ok" });
  assert.equal(out === "next" ? 0 : out.status, 503);
});

test("requireUser answers 503 for a module Heimdall doesn't know, and logs Heimdall's reason", async (t) => {
  const logged: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => void logged.push(args));
  const auth = heimdallAuth({ internalUrl: fakeUrl, module: "calendr" });
  assert.deepEqual(await run(auth.requireUser, { cookie: "heimdall2_sid=ok" }), {
    status: 503,
    body: { error: "Sign-in service unavailable" },
  });
  assert.deepEqual(logged, [["Heimdall /whoami answered 400: No such module: calendr"]]);
});

test("sameOriginWrites refuses foreign origins and non-JSON bodies", async () => {
  const auth = heimdallAuth({ internalUrl: fakeUrl, module: "calendar" });
  const own = { host: "cal.test", origin: "https://cal.test", "content-type": "application/json" };
  assert.equal(await run(auth.sameOriginWrites, own, "POST"), "next");
  assert.equal(await run(auth.sameOriginWrites, { host: "cal.test" }, "GET"), "next");
  const foreign = await run(auth.sameOriginWrites, { ...own, origin: "https://evil.test" }, "POST");
  assert.equal(foreign === "next" ? 0 : foreign.status, 403);
  const form = await run(auth.sameOriginWrites, { ...own, "content-type": "text/plain" }, "POST");
  assert.equal(form === "next" ? 0 : form.status, 415);
});

test("watchDeletedUsers hands over every deleted id, page by page, from the saved seq on", async () => {
  let saved = 1;
  const got: string[] = [];
  const watcher = watchDeletedUsers({
    internalUrl: fakeUrl,
    lastSeq: () => saved,
    onDeleted: (ids, seq) => {
      got.push(...ids);
      saved = seq;
    },
  });
  try {
    // The first check runs at once; this one finds nothing new after it.
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(got, ["u-2", "u-3"]);
    assert.equal(saved, 3);
    assert.equal(await watcher.check(), 0);
  } finally {
    watcher.stop();
  }
});

test("userEmail gives the current address, null for a gone account, and throws otherwise", async () => {
  assert.deepEqual(await userEmail("u-9", { internalUrl: fakeUrl }), { email: "ana@example.com", name: "Ana" });
  assert.equal(await userEmail("u-1", { internalUrl: fakeUrl }), null);
  await assert.rejects(userEmail("u-broken", { internalUrl: fakeUrl }), /answered 500/);
  await assert.rejects(userEmail("u-old", { internalUrl: fakeUrl }), /answered 404/);
  await assert.rejects(userEmail("u-9", { internalUrl: "http://127.0.0.1:1", timeoutMs: 500 }));
});

test("findUser finds one account by exact username or email, null when there is none, and throws otherwise", async () => {
  const o = { internalUrl: fakeUrl };
  assert.deepEqual(await findUser("Ana", "notes", o), { id: "u-9", username: "ana", name: "Ana", allowed: true });
  assert.deepEqual(await findUser("ana@example.com", "studio", o), {
    id: "u-9",
    username: "ana",
    name: "Ana",
    allowed: false,
  });
  assert.equal(await findUser("nobody", "notes", o), null);
  await assert.rejects(findUser("broken", "notes", o), /answered 500/);
  await assert.rejects(findUser("old", "notes", o), /answered 404/);
  await assert.rejects(findUser("ana", "notes", { internalUrl: "http://127.0.0.1:1", timeoutMs: 500 }));
});

test("userNames gives current names, leaves gone accounts out, and asks again only after five minutes", async () => {
  forgetUserNames();
  namesAsked.length = 0;
  let now = 1_000_000;
  const o = { internalUrl: fakeUrl, now: () => now };
  const first = await userNames(["u-9", "u-gone", "u-9"], o);
  assert.deepEqual([...first], [["u-9", { username: "ana", name: "Ana" }]]);
  assert.deepEqual(namesAsked, [["u-9", "u-gone"]]);
  // Known and gone ones are both kept: only the new id is asked for.
  assert.deepEqual([...(await userNames(["u-gone", "u-8", "u-9"], o)).keys()], ["u-8", "u-9"]);
  assert.deepEqual(namesAsked[1], ["u-8"]);
  await userNames(["u-9"], o);
  assert.equal(namesAsked.length, 2);
  now += 5 * 60_000;
  await userNames(["u-9"], o);
  assert.deepEqual(namesAsked[2], ["u-9"]);
  assert.deepEqual(await userNames([], o), new Map());
  assert.equal(namesAsked.length, 3);
  await assert.rejects(userNames(["u-broken"], o), /answered 500/);
  forgetUserNames();
});
