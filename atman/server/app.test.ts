// Atman end to end, through HTTP, against a stand-in for Heimdall.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { createApp, MAX_STATE_BYTES } from "./app.ts";
import { openDb, Store } from "./store.ts";
import { VERSIONS } from "./versions.ts";

// The stand-in Heimdall: the cookie heimdall2_sid=<username> signs that user in. "fay" is on the
// Free plan, so Atman (Tier 2) is closed to her. Two users have been deleted.
const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "2" },
  bob: { id: "id-bob", tier: "3" },
  cy: { id: "id-cy", tier: "2" },
  fay: { id: "id-fay", tier: "free" },
};
const DELETED = [
  { seq: 1, id: "id-gone" },
  { seq: 2, id: "id-bob" },
];

function listen(server: Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

const heimdall = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/whoami") {
    assert.equal(url.searchParams.get("module"), "atman");
    const name = /heimdall2_sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const u = USERS[name];
    if (!u) return res.writeHead(401).end();
    if (u.tier === "free") return res.writeHead(403).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    const tierLabel = `Tier ${u.tier}`;
    return res.end(JSON.stringify({ id: u.id, username: name, name: name.toUpperCase(), tier: u.tier, tierLabel }));
  }
  if (url.pathname === "/internal/deleted") {
    const after = Number(url.searchParams.get("after"));
    const deleted = DELETED.filter((d) => d.seq > after);
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ deleted, last: deleted.at(-1)?.seq ?? after }));
  }
  res.writeHead(404).end();
});

let h2Url: string;
let base: string;
let store: Store;
let atman: Server;

before(async () => {
  h2Url = await listen(heimdall);
  store = new Store(openDb(":memory:"));
  const app = createApp({ store, heimdall: { internalUrl: h2Url, publicUrl: "https://heimdall.test" } });
  atman = createServer((req, res) => void app.handle(req, res));
  base = await listen(atman);
});
after(() => {
  atman.close();
  heimdall.close();
});

const as = (user: string | null, init: RequestInit = {}) => ({
  ...init,
  headers: { ...(user ? { cookie: `heimdall2_sid=${user}` } : {}), ...init.headers },
});
const put = (user: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(
    `${base}/api/state`,
    as(user, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: base, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const SYSTEM = { ws: [{ id: "w", name: "Work" }], items: [], projects: [], sample: true };

describe("the page", () => {
  test("/healthz answers ok", async () => {
    const r = await fetch(`${base}/healthz`);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), "ok");
  });

  test("/ is served to anyone, with a strict Content-Security-Policy", async () => {
    const r = await fetch(`${base}/`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /text\/html/);
    const csp = r.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /style-src 'self'(;|$)/);
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.match(await r.text(), /<script type="module" src="\/app.js">/);
  });

  test("the script, the style, Heimdall's browser client and the fonts are served", async () => {
    for (const [path, type] of [
      ["/app.js", "text/javascript"],
      ["/opml.js", "text/javascript"],
      ["/app.css", "text/css"],
      ["/lib/heimdall-client.js", "text/javascript"],
      ["/fonts/archivo-latin-800-normal.woff2", "font/woff2"],
      ["/fonts/archivo-latin-ext-400-normal.woff2", "font/woff2"],
    ] as const) {
      const r = await fetch(base + path);
      assert.equal(r.status, 200, path);
      assert.match(r.headers.get("content-type") ?? "", new RegExp(type), path);
    }
    assert.match(await (await fetch(`${base}/lib/heimdall-client.js`)).text(), /export async function fetchMe/);
  });

  test("/versions.json gives Atman's version and Axis 2's, for the About box the app name opens", async () => {
    const r = await fetch(`${base}/versions.json`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), VERSIONS);
    assert.match(VERSIONS.module, /^\d+\.\d+\.\d+$/);
    assert.match(VERSIONS.suite, /^\d+\.\d+\.\d+$/);
    assert.match(await (await fetch(`${base}/`)).text(), /class="brand" popovertarget="about"/);
  });

  test("nothing else is: no other font files, no paths outside public/", async () => {
    for (const path of ["/fonts/archivo-latin-900-normal.woff2", "/fonts/../package.json", "/../server/app.ts", "/x"]) {
      assert.equal((await fetch(base + path)).status, 404, path);
    }
  });
});

