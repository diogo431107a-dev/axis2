// Heimdall end to end, through HTTP, the way a browser and a module's server use it.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { LONG_IDLE_MS, SHORT_IDLE_MS, SUDO_MS } from "./sessions.ts";
import { UNCONFIRMED_KEEP_MS } from "./users.ts";
import { VERSIONS } from "./versions.ts";
import { MODULES, linkIn, startApp, type TestApp } from "./test-helpers.ts";

const PASSWORD = "a long test password";
const HOUR = 60 * 60_000;

let t: TestApp;
before(async () => {
  t = await startApp();
});
after(() => t.close());

describe("every page", () => {
  test("the app name opens the About box with both versions, as in every Axis module", async () => {
    const page = (await t.browser().get("/")).text;
    assert.match(page, /<button type="button" class="brand" popovertarget="about"/);
    assert.match(page, /<div id="about" class="about-box" popover>/);
    assert.match(page, new RegExp(String.raw`<dt>Version</dt>\s*<dd>${VERSIONS.module}</dd>`));
    assert.match(page, new RegExp(String.raw`<dt>Axis 2</dt>\s*<dd>${VERSIONS.suite}</dd>`));
    assert.doesNotMatch(page, /<footer>/);
  });
});

describe("signing in and out", () => {
  test("a right password signs in; a wrong one doesn't, and says how many tries are left", async () => {
    await t.makeUser("ana", PASSWORD);
    const b = t.browser();
    const wrong = await b.signIn("ana", "nope nope nope");
    assert.equal(wrong.status, 401);
    assert.match(wrong.text, /Wrong username or password\. 4 attempts left/);
    const ok = await b.signIn("ANA", PASSWORD);
    assert.equal(ok.status, 303);
    assert.equal(ok.location, "/bifrost");
    assert.ok(b.cookies.get("heimdall2_sid"));
    const home = await b.get("/");
    assert.match(home.text, /Hello, Ana/);
    assert.match(home.text, /Free/);
  });

  test("signing in by email works too", async () => {
    await t.makeUser("bea", PASSWORD);
    const b = t.browser();
    assert.equal((await b.signIn("bea@example.com", PASSWORD)).status, 303);
  });

  test("the cookie is HttpOnly and SameSite=Lax; only 'keep me signed in' makes it outlive the browser", async () => {
    await t.makeUser("cid", PASSWORD);
    const short = await t.browser().signIn("cid", PASSWORD);
    const cookie = short.headers.get("set-cookie") ?? "";
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.doesNotMatch(cookie, /Max-Age/);
    const long = await t.browser().signIn("cid", PASSWORD, true);
    // Until 2026-12-19 04:00 in Brasília; the clock starts at 2026-12-05 09:00 there.
    assert.match(long.headers.get("set-cookie") ?? "", new RegExp(`Max-Age=${(14 * 24 - 5) * 3600}$`));
  });

  test("five failures make this client wait 15 minutes, even with the right password", async () => {
    const local = await startApp();
    try {
      await local.makeUser("dan", PASSWORD);
      const b = local.browser();
      for (let i = 0; i < 4; i++) assert.equal((await b.signIn("dan", "wrong password!")).status, 401);
      const fifth = await b.signIn("dan", "wrong password!");
      assert.equal(fifth.status, 429);
      assert.match(fifth.text, /Too many failed attempts/);
      assert.equal((await b.signIn("dan", PASSWORD)).status, 429);
      local.advance(15 * 60_000);
      assert.equal((await b.signIn("dan", PASSWORD)).status, 303);
    } finally {
      await local.close();
    }
  });

  test("signing out ends the session; a stale tab's form can't sign out the next user", async () => {
    await t.makeUser("eva", PASSWORD);
    await t.makeUser("fay", PASSWORD);
    const b = t.browser();
    await b.signIn("eva", PASSWORD);
    const evaCsrf = await b.csrf();
    await b.post("/logout", { csrf: evaCsrf });
    assert.equal(b.cookies.get("heimdall2_sid"), undefined);
    assert.match((await b.get("/")).text, /Sign in/);
    await b.signIn("fay", PASSWORD);
    await b.post("/logout", { csrf: evaCsrf }); // the old tab
    assert.match((await b.get("/")).text, /Hello, Fay/);
  });

  test("signing in while signed in replaces the session", async () => {
    await t.makeUser("gil", PASSWORD);
    await t.makeUser("hal", PASSWORD);
    const b = t.browser();
    await b.signIn("gil", PASSWORD);
    const first = b.cookies.get("heimdall2_sid");
    assert.match((await b.get("/login")).text, /You're signed in/);
    await b.signIn("hal", PASSWORD);
    assert.notEqual(b.cookies.get("heimdall2_sid"), first);
    assert.match((await b.get("/")).text, /Hello, Hal/);
    const old = t.browser();
    old.cookies.set("heimdall2_sid", first!);
    assert.match((await old.get("/")).text, /Sign in/, "the replaced session is gone");
  });

  test("a session ends after 12 hours unused, or 48 with 'keep me signed in'", async () => {
    const local = await startApp();
    try {
      await local.makeUser("ivy", PASSWORD);
      const short = local.browser();
      const long = local.browser();
      await short.signIn("ivy", PASSWORD);
      await long.signIn("ivy", PASSWORD, true);
      local.advance(SHORT_IDLE_MS - 60_000);
      assert.match((await short.get("/")).text, /Hello/, "use restarts the idle clock");
      assert.match((await long.get("/")).text, /Hello/, "use restarts the idle clock");
      local.advance(SHORT_IDLE_MS - 60_000);
      assert.match((await short.get("/")).text, /Hello/);
      local.advance(SHORT_IDLE_MS);
      assert.match((await short.get("/")).text, /Sign in/);
      assert.match((await long.get("/")).text, /Hello/, "a day unused");
      local.advance(LONG_IDLE_MS - 60_000);
      assert.match((await long.get("/")).text, /Hello/);
      local.advance(LONG_IDLE_MS);
      assert.match((await long.get("/")).text, /Sign in/);
    } finally {
      await local.close();
    }
  });

  test("a session ends 3 days after sign-in, or two weeks with 'keep me signed in', however active", async () => {
    const local = await startApp();
    try {
      await local.makeUser("jon", PASSWORD);
      const short = local.browser();
      const long = local.browser();
      await short.signIn("jon", PASSWORD);
      await long.signIn("jon", PASSWORD, true);
      // Used every 6 hours: never idle for 12.
      for (let hours = 6; hours < 3 * 24; hours += 6) {
        local.advance(6 * HOUR);
        assert.match((await short.get("/")).text, /Hello/);
        await long.get("/");
      }
      local.advance(6 * HOUR);
      assert.match((await short.get("/")).text, /Sign in/, "3 days after sign-in");
      // To 04:00 in Brasília (07:00 UTC) of the day two weeks after.
      const end = Date.UTC(2026, 11, 19, 7);
      for (let at = Date.UTC(2026, 11, 8, 12); at < end; at += 6 * HOUR) {
        local.setTime(at);
        assert.match((await long.get("/")).text, /Hello/);
      }
      local.setTime(end - 1);
      assert.match((await long.get("/")).text, /Hello/);
      local.setTime(end);
      assert.match((await long.get("/")).text, /Sign in/, "2026-12-19 04:00");
    } finally {
      await local.close();
    }
  });

  test("a hash made with an older cost is replaced at sign-in", async () => {
    const id = await t.makeUser("kai", PASSWORD);
    const { setPasswordCostForTests } = await import("./password.ts");
    setPasswordCostForTests(2048);
    try {
      await t.browser().signIn("kai", PASSWORD);
      assert.match(t.app.users.byId(id)!.passwordHash!, /N=2048/);
    } finally {
      setPasswordCostForTests(1024);
    }
  });
});

describe("forms from elsewhere", () => {
  test("a form posted from another origin is refused, signed in or not", async () => {
    await t.makeUser("lea", PASSWORD);
    const b = t.browser();
    b.origin = "http://evil.test";
    assert.equal((await b.signIn("lea", PASSWORD)).status, 403);
    b.origin = t.url;
    await b.signIn("lea", PASSWORD);
    const csrf = await b.csrf("/account");
    b.origin = "http://sibling.test";
    assert.equal((await b.post("/account/name", { csrf, name: "Hacked" })).status, 403);
    assert.equal(t.app.users.byUsername("lea")!.name, "Lea");
  });

  test("an Origin of null is judged by Sec-Fetch-Site", async () => {
    await t.makeUser("noor", PASSWORD);
    const b = t.browser();
    b.origin = "null";
    const cross = await b.post("/login", { login: "noor", password: PASSWORD }, { "sec-fetch-site": "same-site" });
    assert.equal(cross.status, 403);
    const own = await b.post("/login", { login: "noor", password: PASSWORD }, { "sec-fetch-site": "same-origin" });
    assert.equal(own.status, 303);
  });

  test("a signed-in form without this session's token is refused", async () => {
    await t.makeUser("max", PASSWORD);
    const b = t.browser();
    await b.signIn("max", PASSWORD);
    assert.equal((await b.post("/account/name", { csrf: "made-up", name: "X" })).status, 403);
    assert.equal((await b.post("/account/name", { name: "X" })).status, 403);
  });
});

describe("registering", () => {
  test("register → confirm by email → sign in, on the Free plan", async () => {
    const b = t.browser();
    const reg = await b.post("/register", {
      country: "BR",
      username: "New.User",
      name: "New User",
      email: "new@example.com",
      password: PASSWORD,
    });
    assert.equal(reg.status, 200);
    assert.match(reg.text, /Check your inbox/);
    const user = t.app.users.byUsername("new.user")!;
    assert.equal(user.tier, "free");
    assert.equal(user.emailConfirmedAt, null);

    const early = await b.signIn("new.user", PASSWORD);
    assert.equal(early.status, 403);
    assert.match(early.text, /Confirm your email first/);

    const link = linkIn(t.mailer, "new@example.com");
    assert.equal(link.pathname, "/confirm");
    const confirmPage = await b.get(link.pathname + link.search);
    assert.match(confirmPage.text, /Confirm my email/);
    assert.equal(t.app.users.byId(user.id)!.emailConfirmedAt, null, "opening the link alone confirms nothing");
    const done = await b.post("/confirm", { token: link.searchParams.get("token")! });
    assert.equal(done.location, "/?done=confirmed");
    assert.equal((await b.post("/confirm", { token: link.searchParams.get("token")! })).status, 410, "works once");
    assert.equal((await b.signIn("new.user", PASSWORD)).status, 303);
  });

  test("a taken username is said; a taken email gets the same answer as a new one", async () => {
    await t.makeUser("olga", PASSWORD, "free", "olga@example.com");
    const b = t.browser();
    const taken = await b.post("/register", {
      country: "BR",
      username: "olga",
      name: "O",
      email: "o2@example.com",
      password: PASSWORD,
    });
    assert.equal(taken.status, 409);
    const sent = t.mailer.sent.length;
    const same = await b.post("/register", {
      country: "BR",
      username: "olga2",
      name: "O",
      email: "OLGA@example.com",
      password: PASSWORD,
    });
    assert.equal(same.status, 200);
    assert.match(same.text, /Check your inbox/);
    assert.equal(t.app.users.byUsername("olga2"), null);
    assert.equal(t.mailer.sent.length, sent + 1);
    assert.match(t.mailer.last("olga@example.com")!.subject, /Someone tried to register/);
  });

  test("bad input is explained; reserved names and the hidden field are refused", async () => {
    const b = t.browser();
    const short = await b.post("/register", {
      country: "BR",
      username: "pat",
      name: "P",
      email: "pat@example.com",
      password: "short",
    });
    assert.equal(short.status, 400);
    assert.match(short.text, /at least 10/);
    assert.match(short.text, /value="pat@example.com"/, "what was typed is kept");
    const reserved = await b.post("/register", {
      country: "BR",
      username: "admin",
      name: "A",
      email: "a@example.com",
      password: PASSWORD,
    });
    assert.match(reserved.text, /reserved/);
    const bot = await b.post("/register", {
      country: "BR",
      username: "botty",
      name: "B",
      email: "bot@example.com",
      password: PASSWORD,
      website: "http://spam.test",
    });
    assert.equal(bot.status, 200);
    assert.equal(t.app.users.byUsername("botty"), null);
  });

  test("a display name with markup is shown as text", async () => {
    const local = await startApp();
    try {
      const b = local.browser();
      await b.post("/register", {
        country: "BR",
        username: "mallory",
        name: `<script>alert(1)</script>`,
        email: "m@example.com",
        password: PASSWORD,
      });
      const link = linkIn(local.mailer, "m@example.com");
      await b.post("/confirm", { token: link.searchParams.get("token")! });
      await b.signIn("mallory", PASSWORD);
      const home = await b.get("/");
      assert.doesNotMatch(home.text, /<script>alert/);
      assert.match(home.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    } finally {
      await local.close();
    }
  });

  test("accounts never confirmed are deleted after 7 days", async () => {
    const local = await startApp();
    try {
      await local.browser().post("/register", {
        country: "BR",
        username: "late",
        name: "L",
        email: "late@example.com",
        password: PASSWORD,
      });
      local.advance(UNCONFIRMED_KEEP_MS + 1);
      local.app.sweep();
      assert.equal(local.app.users.byUsername("late"), null);
      assert.deepEqual(local.app.users.deletedSince(0), [], "nothing for the modules: it never signed in");
    } finally {
      await local.close();
    }
  });

  test("too many registrations from one client are slowed down", async () => {
    const local = await startApp();
    try {
      const b = local.browser();
      for (let i = 0; i < 5; i++) {
        const r = await b.post("/register", {
          country: "BR",
          username: `u${i}x`,
          name: "U",
          email: `u${i}@example.com`,
          password: PASSWORD,
        });
        assert.equal(r.status, 200);
      }
      const sixth = await b.post("/register", {
        country: "BR",
        username: "u9x",
        name: "U",
        email: "u9@example.com",
        password: PASSWORD,
      });
      assert.equal(sixth.status, 429);
    } finally {
      await local.close();
    }
  });
});

describe("closing registration", () => {
  const newcomer = {
    username: "newcomer",
    name: "New Comer",
    email: "newcomer@example.com",
    password: PASSWORD,
    country: "BR",
  };

  test("a fresh install starts closed: no link, no form, no account, no mail", async () => {
    const local = await startApp(undefined, { registration: "closed" });
    try {
      const b = local.browser();
      assert.doesNotMatch((await b.get("/")).text, /Create an account/);
      const form = await b.get("/register");
      assert.equal(form.status, 200);
      assert.match(form.text, /currently not accepting new users/);
      assert.doesNotMatch(form.text, /name="password"/);
      const r = await b.post("/register", newcomer);
      assert.equal(r.status, 403);
      assert.match(r.text, /currently not accepting new users/);
      assert.equal(local.app.users.byUsername("newcomer"), null);
      assert.equal(local.mailer.sent.length, 0);
    } finally {
      await local.close();
    }
  });

  async function adminInPanel(local: TestApp) {
    await local.makeUser("boss", PASSWORD, "admin");
    const b = local.browser();
    await b.signIn("boss", PASSWORD);
    const csrf = await b.csrf("/admin");
    await b.post("/admin/sudo", { csrf, password: PASSWORD });
    return { b, csrf };
  }

  test("an admin opens it and closes it again, and both are recorded", async () => {
    const local = await startApp(undefined, { registration: "closed" });
    try {
      const { b, csrf } = await adminInPanel(local);
      assert.match((await b.get("/admin")).text, /Registration is <strong>closed<\/strong>/);
      assert.equal((await b.post("/admin/registration", { csrf, open: "1" })).location, "/admin");
      assert.match((await b.get("/admin")).text, /Registration is <strong>open<\/strong>/);

      const visitor = local.browser();
      assert.match((await visitor.get("/")).text, /Create an account/);
      assert.match((await visitor.post("/register", newcomer)).text, /Check your inbox/);
      assert.ok(local.app.users.byUsername("newcomer"));

      await b.post("/admin/registration", { csrf, open: "0" });
      const late = local.browser();
      assert.doesNotMatch((await late.get("/")).text, /Create an account/);
      assert.equal(
        (await late.post("/register", { country: "BR", ...newcomer, username: "late", email: "late@example.com" }))
          .status,
        403,
      );
      const panel = (await b.get("/admin")).text;
      assert.match(panel, /closed registration/);
      assert.match(panel, /opened registration/);
    } finally {
      await local.close();
    }
  });

  test("only an admin, with the password entered lately and this session's token, can switch it", async () => {
    const local = await startApp(undefined, { registration: "closed" });
    try {
      await local.makeUser("plain", PASSWORD, "3");
      const user = local.browser();
      await user.signIn("plain", PASSWORD);
      const userCsrf = await user.csrf();
      assert.equal((await user.post("/admin/registration", { csrf: userCsrf, open: "1" })).status, 404);

      await local.makeUser("boss", PASSWORD, "admin");
      const admin = local.browser();
      await admin.signIn("boss", PASSWORD);
      const csrf = await admin.csrf();
      const noSudo = await admin.post("/admin/registration", { csrf, open: "1" });
      assert.equal(noSudo.location, "/admin", "back to the password prompt");
      await admin.post("/admin/sudo", { csrf, password: PASSWORD });
      assert.equal((await admin.post("/admin/registration", { csrf: "wrong", open: "1" })).status, 403);
      const elsewhere = await admin.post(
        "/admin/registration",
        { csrf, open: "1" },
        { origin: "https://evil.example" },
      );
      assert.equal(elsewhere.status, 403);
      assert.equal(local.app.settings.registrationOpen(), false);
    } finally {
      await local.close();
    }
  });

  test("while closed, admins still create users and existing accounts still get their links", async () => {
    const local = await startApp();
    try {
      const b = local.browser();
      await b.post("/register", newcomer);
      const { b: admin, csrf } = await adminInPanel(local);
      await admin.post("/admin/registration", { csrf, open: "0" });
      local.mailer.sent.length = 0;

      local.advance(10 * 60_000);
      const resent = await local.browser().post("/confirm/resend", { login: "newcomer" });
      assert.equal(resent.status, 200);
      assert.equal(linkIn(local.mailer, "newcomer@example.com").pathname, "/confirm");

      await admin.post("/admin/users", {
        country: "BR",
        csrf,
        username: "invited",
        name: "Invited",
        email: "invited@example.com",
        tier: "free",
      });
      assert.ok(local.app.users.byUsername("invited"));
      assert.equal(linkIn(local.mailer, "invited@example.com").pathname, "/reset");
    } finally {
      await local.close();
    }
  });
});

describe("forgotten password and email change", () => {
  test("a reset link sets a new password once, and signs out every device", async () => {
    await t.makeUser("quinn", PASSWORD);
    const device = t.browser();
    await device.signIn("quinn", PASSWORD);
    const b = t.browser();
    const asked = await b.post("/forgot", { email: "quinn@example.com" });
    assert.match(asked.text, /If an account uses/);
    const unknown = await b.post("/forgot", { email: "nobody@example.com" });
    assert.equal(unknown.status, 200, "same answer for an unknown address");
    assert.equal(t.mailer.last("nobody@example.com"), undefined);

    const link = linkIn(t.mailer, "quinn@example.com");
    const token = link.searchParams.get("token")!;
    assert.match((await b.get(link.pathname + link.search)).text, /Choose a new password/);
    const mismatch = await b.post("/reset", { token, password: "another long one", confirm: "different" });
    assert.equal(mismatch.status, 400);
    const done = await b.post("/reset", { token, password: "another long one", confirm: "another long one" });
    assert.equal(done.location, "/?done=reset");
    assert.equal(
      (await b.post("/reset", { token, password: "third long one!", confirm: "third long one!" })).status,
      410,
    );
    assert.match((await device.get("/")).text, /Sign in/, "the other device is signed out");
    assert.equal((await b.signIn("quinn", "another long one")).status, 303);
  });

  test("a reset link expires after an hour", async () => {
    const local = await startApp();
    try {
      await local.makeUser("rex", PASSWORD);
      const b = local.browser();
      await b.post("/forgot", { email: "rex@example.com" });
      const link = linkIn(local.mailer, "rex@example.com");
      local.advance(HOUR + 1);
      assert.equal((await b.get(link.pathname + link.search)).status, 410);
    } finally {
      await local.close();
    }
  });

  test("changing the email needs the password and a link sent to the new address", async () => {
    await t.makeUser("sam", PASSWORD);
    const b = t.browser();
    await b.signIn("sam", PASSWORD);
    const csrf = await b.csrf("/account");
    const wrong = await b.post("/account/email", { csrf, email: "sam2@example.com", password: "not my password" });
    assert.equal(wrong.status, 401);
    await b.post("/account/email", { csrf, email: "sam2@example.com", password: PASSWORD });
    assert.match(t.mailer.last("sam@example.com")!.subject, /being changed/);
    const link = linkIn(t.mailer, "sam2@example.com");
    assert.equal(t.app.users.byUsername("sam")!.email, "sam@example.com");
    await b.post("/email-change", { token: link.searchParams.get("token")! });
    assert.equal(t.app.users.byUsername("sam")!.email, "sam2@example.com");
  });

  for (const how of ["reset", "changed"] as const) {
    test(`a new password (${how}) cancels an email change that was waiting`, async () => {
      const t = await startApp(); // its own: emails are limited per address
      after(() => t.close());
      const name = `waiting-${how}`;
      await t.makeUser(name, PASSWORD);
      const other = t.browser();
      await other.signIn(name, PASSWORD);
      const csrf = await other.csrf("/account");
      await other.post("/account/email", { csrf, email: `${how}@elsewhere.example`, password: PASSWORD });
      const link = linkIn(t.mailer, `${how}@elsewhere.example`);

      const b = t.browser();
      const fresh = { password: "another long one", confirm: "another long one" };
      if (how === "reset") {
        await b.post("/forgot", { email: `${name}@example.com` });
        const token = linkIn(t.mailer, `${name}@example.com`).searchParams.get("token")!;
        assert.equal((await b.post("/reset", { token, ...fresh })).location, "/?done=reset");
      } else {
        await b.signIn(name, PASSWORD);
        await b.post("/account/password", { csrf: await b.csrf("/account"), current: PASSWORD, ...fresh });
        assert.match((await b.get("/account")).text, /email change that was waiting is cancelled/);
      }
      const late = await other.post("/email-change", { token: link.searchParams.get("token")! });
      assert.equal(late.status, 410);
      assert.equal(t.app.users.byUsername(name)!.email, `${name}@example.com`);
    });
  }

  test("an email change cancels a password link sent to the old address", async () => {
    const t = await startApp();
    after(() => t.close());
    await t.makeUser("moving", PASSWORD);
    const b = t.browser();
    await b.post("/forgot", { email: "moving@example.com" });
    const token = linkIn(t.mailer, "moving@example.com").searchParams.get("token")!;
    await b.signIn("moving", PASSWORD);
    await b.post("/account/email", {
      csrf: await b.csrf("/account"),
      email: "moved@example.com",
      password: PASSWORD,
    });
    await b.post("/email-change", { token: linkIn(t.mailer, "moved@example.com").searchParams.get("token")! });
    const r = await b.post("/reset", { token, password: "another long one", confirm: "another long one" });
    assert.equal(r.status, 410);
  });

  test("changing the password signs out the other devices but not this one", async () => {
    await t.makeUser("tia", PASSWORD);
    const here = t.browser();
    const there = t.browser();
    await here.signIn("tia", PASSWORD);
    await there.signIn("tia", PASSWORD);
    const csrf = await here.csrf("/account");
    const r = await here.post("/account/password", {
      csrf,
      current: PASSWORD,
      password: "a brand new password",
      confirm: "a brand new password",
    });
    assert.equal(r.status, 303);
    assert.match((await here.get("/account")).text, /1 other device was signed out/);
    assert.match((await there.get("/")).text, /Sign in/);
  });

  test("the devices list signs out one device", async () => {
    await t.makeUser("uma", PASSWORD);
    const here = t.browser();
    const there = t.browser();
    await here.signIn("uma", PASSWORD);
    await there.signIn("uma", PASSWORD);
    const page = await here.get("/account");
    const ids = [...page.text.matchAll(/name="session" value="([^"]+)"/g)].map((m) => m[1]!);
    assert.equal(ids.length, 1, "only the other device has a sign-out button");
    const csrf = /name="csrf" value="([^"]+)"/.exec(page.text)![1]!;
    await here.post("/account/sessions/end", { csrf, session: ids[0]! });
    assert.match((await there.get("/")).text, /Sign in/);
    assert.match((await here.get("/")).text, /Hello/);
  });
});

