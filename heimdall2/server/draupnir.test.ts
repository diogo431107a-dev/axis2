// Draupnir end to end: paying for a plan through (a fake) PayPal, and the plan ending on its own.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { MODULES, startApp, type Browser, type TestApp } from "./test-helpers.ts";

const PASSWORD = "a long test password";
const HOUR = 60 * 60_000;
/** A moment in São Paulo time (UTC−3), as a Unix time. */
const sp = (y: number, month: number, d: number, h = 12, min = 0) => Date.UTC(y, month - 1, d, h + 3, min);

let t: TestApp;
before(async () => {
  t = await startApp(
    [...MODULES, { key: "vault", name: "Vault", what: "Tier 3 thing", about: "", url: "http://vault.test", tier: "3" }],
    {
      paypal: true,
    },
  );
});
after(() => t.close());

async function signedIn(username: string): Promise<Browser> {
  const b = t.browser();
  assert.equal((await b.signIn(username, PASSWORD)).status, 303);
  return b;
}

/** Presses Pay on Draupnir's card for `tier`, at the price the page shows. Returns PayPal's order id. */
async function startPaying(b: Browser, tier: string): Promise<string> {
  const page = (await b.get("/draupnir")).text;
  const form = new RegExp(
    `name="tier" value="${tier}" />\\s*<input type="hidden" name="cents" value="(\\d+)" />\\s*<input type="hidden" name="currency" value="([A-Z]+)"`,
  ).exec(page);
  assert.ok(form, `No Pay button for tier ${tier}`);
  const csrf = /name="csrf" value="([^"]+)"/.exec(page)![1]!;
  const r = await b.post("/draupnir/pay", { csrf, tier, cents: form[1]!, currency: form[2]! });
  assert.equal(r.status, 303);
  assert.ok(r.location?.startsWith("https://www.sandbox.paypal.com/"), `Sent to ${r.location}`);
  return new URL(r.location!).searchParams.get("token")!;
}

/** The whole payment: Pay, approve at PayPal, come back. Returns Draupnir's page after it. */
async function pay(b: Browser, tier: string): Promise<string> {
  const order = await startPaying(b, tier);
  t.paypal!.approve(order);
  const back = await b.get(`/draupnir/return?token=${order}&PayerID=X`);
  assert.equal(back.location, "/draupnir");
  return (await b.get("/draupnir")).text;
}

const studio = async (b: Browser) => (await b.get("/whoami?module=studio")).status;

