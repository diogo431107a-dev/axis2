// Skalds end to end, through HTTP, against a stand-in for Heimdall.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { LIMITS, UNDO_MS } from "../shared/protocol.ts";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import type { Posts } from "./posts.ts";

// The stand-in Heimdall: the cookie heimdall2_sid=<username> signs that user in. Skalds is Tier 2,
// so Free and Tier 1 get 403 from /whoami, as from the real one. "gus" gets deleted.
const USERS: Record<string, { id: string; tier: string; name: string }> = {
  ana: { id: "id-ana", tier: "2", name: "Ana Skald" },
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
let posts: Posts;
let skalds: Server;

before(async () => {
  h2Url = await listen(heimdall);
  const made = createApp({
    db: openDatabase(":memory:"),
    heimdall: { internalUrl: h2Url, publicUrl: "https://heimdall.test" },
    clock: () => now,
  });
  posts = made.posts;
  skalds = createServer(made.app);
  base = await listen(skalds);
});

after(() => {
  skalds.close();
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
  return { status: res.status, text, json, headers: res.headers };
}

const post = (fields: Record<string, unknown> = {}) => ({
  title: "The long road",
  tag: "Travel",
  body: "We walked **far**.\n\n## Day one\n\nRain.",
  pal: 1,
  seed: 42,
  ...fields,
});

async function publish(
  as: string,
  fields: Record<string, unknown> = {},
): Promise<{ id: string; slug: string; url: string }> {
  const r = await call("/blog/api/posts", { as, method: "POST", body: post(fields) });
  assert.equal(r.status, 201, r.text);
  return r.json as { id: string; slug: string; url: string };
}

describe("reading, for everyone", () => {
  test("an empty blog says so; /blog and / lead to /blog/; pages carry a strict CSP", async () => {
    const home = await call("/blog/");
    assert.equal(home.status, 200);
    assert.match(home.text, /The hall is quiet/);
    const csp = home.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.equal(home.headers.get("cache-control"), "public, max-age=60");
    assert.equal((await call("/blog")).headers.get("location"), "/blog/");
    assert.equal((await call("/blog?q=x")).headers.get("location"), "/blog/?q=x");
    assert.equal((await call("/")).headers.get("location"), "/blog/");
    assert.equal((await call("/healthz")).text, "ok");
    assert.equal((await call("/blog/healthz")).text, "ok");
  });

  test("a visitor without a session isn't sent to Heimdall at all", async () => {
    const before = asked.length;
    const r = await call("/blog/api/me");
    assert.equal(r.status, 401);
    assert.equal(r.json.loginUrl, "https://heimdall.test");
    assert.equal(asked.length, before, "no cookie, no question to Heimdall");
  });

  test("unknown posts and API paths are 404s", async () => {
    const page = await call("/blog/no-such-post-abcde");
    assert.equal(page.status, 404);
    assert.match(page.text, /Post not found/);
    assert.equal((await call("/blog/api/nothing", { as: "ana" })).status, 404);
  });
});

describe("writing, for Tier 2 and up", () => {
  test("visitors, Free and Tier 1 can't publish; Tier 2 can", async () => {
    assert.equal((await call("/blog/api/posts", { method: "POST", body: post() })).status, 401);
    for (const as of ["cid", "bob"]) {
      const r = await call("/blog/api/posts", { as, method: "POST", body: post() });
      assert.equal(r.status, 401);
      assert.equal(r.json.noAccess, true, `${as} is told their plan doesn't include Skalds`);
    }
    const me = await call("/blog/api/me", { as: "ana" });
    assert.equal(me.json.authorKey, null, "not an author before the first post");

    const { slug, url } = await publish("ana");
    assert.match(slug, /^the-long-road-[0-9a-z]{5}$/);
    assert.equal(url, `/blog/${slug}`);
    const page = await call(url);
    assert.equal(page.status, 200);
    assert.match(page.text, /<h1>The long road<\/h1>/);
    assert.match(page.text, /We walked <strong>far<\/strong>\./);
    assert.match(page.text, /<h2>Day one<\/h2>/);
    assert.match(page.text, /Ana Skald/, "the byline is the display name");
    assert.doesNotMatch(page.text, />ana</, "never the username, which is a login name");
    assert.match(page.text, /2026-12-16/);
    assert.match(page.text, /<svg viewBox/);
    assert.match(page.text, /id="tools" hidden/, "Edit and Delete only appear for those who may");
    assert.equal(typeof (await call("/blog/api/me", { as: "ana" })).json.authorKey, "string");
  });

  test("a post's words can't become HTML on the page", async () => {
    const { url } = await publish("ana", {
      title: "<script>alert(1)</script>",
      tag: '"><b>',
      body: '<img src=x onerror="alert(1)">',
    });
    const page = await call(url);
    assert.doesNotMatch(page.text, /<script>alert|<img src=x/);
    assert.match(page.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(page.text, /<b>&quot;&gt;&lt;b&gt;<\/b>/, "the tag is text too");
  });

  test("what isn't a post is refused", async () => {
    for (const [fields, why] of [
      [{ title: " " }, /title and a story/],
      [{ body: "" }, /title and a story/],
      [{ title: "x".repeat(LIMITS.title + 1) }, /at most 140/],
      [{ tag: "x".repeat(LIMITS.tag + 1) }, /at most 30/],
      [{ pal: 6 }, /palettes/],
      [{ seed: -1 }, /out of range/],
    ] as const) {
      const r = await call("/blog/api/posts", { as: "ana", method: "POST", body: post(fields) });
      assert.equal(r.status, 400);
      assert.match(String(r.json.error), why);
    }
    const cross = await call("/blog/api/posts", {
      as: "ana",
      method: "POST",
      body: post(),
      origin: "https://evil.test",
    });
    assert.equal(cross.status, 403, "writes from another site are refused");
  });

  test("the author edits; the address stays; others get a 404", async () => {
    const { id, slug } = await publish("ana", { title: "First draft" });
    const edited = await call(`/blog/api/posts/${id}`, {
      as: "ana",
      method: "PUT",
      body: post({ title: "Final words" }),
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.slug, slug, "the address doesn't change with the title");
    const page = await call(`/blog/${slug}`);
    assert.match(page.text, /<h1>Final words<\/h1>/);
    assert.match(page.text, /Edited 2026-12-16/);
    assert.equal((await call(`/blog/api/posts/${id}`, { as: "ana" })).json.title, "Final words");

    assert.equal((await call(`/blog/api/posts/${id}`, { as: "ari" })).status, 404);
    assert.equal((await call(`/blog/api/posts/${id}`, { as: "ari", method: "PUT", body: post() })).status, 404);
    assert.equal((await call(`/blog/api/posts/${id}`, { as: "ari", method: "DELETE" })).status, 404);
  });

  test("delete, undo within ten minutes, gone for good a day later; an admin may too", async () => {
    const { id, url } = await publish("ana", { title: "Short-lived" });
    const del = await call(`/blog/api/posts/${id}`, { as: "adm", method: "DELETE" });
    assert.equal(del.status, 200, "an admin deletes anyone's post");
    assert.equal(del.json.title, "Short-lived");
    assert.equal((await call(url)).status, 404);
    const back = await call(`/blog/api/posts/${id}/restore`, { as: "ana", method: "POST", body: {} });
    assert.equal(back.status, 200);
    assert.equal((await call(url)).status, 200);

    assert.equal((await call(`/blog/api/posts/${id}`, { as: "ana", method: "DELETE" })).status, 200);
    now += UNDO_MS + 1000;
    assert.equal((await call(`/blog/api/posts/${id}/restore`, { as: "ana", method: "POST", body: {} })).status, 410);
    now += 24 * 60 * 60_000;
    assert.equal(posts.purge(), 1);
    assert.equal(posts.byId(id), null);
  });

  test("the byline keeps the name of the first post", async () => {
    USERS.ana!.name = "Ana Renamed";
    try {
      const { url } = await publish("ana", { title: "After the rename" });
      const page = await call(url);
      assert.match(page.text, /Ana Skald/);
      assert.doesNotMatch(page.text, /Ana Renamed/);
    } finally {
      USERS.ana!.name = "Ana Skald";
    }
  });

  test("at most 20 changes an hour", async () => {
    for (let i = 0; i < LIMITS.writesPerHour; i++) await publish("dee", { title: `Post ${i}` });
    const r = await call("/blog/api/posts", { as: "dee", method: "POST", body: post() });
    assert.equal(r.status, 429);
    now += 60 * 60_000 + 1;
    await publish("dee", { title: "An hour later" });
  });
});

describe("the front page", () => {
  test("lists, searches and filters by tag and author", async () => {
    await publish("ari", { title: "Chess openings", tag: "Chess", body: "The *Sicilian* is sharp." });
    const home = await call("/blog/");
    assert.match(home.text, /Chess openings/);
    assert.match(home.text, /class="hero"/);
    assert.match(home.text, /href="\/blog\/\?tag=Chess"/);
    assert.match(home.text, /posts · \d+ skalds/);

    const search = await call("/blog/?q=sicilian");
    assert.match(search.text, /1 post found for “sicilian”/);
    assert.match(search.text, /Chess openings/);
    assert.doesNotMatch(search.text, /The long road/);
    assert.match((await call("/blog/?q=100%25")).text, /No matches/, "% is searched for literally");

    const tagged = await call("/blog/?tag=Travel");
    assert.match(tagged.text, /The long road/);
    assert.doesNotMatch(tagged.text, /Chess openings/);

    const ari = posts.authorOf("id-ari")!;
    const byAri = await call(`/blog/?by=${ari.key}`);
    assert.match(byAri.text, /Chess openings/);
    assert.doesNotMatch(byAri.text, /The long road/);
    assert.doesNotMatch(byAri.text, /id-ari/, "Heimdall ids never show");
  });

  test("pages through 24 posts at a time", async () => {
    const total = posts.counts().posts;
    const pages = Math.ceil(total / 24);
    if (pages < 2) for (let i = total; i <= 24; i++) await publish("adm", { title: `Filler ${i}` });
    const first = await call("/blog/");
    assert.match(first.text, /Older →/);
    const second = await call("/blog/?page=2");
    assert.match(second.text, /← Newer/);
    assert.doesNotMatch(second.text, /class="hero"/, "only the first page has a featured post");
  });
});

describe("accounts deleted in Heimdall", () => {
  test("their posts stay under their name; the id is forgotten", async () => {
    const { url } = await publish("gus", { title: "Last words" });
    const watcher = watchDeletedUsers({
      internalUrl: h2Url,
      intervalMs: 3_600_000,
      lastSeq: () => posts.lastDeletedSeq(),
      onDeleted: (ids, seq) => {
        posts.forgetAccounts(ids, seq);
      },
    });
    try {
      await watcher.check();
    } finally {
      watcher.stop();
    }
    assert.equal(posts.authorOf("id-gus"), null);
    assert.equal(posts.lastDeletedSeq(), 1);
    const page = await call(url);
    assert.equal(page.status, 200);
    assert.match(page.text, /Gus Gone/);
  });
});

describe("your data", () => {
  test("exports your own posts, and an import is the truth for them", async () => {
    const file = (await call("/blog/api/data", { as: "ari" })).json as {
      format: string;
      posts: Record<string, unknown>[];
    };
    assert.equal(file.format, "skalds");
    assert.deepEqual(
      file.posts.map((p) => p.title),
      ["Chess openings"],
      "only ari's own posts",
    );
    const [chess] = file.posts;
    const edited = {
      ...file,
      posts: [
        { ...chess, title: "Chess endings" },
        { title: "Brand new", body: "Fresh.", tag: "Notes" },
      ],
    };
    const preview = await call("/blog/api/data?preview=1", { as: "ari", method: "PUT", body: edited });
    assert.equal(preview.status, 200, preview.text);
    assert.deepEqual((preview.json.summary as Record<string, unknown>).posts, {
      added: 1,
      changed: 1,
      deleted: 0,
      unchanged: 0,
    });
    assert.doesNotMatch((await call("/blog/")).text, /Chess endings/, "a preview changes nothing");
    assert.equal((await call("/blog/api/data", { as: "ari", method: "PUT", body: edited })).status, 200);
    const home = (await call("/blog/")).text;
    assert.match(home, /Chess endings/);
    assert.match(home, /Brand new/);

    const anas = (await call("/blog/api/data", { as: "ana" })).json as { posts: { id: string }[] };
    const stealing = { ...file, posts: [{ id: anas.posts[0]!.id, title: "Mine now", body: "x" }] };
    const refused = await call("/blog/api/data", { as: "ari", method: "PUT", body: stealing });
    assert.equal(refused.status, 400);
    assert.match(refused.text, /belongs to someone else/);

    const empty = await call("/blog/api/data", { as: "ari", method: "PUT", body: { ...file, posts: [] } });
    assert.deepEqual((empty.json.summary as Record<string, unknown>).posts, {
      added: 0,
      changed: 0,
      deleted: 2,
      unchanged: 0,
    });
    assert.doesNotMatch((await call("/blog/")).text, /Chess endings/);
  });
});
