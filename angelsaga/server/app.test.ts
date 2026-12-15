// Angel Saga's API end to end, through HTTP, against a stand-in for Heimdall 2.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { watchDeletedUsers } from "@axis2/heimdall2-client/server";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import type { Heroes } from "./heroes.ts";

// The stand-in Heimdall 2: the cookie heimdall2_sid=<username> signs that user in. "fay" is on the
// Free plan, so Angel Saga (Tier 1) is closed to her. Two users have been deleted.
const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "1" },
  bob: { id: "id-bob", tier: "3" },
  fay: { id: "id-fay", tier: "free" },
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
let db: DatabaseSync;
let heroes: Heroes;
let saga: Server;

beforeAll(async () => {
  h2Url = await listen(heimdall2);
  db = openDatabase(":memory:");
  const made = createApp({ db, heimdall2: { internalUrl: h2Url, publicUrl: "https://heimdall2.test" } });
  heroes = made.heroes;
  saga = createServer(made.app);
  base = await listen(saga);
});
afterAll(() => {
  saga.close();
  heimdall2.close();
  db.close();
});

const as = (user: string | null, init: RequestInit = {}) => ({
  ...init,
  headers: { ...(user ? { cookie: `heimdall2_sid=${user}` } : {}), ...init.headers },
});
const send = (user: string, method: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(
    `${base}/api${path}`,
    as(user, {
      method,
      headers: { "Content-Type": "application/json", Origin: base, ...headers },
      body: JSON.stringify(body),
    }),
  );
const SUMMARY = { level: 2, fame: 5, front: 1, dragonKills: 0, dragonKinds: 0, loops: 0, habits: 1 };

describe("the service", () => {
  it("answers /healthz without a session", async () => {
    const r = await fetch(`${base}/healthz`);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("ok");
  });

  it("asks Heimdall 2 about angelsaga", async () => {
    await fetch(`${base}/api/me`, as("ana"));
    expect(asked.at(-1)).toBe("angelsaga");
  });
});

describe("signing in", () => {
  it("sends a browser without a session to Heimdall 2", async () => {
    const r = await fetch(`${base}/api/me`);
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "Not signed in", loginUrl: "https://heimdall2.test" });
  });

  it("sends a user whose plan doesn't include Angel Saga to the plans", async () => {
    const r = await fetch(`${base}/api/me`, as("fay"));
    expect(r.status).toBe(401);
    expect(await r.json()).toMatchObject({ noAccess: true, loginUrl: "https://heimdall2.test" });
  });

  it("tells the page who is signed in, their plan, and where their account is", async () => {
    const r = await fetch(`${base}/api/me`, as("ana"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      id: "id-ana",
      username: "ana",
      name: "ANA",
      tier: "1",
      tierLabel: "Tier 1",
      accountUrl: "https://heimdall2.test",
      hero: null,
    });
  });

  it("refuses writes from another site, and bodies that aren't JSON", async () => {
    const foreign = await send(
      "ana",
      "POST",
      "/hero",
      { heroName: "Ana", avatar: "sage" },
      { Origin: "https://evil.test" },
    );
    expect(foreign.status).toBe(403);
    const form = await send("ana", "POST", "/hero", {}, { "Content-Type": "text/plain" });
    expect(form.status).toBe(415);
  });
});

describe("playing", () => {
  it("makes a hero, saves the game and loads it back", async () => {
    const made = await send("ana", "POST", "/hero", { heroName: "Ana the Steady", avatar: "sage" });
    expect(made.status).toBe(201);
    expect(await (await fetch(`${base}/api/save`, as("ana"))).json()).toEqual({ error: "No saved game yet" });
    const saved = await send("ana", "PUT", "/save", { baseRevision: 0, state: { v: 9, gold: 3 }, summary: SUMMARY });
    expect(await saved.json()).toEqual({ revision: 1 });
    const loaded = await (await fetch(`${base}/api/save`, as("ana"))).json();
    expect(loaded).toMatchObject({ revision: 1, state: { v: 9, gold: 3, hero: { name: "Ana the Steady" } } });
    const ranking = (await (await fetch(`${base}/api/ranking`, as("ana"))).json()) as { you: unknown };
    expect(ranking.you).toMatchObject({ heroName: "Ana the Steady", fame: 5, you: true });
    expect(JSON.stringify(ranking)).not.toMatch(/id-ana|"ana"/);
  });
});

describe("your data", () => {
  it("downloads the hero and its game, and imports nothing", async () => {
    const r = await fetch(`${base}/api/data`, as("ana"));
    expect(r.headers.get("content-disposition")).toMatch(/angelsaga-\d{4}-\d\d-\d\d\.json/);
    const file = (await r.json()) as { format: string; version: number; heroes: unknown[] };
    expect(file).toMatchObject({ format: "angelsaga", version: 2 });
    expect(file.heroes).toEqual([
      expect.objectContaining({
        name: "Ana the Steady",
        inPlay: true,
        record: expect.objectContaining({ level: 2, fame: 5 }),
        save: expect.objectContaining({ revision: 1, game: { v: 9, gold: 3 } }),
      }),
    ]);
    expect(JSON.stringify(file)).not.toContain("id-ana");
    expect((await send("ana", "PUT", "/data", file)).status).toBe(405);
  });
});

describe("deleted users", () => {
  it("are forgotten, and only they", async () => {
    await send("bob", "POST", "/hero", { heroName: "Bob", avatar: "knight" });
    const watcher = watchDeletedUsers({
      internalUrl: h2Url,
      lastSeq: () => heroes.lastDeletedSeq(),
      onDeleted: (ids, seq) => void heroes.forgetOwners(ids, seq),
      intervalMs: 3_600_000,
    });
    await watcher.check();
    watcher.stop();
    expect(heroes.lastDeletedSeq()).toBe(2);
    // Bob's hero hadn't beaten the first boss, so it goes; Ana's stays.
    expect(heroes.heroOf("id-bob")).toBeNull();
    expect(heroes.heroOf("id-ana")).toMatchObject({ heroName: "Ana the Steady" });
  });
});
