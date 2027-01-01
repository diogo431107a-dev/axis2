// Stoa: its calculations against the pilot's numbers, what Heimdall keeps of the answers, and its page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { iso, isoWithDay, parseDate } from "../web/stoa/dates.ts";
import { LIFE, budget, climax, estimate, typical, type Guessable, type Profile, type Sex } from "../web/stoa/engine.ts";
import { STOA_ASSETS, parseAnswers } from "./stoa.ts";
import { startApp, type TestApp } from "./test-helpers.ts";

const PASSWORD = "a long test password";
const MINUTE = 60_000;

const ANSWERS = {
  born: "1988-05-14",
  sex: "f",
  home: "Porto Alegre, RS, Brazil",
  dream: "Athens, Greece",
  way: 0,
  smoke: 1,
  drink: null,
  move: 1,
  sleep: 7,
  screen: 4,
  work: 44,
  friends: 3,
  pets: ["cat"],
  books: 7,
  coffee: 3,
};

interface Expected {
  timeZone: string;
  now: string;
  cases: {
    name: string;
    profile: Profile & { country: string | null };
    estimate: Record<string, unknown>;
    budget: unknown;
    chanceAt80: number;
    climax: [number, number] | null;
  }[];
  typical: Record<string, Record<string, Record<Sex, number>>>;
}

/** Equal, with numbers to 6 significant digits. */
function same(got: unknown, want: unknown, at: string): void {
  if (typeof want === "number") {
    assert.ok(typeof got === "number", at);
    assert.ok(Math.abs(got - want) <= Math.abs(want) * 1e-6 + 1e-9, `${at}: ${got} instead of ${want}`);
  } else if (want !== null && typeof want === "object") {
    for (const [k, v] of Object.entries(want)) same((got as Record<string, unknown>)[k], v, `${at}.${k}`);
  } else {
    assert.equal(got instanceof Date ? got.toISOString() : got, want, at);
  }
}