describe("the API", () => {
  test("nobody signed in: 401 with Heimdall's address", async () => {
    const r = await fetch(`${base}/api/state`);
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: "Not signed in", loginUrl: "https://heimdall.test" });
  });

  test("signed in on a plan without Atman: 401 with noAccess", async () => {
    const r = await fetch(`${base}/api/state`, as("fay"));
    assert.equal(r.status, 401);
    assert.equal(((await r.json()) as { noAccess?: boolean }).noAccess, true);
  });

  test("/api/me says who is signed in, and their tier for showing", async () => {
    const r = await fetch(`${base}/api/me`, as("ana"));
    assert.deepEqual(await r.json(), {
      id: "id-ana",
      username: "ana",
      name: "ANA",
      tier: "2",
      tierLabel: "Tier 2",
      accountUrl: "https://heimdall.test",
    });
  });

  test("a new user has nothing; a save keeps it; a stale save gets 409 and the current copy", async () => {
    assert.deepEqual(await (await fetch(`${base}/api/state`, as("ana"))).json(), { rev: 0, data: null });
    const first = await put("ana", { rev: 0, data: SYSTEM });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { rev: 1 });
    assert.deepEqual(await (await fetch(`${base}/api/state`, as("ana"))).json(), { rev: 1, data: SYSTEM });

    const stale = await put("ana", { rev: 0, data: { ...SYSTEM, sample: false } });
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { rev: 1, data: SYSTEM });
    // Kept by user id, never shared with another user.
    assert.deepEqual(await (await fetch(`${base}/api/state`, as("bob"))).json(), { rev: 0, data: null });
  });

  test("only a whole system can be saved", async () => {
    for (const body of [
      { rev: 0 },
      { rev: -1, data: SYSTEM },
      { rev: "0", data: SYSTEM },
      { rev: 0, data: { ...SYSTEM, ws: [] } },
      { rev: 0, data: { ws: [{}], items: [] } },
      { rev: 0, data: [] },
    ]) {
      assert.equal((await put("bob", body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await put("bob", "{not json")).status, 400);
  });

  test("writes must be JSON from Atman's own pages", async () => {
    assert.equal((await put("ana", { rev: 1, data: SYSTEM }, { Origin: "https://evil.test" })).status, 403);
    assert.equal((await put("ana", { rev: 1, data: SYSTEM }, { "Content-Type": "text/plain" })).status, 415);
  });

  test("a system over 5 MB is refused", async () => {
    const big = { ...SYSTEM, note: "x".repeat(MAX_STATE_BYTES) };
    assert.equal((await put("bob", { rev: 0, data: big })).status, 413);
  });

  test("an unknown API path is 404", async () => {
    assert.equal((await fetch(`${base}/api/nope`, as("ana"))).status, 404);
  });
});

