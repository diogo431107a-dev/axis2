// Valgrind's API end to end, through HTTP, against a stand-in for Heimdall.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "./app.ts";

// The stand-in Heimdall: the cookie heimdall2_sid=<username> signs that user in. "fay" is on a
// plan without Valgrind.
const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "2" },
  fay: { id: "id-fay", tier: "none" },
};

function listen(server: Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

let asked = "";
const heimdall = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/whoami") {
    asked = url.searchParams.get("module") ?? "";
    const name = /heimdall2_sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const u = USERS[name];
    if (!u) return res.writeHead(401).end();
    if (u.tier === "none") return res.writeHead(403).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ id: u.id, username: name, name: name.toUpperCase(), tier: u.tier }));
  }
  res.writeHead(404).end();
});

let base: string;
let server: Server;

before(async () => {
  const hUrl = await listen(heimdall);
  server = createServer(createApp({ heimdall: { internalUrl: hUrl, publicUrl: "https://heimdall.test" } }));
  base = await listen(server);
});

after(() => {
  server.close();
  heimdall.close();
});

const as = (user: string) => ({ headers: { cookie: `heimdall2_sid=${user}` } });

test("/healthz answers without anyone signed in", async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "ok");
});

test("/api/me names the signed-in user and asks Heimdall about Valgrind", async () => {
  const res = await fetch(`${base}/api/me`, as("ana"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), {
    id: "id-ana",
    username: "ana",
    name: "ANA",
    tier: "2",
    accountUrl: "https://heimdall.test",
  });
  assert.equal(asked, "valgrind");
});

test("nobody signed in: 401 with the way to sign in", async () => {
  const res = await fetch(`${base}/api/me`);
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { loginUrl: string }).loginUrl, "https://heimdall.test");
});

test("a plan without Valgrind: 401, marked noAccess", async () => {
  const res = await fetch(`${base}/api/me`, as("fay"));
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { noAccess: boolean }).noAccess, true);
});

test("unknown routes are 404, and only after signing in under /api", async () => {
  assert.equal((await fetch(`${base}/api/nothing`)).status, 401);
  assert.equal((await fetch(`${base}/api/nothing`, as("ana"))).status, 404);
  assert.equal((await fetch(`${base}/elsewhere`)).status, 404);
});

test("writes from another site are refused", async () => {
  const res = await fetch(`${base}/api/me`, {
    method: "POST",
    headers: { cookie: "heimdall2_sid=ana", origin: "https://evil.test", "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(res.status, 403);
});
