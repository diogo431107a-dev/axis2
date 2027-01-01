// The card studio end to end, through HTTP, against stand-ins for Heimdall and CivitAI.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { STARTER_CARDS } from "./starter.ts";
import { createApp } from "./app.ts";
import type { Civitai, PictureJob } from "./civitai.ts";
import { openDatabase } from "./db.ts";
import { createStore, type Store } from "./store.ts";
import { createStudio, type Studio } from "./studio.ts";
import { CARD_SET_FORMAT, TAKES_KEPT, type CardSet, type Take } from "../shared/studio.ts";

const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "2" },
  root: { id: "id-root", tier: "admin" },
};

function listen(server: Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

const heimdall = createServer((req, res) => {
  const name = /heimdall2_sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
  const u = USERS[name];
  if (!req.url?.startsWith("/whoami") || !u) return res.writeHead(401).end();
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ id: u.id, username: name, name, tier: u.tier }));
});

// The stand-in CivitAI: remembers what it was asked for, and makes a "picture" at once (a JPEG's
// first bytes and the job's seed), unless told to fail.
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1];
const asked: PictureJob[] = [];
let failNext = false;
const civitai = {
  submit: async (job: PictureJob) => {
    asked.push(job);
    if (failNext) {
      failNext = false;
      throw new (await import("./civitai.ts")).CivitaiError("CivitAI answered 400: No Buzz left");
    }
    return { id: `wf-${asked.length}`, status: "processing" };
  },
  finish: async (wf: { id: string } | string) => `https://img.test/${typeof wf === "string" ? wf : wf.id}.jpg`,
  download: async (url: string) => new Uint8Array([...JPEG, ...new TextEncoder().encode(url)]),
  estimate: async () => 12,
  checkpoint: async (link: string) => {
    if (!link.includes("civitai")) throw new (await import("./civitai.ts")).CivitaiError("Paste the link");
    return { air: "urn:air:sdxl:checkpoint:civitai:111@222", name: "Pale Rider V4", baseModel: "Illustrious" };
  },
} as unknown as Civitai;

let base: string;
let db: DatabaseSync;
let store: Store;
let studio: Studio;
let server: Server;
let dir: string;

before(async () => {
  const hUrl = await listen(heimdall);
  dir = mkdtempSync(join(tmpdir(), "jormungandr-studio-"));
  db = openDatabase(":memory:");
  store = createStore(db, join(dir, "art"));
  store.seedIfEmpty(STARTER_CARDS);
  studio = createStudio({ db, store, takesFolder: join(dir, "takes"), civitai, log: () => {} });
  server = createServer(
    createApp({ store, studio, heimdall: { internalUrl: hUrl, publicUrl: "https://heimdall.test" } }),
  );
  base = await listen(server);
});

after(() => {
  server.close();
  heimdall.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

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
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    // a picture, or nothing
  }
  return { status: res.status, headers: res.headers, bytes, body: json };
}