describe("your data", () => {
  const putData = (user: string, body: unknown, preview = false) =>
    fetch(
      `${base}/api/data${preview ? "?preview=1" : ""}`,
      as(user, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Origin: base },
        body: JSON.stringify(body),
      }),
    );
  const full = {
    ws: [{ id: "w", name: "Work", view: "inbox" }],
    items: [
      { id: "a", ws: "w", list: "inbox", title: "Call Ana" },
      { id: "b", ws: "w", list: "next", title: "Buy milk" },
    ],
    projects: [{ id: "p", ws: "w", title: "Move house" }],
    agendas: [],
    refs: [],
    hz: { w: { purpose: "" } },
  };

  test("exports the whole system; the same file changes nothing", async () => {
    assert.equal(
      (await put("ana", { rev: (await (await fetch(`${base}/api/state`, as("ana"))).json()).rev, data: full })).status,
      200,
    );
    const r = await fetch(`${base}/api/data`, as("ana"));
    assert.match(r.headers.get("content-disposition") ?? "", /atman-\d{4}-\d\d-\d\d\.json/);
    const file = (await r.json()) as { format: string; version: number; system: typeof full };
    assert.equal(file.format, "atman");
    assert.equal(file.version, 2);
    assert.deepEqual(file.system, full);
    const same = (await (await putData("ana", file)).json()) as { summary: Record<string, { changed: number }> };
    assert.ok(Object.values(same.summary).every((c) => c.changed === 0));
  });

  test("counts by id, previews without saving, then replaces the system", async () => {
    const file = (await (await fetch(`${base}/api/data`, as("ana"))).json()) as { system: typeof full };
    const edited = structuredClone(file);
    edited.system.items = [
      { ...full.items[0]!, title: "Call Ana back" },
      { ws: "w", list: "inbox", title: "New" } as never,
    ];
    edited.system.ws[0]!.view = "next"; // where a workspace is looking isn't a change
    const before = await (await fetch(`${base}/api/state`, as("ana"))).json();
    const preview = await (await putData("ana", edited, true)).json();
    assert.deepEqual(preview, {
      preview: true,
      summary: {
        workspaces: { added: 0, changed: 0, deleted: 0, unchanged: 1 },
        items: { added: 1, changed: 1, deleted: 1, unchanged: 0 },
        projects: { added: 0, changed: 0, deleted: 0, unchanged: 1 },
        agendas: { added: 0, changed: 0, deleted: 0, unchanged: 0 },
        reference: { added: 0, changed: 0, deleted: 0, unchanged: 0 },
        other: { added: 0, changed: 0, deleted: 0, unchanged: 1 },
      },
    });
    assert.deepEqual(await (await fetch(`${base}/api/state`, as("ana"))).json(), before);
    assert.equal((await putData("ana", edited)).status, 200);
    const after = (await (await fetch(`${base}/api/state`, as("ana"))).json()) as { rev: number; data: typeof full };
    assert.equal(after.rev, (before as { rev: number }).rev + 1);
    assert.deepEqual(
      after.data.items.map((i) => i.title),
      ["Call Ana back", "New"],
    );
    assert.match(after.data.items[1]!.id, /^[0-9a-f-]{36}$/);
  });

  test("still imports the page's old export and the artifact's", async () => {
    const r = await putData("bob", { app: "atman", format: 2, exported: "2026-01-01", data: full }, true);
    assert.equal(((await r.json()) as { summary: { items: { added: number } } }).summary.items.added, 2);
  });

  test("refuses a bad file whole, saying where", async () => {
    const bad = async (system: unknown) =>
      (await (await putData("ana", { format: "atman", version: 2, system })).json()) as { error: string };
    assert.match((await bad({ ...full, ws: [] })).error, /^system\.ws: /);
    assert.match((await bad({ ...full, items: [{ id: "x", ws: "nope" }] })).error, /^system\.items\[0\]\.ws: /);
    assert.match((await bad({ ...full, items: [{ id: '"><b>', ws: "w" }] })).error, /^system\.items\[0\]\.id: /);
    assert.match((await bad({ ...full, items: [full.items[0], full.items[0]] })).error, /used twice/);
    assert.match(
      (await bad({ ...full, projects: [{ id: "p", ws: "w", support: [{ id: "<x>" }] }] })).error,
      /support\[0\]\.id/,
    );
  });
});

describe("capture by email", () => {
  const mail = async (user: string | null) => fetch(`${base}/api/mail`, as(user));

  test("GET /api/mail lists the user's waiting mail, and needs a user whose plan includes Atman", async () => {
    store.addMail("id-ana", { id: "m-api1", title: "Buy milk #personal", note: "Two litres" });
    store.addMail("id-bob", { id: "m-api2", title: "Bob's", note: "" });
    const r = await mail("ana");
    assert.equal(r.status, 200);
    const body = (await r.json()) as { mail: { id: string; title: string; note: string; receivedAt: number }[] };
    assert.deepEqual(
      body.mail.map((m) => [m.id, m.title, m.note]),
      [["m-api1", "Buy milk #personal", "Two litres"]],
    );
    assert.equal(typeof body.mail[0]!.receivedAt, "number");
    assert.equal((await mail(null)).status, 401);
    assert.equal((await mail("fay")).status, 401);
  });

  test("a save whose items hold a waiting mail's id ends its wait; other saves leave it", async () => {
    store.addMail("id-ana", { id: "m-api3", title: "Later", note: "" });
    const rev = store.get("id-ana").rev;
    const item = (id: string) => ({ id, ws: "w", list: "inbox", title: "x" });
    assert.equal((await put("ana", { rev, data: { ...SYSTEM, items: [item("other")] } })).status, 200);
    assert.equal(store.pendingMail("id-ana").length, 2);
    // Refused saves (an old revision) end nothing.
    assert.equal((await put("ana", { rev, data: { ...SYSTEM, items: [item("m-api1")] } })).status, 409);
    assert.equal(store.pendingMail("id-ana").length, 2);
    assert.equal((await put("ana", { rev: rev + 1, data: { ...SYSTEM, items: [item("m-api1")] } })).status, 200);
    assert.deepEqual(
      store.pendingMail("id-ana").map((m) => m.id),
      ["m-api3"],
    );
    // An import that holds it ends it too.
    const file = {
      format: "atman",
      version: 2,
      system: { ...SYSTEM, ws: [{ id: "w", name: "Work" }], items: [item("m-api3")] },
    };
    const r = await fetch(
      `${base}/api/data`,
      as("ana", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Origin: base },
        body: JSON.stringify(file),
      }),
    );
    assert.equal(r.status, 200, await r.clone().text());
    assert.deepEqual(store.pendingMail("id-ana"), []);
    assert.equal(store.pendingMail("id-bob").length, 1);
  });
});