describe("Draupnir", () => {
  test("a payment on the 10th buys the month; the plan lasts to the end of the 5th, then ends and deletes nothing", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("pia", PASSWORD);
    let b = await signedIn("pia");
    assert.equal(await studio(b), 403);
    const page = (await b.get("/draupnir")).text;
    assert.match(page, /Pay R\$\s60,00 with PayPal/);
    assert.match(page, /December 2026: R\$\s60,00/);
    assert.match((await b.get("/upgrade")).text, /Pay for a plan in Draupnir/);

    const after = await pay(b, "2");
    assert.match(after, /Thank you! Tier 2 is paid for December 2026\./);
    assert.match(after, /Tier 2 is paid through December 2026\. Pay\s+January 2027 by January 5, 2027/);
    assert.equal(await studio(b), 200);
    assert.match((await b.get("/")).text, /Tier 2/);

    t.setTime(sp(2027, 1, 5, 23, 59));
    b = await signedIn("pia");
    assert.equal(await studio(b), 200);
    assert.match(
      (await b.get("/draupnir")).text,
      /January 2027 isn&#39;t paid yet\. You keep Tier 2 until the end of January 5, 2027/,
    );

    t.setTime(sp(2027, 1, 6, 0, 0));
    b = await signedIn("pia");
    assert.equal(await studio(b), 403);
    assert.match((await b.get("/")).text, /<span class="badge">Free<\/span>/);
    const deleted = t.db.prepare("SELECT COUNT(*) AS n FROM deleted_users").get() as { n: number };
    assert.equal(deleted.n, 0);
  });

  test("the page lets PayPal's site be the target of its forms, and only it", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("csp", PASSWORD);
    const b = await signedIn("csp");
    const csp = (await b.get("/draupnir")).headers.get("content-security-policy") ?? "";
    assert.match(csp, /form-action 'self'[^;]* https:\/\/www\.sandbox\.paypal\.com/);
    assert.doesNotMatch((await b.get("/account")).headers.get("content-security-policy") ?? "", /paypal/);
  });

  test("after the 20th a payment covers the next month too; moving up costs the difference", async () => {
    t.setTime(sp(2026, 12, 22));
    const id = await t.makeUser("quin", PASSWORD);
    const b = await signedIn("quin");
    assert.match((await b.get("/draupnir")).text, /Pay R\$\s60,00 with PayPal/); // Tier 1: two months of R$ 30
    await pay(b, "1");
    assert.equal(t.app.billing.tierFor(id, "2026-12"), "1");
    assert.equal(t.app.billing.tierFor(id, "2027-01"), "1");

    const page = (await b.get("/draupnir")).text;
    assert.match(page, /December 2026: R\$\s30,00 \(the difference from Tier 1\)/);
    assert.match(page, /January 2027: R\$\s30,00 \(the difference from Tier 1\)/);
    assert.match(page, /Pay R\$\s120,00 with PayPal/); // Tier 3: R$ 60 more for each month
    await pay(b, "2");
    assert.equal(t.app.billing.tierFor(id, "2027-01"), "2");
    assert.equal(await studio(b), 200);
  });

  test("before the 21st a paid month has nothing more to pay at its tier or below", async () => {
    t.setTime(sp(2026, 12, 3));
    await t.makeUser("rui", PASSWORD);
    const b = await signedIn("rui");
    await pay(b, "2");
    const page = (await b.get("/draupnir")).text;
    assert.match(page, /Paid for December 2026\. From December 21 you can pay January 2027\./);
    assert.doesNotMatch(page, /name="tier" value="1"/);
    assert.match(page, /name="tier" value="3"/);
  });

  test("coming back twice counts once; whoever comes back, the payment is the payer's", async () => {
    t.setTime(sp(2026, 12, 10));
    const id = await t.makeUser("sol", PASSWORD);
    await t.makeUser("tom", PASSWORD);
    const sol = await signedIn("sol");
    const order = await startPaying(sol, "1");
    t.paypal!.approve(order);
    const tom = await signedIn("tom");
    assert.equal((await tom.get(`/draupnir/return?token=${order}`)).location, "/?next=/draupnir");
    assert.equal((await sol.get(`/draupnir/return?token=${order}`)).location, "/draupnir");
    assert.equal(t.app.billing.tierFor(id, "2026-12"), "1");
    const captured = t.db
      .prepare("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status = 'captured'")
      .get(id) as { n: number };
    assert.equal(captured.n, 1);
    const paid = t.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'paid' AND actor = 'sol'").get() as {
      n: number;
    };
    assert.equal(paid.n, 1);
    assert.equal((await tom.get("/draupnir/return?token=NOPE")).status, 404);
  });

  test("a payment PayPal took another amount for is not counted", async () => {
    t.setTime(sp(2026, 12, 10));
    const id = await t.makeUser("uma", PASSWORD);
    const b = await signedIn("uma");
    const order = await startPaying(b, "2");
    t.paypal!.approve(order, 100);
    await b.get(`/draupnir/return?token=${order}`);
    assert.match((await b.get("/draupnir")).text, /The payment didn(’|'|&#39;)t go through/);
    assert.equal(t.app.billing.tierFor(id, "2026-12"), null);
    assert.equal(await studio(b), 403);
  });

  test("the sweep counts an approved payment whose buyer never came back, and gives up on unapproved ones", async () => {
    t.setTime(sp(2026, 12, 10));
    const id = await t.makeUser("vic", PASSWORD);
    const b = await signedIn("vic");
    const approved = await startPaying(b, "2");
    t.paypal!.approve(approved);
    await t.app.settlePending();
    assert.equal(t.app.billing.tierFor(id, "2026-12"), "2");

    const abandoned = await startPaying(b, "3");
    await t.app.settlePending();
    assert.equal(t.app.billing.byOrder(abandoned)?.status, "pending");
    t.advance(4 * HOUR);
    await t.app.settlePending();
    assert.equal(t.app.billing.byOrder(abandoned)?.status, "expired");
  });

  test("Cancel at PayPal, a stale price and PayPal being down charge nothing", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("wes", PASSWORD);
    const b = await signedIn("wes");
    const order = await startPaying(b, "1");
    assert.equal((await b.get(`/draupnir?cancelled=1&token=${order}`)).location, "/draupnir");
    assert.match((await b.get("/draupnir")).text, /The payment was cancelled\. Nothing was charged\./);
    assert.equal(t.app.billing.byOrder(order)?.status, "expired");

    const csrf = await b.csrf("/draupnir");
    await b.post("/draupnir/pay", { csrf, tier: "1", cents: "1" });
    assert.match((await b.get("/draupnir")).text, /The price changed since the page was opened/);

    t.paypal!.down = true;
    try {
      const r = await b.post("/draupnir/pay", { csrf, tier: "1", cents: "3000", currency: "BRL" });
      assert.equal(r.location, "/draupnir");
      assert.match((await b.get("/draupnir")).text, /PayPal didn(’|'|&#39;)t answer\. Nothing was charged/);
    } finally {
      t.paypal!.down = false;
    }
  });

  test("a plan an admin gave stays under a paid one, and comes back when the paid one ends", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("xan", PASSWORD, "2");
    let b = await signedIn("xan");
    const page = (await b.get("/draupnir")).text;
    assert.match(page, /Included in the plan an admin gave you\./);
    assert.doesNotMatch(page, /name="tier" value="2"/);
    await pay(b, "3");
    assert.equal((await b.get("/whoami?module=vault")).status, 200);
    assert.match((await b.get("/")).text, /<span class="badge">Tier 3<\/span>/);

    t.setTime(sp(2027, 1, 6));
    b = await signedIn("xan");
    assert.equal((await b.get("/whoami?module=vault")).status, 403);
    assert.equal(await studio(b), 200);
  });

  test("admins have nothing to pay", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("yara", PASSWORD, "admin");
    const b = await signedIn("yara");
    const page = (await b.get("/draupnir")).text;
    assert.match(page, /As an admin you have every module/);
    assert.doesNotMatch(page, /\/draupnir\/pay/);
  });
});

