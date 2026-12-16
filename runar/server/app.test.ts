// Runar end to end, through HTTP, against a stand-in for Heimdall.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { KEEP_DELETED_MS, LIMITS } from "../shared/protocol.ts";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import type { Wiki } from "./wiki.ts";

// The stand-in Heimdall: the cookie heimdall2_sid=<username> signs that user in. Runar is Tier 2 to edit,
// so Free and Tier 1 get 403 from /whoami, as from the real one. "gus" gets deleted.
const USERS: Record<string, { id: string; tier: string; name: string }> = {
  ana: { id: "id-ana", tier: "2", name: "Ana Runes" },
  rex: { id: "id-rex", tier: "2", name: "Rex" },
  ari: { id: "id-ari", tier: "2", name: "Ari" },
  bob: { id: "id-bob", tier: "1", name: "Bob" },
  cid: { id: "id-cid", tier: "free", name: "Cid" },
  adm: { id: "id-adm", tier: "admin", name: "The Admin" },
  dee: { id: "id-dee", tier: "3", name: "Dee" },
  gus: { id: "id-gus", tier: "3", name: "Gus Gone" },
};
const DELETED = [{ seq: 1, id: "id-gus" }];
const asked: string[] = [];

function listen(server: Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

const heimdall = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/whoami") {
    const username = /heimdall2_sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    asked.push(username);
    const u = USERS[username];
    if (!u) return res.writeHead(401).end();
    if (u.tier === "free" || u.tier === "1") return res.writeHead(403).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    const tierLabel = u.tier === "admin" ? "Admin" : `Tier ${u.tier}`;
    return res.end(JSON.stringify({ id: u.id, username, name: u.name, tier: u.tier, tierLabel }));
  }
  if (url.pathname === "/internal/deleted") {
    const afterSeq = Number(url.searchParams.get("after"));
    const deleted = DELETED.filter((d) => d.seq > afterSeq);
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ deleted, last: deleted.at(-1)?.seq ?? afterSeq }));
  }
  res.writeHead(404).end();
});

let now = Date.parse("2026-12-16T12:00:00Z");
let h2Url: string;
let base: string;
let wiki: Wiki;
let server: Server;

before(async () => {
  h2Url = await listen(heimdall);
  const made = createApp({
    db: openDatabase(":memory:"),
    heimdall: { internalUrl: h2Url, publicUrl: "https://heimdall.test" },
    clock: () => now,
  });
  wiki = made.wiki;
  server = createServer(made.app);
  base = await listen(server);
});

after(() => {
  server.close();
  heimdall.close();
});

interface Answer {
  status: number;
  text: string;
  json: Record<string, unknown>;
  headers: Headers;
}