/** Waits until no take is being made, and returns them all. */
async function settled(): Promise<Take[]> {
  for (let i = 0; i < 100; i++) {
    const takes = (await api("root", "GET", "/api/studio/takes")).body!.takes as Take[];
    if (!takes.some((t) => t.status === "working")) return takes;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("Takes never finished");
}

const SCYLLA = {
  id: "scylla",
  name: "Scylla",
  r: "SR",
  role: "aoe",
  g: "w",
  k: "m",
  a: "all",
  tag: "Six heads, one temper",
  lore: "",
  sk: [{ n: "Whirlpool", w: "moderately", k: "debuff", s: "def", t: "allEnemies", when: "start", dur: 2 }],
};

const PROMPT = { title: "Strait", note: "On her rock", prompt: "1girl, solo, rock, sea", negative: "lowres" };

describe("the studio", () => {
  test("is for admins only", async () => {
    assert.equal((await api("ana", "GET", "/api/studio")).status, 403);
    assert.equal((await api("ana", "POST", "/api/studio/cards", { card: SCYLLA })).status, 403);
    const out = await api("root", "GET", "/api/studio");
    assert.equal(out.status, 200);
    assert.equal(out.body!.hasKey, true);
    assert.equal((out.body!.settings as { model: string }).model, "");
  });

  test("adds a card in the game, changes it, takes it out, and puts it in", async () => {
    const made = await api("root", "POST", "/api/studio/cards", { card: SCYLLA });
    assert.equal(made.status, 200);
    let cards = (await api("ana", "GET", "/api/cards")).body!.cards as { id: string; retired: boolean }[];
    assert.equal(cards.at(-1)!.id, "scylla");
    assert.equal(cards.at(-1)!.retired, false, "a new card starts in the game");
    const out = await api("root", "PUT", "/api/studio/cards/scylla", { card: SCYLLA, inGame: false });
    assert.equal(out.status, 200);
    cards = (await api("ana", "GET", "/api/cards")).body!.cards as { id: string; retired: boolean }[];
    assert.equal(cards.at(-1)!.retired, true);

    assert.equal((await api("root", "POST", "/api/studio/cards", { card: SCYLLA })).status, 409);
    const bad = await api("root", "PUT", "/api/studio/cards/scylla", { card: { ...SCYLLA, r: "XR" } });
    assert.equal(bad.status, 400);
    assert.match(String(bad.body!.error), /^card\.r: must be one of/);
    const renamed = await api("root", "PUT", "/api/studio/cards/scylla", { card: { ...SCYLLA, id: "charybdis" } });
    assert.equal(renamed.status, 400);

    const put = await api("root", "PUT", "/api/studio/cards/scylla", {
      card: { ...SCYLLA, name: "Scylla of the Strait" },
      inGame: true,
    });
    assert.equal(put.status, 200);
    const after = (await api("ana", "GET", "/api/cards")).body!.cards as {
      id: string;
      name: string;
      retired: boolean;
    }[];
    const scylla = after.find((c) => c.id === "scylla")!;
    assert.deepEqual([scylla.name, scylla.retired], ["Scylla of the Strait", false]);
  });

  test("makes a picture from a prompt, and makes it the card's", async () => {
    assert.equal((await api("root", "POST", "/api/studio/takes", { card: "scylla", stage: 0 })).status, 409);
    const prompt = await api("root", "PUT", "/api/studio/prompts/scylla/0", { prompt: PROMPT });
    assert.equal(prompt.status, 200);
    assert.equal(
      (await api("root", "PUT", "/api/studio/prompts/scylla/0", { prompt: { ...PROMPT, prompt: " " } })).status,
      400,
    );
    // Still no checkpoint.
    const early = await api("root", "POST", "/api/studio/takes", { card: "scylla", stage: 0 });
    assert.equal(early.status, 409);
    assert.match(String(early.body!.error), /checkpoint/);

    assert.equal((await api("root", "POST", "/api/studio/checkpoint", { link: "nonsense" })).status, 400);
    const chosen = await api("root", "POST", "/api/studio/checkpoint", { link: "https://civitai.com/models/111" });
    assert.equal(chosen.status, 200);
    assert.equal(chosen.body!.modelName, "Pale Rider V4");
    assert.equal((await api("root", "GET", "/api/studio/estimate/scylla/0")).body!.buzz, 12);

    const made = await api("root", "POST", "/api/studio/takes", { card: "scylla", stage: 0 });
    assert.equal(made.status, 200);
    assert.equal(made.body!.status, "working");
    const [take] = await settled();
    assert.equal(take!.status, "done");
    const job = asked.at(-1)!;
    assert.deepEqual(
      [job.model, job.prompt, job.negativePrompt, job.width, job.height, job.steps, job.cfgScale, job.sampleMethod],
      ["urn:air:sdxl:checkpoint:civitai:111@222", PROMPT.prompt, "lowres", 832, 1216, 24, 4, "euler_a"],
    );
    assert.equal(take!.seed, job.seed);

    const image = await api("root", "GET", take!.url!);
    assert.equal(image.headers.get("content-type"), "image/jpeg");
    assert.equal((await api("ana", "GET", take!.url!)).status, 403);

    const used = await api("root", "POST", `/api/studio/takes/${take!.id}/use`, {});
    assert.equal(used.status, 200);
    const cards = (await api("ana", "GET", "/api/cards")).body!.cards as { id: string; art: (string | null)[] }[];
    const art = cards.find((c) => c.id === "scylla")!.art;
    assert.equal(art[0], used.body!.url);
    assert.deepEqual((await api("ana", "GET", art[0]!)).bytes, image.bytes);
    assert.ok((await settled())[0]!.usedAt);
  });

  test("says why a picture failed, and throws takes away", async () => {
    failNext = true;
    await api("root", "POST", "/api/studio/takes", { card: "scylla", stage: 0 });
    const [failed] = await settled();
    assert.deepEqual([failed!.status, failed!.error], ["failed", "CivitAI answered 400: No Buzz left"]);
    assert.equal((await api("root", "DELETE", `/api/studio/takes/${failed!.id}`)).status, 204);
    assert.equal((await api("root", "DELETE", `/api/studio/takes/${failed!.id}`)).status, 404);
  });

  test(`keeps the newest ${TAKES_KEPT} takes of a stage`, async () => {
    for (let i = 0; i < TAKES_KEPT + 2; i++) {
      await api("root", "POST", "/api/studio/takes", { card: "scylla", stage: 0 });
      await settled();
    }
    const takes = (await settled()).filter((t) => t.card === "scylla" && t.stage === 0);
    assert.equal(takes.length, TAKES_KEPT);
    assert.equal(readdirSync(join(dir, "takes")).length, TAKES_KEPT);
  });

  test("takes an uploaded picture of the right proportions, as it is, and makes it the card's", async () => {
    const png = (width: number, height: number, tail = 0) => {
      const b = Buffer.alloc(34, tail);
      b.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
      b.writeUInt32BE(width, 16);
      b.writeUInt32BE(height, 20);
      return b;
    };
    const send = (user: string, bytes: Uint8Array, more = {}) =>
      api(user, "POST", "/api/studio/uploads", {
        card: "scylla",
        stage: 2,
        name: "scylla.png",
        image: Buffer.from(bytes).toString("base64"),
        ...more,
      });
    assert.equal((await send("ana", png(832, 1216))).status, 403);
    const wide = await send("root", png(1216, 832));
    assert.equal(wide.status, 400);
    assert.match(String(wide.body!.error), /^The picture is 1216 × 832\. It must be 832 × 1216/);
    assert.equal((await send("root", Buffer.from("hello"))).status, 415);
    assert.equal((await send("root", new Uint8Array(JPEG))).status, 415, "a JPEG that doesn't say its size");
    assert.equal((await send("root", png(832, 1216), { image: 5 })).status, 400);
    assert.equal((await send("root", png(832, 1216), { stage: 3 })).status, 400);
    assert.equal((await send("root", png(832, 1216), { card: "nobody" })).status, 404);

    const up = await send("root", png(1664, 2432, 1));
    assert.equal(up.status, 200);
    const take = up.body as unknown as Take;
    assert.deepEqual([take.status, take.uploaded, take.seed, take.usedAt], ["done", "scylla.png", null, null]);
    assert.deepEqual(Buffer.from((await api("root", "GET", take.url!)).bytes), png(1664, 2432, 1));
    const used = await api("root", "POST", `/api/studio/takes/${take.id}/use`, {});
    assert.deepEqual(Buffer.from((await api("ana", "GET", String(used.body!.url))).bytes), png(1664, 2432, 1));

    // A take thrown away can leave its id to the next one, whose address must still be new.
    assert.equal((await api("root", "DELETE", `/api/studio/takes/${take.id}`)).status, 204);
    await new Promise((r) => setTimeout(r, 2));
    const next = (await send("root", png(832, 1216, 2))).body as unknown as Take;
    assert.equal(next.id, take.id);
    assert.notEqual(next.url, take.url);
    assert.equal((await api("root", "DELETE", `/api/studio/takes/${next.id}`)).status, 204);
  });

  test("picks up a picture the last run left unfinished", async () => {
    const job = { ...asked.at(-1)!, seed: 1234567890 };
    db.prepare(
      "INSERT INTO takes (card_id, stage, status, job, workflow, created_at) VALUES ('scylla', 1, 'working', ?, 'wf-old', ?)",
    ).run(JSON.stringify(job), new Date().toISOString());
    db.prepare("INSERT INTO takes (card_id, stage, status, job, created_at) VALUES ('scylla', 2, 'working', ?, ?)").run(
      JSON.stringify(job),
      new Date().toISOString(),
    );
    assert.equal(studio.resume(), 2);
    const takes = await settled();
    assert.equal(takes.find((t) => t.stage === 1)!.status, "done", "CivitAI had it: looked at again");
    assert.equal(takes.find((t) => t.stage === 2)!.status, "failed", "never submitted: given up");
  });

  test("exports every card and prompt as a card set, and imports one", async () => {
    const out = await api("root", "GET", "/api/studio/set");
    assert.match(String(out.headers.get("content-disposition")), /jormungandr-cards\.json/);
    const set = out.body as unknown as CardSet;
    assert.equal(set.format, CARD_SET_FORMAT);
    assert.equal(set.cards.length, STARTER_CARDS.length + 1);
    assert.deepEqual(set.cards.at(-1)!.prompts![0], PROMPT);
    assert.equal(set.settings!.model, "urn:air:sdxl:checkpoint:civitai:111@222");

    // The same file again changes nothing.
    const same = await api("root", "PUT", "/api/studio/set?preview=1", set);
    type Counts = Record<"added" | "changed" | "unchanged", number>;
    const sum = same.body!.summary as Record<"cards" | "prompts", Counts>;
    assert.equal(sum.cards.unchanged, STARTER_CARDS.length + 1);
    assert.equal(sum.cards.changed + sum.cards.added + sum.prompts.changed + sum.prompts.added, 0);

    const next: CardSet = {
      format: CARD_SET_FORMAT,
      version: 1,
      settings: { steps: 30 },
      cards: [
        { ...set.cards.at(-1)!, tag: "Now with seven heads", prompts: [null, PROMPT] },
        { ...SCYLLA, id: "charybdis", name: "Charybdis", prompts: [PROMPT] } as CardSet["cards"][number],
        { ...SCYLLA, id: "triton", name: "Triton", inGame: false } as CardSet["cards"][number],
      ],
    };
    const preview = await api("root", "PUT", "/api/studio/set?preview=1", next);
    assert.equal(preview.body!.preview, true);
    assert.equal(((await api("ana", "GET", "/api/cards")).body!.cards as unknown[]).length, STARTER_CARDS.length + 1);

    const applied = await api("root", "PUT", "/api/studio/set", next);
    const s = applied.body!.summary as Record<"cards" | "prompts" | "settings", Record<string, number>>;
    assert.deepEqual(
      [s.cards.added, s.cards.changed, s.prompts.added, s.prompts.unchanged, s.settings.changed],
      [2, 1, 2, 0, 1],
    );
    const cards = (await api("ana", "GET", "/api/cards")).body!.cards as { id: string; retired: boolean }[];
    assert.equal(cards.length, STARTER_CARDS.length + 3, "nothing deleted");
    assert.equal(cards.find((c) => c.id === "charybdis")!.retired, false, "in the game unless the file says otherwise");
    assert.equal(cards.find((c) => c.id === "triton")!.retired, true);
    const studioNow = (await api("root", "GET", "/api/studio")).body!;
    assert.equal((studioNow.settings as { steps: number }).steps, 30);
    assert.deepEqual((studioNow.prompts as Record<string, unknown[]>).scylla![1], PROMPT);

    const wrong = await api("root", "PUT", "/api/studio/set", { format: "other", version: 1, cards: [] });
    assert.equal(wrong.status, 400);
    const bad = await api("root", "PUT", "/api/studio/set", { ...next, cards: [{ ...SCYLLA, a: "sideways" }] });
    assert.match(String(bad.body!.error), /^cards\[0\]\.a: /);
  });
});
