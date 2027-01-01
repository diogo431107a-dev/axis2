import { strict as assert } from "node:assert";
import { test } from "node:test";
import { startApp, type TestApp } from "./test-helpers.ts";
import { periods, splitByDay } from "./usage.ts";
import { duration } from "./views/home.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ZONE = "America/Sao_Paulo";

const plain = (text: string) => text.replaceAll("\u00a0", " ");

/** The rows of Home's table: { Today: ["session time", "active time"], … }. */
function table(text: string): Record<string, string[]> {
  const rows = [
    ...text.matchAll(
      /<td>([^<]+)<br \/><span[^>]*>[^<]*<span[^>]*>[^<]*<\/span><\/span><\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>/g,
    ),
  ];
  return Object.fromEntries(rows.map((r) => [r[1]!, [r[2]!, r[3]!].map(plain)]));
}

async function withApp(fn: (t: TestApp) => Promise<void>): Promise<void> {
  const t = await startApp();
  try {
    await t.makeUser("ana", "correct horse battery");
    await fn(t);
  } finally {
    await t.close();
  }
}

test("time is cut at midnight in the time zone, also when the clock changes", () => {
  assert.deepEqual(splitByDay(Date.UTC(2027, 0, 1, 2), Date.UTC(2027, 0, 2, 4), ZONE), [
    ["2026-12-31", HOUR],
    ["2027-01-01", 24 * HOUR],
    ["2027-01-02", HOUR],
  ]);
  // Berlin, 2027-03-28: a day of 23 hours.
  assert.deepEqual(splitByDay(Date.UTC(2027, 2, 27, 23), Date.UTC(2027, 2, 28, 23), "Europe/Berlin"), [
    ["2027-03-28", 23 * HOUR],
    ["2027-03-29", HOUR],
  ]);
  assert.deepEqual(splitByDay(5, 5, ZONE), []);
});

test("the last 7 days include today, over the year's end too", () => {
  assert.deepEqual(periods("2027-01-01"), [
    { label: "Today", shown: "2027-01-01", since: false, from: "2027-01-01", to: "2027-01-01" },
    { label: "Last 7 days", shown: "2026-12-26", since: true, from: "2026-12-26", to: "2027-01-01" },
    { label: "This month", shown: "2027-01", since: false, from: "2027-01-01", to: "2027-01-01" },
  ]);
});

test("durations", () => {
  assert.equal(plain(duration(59_999)), "0 min");
  assert.equal(plain(duration(310 * MINUTE)), "5 h 10 min");
  assert.equal(plain(duration(1234 * HOUR)), "1,234 h 0 min");
});

test("session time runs while signed in; active time only while requests keep coming", () =>
  withApp(async (t) => {
    const b = t.browser();
    await b.signIn("ana", "correct horse battery");
    for (let i = 0; i < 5; i++) {
      t.advance(4 * MINUTE);
      await b.get("/whoami?module=editor");
    }
    t.advance(6 * MINUTE); // too long a pause
    assert.deepEqual(table((await b.get("/")).text).Today, ["26 min", "20 min"]);
    t.advance(MINUTE);
    const rows = table((await b.get("/")).text);
    assert.deepEqual(rows.Today, ["27 min", "21 min"]);
    assert.deepEqual(rows.Total, ["27 min", "21 min"]);
    assert.deepEqual(rows["Last 7 days"], ["27 min", "21 min"]);
  }));

test("two devices at once count once, and ended sessions stay counted", () =>
  withApp(async (t) => {
    const [a, b] = [t.browser(), t.browser()];
    await a.signIn("ana", "correct horse battery");
    t.advance(2 * MINUTE);
    await b.signIn("ana", "correct horse battery");
    t.advance(2 * MINUTE);
    await a.get("/whoami?module=editor");
    await b.get("/whoami?module=editor");
    t.advance(2 * MINUTE);
    await a.post("/logout", { csrf: await a.csrf() });
    t.advance(2 * MINUTE);
    assert.deepEqual(table((await b.get("/")).text).Today, ["8 min", "8 min"]);
  }));

test("a session left alone counts until it ended, swept or not", async () => {
  for (const sweep of [true, false]) {
    await withApp(async (t) => {
      const b = t.browser();
      await b.signIn("ana", "correct horse battery"); // Saturday 2026-12-05 09:00 in São Paulo, for 12 hours
      t.advance(7 * 24 * HOUR);
      if (sweep) t.app.sweep();
      await b.get("/"); // finds the old session ended
      await b.signIn("ana", "correct horse battery");
      const rows = table((await b.get("/")).text);
      assert.deepEqual(rows["Last 7 days"], ["0 min", "0 min"], "7 days ago is no longer in it");
      assert.deepEqual(rows.Total, ["12 h 0 min", "0 min"]);
      assert.deepEqual(rows.Today, ["0 min", "0 min"]);
      assert.deepEqual(rows["This month"], ["12 h 0 min", "0 min"]);
    });
  }
});

test("the sums go with the account", () =>
  withApp(async (t) => {
    const b = t.browser();
    await b.signIn("ana", "correct horse battery");
    t.advance(2 * MINUTE);
    await b.get("/");
    t.db.exec("DELETE FROM users");
    for (const name of ["usage_days", "usage_marks"])
      assert.equal((t.db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get() as { n: number }).n, 0);
  }));