async function call(
  path: string,
  o: { as?: string; method?: string; body?: unknown; origin?: string } = {},
): Promise<Answer> {
  const headers: Record<string, string> = {};
  if (o.as) headers.cookie = `other=1; heimdall2_sid=${o.as}`;
  if (o.body !== undefined) headers["content-type"] = "application/json";
  if (o.origin) headers.origin = o.origin;
  const res = await fetch(`${base}${path}`, {
    method: o.method ?? "GET",
    headers,
    redirect: "manual",
    ...(o.body !== undefined ? { body: typeof o.body === "string" ? o.body : JSON.stringify(o.body) } : {}),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // a page
  }
  // Pages are matched with their whitespace folded, as a browser shows them.
  return { status: res.status, text: text.replace(/\s+/g, " "), json, headers: res.headers };
}

async function make(as: string, title: string, body: string, summary = ""): Promise<{ slug: string; url: string }> {
  const r = await call("/wiki/api/pages", { as, method: "POST", body: { title, body, summary } });
  assert.equal(r.status, 201, r.text);
  return r.json as { slug: string; url: string };
}

async function edit(as: string, slug: string, fields: Record<string, unknown>): Promise<Answer> {
  return call(`/wiki/api/pages/${slug}`, { as, method: "PUT", body: fields });
}

const later = (ms: number) => {
  now += ms;
};

describe("reading, for everyone", () => {
  test("an empty wiki invites the Home page; /wiki and / lead to /wiki/; pages carry a strict CSP", async () => {
    const home = await call("/wiki/");
    assert.equal(home.status, 200);
    assert.match(home.text, /Welcome to Runar/);
    assert.match(home.text, /href="\/wiki\/new\?title=Home"/);
    const csp = home.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.equal(home.headers.get("x-frame-options"), "DENY");
    assert.equal(home.headers.get("cache-control"), "public, no-cache");
    assert.equal((await call("/wiki")).headers.get("location"), "/wiki/");
    assert.equal((await call("/")).headers.get("location"), "/wiki/");
    assert.equal((await call("/wiki/healthz")).text, "ok");
    assert.deepEqual(asked, [], "reading never asks Heimdall");
  });
});

describe("who may write", () => {
  test("visitors, Free and Tier 1 are refused, with how to get in", async () => {
    const visitor = await call("/wiki/api/pages", { method: "POST", body: { title: "X", body: "y" } });
    assert.equal(visitor.status, 401);
    assert.equal(visitor.json.loginUrl, "https://heimdall.test");
    for (const as of ["cid", "bob"]) {
      const r = await call("/wiki/api/pages", { as, method: "POST", body: { title: "X", body: "y" } });
      assert.equal(r.status, 401, as);
      assert.equal(r.json.noAccess, true, as);
      assert.equal((await call("/wiki/api/me", { as })).json.noAccess, true);
    }
  });

  test("writes from another site are refused", async () => {
    const r = await call("/wiki/api/pages", {
      as: "ana",
      method: "POST",
      origin: "https://evil.test",
      body: { title: "X", body: "y" },
    });
    assert.equal(r.status, 403);
  });

  test("/api/me tells the page who is there", async () => {
    const me = await call("/wiki/api/me", { as: "ana" });
    assert.equal(me.status, 200);
    assert.equal(me.json.name, "Ana Runes");
    assert.equal(me.json.admin, false);
    assert.equal((await call("/wiki/api/me", { as: "adm" })).json.admin, true);
  });
});

describe("writing pages", () => {
  test("Tier 2 makes the Home page and links; red links until the page exists", async () => {
    const home = await make("ana", "Home", "Welcome. See [[Runes of power]] and [[Old Norse|the language]].");
    assert.equal(home.slug, "home");
    assert.equal(home.url, "/wiki/");
    const page = await call("/wiki/");
    assert.match(page.text, /<h1>Home<\/h1>/);
    assert.match(page.text, /Edited 2026-12-16 12:00 by Ana Runes · 9 words/);
    assert.match(page.text, /class="wl new" href="\/wiki\/new\?title=Runes%20of%20power"/);
    assert.equal((await call("/wiki/home")).headers.get("location"), "/wiki/");

    later(60_000);
    const runes = await make("ari", "Runes of power", "Carved [[home|back home]].\n\n<script>alert(1)</script>");
    assert.equal(runes.slug, "runes-of-power");
    const after = await call("/wiki/");
    assert.match(after.text, /class="wl" href="\/wiki\/runes-of-power">Runes of power</);
    const read = await call("/wiki/runes-of-power");
    assert.match(read.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.doesNotMatch(read.text, /<script>alert/);
    // Linked from: Runes of power is linked from Home, and Home from Runes of power.
    assert.match(read.text, /Linked from[\s\S]*href="\/wiki\/">Home</);
    assert.match(after.text, /Linked from[\s\S]*href="\/wiki\/runes-of-power">Runes of power</);
    // The sidebar lists both, the open one marked.
    assert.match(read.text, /href="\/wiki\/runes-of-power" aria-current="page">Runes of power</);
  });

  test("a title that is taken is refused, with the page that has it", async () => {
    const r = await call("/wiki/api/pages", {
      as: "dee",
      method: "POST",
      body: { title: "runes OF Power!", body: "x" },
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.slug, "runes-of-power");
    const bad = await call("/wiki/api/pages", { as: "dee", method: "POST", body: { title: "A [b]", body: "x" } });
    assert.equal(bad.status, 400);
    const long = await call("/wiki/api/pages", {
      as: "dee",
      method: "POST",
      body: { title: "x", body: "y".repeat(LIMITS.body + 1) },
    });
    assert.equal(long.status, 400);
  });

  test("anyone on Tier 2 and up edits any page; a stale edit gets 409, then may be forced", async () => {
    const mine = await call("/wiki/api/pages/runes-of-power", { as: "dee" });
    assert.equal(mine.json.rev, 1);
    later(60_000);
    const first = await edit("dee", "runes-of-power", {
      title: "Runes of power",
      body: "Carved deep.",
      summary: "Shorter",
      baseRev: 1,
    });
    assert.equal(first.status, 200, first.text);
    assert.equal(first.json.rev, 2);
    const stale = await edit("ari", "runes-of-power", { title: "Runes of power", body: "Mine.", baseRev: 1 });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.conflict, true);
    later(60_000);
    const forced = await edit("ari", "runes-of-power", {
      title: "Runes of power",
      body: "Mine.",
      baseRev: 1,
      force: true,
    });
    assert.equal(forced.json.rev, 3);
    const same = await edit("ari", "runes-of-power", { title: "Runes of power", body: "Mine.", baseRev: 3 });
    assert.equal(same.json.saved, false, "saving the same text adds no version");
  });

  test("renaming keeps the address, and links written with the old title still find it", async () => {
    later(60_000);
    const r = await edit("ana", "runes-of-power", { title: "Runes of might", body: "Mine. [[Home]]", baseRev: 3 });
    assert.equal(r.json.slug, "runes-of-power");
    const home = await call("/wiki/");
    assert.match(home.text, /class="wl" href="\/wiki\/runes-of-power">Runes of power</);
    const byNew = await make("ana", "Index", "[[Runes of might]]");
    assert.match((await call(`/wiki/${byNew.slug}`)).text, /href="\/wiki\/runes-of-power">Runes of might/);
    // Home links to it with the old title: still "Linked from".
    assert.match((await call("/wiki/runes-of-power")).text, /Linked from[\s\S]*>Home</);
    // A title typed as an address leads to the page.
    assert.equal((await call("/wiki/Runes%20of%20might")).headers.get("location"), "/wiki/runes-of-power");
  });

  test("history, old versions and changes are public; restoring makes a new version", async () => {
    const hist = await call("/wiki/runes-of-power/history");
    assert.equal(hist.status, 200);
    assert.match(hist.text, /4 versions/);
    assert.match(hist.text, /Version 2 · titled “Runes of power” · 2 words · <i>Shorter<\/i>/);
    assert.match(hist.text, /Ana Runes/);
    const old = await call("/wiki/runes-of-power/rev/2");
    assert.match(old.text, /An old version/);
    assert.match(old.text, /Carved deep\./);
    const diff = await call("/wiki/runes-of-power/diff/2");
    assert.match(diff.text, /<tr class="del">[\s\S]*Carved/);
    assert.match(diff.text, /<tr class="add">[\s\S]*Carved deep\./);
    assert.equal((await call("/wiki/runes-of-power/rev/99")).status, 404);
    assert.equal((await call("/wiki/runes-of-power/diff/0")).status, 404);

    later(60_000);
    const back = await call("/wiki/api/pages/runes-of-power/restore-rev", {
      as: "dee",
      method: "POST",
      body: { n: 2 },
    });
    assert.equal(back.status, 200, back.text);
    assert.equal(back.json.rev, 5);
    const page = await call("/wiki/runes-of-power");
    assert.match(page.text, /<h1>Runes of power<\/h1>/, "the old title comes back too");
    assert.match(page.text, /Carved deep\./);
    assert.match((await call("/wiki/runes-of-power/history")).text, /Restored version 2/);
  });

  test("search, all pages and recent changes", async () => {
    const s = await call("/wiki/search?q=carved");
    assert.match(s.text, /1 page match “carved”/);
    assert.match(s.text, /<mark>Carved<\/mark>/);
    assert.match(s.text, /Create page “carved”/);
    const exact = await call("/wiki/search?q=Home");
    assert.doesNotMatch(exact.text, /Create page/);
    assert.match((await call("/wiki/pages")).text, /3 pages, A to Z/);
    const recent = await call("/wiki/recent");
    assert.match(recent.text, /Restored version 2/);
    assert.match(recent.text, /href="\/wiki\/runes-of-power\/diff\/5"/);
  });

  test("missing pages answer 404 and offer to create them", async () => {
    const r = await call("/wiki/old-norse");
    assert.equal(r.status, 404);
    assert.match(r.text, /<h1>Old norse<\/h1>/);
    assert.match(r.text, /href="\/wiki\/new\?title=Old%20norse"/);
    assert.equal((await call("/wiki/old-norse/history")).status, 404);
    assert.equal((await call("/wiki/a/b/c")).status, 404);
    assert.equal((await call("/wiki/api/nothing", { as: "ana" })).status, 404);
  });
});

describe("deleting, for admins", () => {
  test("Tier 2 and 3 can't delete", async () => {
    for (const as of ["ana", "dee"]) {
      assert.equal((await call("/wiki/api/pages/index", { as, method: "DELETE" })).status, 403);
      assert.equal((await call("/wiki/api/deleted", { as })).status, 403);
    }
  });

  test("an admin deletes, the page is gone for readers, and comes back with its history", async () => {
    const d = await call("/wiki/api/pages/runes-of-power", { as: "adm", method: "DELETE" });
    assert.equal(d.status, 200, d.text);
    assert.equal((await call("/wiki/runes-of-power")).status, 404);
    assert.equal((await call("/wiki/runes-of-power/history")).status, 404);
    assert.match((await call("/wiki/")).text, /class="wl new"/, "links to it turn red");
    const list = await call("/wiki/api/deleted", { as: "adm" });
    assert.equal((list.json as unknown as { slug: string; deletedBy: string }[])[0]?.deletedBy, "The Admin");
    const back = await call("/wiki/api/pages/runes-of-power/undelete", { as: "adm", method: "POST", body: {} });
    assert.equal(back.status, 200);
    assert.match((await call("/wiki/runes-of-power/history")).text, /5 versions/);
  });

  test("making a deleted page again continues its history", async () => {
    await call("/wiki/api/pages/index", { as: "adm", method: "DELETE" });
    later(60_000);
    const again = await make("dee", "Index", "Fresh start.");
    assert.equal(again.slug, "index");
    assert.match((await call("/wiki/index/history")).text, /2 versions/);
  });

  test("after 30 days a deleted page is gone for good", async () => {
    await call("/wiki/api/pages/index", { as: "adm", method: "DELETE" });
    later(KEEP_DELETED_MS + 60_000);
    const late = await call("/wiki/api/pages/index/undelete", { as: "adm", method: "POST", body: {} });
    assert.equal(late.status, 410);
    assert.equal(wiki.purge(), 1);
    assert.equal((await call("/wiki/api/pages/index/undelete", { as: "adm", method: "POST", body: {} })).status, 404);
  });
});

describe("accounts and data", () => {
  test("Your data: every version you wrote, export only", async () => {
    const r = await call("/wiki/api/data", { as: "ana" });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.format, "runar");
    const revs = r.json.revisions as { page: string; n: number; title: string; body: string }[];
    assert.deepEqual(
      revs.map((x) => `${x.page}#${x.n}`),
      ["home#1", "runes-of-power#4"],
    );
    const put = await call("/wiki/api/data", { as: "ana", method: "PUT", body: r.json });
    assert.equal(put.status, 405);
  });

  test("a deleted account is forgotten; its edits stay under its name", async () => {
    await make("gus", "Gus page", "By Gus.");
    const watcher = watchDeletedUsers({
      internalUrl: h2Url,
      intervalMs: 3_600_000,
      lastSeq: () => wiki.lastDeletedSeq(),
      onDeleted: (ids, seq) => {
        wiki.forgetAccounts(ids, seq);
      },
    });
    try {
      await watcher.check();
    } finally {
      watcher.stop();
    }
    assert.equal(wiki.lastDeletedSeq(), 1);
    assert.equal(wiki.authorOf("id-gus"), null);
    assert.match((await call("/wiki/gus-page")).text, /by Gus Gone/);
  });

  test("at most 60 changes an hour", async () => {
    let last: Answer | null = null;
    for (let i = 0; i < LIMITS.writesPerHour + 1; i++) {
      last = await call("/wiki/api/pages", { as: "rex", method: "POST", body: { title: `Rex ${i}`, body: "x" } });
    }
    assert.equal(last?.status, 429);
  });
});