describe("Stoa's calculations", () => {
  test("give the pilot's numbers", () => {
    const x = JSON.parse(readFileSync(new URL("./stoa-expected.json", import.meta.url), "utf8")) as Expected;
    const codes = new Map([...LIFE.keys()].map((c) => [new Intl.DisplayNames(["en"], { type: "region" }).of(c), c]));
    const zone = process.env.TZ;
    process.env.TZ = x.timeZone;
    try {
      for (const c of x.cases) {
        const country = codes.get(c.profile.country ?? "") ?? null;
        assert.equal(country === null, c.profile.country === null, `${c.name}: ${c.profile.country}`);
        const p = { ...c.profile, country };
        const e = estimate(p, new Date(x.now));
        same(e, c.estimate, `${c.name}.estimate`);
        same(budget(p, e), c.budget, `${c.name}.budget`);
        same(e.chance(80), c.chanceAt80, `${c.name}.chance`);
        if (c.climax) same(climax(p.climax ?? 0, e, p.sex), c.climax, `${c.name}.climax`);
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
    for (const [k, ages] of Object.entries(x.typical))
      for (const [age, by] of Object.entries(ages))
        for (const sex of ["m", "f"] as const)
          assert.equal(typical(k as Guessable, Number(age), sex), by[sex], `${k} at ${age}, ${sex}`);
  });

  test("dates are the suite's", () => {
    assert.equal(iso(new Date(2028, 7, 11)), "2028-08-11");
    assert.equal(isoWithDay(new Date(2026, 11, 15)), "2026-12-15 W51-2 Tue");
    assert.equal(isoWithDay(new Date(2027, 0, 1)), "2027-01-01 2026-W53-5 Fri");
    assert.equal(isoWithDay(new Date(2027, 0, 3)), "2027-01-03 2026-W53-7 Sun");
    assert.equal(isoWithDay(new Date(2024, 11, 30)), "2024-12-30 2025-W01-1 Mon");
    assert.equal(parseDate("19880514"), "1988-05-14");
    assert.equal(parseDate("2001-02-29"), null);
    assert.equal(parseDate("14/05/1988"), null);
  });
});

test("only Stoa's own answers are kept, and never health or orgasms", () => {
  const now = Date.UTC(2027, 0, 1);
  const parse = (o: unknown) => parseAnswers(JSON.stringify(o), now);
  assert.deepEqual(parse(ANSWERS), ANSWERS);
  assert.deepEqual(parse({ ...ANSWERS, country: "PT" })?.country, "PT");
  for (const bad of [
    { health: [] },
    { climax: 3 },
    { name: "Helena" },
    { sex: null },
    { sex: "x" },
    { born: "2020-01-01" },
    { born: "1988-02-30" },
    { home: "<b>Nowhere</b>" },
    { country: "XX" },
    { smoke: 4 },
    { smoke: 0.5 },
    { sleep: 25 },
    { pets: ["dragon"] },
    { pets: "cat" },
  ])
    assert.equal(parse({ ...ANSWERS, ...bad }), null, JSON.stringify(bad));
  assert.equal(parseAnswers("{", now), null);
  assert.equal(parse([]), null);
  assert.equal(parse({}), null);
});

describe("the page", () => {
  let t: TestApp;
  before(async () => {
    t = await startApp();
  });
  after(() => t.close());

  const given = (page: string) =>
    JSON.parse(
      (/data-stoa="([^"]*)"/.exec(page)?.[1] ?? "")
        .replaceAll("&quot;", '"')
        .replaceAll("&lt;", "<")
        .replaceAll("&#39;", "'")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&"),
    ) as { name: string; country: string; csrf: string; answers: unknown; change: boolean };

  test("needs signing in, and comes back after it", async () => {
    await t.makeUser("ana", PASSWORD);
    const b = t.browser();
    assert.equal((await b.get("/stoa")).location, "/?next=%2Fstoa");
    const ok = await b.post("/login", { login: "ana", password: PASSWORD, next: "/stoa" });
    assert.equal(ok.location, "/stoa");
  });

  test("keeps the answers, shows them only to their owner, and forgets them when asked", async () => {
    const id = await t.makeUser("bea", PASSWORD);
    const b = t.browser();
    await b.signIn("bea", PASSWORD);
    const first = given((await b.get("/stoa")).text);
    assert.equal(first.name, "Bea");
    assert.equal(first.country, "BR");
    assert.equal(first.answers, null);
    assert.doesNotMatch((await b.get("/account")).text, /Change my answers for Stoa/);

    const fields = { csrf: first.csrf, answers: JSON.stringify(ANSWERS) };
    assert.equal((await b.post("/stoa/answers", { ...fields, csrf: "no" })).status, 403);
    assert.equal(
      (await b.post("/stoa/answers", { ...fields, answers: JSON.stringify({ ...ANSWERS, health: ["heart"] }) })).status,
      400,
    );
    assert.equal(given((await b.get("/stoa")).text).answers, null);
    assert.equal((await b.post("/stoa/answers", fields)).status, 200);
    assert.deepEqual(given((await b.get("/stoa")).text).answers, ANSWERS);
    assert.equal(given((await b.get("/stoa?change=1")).text).change, true);

    await t.makeUser("bob", PASSWORD);
    const other = t.browser();
    await other.signIn("bob", PASSWORD);
    assert.equal(given((await other.get("/stoa")).text).answers, null);

    assert.match((await b.get("/account")).text, /Change my answers for Stoa/);
    assert.equal((await b.post("/stoa/forget", { csrf: first.csrf })).location, "/account");
    assert.match((await b.get("/account")).text, /Your answers for Stoa are deleted/);
    assert.equal(given((await b.get("/stoa")).text).answers, null);

    await b.post("/stoa/answers", fields);
    const rows = () => t.db.prepare("SELECT COUNT(*) AS n FROM stoa_answers WHERE user_id = ?").get(id);
    assert.deepEqual({ ...rows() }, { n: 1 });
    t.db.prepare("DELETE FROM users WHERE id = ?").run(id);
    assert.deepEqual({ ...rows() }, { n: 0 });
  });

  test("shows the active time in every module together, since the day it was first counted", async () => {
    await t.makeUser("cid", PASSWORD);
    const b = t.browser();
    await b.signIn("cid", PASSWORD);
    assert.match((await b.get("/stoa")).text, />0\u00a0min<\/span\s*>in Axis since 2026-12-05/);
    for (let i = 0; i < 20; i++) {
      t.advance(4 * MINUTE);
      await b.get(`/whoami?module=${i % 2 ? "editor" : "maps"}`);
    }
    t.advance(60 * MINUTE);
    const page = (await b.get("/stoa")).text;
    assert.match(page, />1\u00a0h\u00a020\u00a0min<\/span\s*>in Axis since 2026-12-05/);
    assert.match(page, /Was that time well spent\?/);
  });

  test("a name can't break out of the page", async () => {
    await t.makeUser("dan", PASSWORD);
    const b = t.browser();
    await b.signIn("dan", PASSWORD);
    const name = `"><script>x</script>`;
    await b.post("/account/name", { csrf: await b.csrf(), name });
    const page = (await b.get("/stoa")).text;
    assert.doesNotMatch(page, /<script>x/);
    assert.equal(given(page).name, name);
  });

  test("has a policy of its own, and no other page's is loosened", async () => {
    await t.makeUser("eva", PASSWORD);
    const b = t.browser();
    await b.signIn("eva", PASSWORD);
    const policy = async (path: string) => (await b.get(path)).headers.get("content-security-policy") ?? "";
    const stoa = await policy("/stoa");
    assert.match(stoa, /script-src 'self'/);
    assert.doesNotMatch(stoa, /unsafe|https?:/);
    assert.doesNotMatch((await b.get("/stoa")).text, /\sstyle=|<style|https?:\/\//);
    for (const path of ["/", "/bifrost", "/account", "/upgrade"]) {
      const csp = (await policy(path)).replaceAll(/'nonce-[^']+'/g, "N");
      assert.match(csp, /^default-src 'none'; style-src N; script-src N; img-src data:; form-action 'self'/, path);
      assert.doesNotMatch(csp, /connect-src|font-src/);
      assert.match((await b.get(path)).text, /<a class="stoa" href="\/stoa"/, path);
    }
  });

  test("its files come from a fixed list, and are sent again only when they changed", async () => {
    const b = t.browser();
    for (const name of ["stoa.css", "stoa.webp", "seneca.webp", "seneca.mp3", "gfs-didot.woff2", "tombstone.webp"])
      assert.ok(STOA_ASSETS.has(name), name);
    const css = await b.get("/stoa/assets/stoa.css");
    assert.equal(css.status, 200);
    assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
    const etag = css.headers.get("etag") ?? "";
    assert.equal((await b.get("/stoa/assets/stoa.css", { "if-none-match": `W/${etag}` })).status, 304);
    const sound = await b.get("/stoa/assets/seneca.mp3", { range: "bytes=10-19" });
    const size = STOA_ASSETS.get("seneca.mp3")?.body.length;
    assert.equal(sound.status, 206);
    assert.equal(sound.headers.get("content-range"), `bytes 10-19/${size}`);
    assert.equal(sound.headers.get("content-length"), "10");
    assert.equal((await b.get("/stoa/assets/seneca.mp3", { range: "bytes=0-" })).status, 206);
    assert.equal((await b.get("/stoa/assets/seneca.mp3", { range: "bytes=9999999-" })).status, 416);
    // The policy refuses style="…": the scripts write data-css instead (dom.ts).
    for (const [name, { body }] of STOA_ASSETS)
      if (/\.[jt]s$/.test(name)) assert.doesNotMatch(body.toString("utf8"), /\sstyle="[^…]/, name);
    for (const path of ["..%2f..%2fpackage.json", "LICENSE-gfs-didot.txt", "", "nope.js"])
      assert.equal((await b.get(`/stoa/assets/${path}`)).status, 404, path);
  });
});