describe("Bifrost and plans", () => {
  test("Bifrost shows what the plan opens, grays out the rest, and hides admin modules", async () => {
    await t.makeUser("vic", PASSWORD, "free");
    const b = t.browser();
    await b.signIn("vic", PASSWORD);
    const page = await b.get("/bifrost");
    assert.match(page.text, /href="\/bifrost\/go\/editor"/);
    assert.doesNotMatch(page.text, /href="\/bifrost\/go\/studio"/);
    assert.match(page.text, /<h2[^>]*>Free<\/h2>[\s\S]*Not in your plan[\s\S]*<h3[^>]*>Tier 2<\/h3>[\s\S]*Studio/);
    assert.doesNotMatch(page.text, /Favorites<\/h2>/, "no favorites row until there is a favorite");
    assert.doesNotMatch(page.text, /Secret/);
    assert.equal((await b.get("/bifrost/go/editor")).location, "http://editor.test");
    assert.equal((await b.get("/bifrost/go/studio")).location, "/upgrade?module=studio");
    assert.equal((await b.get("/bifrost/go/secret")).status, 404);
  });

  test("Bifrost groups modules by plan, favorites in a row of their own on top", async () => {
    await t.makeUser("sif", PASSWORD, "2");
    const b = t.browser();
    await b.signIn("sif", PASSWORD);
    await b.get("/bifrost/go/maps");
    const order = async () =>
      [...(await b.get("/bifrost")).text.matchAll(/href="\/bifrost\/go\/([a-z]+)"/g)].map((m) => m[1]);
    const headings = async () =>
      [...(await b.get("/bifrost")).text.matchAll(/<h2 class="gap"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(await order(), ["maps", "editor", "studio"], "by plan, the one opened most first in each");
    assert.deepEqual(await headings(), ["Free", "Tier 2"]);
    const csrf = await b.csrf("/bifrost");
    const r = await b.post("/bifrost/favorite", { csrf, module: "studio", on: "1" });
    assert.equal(r.status, 303);
    assert.equal(r.location, "/bifrost#app-studio");
    assert.deepEqual(await order(), ["studio", "maps", "editor"], "the favorite first");
    assert.deepEqual(await headings(), ["Favorites", "Free"], "a plan whose modules are all favorites has no heading");
    assert.match((await b.get("/bifrost")).text, /aria-pressed="true"[^>]*>\s*★/);
    await b.post("/bifrost/favorite", { csrf, module: "editor", on: "1" });
    assert.deepEqual(await order(), ["editor", "studio", "maps"], "favorites in a row, by name when opened alike");
    await b.post("/bifrost/favorite", { csrf, module: "studio", on: "0" });
    await b.post("/bifrost/favorite", { csrf, module: "editor", on: "0" });
    assert.deepEqual(await order(), ["maps", "editor", "studio"], "no longer favorites");
    assert.equal((await b.post("/bifrost/favorite", { csrf, module: "secret", on: "1" })).status, 404);
    assert.equal((await b.post("/bifrost/favorite", { csrf: "wrong", module: "editor", on: "1" })).status, 403);
  });

  test("Bifrost and the plans have the snowy plains look, Christmassy in December", async () => {
    const local = await startApp();
    try {
      await local.makeUser("yul", PASSWORD, "free");
      const b = local.browser();
      await b.signIn("yul", PASSWORD);
      assert.match(
        (await b.get("/bifrost")).text,
        /<body class="bifrost christmas">/,
        "the test clock starts on 5 December",
      );
      assert.match((await b.get("/upgrade")).text, /<body class="bifrost christmas">/);
      assert.doesNotMatch((await b.get("/")).text, /class="bifrost/);
      local.advance(40 * 24 * HOUR);
      const later = local.browser();
      await later.signIn("yul", PASSWORD);
      assert.match((await later.get("/bifrost")).text, /<body class="bifrost">/, "14 January");
    } finally {
      await local.close();
    }
  });

  test("next= sends a signed-in user to a module, or to the plans if their tier doesn't open it", async () => {
    await t.makeUser("wes", PASSWORD, "free");
    const b = t.browser();
    const r = await b.post("/login", { login: "wes", password: PASSWORD, next: "http://studio.test/x" });
    assert.equal(r.location, "/upgrade?module=studio");
    assert.equal((await b.get("/?next=http://editor.test/page")).location, "http://editor.test/page");
    assert.equal((await b.get("/?next=http://evil.test/")).status, 200, "an unknown address is ignored");
  });

  test("modules in folders of one site: each address leads to its own module", async () => {
    const local = await startApp([
      ...MODULES,
      { key: "wiki", name: "Wiki", what: "", about: "", url: "http://site.test/wiki", tier: "free" },
      { key: "blog", name: "Blog", what: "", about: "", url: "http://site.test/blog", tier: "2" },
    ]);
    try {
      await local.makeUser("fay", PASSWORD, "free");
      const free = local.browser();
      const r = await free.post("/login", { login: "fay", password: PASSWORD, next: "http://site.test/blog/a-post" });
      assert.equal(r.location, "/upgrade?module=blog", "the blog needs Tier 2");
      assert.equal((await free.get("/?next=http://site.test/wiki/Page")).location, "http://site.test/wiki/Page");
      assert.equal(
        (await free.get("/?next=http://site.test/blogroll")).location,
        "http://site.test/blogroll",
        "/blogroll isn't the blog: the site's other pages are open to all",
      );
      assert.equal((await free.get("/bifrost/go/wiki")).location, "http://site.test/wiki");

      await local.makeUser("gus", PASSWORD, "2");
      const two = local.browser();
      await two.signIn("gus", PASSWORD);
      assert.equal((await two.get("/?next=http://site.test/blog/a-post")).location, "http://site.test/blog/a-post");
      assert.equal((await two.get("/bifrost/go/blog")).location, "http://site.test/blog", "the card opens the folder");
    } finally {
      await local.close();
    }
  });
});

describe("the admin panel", () => {
  test("is a 404 for everyone but admins", async () => {
    await t.makeUser("xen", PASSWORD, "3");
    const b = t.browser();
    await b.signIn("xen", PASSWORD);
    assert.equal((await b.get("/admin")).status, 404);
    const csrf = await b.csrf();
    assert.equal((await b.post("/admin/sudo", { csrf, password: PASSWORD })).status, 404);
    assert.doesNotMatch((await b.get("/")).text, /Admin panel/);
  });

  async function adminBrowser(local: TestApp, username = "root1") {
    await local.makeUser(username, PASSWORD, "admin");
    const b = local.browser();
    await b.signIn(username, PASSWORD);
    return b;
  }

  test("asks for the password again, which counts for 15 minutes", async () => {
    const local = await startApp();
    try {
      const b = await adminBrowser(local);
      assert.match((await b.get("/admin")).text, /Enter your password again/);
      const csrf = await b.csrf("/admin");
      assert.equal((await b.post("/admin/sudo", { csrf, password: "not it at all" })).status, 401);
      assert.equal((await b.post("/admin/sudo", { csrf, password: PASSWORD })).location, "/admin");
      assert.match((await b.get("/admin")).text, /Create a user/);
      local.advance(SUDO_MS);
      assert.match((await b.get("/admin")).text, /Enter your password again/);
      const target = await local.makeUser("yan", PASSWORD);
      const r = await b.post("/admin/users/tier", { csrf, user: target, tier: "2" });
      assert.equal(r.location, "/admin", "a change without the password goes back to the prompt");
      assert.equal(local.app.users.byId(target)!.tier, "free");
    } finally {
      await local.close();
    }
  });

  async function openPanel(local: TestApp) {
    const b = await adminBrowser(local);
    const csrf = await b.csrf("/admin");
    await b.post("/admin/sudo", { csrf, password: PASSWORD });
    return { b, csrf };
  }

  test("creates a user, who sets their own password from the email", async () => {
    const local = await startApp();
    try {
      const { b, csrf } = await openPanel(local);
      const r = await b.post("/admin/users", {
        country: "BR",
        csrf,
        username: "zoe",
        name: "Zoe",
        email: "zoe@example.com",
        tier: "1",
      });
      assert.equal(r.location, "/admin");
      assert.match((await b.get("/admin")).text, /zoe is created/);
      const zoe = local.app.users.byUsername("zoe")!;
      assert.equal(zoe.tier, "1");
      assert.equal(zoe.passwordHash, null);
      const link = linkIn(local.mailer, "zoe@example.com");
      const token = link.searchParams.get("token")!;
      const z = local.browser();
      await z.post("/reset", { token, password: "a fresh long secret", confirm: "a fresh long secret" });
      assert.equal((await z.signIn("zoe", "a fresh long secret")).status, 303);
      assert.match((await b.get("/admin")).text, /created user[\s\S]*zoe/, "the action is recorded");
    } finally {
      await local.close();
    }
  });

  test("changes plans between Free and Tier 3, but never grants Admin", async () => {
    const local = await startApp();
    try {
      const { b, csrf } = await openPanel(local);
      const id = await local.makeUser("amy", PASSWORD);
      await b.post("/admin/users/tier", { csrf, user: id, tier: "3" });
      assert.equal(local.app.users.byId(id)!.tier, "3");
      await b.post("/admin/users/tier", { csrf, user: id, tier: "admin" });
      assert.equal(local.app.users.byId(id)!.tier, "3");
      await b.post("/admin/users", {
        country: "BR",
        csrf,
        username: "boss",
        name: "B",
        email: "boss@example.com",
        tier: "admin",
      });
      assert.equal(local.app.users.byUsername("boss"), null);
      const other = await local.makeUser("root2", PASSWORD, "admin");
      await b.post("/admin/users/tier", { csrf, user: other, tier: "free" });
      assert.equal(local.app.users.byId(other)!.tier, "admin", "an admin's tier isn't changed in the panel");
    } finally {
      await local.close();
    }
  });

  test("deletes a user after the username is typed; never itself or another admin", async () => {
    const local = await startApp();
    try {
      const { b, csrf } = await openPanel(local);
      const id = await local.makeUser("ben", PASSWORD);
      const benBrowser = local.browser();
      await benBrowser.signIn("ben", PASSWORD);
      await b.post("/admin/users/delete", { csrf, user: id, confirm: "wrong" });
      assert.ok(local.app.users.byId(id));
      await b.post("/admin/users/delete", { csrf, user: id, confirm: "ben" });
      assert.equal(local.app.users.byId(id), null);
      assert.match((await benBrowser.get("/")).text, /Sign in/, "their sessions end");
      assert.deepEqual(
        local.app.users.deletedSince(0).map((d) => d.id),
        [id],
      );
      const me = local.app.users.byUsername("root1")!.id;
      await b.post("/admin/users/delete", { csrf, user: me, confirm: "root1" });
      assert.ok(local.app.users.byId(me));
      const other = await local.makeUser("root3", PASSWORD, "admin");
      await b.post("/admin/users/delete", { csrf, user: other, confirm: "root3" });
      assert.ok(local.app.users.byId(other));
    } finally {
      await local.close();
    }
  });

  test("signs a user out everywhere", async () => {
    const local = await startApp();
    try {
      const { b, csrf } = await openPanel(local);
      const id = await local.makeUser("cal", PASSWORD);
      const c = local.browser();
      await c.signIn("cal", PASSWORD);
      await b.post("/admin/users/sign-out", { csrf, user: id });
      assert.match((await c.get("/")).text, /Sign in/);
    } finally {
      await local.close();
    }
  });
});

describe("for the modules", () => {
  test("/whoami answers 200 with the id, 401 signed out, 403 outside the tier, 400 for an unknown module", async () => {
    const id = await t.makeUser("deb", PASSWORD, "free");
    const b = t.browser();
    assert.equal((await b.get("/whoami?module=editor")).status, 401);
    // A module set up with a name Heimdall doesn't know: 400 even signed out, so it never sends
    // anyone to sign in for nothing.
    const unknownSignedOut = await b.get("/whoami?module=unknown");
    assert.equal(unknownSignedOut.status, 400);
    assert.deepEqual(JSON.parse(unknownSignedOut.text), { error: "No such module: unknown", module: "unknown" });
    await b.signIn("deb", PASSWORD);
    const ok = await b.get("/whoami?module=editor");
    assert.equal(ok.status, 200);
    const body = JSON.parse(ok.text) as {
      id: string;
      username: string;
      name: string;
      tier: string;
      tierLabel: string;
      expiresAt: number;
    };
    assert.equal(body.id, id);
    assert.equal(body.username, "deb");
    assert.equal(body.tier, "free");
    assert.equal(body.tierLabel, "Free");
    assert.equal(typeof body.expiresAt, "number");
    const no = await b.get("/whoami?module=studio");
    assert.equal(no.status, 403);
    assert.deepEqual(JSON.parse(no.text), { error: "No access", noAccess: true, module: "studio" });
    assert.equal((await b.get("/whoami?module=unknown")).status, 400);
    assert.equal((await b.get("/whoami")).status, 400);
  });

  test("/internal/deleted lists deleted ids in order, and refuses requests that came through the proxy", async () => {
    const local = await startApp();
    try {
      const a = await local.makeUser("ed", PASSWORD);
      const c = await local.makeUser("flo", PASSWORD);
      local.app.users.delete(a);
      local.app.users.delete(c);
      const b = local.browser();
      const all = JSON.parse((await b.get("/internal/deleted?after=0")).text) as {
        deleted: { seq: number; id: string }[];
        last: number;
      };
      assert.deepEqual(
        all.deleted.map((d) => d.id),
        [a, c],
      );
      const rest = JSON.parse((await b.get(`/internal/deleted?after=${all.deleted[0]!.seq}`)).text) as {
        deleted: { id: string }[];
        last: number;
      };
      assert.deepEqual(
        rest.deleted.map((d) => d.id),
        [c],
      );
      assert.equal(rest.last, all.last);
      assert.equal((await b.get("/internal/deleted?after=0", { "x-forwarded-for": "203.0.113.9" })).status, 404);
    } finally {
      await local.close();
    }
  });

  test("/internal/email gives a confirmed account's email and name, and refuses requests that came through the proxy", async () => {
    const local = await startApp();
    try {
      const id = await local.makeUser("gus", PASSWORD);
      const user = local.app.users.byId(id)!;
      const b = local.browser();
      const found = await b.get(`/internal/email?id=${encodeURIComponent(id)}`);
      assert.equal(found.status, 200);
      assert.deepEqual(JSON.parse(found.text), { id, email: user.email, name: user.name });
      assert.equal((await b.get(`/internal/email?id=${id}`, { "x-forwarded-for": "203.0.113.9" })).status, 404);
      assert.equal((await b.get("/internal/email")).status, 400);
      const unknown = await b.get("/internal/email?id=nobody");
      assert.equal(unknown.status, 404);
      assert.deepEqual(JSON.parse(unknown.text), { error: "No such user", gone: true });
      local.app.users.delete(id);
      assert.equal((await b.get(`/internal/email?id=${id}`)).status, 404);
    } finally {
      await local.close();
    }
  });

  test("/internal/user-by-email finds a confirmed account by email, case ignored, and says whether its plan includes the module", async () => {
    const local = await startApp();
    try {
      const id = await local.makeUser("hana", PASSWORD, "free", "Hana@Example.com");
      const b = local.browser();
      const ask = (email: string, module: string, headers: Record<string, string> = {}) =>
        b.get(`/internal/user-by-email?email=${encodeURIComponent(email)}&module=${module}`, headers);
      const free = await ask("hana@example.COM", "studio");
      assert.equal(free.status, 200);
      assert.deepEqual(JSON.parse(free.text), { id, allowed: false });
      assert.deepEqual(JSON.parse((await ask(" hana@example.com ", "editor")).text), { id, allowed: true });
      local.app.users.setTier(id, "2");
      assert.deepEqual(JSON.parse((await ask("hana@example.com", "studio")).text), { id, allowed: true });
      assert.equal((await ask("hana@example.com", "studio", { "x-forwarded-for": "203.0.113.9" })).status, 404);
      assert.equal((await ask("hana@example.com", "nosuch")).status, 400);
      assert.equal((await b.get("/internal/user-by-email?module=studio")).status, 400);
      const unknown = await ask("nobody@example.com", "studio");
      assert.equal(unknown.status, 404);
      assert.deepEqual(JSON.parse(unknown.text), { error: "No such user", gone: true });
      local.app.users.create({
        username: "ivo",
        name: "Ivo",
        email: "ivo@example.com",
        passwordHash: "x",
        tier: "2",
        confirmed: false,
        country: "BR",
        currency: "BRL",
      });
      assert.equal((await ask("ivo@example.com", "studio")).status, 404);
    } finally {
      await local.close();
    }
  });

  test("/internal/user-lookup finds one confirmed account by exact username or email, never by part of one", async () => {
    const local = await startApp();
    try {
      const id = await local.makeUser("jona", PASSWORD, "free", "Jona@Example.com");
      const user = local.app.users.byId(id)!;
      const b = local.browser();
      const ask = (q: string, module: string, headers: Record<string, string> = {}) =>
        b.get(`/internal/user-lookup?q=${encodeURIComponent(q)}&module=${module}`, headers);
      const byName = await ask("JONA", "studio");
      assert.equal(byName.status, 200);
      assert.deepEqual(JSON.parse(byName.text), { id, username: "jona", name: user.name, allowed: false });
      assert.deepEqual(JSON.parse((await ask(" jona@example.COM ", "editor")).text), {
        id,
        username: "jona",
        name: user.name,
        allowed: true,
      });
      local.app.users.setTier(id, "2");
      assert.equal(JSON.parse((await ask("jona", "studio")).text).allowed, true);
      for (const part of ["jon", "jona%", "example.com", "@example.com"]) {
        const miss = await ask(part, "studio");
        assert.equal(miss.status, 404, part);
        assert.deepEqual(JSON.parse(miss.text), { error: "No such user", gone: true });
      }
      assert.equal((await ask("jona", "studio", { "x-forwarded-for": "203.0.113.9" })).status, 404);
      assert.equal((await ask("jona", "nosuch")).status, 400);
      assert.equal((await b.get("/internal/user-lookup?module=studio")).status, 400);
      local.app.users.create({
        username: "kai",
        name: "Kai",
        email: "kai@example.com",
        passwordHash: "x",
        tier: "2",
        confirmed: false,
        country: "BR",
        currency: "BRL",
      });
      assert.equal((await ask("kai", "studio")).status, 404);
      assert.equal((await ask("kai@example.com", "studio")).status, 404);
    } finally {
      await local.close();
    }
  });

  test("/internal/names gives the current username and name of the confirmed accounts asked for", async () => {
    const local = await startApp();
    try {
      const a = await local.makeUser("lea", PASSWORD);
      const c = await local.makeUser("max", PASSWORD);
      const b = local.browser();
      const ask = (ids: string[], headers: Record<string, string> = {}) =>
        b.get(`/internal/names?ids=${ids.map(encodeURIComponent).join(",")}`, headers);
      const both = JSON.parse((await ask([a, "nobody", c, a])).text) as { users: { id: string; username: string }[] };
      assert.deepEqual(
        both.users.map((u) => [u.id, u.username]),
        [
          [a, "lea"],
          [c, "max"],
        ],
      );
      assert.deepEqual(both.users[0], { id: a, username: "lea", name: local.app.users.byId(a)!.name });
      local.app.users.delete(c);
      assert.deepEqual(JSON.parse((await ask([c])).text), { users: [] });
      assert.deepEqual(JSON.parse((await b.get("/internal/names")).text), { users: [] });
      assert.equal((await ask([a], { "x-forwarded-for": "203.0.113.9" })).status, 404);
      const many = Array.from({ length: 201 }, (_, i) => `id-${i}`);
      assert.equal((await ask(many)).status, 400);
    } finally {
      await local.close();
    }
  });

  test("/healthz answers ok", async () => {
    assert.equal((await t.browser().get("/healthz")).text, "ok");
  });
});

describe("country", () => {
  test("registering needs a country from the list, and keeps the one chosen when something else is wrong", async () => {
    // Its own Heimdall: the shared one has used up this client's registrations for the hour.
    const own = await startApp();
    try {
      const b = own.browser();
      const fields = { username: "nadia", name: "Nadia", email: "nadia@example.com", password: PASSWORD };
      const none = await b.post("/register", fields);
      assert.equal(none.status, 400);
      assert.match(none.text, /Choose your country\./);
      const madeUp = await b.post("/register", { ...fields, country: "ZZ" });
      assert.equal(madeUp.status, 400);
      const short = await b.post("/register", { ...fields, country: "AR", password: "short" });
      assert.equal(short.status, 400);
      assert.match(short.text, /value="AR" selected/);
      assert.equal(own.app.users.byUsername("nadia"), null);
      assert.equal((await b.post("/register", { ...fields, country: "AR" })).status, 200);
      assert.equal(own.app.users.byUsername("nadia")?.country, "AR");
    } finally {
      await own.close();
    }
  });

  test("the Account page changes it, and Draupnir's form comes back to Draupnir", async () => {
    await t.makeUser("omar", PASSWORD, "free", undefined, null);
    const b = t.browser();
    await b.signIn("omar", PASSWORD);
    assert.match((await b.get("/account")).text, /Not given yet\./);
    const csrf = await b.csrf("/account");
    const bad = await b.post("/account/country", { csrf, back: "/account", country: "XX" });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /Choose a country from the list\./);
    const saved = await b.post("/account/country", { csrf, back: "/account", country: "US" });
    assert.equal(saved.location, "/account");
    assert.match((await b.get("/account")).text, /Your country is United States\./);
    assert.equal(t.app.users.byUsername("omar")?.country, "US");
    const fromDraupnir = await b.post("/account/country", { csrf, back: "/draupnir", country: "BR" });
    assert.equal(fromDraupnir.location, "/draupnir");
    const elsewhere = await b.post("/account/country", { csrf, back: "https://evil.example", country: "BR" });
    assert.equal(elsewhere.location, "/account");
  });
});