describe("Draupnir and the user's currency, apart from their country", () => {
  test("someone in China pays in US dollars, someone in Thailand in reais", async () => {
    t.setTime(sp(2026, 12, 10));
    const china = await t.makeUser("chen", PASSWORD, "free", undefined, "CN", "USD");
    let b = await signedIn("chen");
    let page = (await b.get("/draupnir")).text;
    assert.match(page, /US\$5\.00/);
    assert.match(page, /Pay US\$10\.00 with PayPal/);
    let order = await startPaying(b, "2");
    t.paypal!.approve(order);
    await b.get(`/draupnir/return?token=${order}`);
    assert.equal(t.app.billing.byOrder(order)?.currency, "USD");
    assert.equal(t.app.billing.byOrder(order)?.cents, 1000);
    assert.equal(t.app.billing.tierFor(china, "2026-12"), "2");

    await t.makeUser("somchai", PASSWORD, "free", undefined, "TH", "BRL");
    b = await signedIn("somchai");
    page = (await b.get("/draupnir")).text;
    assert.match(page, /Pay R\$\s60,00 with PayPal/);
    order = await startPaying(b, "2");
    assert.equal(t.app.billing.byOrder(order)?.currency, "BRL");
  });

  test("without a currency there are no prices until one is chosen, and paying is refused", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("vera", PASSWORD, "free", undefined, "BR", null);
    const b = await signedIn("vera");
    const page = (await b.get("/draupnir")).text;
    assert.match(page, /Which currency do you pay in\?/);
    assert.doesNotMatch(page, /\/draupnir\/pay/);
    const csrf = await b.csrf("/draupnir");
    await b.post("/draupnir/pay", { csrf, tier: "1", cents: "3000", currency: "BRL" });
    assert.match((await b.get("/draupnir")).text, /Choose the currency you pay in first\./);
    const chosen = await b.post("/account/currency", { csrf, back: "/draupnir", currency: "USD" });
    assert.equal(chosen.location, "/draupnir");
    const after = (await b.get("/draupnir")).text;
    assert.match(after, /You pay in US dollars \(US\$\)\./);
    assert.match(after, /Pay US\$5\.00 with PayPal/);
    assert.equal(t.app.users.byUsername("vera")?.country, "BR"); // the country stays what it was
  });

  test("an older account without a country gives it first, and it doesn't choose the currency", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("ivo", PASSWORD, "free", undefined, null, null);
    const b = await signedIn("ivo");
    assert.match((await b.get("/draupnir")).text, /Your country/);
    const csrf = await b.csrf("/draupnir");
    await b.post("/account/country", { csrf, back: "/draupnir", country: "BR" });
    assert.match((await b.get("/draupnir")).text, /Which currency do you pay in\?/);
    assert.equal(t.app.users.byUsername("ivo")?.currency, null);
  });

  test("a page opened before the currency changed can't pay in the old one", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("wim", PASSWORD);
    const b = await signedIn("wim");
    const csrf = await b.csrf("/draupnir");
    await b.post("/account/currency", { csrf, back: "/draupnir", currency: "USD" });
    const r = await b.post("/draupnir/pay", { csrf, tier: "1", cents: "3000", currency: "BRL" });
    assert.equal(r.location, "/draupnir");
    assert.match((await b.get("/draupnir")).text, /your currency changed/);
  });

  test("moving up after switching currency costs the difference in the new one", async () => {
    t.setTime(sp(2026, 12, 10));
    await t.makeUser("yuri", PASSWORD, "free", undefined, "US", "USD");
    const b = await signedIn("yuri");
    await pay(b, "1");
    const csrf = await b.csrf("/draupnir");
    await b.post("/account/currency", { csrf, back: "/draupnir", currency: "BRL" });
    const page = (await b.get("/draupnir")).text;
    assert.match(page, /December 2026: R\$\s30,00 \(the difference from Tier 1\)/);
    assert.match(page, /US\$5\.00/); // the dollar payment, in the history
  });

  test("the Account page changes the currency, and refuses others", async () => {
    await t.makeUser("zoe", PASSWORD);
    const b = await signedIn("zoe");
    const csrf = await b.csrf("/account");
    const bad = await b.post("/account/currency", { csrf, back: "/account", currency: "EUR" });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /Choose reais or US dollars\./);
    assert.equal((await b.post("/account/currency", { csrf, back: "/account", currency: "USD" })).location, "/account");
    assert.equal(t.app.users.byUsername("zoe")?.currency, "USD");
  });
});

describe("Draupnir without PayPal", () => {
  let off: TestApp;
  before(async () => {
    off = await startApp();
  });
  after(() => off.close());

  test("says payments aren't open, and the plans page still points to support", async () => {
    await off.makeUser("zed", PASSWORD);
    const b = off.browser();
    await b.signIn("zed", PASSWORD);
    const page = (await b.get("/draupnir")).text;
    assert.match(page, /Payments aren(’|'|&#39;)t open yet/);
    assert.doesNotMatch(page, /\/draupnir\/pay/);
    assert.match((await b.get("/upgrade")).text, /Plans are changed by an admin for now/);
    const csrf = await b.csrf("/draupnir");
    await b.post("/draupnir/pay", { csrf, tier: "1", cents: "3000" });
    assert.match((await b.get("/draupnir")).text, /Payments aren(’|'|&#39;)t open yet/);
  });
});
