// Jörmungandr's API end to end, through HTTP, against a stand-in for Heimdall.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { newPlayer } from "../shared/play.ts";
import { freshGame, type Game } from "../shared/save.ts";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import { STARTER_CARDS } from "./starter.ts";
import { createStore, type Store } from "./store.ts";
import { createStudio } from "./studio.ts";

// The stand-in Heimdall: the cookie heimdall2_sid=<username> signs that user in. "fay" is on a
// plan without Jörmungandr, "root" is an admin, "bob" has been deleted.
const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "2" },
  bob: { id: "id-bob", tier: "2" },
  root: { id: "id-root", tier: "admin" },
  fay: { id: "id-fay", tier: "none" },
};
const DELETED = [{ seq: 1, id: "id-bob" }];

function listen(server: Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

const heimdall = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/whoami") {
    const name = /heimdall2_sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const u = USERS[name];
    if (!u) return res.writeHead(401).end();
    if (u.tier === "none") return res.writeHead(403).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ id: u.id, username: name, name: name.toUpperCase(), tier: u.tier }));
  }
  if (url.pathname === "/internal/deleted") {
    const afterSeq = Number(url.searchParams.get("after"));
    const deleted = DELETED.filter((d) => d.seq > afterSeq);
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ deleted, last: deleted.at(-1)?.seq ?? afterSeq }));
  }
  res.writeHead(404).end();
});

let base: string;
let hUrl: string;
let db: DatabaseSync;
let store: Store;
let server: Server;
let artDir: string;

before(async () => {
  hUrl = await listen(heimdall);
  artDir = mkdtempSync(join(tmpdir(), "jormungandr-art-"));
  db = openDatabase(":memory:");
  store = createStore(db, artDir);
  store.seedIfEmpty(STARTER_CARDS);
  const studio = createStudio({ db, store, takesFolder: join(artDir, "takes"), civitai: null });
  server = createServer(
    createApp({ store, studio, heimdall: { internalUrl: hUrl, publicUrl: "https://heimdall.test" } }),
  );
  base = await listen(server);
});

after(() => {
  server.close();
  heimdall.close();
  db.close();
  rmSync(artDir, { recursive: true, force: true });
});

beforeEach(() => {
  db.exec("DELETE FROM saves");
});

