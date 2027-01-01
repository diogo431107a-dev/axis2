// The small parts on their own: escaping, passwords, limits, tiers, module entries, billing dates, PayPal.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_TIME_ZONE,
  addMonths,
  billingDay,
  checkTimeZone,
  deadline,
  isCurrency,
  money,
  monthName,
} from "./billing.ts";
import { COUNTRIES, COUNTRY_CODES, countryName, isCountry } from "./countries.ts";
import { html, raw } from "./html.ts";
import { smtpSettingsFromEnv } from "./mail.ts";
import { parseModule } from "./modules.ts";
import { parsePayPalSettings, payPalClient, readOrder } from "./paypal.ts";
import { hashPassword, needsRehash, setPasswordCostForTests, verifyPassword } from "./password.ts";
import { longEnd, longEndDay } from "./sessions.ts";
import { Limiter, clientKey } from "./throttle.ts";
import { canOpen, isVisible, tiersAbove } from "./tiers.ts";
import { emailProblem, passwordProblem, usernameProblem } from "./users.ts";
import { christmasSeason } from "./views/bifrost-look.ts";

test("html escapes everything put into it, unless it is html or raw", () => {
  const name = `<script>alert("x")</script>`;
  assert.equal(html`<p>${name}</p>`.value, "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>");
  assert.equal(html`<a title="${`" onclick="x`}"></a>`.value, `<a title="&quot; onclick=&quot;x"></a>`);
  const items = ["a", "<b>"].map((i) => html`<li>${i}</li>`);
  assert.equal(html`<ul>${items}</ul>`.value, "<ul><li>a</li><li>&lt;b&gt;</li></ul>");
  assert.equal(html`${raw("<b>ok</b>")}${null}${undefined}${false}${0}`.value, "<b>ok</b>0");
});

test("passwords: verify, refuse, and upgrade when the cost changes", async () => {
  setPasswordCostForTests(1024);
  const hash = await hashPassword("correct horse battery");
  assert.match(hash, /^scrypt\$N=1024,r=8,p=1\$/);
  assert.equal(await verifyPassword("correct horse battery", hash), true);
  assert.equal(await verifyPassword("wrong", hash), false);
  assert.equal(await verifyPassword("x", "garbage"), false);
  assert.equal(needsRehash(hash), false);
  setPasswordCostForTests(2048);
  assert.equal(needsRehash(hash), true);
  assert.equal(await verifyPassword("correct horse battery", hash), true, "old hashes still verify");
  setPasswordCostForTests(1024);
});