describe("cultivation points", () => {
  const own = { ws: [{ id: "w", name: "Work" }], items: [] as object[], projects: [] };
  const points = async (user: string) =>
    (await (await fetch(`${base}/api/points?day=${today}`, as(user))).json()) as {
      halfLifeDays: number;
      today: string;
      days: { day: string; stage: string; kind: string; n: number; pts: number }[];
    };
  const today = new Date().toISOString().slice(0, 10);

  test("a save is scored against the stored copy, on the day the page sends", async () => {
    assert.deepEqual(await points("cy"), { halfLifeDays: 30, today, days: [] });
    assert.equal((await put("cy", { rev: 0, data: own })).status, 200); // the first save earns nothing
    const inbox = { ...own, items: [{ id: "a", ws: "w", list: "inbox", title: "Call Ana" }] };
    assert.equal((await put("cy", { rev: 1, data: inbox, day: today })).status, 200);
    const done = { ...own, items: [{ id: "a", ws: "w", list: "done", title: "Call Ana", done: today }] };
    assert.equal((await put("cy", { rev: 2, data: done, day: today })).status, 200);
    const got = await points("cy");
    assert.deepEqual(
      got.days.map((d) => `${d.day} ${d.stage} ${d.kind} ${d.n} ${d.pts}`),
      [
        `${today} capture capture 1 1`,
        `${today} clarify clarify 1 2`,
        `${today} engage done 1 5`,
        `${today} reflect zero 1 25`,
      ],
    );
    // A refused save earns nothing.
    const again = { ...own, items: [...done.items, { id: "b", ws: "w", list: "inbox", title: "x" }] };
    assert.equal((await put("cy", { rev: 1, data: again, day: today })).status, 409);
    assert.equal((await points("cy")).days.length, 4);
  });

  test("an import earns nothing", async () => {
    const r = await fetch(
      `${base}/api/data`,
      as("cy", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Origin: base },
        body: JSON.stringify({
          format: "atman",
          version: 2,
          system: { ...own, items: [{ id: "z", ws: "w", list: "done", title: "Imported" }] },
        }),
      }),
    );
    assert.equal(r.status, 200);
    assert.equal((await points("cy")).days.length, 4);
  });
});

describe("deleted users", () => {
  test("their systems are deleted, and only theirs", async () => {
    await put("bob", { rev: 0, data: SYSTEM });
    await put("bob", { rev: 1, data: { ...SYSTEM, sample: false } });
    await put("bob", { rev: 2, data: { ...SYSTEM, sample: false, items: [{ id: "a", ws: "w", list: "inbox" }] } });
    assert.equal(store.get("id-bob").rev, 3);
    assert.equal(store.pointsByDay("id-bob").length, 1);
    const watcher = watchDeletedUsers({
      internalUrl: h2Url,
      lastSeq: () => store.lastDeletedSeq(),
      onDeleted: (ids, seq) => store.deleteOwners(ids, seq),
      intervalMs: 3_600_000,
    });
    try {
      // The watcher's first check runs on its own; another one waits for it to settle.
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(await watcher.check(), 0);
    } finally {
      watcher.stop();
    }
    assert.equal(store.lastDeletedSeq(), 2);
    assert.deepEqual(store.get("id-bob"), { rev: 0, data: null });
    assert.deepEqual(store.pointsByDay("id-bob"), []);
    assert.notEqual(store.get("id-ana").data, null);
  });
});