/** A request as `user`, from Jörmungandr's own origin. */
async function api(user: string, method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: {
      cookie: `heimdall2_sid=${user}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    // a picture
  }
  return { status: res.status, headers: res.headers, bytes, body: json };
}

const aGame = (): Game => newPlayer(freshGame);

// The start of a JPEG, up to its size, is enough for the server to know it is one and check its shape.
const jpeg = (width: number, height: number) =>
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
const JPEG = jpeg(832, 1216);

describe("signing in", () => {
  test("answers /healthz to anyone, and the API only to players whose plan has it", async () => {
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
    const out = await api("nobody", "GET", "/api/cards");
    assert.equal(out.status, 401);
    assert.equal((await api("fay", "GET", "/api/cards")).status, 401);
  });

  test("/api/me says who is signed in, and whether they are an admin", async () => {
    const me = await api("ana", "GET", "/api/me");
    assert.equal(me.body!.id, "id-ana");
    assert.equal(me.body!.admin, false);
    assert.equal(me.body!.accountUrl, "https://heimdall.test");
    assert.equal((await api("root", "GET", "/api/me")).body!.admin, true);
  });
});

describe("cards", () => {
  test("the 27 starter cards are there, in order, without pictures", async () => {
    const { body } = await api("ana", "GET", "/api/cards");
    const cards = body!.cards as { id: string; art: unknown[]; retired: boolean }[];
    assert.equal(cards.length, 27);
    assert.equal(cards[0]!.id, "militia");
    assert.deepEqual(cards[0]!.art, [null, null, null]);
    assert.equal(cards[0]!.retired, false);
    assert.equal(store.seedIfEmpty(STARTER_CARDS), 0, "seeding happens once");
  });

  test("only admins give a card a picture; it gets an address that changes with it", async () => {
    const image = JPEG.toString("base64");
    assert.equal((await api("ana", "PUT", "/api/art/scullery/0", { image })).status, 403);
    const before = (await api("ana", "GET", "/api/cards")).body!.version as number;
    const put = await api("root", "PUT", "/api/art/scullery/0", { image });
    assert.equal(put.status, 200);
    const url = put.body!.url as string;
    assert.match(url, /^\/api\/art\/scullery\/0\?v=[0-9a-f]{16}$/);
    const { body } = await api("ana", "GET", "/api/cards");
    assert.equal(body!.version, before + 1, "open pages see the change");
    const scullery = (body!.cards as { id: string; art: (string | null)[] }[]).find((c) => c.id === "scullery")!;
    assert.deepEqual(scullery.art, [url, null, null]);

    const pic = await api("ana", "GET", url);
    assert.equal(pic.status, 200);
    assert.equal(pic.headers.get("content-type"), "image/jpeg");
    assert.match(pic.headers.get("cache-control") ?? "", /immutable/);
    assert.deepEqual(Buffer.from(pic.bytes), JPEG);

    // A new picture replaces the old file.
    const other = Buffer.concat([JPEG, Buffer.from([9])]).toString("base64");
    const again = await api("root", "PUT", "/api/art/scullery/0", { image: other });
    assert.notEqual(again.body!.url, url);
    assert.equal(readdirSync(artDir).length, 1);

    assert.equal((await api("root", "PUT", "/api/art/scullery/3", { image })).status, 400);
    assert.equal((await api("root", "PUT", "/api/art/nobody/0", { image })).status, 404);
    const text = Buffer.from("hello").toString("base64");
    assert.equal((await api("root", "PUT", "/api/art/scullery/1", { image: text })).status, 415);
    const wide = await api("root", "PUT", "/api/art/scullery/1", { image: jpeg(1216, 832).toString("base64") });
    assert.equal(wide.status, 400);
    assert.match(String(wide.body!.error), /^The picture is 1216 × 832\. It must be 832 × 1216/);

    assert.equal((await api("ana", "DELETE", "/api/art/scullery/0")).status, 403);
    assert.equal((await api("root", "DELETE", "/api/art/scullery/0")).status, 204);
    assert.equal(readdirSync(artDir).length, 0);
    assert.equal((await api("ana", "GET", "/api/art/scullery/0")).status, 404);
  });
});

describe("saving", () => {
  test("a first save, then each save on the one before; another tab's save is refused", async () => {
    assert.equal((await api("ana", "GET", "/api/save")).status, 404);
    const game = aGame();
    const first = await api("ana", "PUT", "/api/save", { baseRevision: 0, game });
    assert.deepEqual(first.body, { revision: 1 });
    game.coins = 100;
    assert.deepEqual((await api("ana", "PUT", "/api/save", { baseRevision: 1, game })).body, { revision: 2 });

    const stale = await api("ana", "PUT", "/api/save", { baseRevision: 1, game: aGame() });
    assert.equal(stale.status, 409);
    const current = stale.body!.current as { revision: number; game: Game };
    assert.equal(current.revision, 2);
    assert.equal(current.game.coins, 100);

    const loaded = await api("ana", "GET", "/api/save");
    assert.equal((loaded.body!.game as Game).coins, 100);
    assert.equal((await api("root", "GET", "/api/save")).status, 404, "each player has their own");
  });

  test("a game that breaks the rules is refused, saying where", async () => {
    const game = aGame();
    game.cards[0]!.s = 12;
    const out = await api("ana", "PUT", "/api/save", { baseRevision: 0, game });
    assert.equal(out.status, 400);
    assert.match(out.body!.error as string, /^game\.cards\[0\]\.s: /);
    assert.equal((await api("ana", "PUT", "/api/save", { game: aGame() })).status, 400);
  });
});

describe("your data", () => {
  test("exports the game, and an import replaces it, the next save from an open page then refused", async () => {
    await api("ana", "PUT", "/api/save", { baseRevision: 0, game: aGame() });
    const file = (await api("ana", "GET", "/api/data")).body!;
    assert.equal(file.format, "jormungandr");
    const game = file.game as Game;
    game.gems = 9999;

    const preview = await api("ana", "PUT", "/api/data?preview=1", file);
    assert.deepEqual(preview.body, {
      preview: true,
      summary: { games: { added: 0, changed: 1, deleted: 0, unchanged: 0 } },
    });
    assert.equal(((await api("ana", "GET", "/api/save")).body!.game as Game).gems, 600, "a preview changes nothing");

    assert.equal((await api("ana", "PUT", "/api/data", file)).status, 200);
    const saved = (await api("ana", "GET", "/api/save")).body!;
    assert.equal((saved.game as Game).gems, 9999);
    assert.equal(saved.revision, 2);
    assert.equal((await api("ana", "PUT", "/api/save", { baseRevision: 1, game: aGame() })).status, 409);

    const gone = await api("ana", "PUT", "/api/data", { ...file, game: null });
    assert.deepEqual(gone.body!.summary, { games: { added: 0, changed: 0, deleted: 1, unchanged: 0 } });
    assert.equal((await api("ana", "GET", "/api/save")).status, 404);
  });

  test("an import with a card the game doesn't have changes nothing, and says where", async () => {
    const file = { format: "jormungandr", version: 2, game: aGame() };
    file.game.cards[3]!.id = "dragon-of-nowhere";
    const out = await api("ana", "PUT", "/api/data", file);
    assert.equal(out.status, 400);
    assert.match(out.body!.error as string, /game\.cards\[3\]\.id/);
    assert.equal((await api("ana", "GET", "/api/save")).status, 404);
    assert.equal((await api("ana", "PUT", "/api/data", { format: "jormungandr", version: 2 })).status, 400);
  });
});

describe("deleted users", () => {
  test("their games go, once Heimdall lists them", async () => {
    await api("bob", "PUT", "/api/save", { baseRevision: 0, game: aGame() });
    await api("ana", "PUT", "/api/save", { baseRevision: 0, game: aGame() });
    const watch = watchDeletedUsers({
      internalUrl: hUrl,
      lastSeq: () => store.lastDeletedSeq(),
      onDeleted: (ids, seq) => void store.forgetOwners(ids, seq),
    });
    await watch.check();
    watch.stop();
    assert.equal(store.load("id-bob"), null);
    assert.notEqual(store.load("id-ana"), null);
    assert.equal(store.lastDeletedSeq(), 1);
  });
});