test("limits count an IPv6 /64 as one client, and IPv4 addresses one by one", () => {
  assert.equal(clientKey("203.0.113.7"), "203.0.113.7");
  assert.equal(clientKey("::ffff:203.0.113.7"), "203.0.113.7");
  const home = clientKey("2001:db8:0:12:aaaa:bbbb:cccc:dddd");
  assert.equal(home, "2001:db8:0:12::/64");
  assert.equal(clientKey("2001:0db8:0000:0012::1"), home);
  assert.equal(clientKey("2001:db8:0:12::"), home);
  assert.notEqual(clientKey("2001:db8:0:13::1"), home);
  assert.equal(clientKey("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(clientKey("::1"), "0:0:0:0::/64");
  assert.equal(clientKey("unknown"), "unknown");
});

test("an email address is only an address", () => {
  for (const ok of ["ana@example.com", "ana.b+axis@mail.example.com.br", "o'neil@example.com", "joão@exemplo.com.br"]) {
    assert.equal(emailProblem(ok), null, ok);
  }
  for (const bad of [
    "a<b@example.com",
    "x(c)@example.com",
    "a,b@example.com",
    '"a"@example.com',
    "b@example.com>",
    "b@c",
  ]) {
    assert.notEqual(emailProblem(bad), null, bad);
  }
});

test("a limiter blocks after the limit, for the lock time, then forgets", () => {
  let now = 0;
  const limiter = new Limiter(3, 1000, 5000, () => now);
  assert.deepEqual(limiter.record("ip"), { remaining: 2, blockedMs: 0 });
  limiter.record("ip");
  assert.deepEqual(limiter.record("ip"), { remaining: 0, blockedMs: 5000 });
  assert.equal(limiter.retryAfter("ip"), 5000);
  assert.equal(limiter.retryAfter("other"), 0);
  now = 4999;
  assert.equal(limiter.retryAfter("ip"), 1);
  now = 5000;
  assert.equal(limiter.retryAfter("ip"), 0);
  assert.deepEqual(limiter.record("ip"), { remaining: 2, blockedMs: 0 });
});

test("tiers are cumulative, and admin modules are hidden from everyone else", () => {
  assert.equal(canOpen("free", "free"), true);
  assert.equal(canOpen("free", "1"), false);
  assert.equal(canOpen("3", "2"), true);
  assert.equal(canOpen("3", "admin"), false);
  assert.equal(canOpen("admin", "3"), true);
  assert.equal(isVisible("3", "admin"), false);
  assert.equal(isVisible("admin", "admin"), true);
  assert.deepEqual(tiersAbove("free"), ["1", "2", "3"]);
  assert.deepEqual(tiersAbove("3"), []);
  assert.deepEqual(tiersAbove("admin"), []);
});

test("what a user may type", () => {
  assert.equal(usernameProblem("ana"), null);
  assert.equal(usernameProblem("ana.maria_2"), null);
  assert.match(usernameProblem("an") ?? "", /3 to 32/);
  assert.match(usernameProblem("Ana") ?? "", /lower-case/);
  assert.match(usernameProblem(".ana") ?? "", /starts and ends/);
  assert.match(usernameProblem("admin") ?? "", /reserved/);
  assert.equal(usernameProblem("admin", { allowReserved: true }), null);
  assert.equal(passwordProblem("long enough pass", "ana"), null);
  assert.match(passwordProblem("short", "ana") ?? "", /at least/);
  assert.match(passwordProblem("my-ana-password", "ana") ?? "", /username/);
});

test("module entries need a key, an address and a tier", () => {
  assert.deepEqual(parseModule({ key: "cal", url: "https://cal.example.com/x", tier: "free" }), {
    key: "cal",
    name: "Cal",
    what: "",
    about: "",
    url: "https://cal.example.com/x",
    tier: "free",
  });
  assert.equal(
    parseModule({ key: "blog", url: "https://www.example.com/blog/?a=1#b", tier: "2" })?.url,
    "https://www.example.com/blog",
    "a module in a folder keeps its path, without the trailing slash, query or fragment",
  );
  assert.equal(
    parseModule({ key: "cal", url: "https://cal.example.com/", tier: "free" })?.url,
    "https://cal.example.com",
  );
  assert.equal(parseModule({ key: "cal", url: "javascript:alert(1)", tier: "free" }), null);
  assert.equal(parseModule({ key: "cal", url: "https://x.test", tier: "gold" }), null);
  assert.equal(parseModule({ key: "../x", url: "https://x.test", tier: "1" }), null);
});

test("mail signs in to the mail server as axis and is sent from axis@gansoazul.com.br", () => {
  // The VPS's mail server knows mailboxes by their Linux user name: "axis@…" is refused (535).
  const s = smtpSettingsFromEnv({});
  assert.equal(s.user, "axis");
  assert.equal(s.from, "Axis <axis@gansoazul.com.br>");
  assert.equal(s.host, "127.0.0.1");
  assert.equal(s.port, 587);
  assert.equal(smtpSettingsFromEnv({ SMTP_USER: "other" }).user, "other");
});

test("Bifrost's Christmas look runs from 1 December to 6 January", () => {
  const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
  assert.equal(christmasSeason(noon(2026, 11, 30)), false);
  assert.equal(christmasSeason(noon(2026, 12, 1)), true);
  assert.equal(christmasSeason(noon(2026, 12, 25)), true);
  assert.equal(christmasSeason(noon(2027, 1, 6)), true);
  assert.equal(christmasSeason(noon(2027, 1, 7)), false);
  assert.equal(christmasSeason(noon(2027, 7, 15)), false);
});

test("billing months are counted in São Paulo time, and roll over the year", () => {
  // 23:30 on 31 December in São Paulo is already 1 January in UTC.
  assert.deepEqual(billingDay(Date.UTC(2027, 0, 1, 2, 30), DEFAULT_TIME_ZONE), { month: "2026-12", day: 31 });
  assert.deepEqual(billingDay(Date.UTC(2027, 0, 1, 3, 0), DEFAULT_TIME_ZONE), { month: "2027-01", day: 1 });
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
  assert.equal(monthName("2027-01"), "2027-01");
  assert.equal(deadline("2027-01"), "2027-01-05");
  assert.equal(money(9000, "BRL"), "R$\u00a090,00");
  assert.equal(money(1000, "USD"), "US$10.00");
  assert.ok(isCurrency("BRL") && isCurrency("USD"));
  assert.ok(!isCurrency("EUR"));
  assert.throws(() => checkTimeZone("Mars/Olympus"), RangeError);
});

test("the PayPal settings file: empty is off, wrong is reported, right is read", () => {
  assert.equal(parsePayPalSettings(""), null);
  assert.equal(parsePayPalSettings("\n# nothing yet\n"), null);
  assert.deepEqual(parsePayPalSettings("mode=test\nclient_id=a\nclient_secret=b"), {
    error: "mode must be sandbox or live",
  });
  assert.deepEqual(parsePayPalSettings("mode=live\nclient_id=a"), {
    error: "client_id and client_secret are both needed",
  });
  assert.deepEqual(parsePayPalSettings("mode = sandbox\r\nclient_id = abc\r\nclient_secret = x=y\r\n"), {
    mode: "sandbox",
    clientId: "abc",
    clientSecret: "x=y",
  });
});

test("the PayPal client makes an order, sends the buyer to PayPal, and reads a capture made before", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const answers: Record<string, () => Response> = {
    "POST /v1/oauth2/token": () => Response.json({ access_token: "TOKEN", expires_in: 3600 }),
    "POST /v2/checkout/orders": () =>
      Response.json(
        {
          id: "O1",
          status: "PAYER_ACTION_REQUIRED",
          links: [
            { rel: "self", href: "https://api-m.sandbox.paypal.com/v2/checkout/orders/O1" },
            { rel: "payer-action", href: "https://www.sandbox.paypal.com/checkoutnow?token=O1" },
          ],
        },
        { status: 200 },
      ),
    "POST /v2/checkout/orders/O1/capture": () =>
      Response.json({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ORDER_ALREADY_CAPTURED" }] }, { status: 422 }),
    "GET /v2/checkout/orders/O1": () =>
      Response.json({
        id: "O1",
        status: "COMPLETED",
        purchase_units: [
          { payments: { captures: [{ status: "COMPLETED", amount: { currency_code: "BRL", value: "60.00" } }] } },
        ],
      }),
  };
  const fakeFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const key = `${init.method} ${new URL(url).pathname}`;
    const answer = answers[key];
    if (!answer) throw new Error(`Unexpected ${key}`);
    return answer();
  }) as unknown as typeof fetch;
  const pp = payPalClient({ mode: "sandbox", clientId: "id", clientSecret: "secret" }, fakeFetch);
  assert.equal(pp.webOrigin, "https://www.sandbox.paypal.com");

  const order = await pp.createOrder({
    paymentId: "P1",
    cents: 6000,
    currency: "BRL",
    description: "Axis Tier 2: 2026-12",
    returnUrl: "https://heimdall.test/draupnir/return",
    cancelUrl: "https://heimdall.test/draupnir?cancelled=1",
  });
  assert.deepEqual(order, { id: "O1", approveUrl: "https://www.sandbox.paypal.com/checkoutnow?token=O1" });
  const body = JSON.parse(String(calls[1]!.init.body)) as {
    intent: string;
    purchase_units: { custom_id: string; amount: { currency_code: string; value: string } }[];
  };
  assert.equal(body.intent, "CAPTURE");
  assert.deepEqual(body.purchase_units[0]!.amount, { currency_code: "BRL", value: "60.00" });
  assert.equal(body.purchase_units[0]!.custom_id, "P1");

  assert.deepEqual(await pp.capture("O1", "P1"), { state: "completed", cents: 6000, currency: "BRL" });
  // The token was asked for once and used for every call after it.
  assert.equal(calls.filter((c) => c.url.endsWith("/v1/oauth2/token")).length, 1);
  const captureHeaders = calls[2]!.init.headers as Record<string, string>;
  assert.equal(captureHeaders["PayPal-Request-Id"], "capture-P1");
  assert.equal(captureHeaders.Authorization, "Bearer TOKEN");
});

test("what an order says about the money", () => {
  assert.deepEqual(readOrder({ status: "PAYER_ACTION_REQUIRED" }), { state: "waiting", for: "approval" });
  assert.deepEqual(readOrder({ status: "VOIDED" }), { state: "failed", reason: "order VOIDED" });
  const withCapture = (status: string) => ({
    purchase_units: [{ payments: { captures: [{ status, amount: { currency_code: "BRL", value: "30.00" } }] } }],
  });
  assert.deepEqual(readOrder(withCapture("PENDING")), { state: "waiting", for: "clearing" });
  assert.deepEqual(readOrder(withCapture("DECLINED")), { state: "failed", reason: "capture DECLINED" });
});

test("the country list: every code named, none twice, Brazil first", () => {
  assert.equal(new Set(COUNTRY_CODES).size, COUNTRY_CODES.length);
  for (const code of COUNTRY_CODES) assert.notEqual(countryName(code), code, code);
  assert.equal(countryName("BR"), "Brazil");
  assert.deepEqual(COUNTRIES[0], ["BR", "Brazil"]);
  assert.equal(COUNTRIES.length, COUNTRY_CODES.length);
  assert.ok(isCountry("US"));
  assert.ok(!isCountry("ZZ"));
  assert.ok(!isCountry("br"));
});

test("the database moves Bifrost's counts for Valhalla 2 to Valhalla", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { openDb } = await import("./db.ts");
  const dir = mkdtempSync(join(tmpdir(), "heimdall-db-"));
  try {
    const file = join(dir, "heimdall.db");
    const before = openDb(file);
    before.exec("PRAGMA foreign_keys = OFF");
    before.exec("INSERT INTO app_visits (user_id, module, count) VALUES ('u1', 'valhalla2', 3), ('u1', 'tyr', 2)");
    // Made by later steps, so not there at v6.
    before.exec("DROP TABLE app_favorites; DROP TABLE usage_days; DROP TABLE usage_marks; DROP TABLE stoa_answers");
    before.exec("PRAGMA user_version = 6");
    before.close();
    const after = openDb(file);
    const rows = after.prepare("SELECT module, count FROM app_visits ORDER BY module").all();
    assert.deepEqual(
      rows.map((r) => ({ ...r })),
      [
        { module: "tyr", count: 2 },
        { module: "valhalla", count: 3 },
      ],
    );
    after.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a kept session ends on the same two days, month after month", () => {
  for (let day = 1; day <= 31; day++) {
    let at = { month: "2027-01", day };
    const seen = new Set<number>();
    for (let i = 0; i < 24; i++) {
      at = longEndDay(at);
      seen.add(at.day);
    }
    assert.ok(seen.size <= 2, `from the ${day}th: ${[...seen].join(", ")}`);
    assert.ok(Math.max(...seen) <= 28, "a day every month has");
  }
  assert.deepEqual(longEndDay({ month: "2026-12", day: 5 }), { month: "2026-12", day: 19 });
  assert.deepEqual(longEndDay({ month: "2026-12", day: 19 }), { month: "2027-01", day: 5 });
  assert.deepEqual(longEndDay({ month: "2027-01", day: 31 }), { month: "2027-02", day: 15 });
});

test("a kept session ends at 04:00 in the time zone, 13 to 17 days on", () => {
  const iso = (from: string, zone = DEFAULT_TIME_ZONE) => new Date(longEnd(Date.parse(from), zone)).toISOString();
  assert.equal(iso("2026-12-05T12:00:00Z"), "2026-12-19T07:00:00.000Z");
  assert.equal(iso("2026-12-05T02:59:00Z"), "2026-12-18T07:00:00.000Z", "still the 4th in Brasília");
  assert.equal(iso("2026-12-20T12:00:00Z"), "2027-01-06T07:00:00.000Z", "over the year's end");
  assert.equal(iso("2027-03-20T12:00:00Z", "Europe/Berlin"), "2027-04-06T02:00:00.000Z", "over a clock change");
  const DAY = 24 * 60 * 60_000;
  for (let i = 0; i < 366 * 24; i += 5) {
    const from = Date.UTC(2027, 0, 1) + i * 60 * 60_000;
    const days = (longEnd(from, DEFAULT_TIME_ZONE) - from) / DAY;
    assert.ok(days > 13 && days < 17.2, `${new Date(from).toISOString()}: ${days} days`);
  }
});
