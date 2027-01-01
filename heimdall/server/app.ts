// Every route of Heimdall. createApp() takes its settings and database as arguments, so the tests
// can run it against a throwaway database and a fake clock; index.ts gives it the real ones.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import {
  Billing,
  DEFAULT_TIME_ZONE,
  isCurrency,
  CURRENCY_LABELS,
  PAID_TIERS,
  money,
  isPaidTier,
  monthName,
  type Payment,
} from "./billing.ts";
import { countryName, isCountry } from "./countries.ts";
import {
  BodyTooLarge,
  readCookie,
  readForm,
  redirect,
  securityHeaders,
  sendFile,
  sendJson,
  sendPage,
  sendText,
} from "./http.ts";
import type { Html } from "./html.ts";
import type { Mail, Mailer } from "./mail.ts";
import type { ModuleEntry } from "./modules.ts";
import type { PayPal } from "./paypal.ts";
import { burnTime, hashPassword, needsRehash, verifyPassword } from "./password.ts";
import { Sessions, endsAt, type Session } from "./sessions.ts";
import { Settings } from "./settings.ts";
import { ASSETS, STOA_ASSETS, STOA_COUNTRIES, STOA_CSP, StoaAnswers, parseAnswers } from "./stoa.ts";
import { Limiter, clientKey } from "./throttle.ts";
import { TIER_LABELS, canOpen, higherTier, isPublicTier, isVisible } from "./tiers.ts";
import { CONFIRM_TTL_MS, EMAIL_CHANGE_TTL_MS, RESET_TTL_MS, Tokens, WELCOME_TTL_MS } from "./tokens.ts";
import { Users, emailProblem, nameProblem, passwordProblem, usernameProblem, type User } from "./users.ts";
import { accountPage, type AccountMessages } from "./views/account.ts";
import { adminPage, sudoPage, type AuditEntry, type NewUserValues } from "./views/admin.ts";
import {
  forgotPage,
  loginPage,
  messagePage,
  registerPage,
  resetPage,
  signedInPage,
  tokenActionPage,
  unconfirmedPage,
  type RegisterValues,
} from "./views/auth.ts";
import * as mails from "./views/emails.ts";
import { christmasSeason } from "./views/bifrost-look.ts";
import { stoaPage } from "./views/stoa.ts";
import { draupnirPage } from "./views/draupnir.ts";
import { appsPage, homePage, upgradePage } from "./views/home.ts";
import type { PageContext } from "./views/layout.ts";

// Kept from when this was Heimdall 2: renaming it would sign everyone out, and Axis 1's Heimdall
// used heimdall_sid on the same domain.
export const COOKIE_NAME = "heimdall2_sid";

export interface AppConfig {
  db: DatabaseSync;
  /** Where browsers reach Heimdall, e.g. https://heimdall.example.com. Forms must come from here. */
  publicUrl: string;
  /** Share the cookie with every subdomain of this (production). Empty: this host only. */
  cookieDomain?: string | undefined;
  /** Only send the cookie over HTTPS. */
  cookieSecure: boolean;
  /** Take the client's address from Caddy's X-Forwarded-For. */
  trustProxy: boolean;
  modules: ReadonlyMap<string, ModuleEntry>;
  mailer: Mailer;
  /** Where users write to about their plan. */
  supportEmail: string;
  /** PayPal for Draupnir, or null: payments off. */
  paypal?: PayPal | null | undefined;
  /** The time zone months and their 5th day are counted in. */
  billingTimeZone?: string | undefined;
  clock?: () => number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Notices for the signed-out pages, chosen by ?done=. Fixed texts, so a link can't make the page say anything else. */
const DONE_NOTICES: Readonly<Record<string, string>> = {
  confirmed: "Your email is confirmed. You can sign in now.",
  reset: "Your password is changed. Sign in with the new one.",
  "signed-out": "You're signed out.",
  "email-changed": "Your email is changed.",
};

/** Pages inside Heimdall that ?next= may name. */
const LOCAL_NEXT = new Set(["/", "/bifrost", "/upgrade", "/draupnir", "/account", "/admin", "/stoa"]);

/** How many ids /internal/names takes at once. */
const MAX_NAMES = 200;

interface Current {
  session: Session;
  user: User;
  token: string;
}

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  nonce: string;
  ip: string;
  /** What the limits count this client as (throttle.ts). */
  client: string;
  token: string | undefined;
  current: Current | null;
}

export function createApp(cfg: AppConfig) {
  const clock = cfg.clock ?? Date.now;
  const users = new Users(cfg.db, clock);
  const sessions = new Sessions(cfg.db, clock, cfg.billingTimeZone ?? DEFAULT_TIME_ZONE);
  const tokens = new Tokens(cfg.db, clock);
  const settings = new Settings(cfg.db);
  const stoa = new StoaAnswers(cfg.db);
  const billing = new Billing(cfg.db, clock, cfg.billingTimeZone ?? DEFAULT_TIME_ZONE);
  const paypal = cfg.paypal ?? null;
  const publicOrigin = new URL(cfg.publicUrl).origin;
  // A module's URL may have a path (a module in a folder of a shared site): pages and forms care
  // only about its origin.
  const moduleOrigins = [...new Set([...cfg.modules.values()].map((m) => new URL(m.url).origin))];

  // Sign-in (and the admin panel's password prompt): 5 failures per address, then 15 minutes' wait.
  const loginFailures = new Limiter(5, 15 * MINUTE, 15 * MINUTE, clock);
  // Emails asked for (registration, links sent again, forgotten passwords): per client and per address.
  const mailsPerIp = new Limiter(5, HOUR, HOUR, clock);
  const mailsPerAddress = new Limiter(1, 5 * MINUTE, 5 * MINUTE, clock);
  // Payments started in Draupnir: 10 an hour per user.
  const paymentsPerUser = new Limiter(10, HOUR, HOUR, clock);
  // Clients with a password check in progress: overlapping guesses can't slip past the limit.
  const inFlight = new Set<string>();
  // One message to show on the next page a session opens ("Saved."), after a redirect.
  const flashes = new Map<string, { text: string; at: number }>();

  // ---- Small helpers ------------------------------------------------------------------------

  function clientIp(req: IncomingMessage): string {
    if (cfg.trustProxy) {
      // Caddy appends the address it saw, so the last entry is the real client.
      const header = req.headers["x-forwarded-for"];
      const last = (Array.isArray(header) ? header.join(",") : header)?.split(",").pop()?.trim();
      if (last) return last;
    }
    return req.socket.remoteAddress ?? "unknown";
  }

  function sessionCookie(token: string, session: Session): string {
    return [
      `${COOKIE_NAME}=${token}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      // Without "Keep me signed in" the browser forgets it when closed. With it, the cookie lasts
      // as long as the session at most; the database ends the session sooner if it goes unused.
      ...(session.remember ? [`Max-Age=${Math.ceil((session.expiresAt - clock()) / 1000)}`] : []),
      ...(cfg.cookieDomain ? [`Domain=${cfg.cookieDomain}`] : []),
      ...(cfg.cookieSecure ? ["Secure"] : []),
    ].join("; ");
  }

  function clearCookie(): string {
    return [
      `${COOKIE_NAME}=`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Max-Age=0",
      ...(cfg.cookieDomain ? [`Domain=${cfg.cookieDomain}`] : []),
      ...(cfg.cookieSecure ? ["Secure"] : []),
    ].join("; ");
  }

  function page(ctx: Ctx, status: number, body: Html, headers: Record<string, string | string[]> = {}): void {
    sendPage(ctx.res, status, { ...securityHeaders(ctx.nonce, moduleOrigins), ...headers }, body);
  }

  /** The user with the plan in effect: the one an admin gave, or a higher one paid for in Draupnir. */
  function withPaidTier(user: User): User {
    if (user.tier === "admin") return user;
    const paid = billing.paidTier(user.id);
    const tier = paid ? higherTier(user.tier, paid) : user.tier;
    return tier === user.tier ? user : { ...user, tier, grantedTier: user.tier };
  }

  function pageCtx(ctx: Ctx): PageContext {
    return { nonce: ctx.nonce, user: ctx.current?.user, csrf: ctx.current?.session.csrf };
  }

  function signedInCtx(ctx: Ctx, cur: Current): PageContext & { user: User; csrf: string } {
    return { nonce: ctx.nonce, user: cur.user, csrf: cur.session.csrf };
  }

  /**
   * A form may only come from Heimdall's own pages. The cookie reaches every sibling subdomain, so
   * SameSite alone doesn't stop a page there from posting here; the Origin header does.
   */
  function sameOrigin(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    // Some browsers send "null" (a privacy setting); their Sec-Fetch-Site still says where the form came from.
    if (origin && origin !== "null") return origin === publicOrigin;
    return req.headers["sec-fetch-site"] === "same-origin";
  }

  function csrfOk(cur: Current, form: URLSearchParams): boolean {
    const given = Buffer.from(form.get("csrf") ?? "");
    const wanted = Buffer.from(cur.session.csrf);
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  }

  function refuseForm(ctx: Ctx): void {
    page(
      ctx,
      403,
      messagePage(pageCtx(ctx), "That form has expired", "Go back, reload the page and try again.", {
        kind: "error",
        link: { href: "/", label: "Go to the start" },
      }),
    );
  }

  /** A ?next= that may be followed: a page of Heimdall, or an address of an installed module. */
  function safeNext(next: string | null | undefined): string | undefined {
    if (!next) return undefined;
    if (LOCAL_NEXT.has(next)) return next;
    try {
      const url = new URL(next);
      return moduleOrigins.includes(url.origin) ? url.href : undefined;
    } catch {
      return undefined;
    }
  }

  /** The module an address belongs to: same origin, and the longest path that holds it. */
  function moduleAt(url: string): ModuleEntry | undefined {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return undefined;
    }
    let found: ModuleEntry | undefined;
    let foundPath = -1;
    for (const m of cfg.modules.values()) {
      const at = new URL(m.url);
      if (at.origin !== target.origin) continue;
      const path = at.pathname === "/" ? "" : at.pathname;
      const holds = path === "" || target.pathname === path || target.pathname.startsWith(`${path}/`);
      if (holds && path.length > foundPath) {
        found = m;
        foundPath = path.length;
      }
    }
    return found;
  }

  /** Where to send a signed-in user who asked for `next`: there, or to the plans if it's a module they can't open. */
  function allowedNext(user: User, next: string): string {
    const module = moduleAt(next);
    return module && !canOpen(user.tier, module.tier) ? upgradePath(module.key) : next;
  }

  const upgradePath = (key: string) => `/upgrade?module=${encodeURIComponent(key)}`;

  const link = (path: string, token: string) => `${publicOrigin}${path}?token=${encodeURIComponent(token)}`;

  /** Sends a mail. A failure is logged and reported as false; the caller tells the user. */
  async function send(mail: Mail): Promise<boolean> {
    try {
      await cfg.mailer.send(mail);
      return true;
    } catch (err) {
      console.error(`Could not send "${mail.subject}" to ${mail.to}:`, err instanceof Error ? err.message : err);
      return false;
    }
  }

  function audit(actor: string, action: string, target = "", detail = ""): void {
    cfg.db
      .prepare("INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)")
      .run(clock(), actor, action, target, detail);
    console.log(`Admin action by ${actor}: ${action}${target ? ` ${target}` : ""}${detail ? ` (${detail})` : ""}`);
  }

  function recentAudit(): AuditEntry[] {
    return cfg.db
      .prepare("SELECT at, actor, action, target, detail FROM audit ORDER BY id DESC LIMIT 50")
      .all() as unknown as AuditEntry[];
  }

  function setFlash(session: Session, text: string): void {
    flashes.set(session.id, { text, at: clock() });
  }

  function takeFlash(session: Session): string | undefined {
    const f = flashes.get(session.id);
    flashes.delete(session.id);
    return f?.text;
  }

  function visitCounts(userId: string): Record<string, number> {
    const rows = cfg.db.prepare("SELECT module, count FROM app_visits WHERE user_id = ?").all(userId) as {
      module: string;
      count: number;
    }[];
    return Object.fromEntries(rows.map((r) => [r.module, r.count]));
  }

  function recordVisit(userId: string, module: string): void {
    cfg.db
      .prepare(
        "INSERT INTO app_visits (user_id, module, count) VALUES (?, ?, 1) ON CONFLICT (user_id, module) DO UPDATE SET count = count + 1",
      )
      .run(userId, module);
  }

  function favoriteModules(userId: string): Set<string> {
    const rows = cfg.db.prepare("SELECT module FROM app_favorites WHERE user_id = ?").all(userId) as {
      module: string;
    }[];
    return new Set(rows.map((r) => r.module));
  }

  /** Checks a password, taking as long whether or not the account exists. */
  async function checkPassword(user: User | null, password: string): Promise<boolean> {
    if (!user?.passwordHash) {
      await burnTime(password);
      return false;
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (ok && needsRehash(user.passwordHash)) users.setPasswordHash(user.id, await hashPassword(password));
    return ok;
  }

  /** Runs a password check for this client, unless one is already running or it is locked out. */
  async function guarded<T>(client: string, fn: () => Promise<T>): Promise<T | "busy"> {
    if (inFlight.has(client)) return "busy";
    inFlight.add(client);
    try {
      return await fn();
    } finally {
      inFlight.delete(client);
    }
  }

  const waitText = (ms: number) => {
    const minutes = Math.ceil(ms / MINUTE);
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  };

  // ---- Signed out: sign in, register, confirm, forgotten password ---------------------------

  async function postLogin(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    if (!sameOrigin(ctx.req)) return refuseForm(ctx);
    const next = safeNext(form.get("next"));
    const login = (form.get("login") ?? "").trim();
    const password = form.get("password") ?? "";
    const remember = form.get("remember") === "1";
    const show = (status: number, o: Parameters<typeof loginPage>[1]) =>
      page(
        ctx,
        status,
        loginPage({ nonce: ctx.nonce }, { login, next, registerOpen: settings.registrationOpen(), ...o }),
      );

    const locked = loginFailures.retryAfter(ctx.client);
    if (locked > 0) return show(429, { lockedMs: locked });

    const user = users.byLogin(login);
    const ok = await guarded(ctx.client, () => checkPassword(user, password));
    if (ok === "busy") return show(429, { error: "A sign-in is already in progress. Please wait a moment." });
    if (!ok || !user) {
      const { remaining, blockedMs } = loginFailures.record(ctx.client);
      if (blockedMs > 0) {
        console.warn(`${ctx.ip} must wait ${blockedMs / MINUTE} minutes after failed sign-ins`);
        return show(429, { lockedMs: blockedMs });
      }
      return show(401, {
        error: `Wrong username or password. ${remaining} attempt${remaining === 1 ? "" : "s"} left before a 15-minute wait.`,
      });
    }
    loginFailures.clear(ctx.client);

    if (user.emailConfirmedAt === null) return page(ctx, 403, unconfirmedPage({ nonce: ctx.nonce }, login));

    sessions.end(ctx.token); // never keep a session id from before signing in
    const { token, session } = sessions.create(user.id, remember, String(ctx.req.headers["user-agent"] ?? ""), ctx.ip);
    console.log(`${user.username} signed in from ${ctx.ip}${remember ? " (kept signed in)" : ""}`);
    redirect(ctx.res, next ? allowedNext(user, next) : "/bifrost", { "Set-Cookie": sessionCookie(token, session) });
  }

  async function postLogout(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    const cur = ctx.current;
    if (cur) {
      // A stale tab of an earlier session can't sign out whoever is signed in now.
      if (!sameOrigin(ctx.req) || !csrfOk(cur, form)) return redirect(ctx.res, "/");
      sessions.end(cur.token);
      console.log(`${cur.user.username} signed out`);
    }
    redirect(ctx.res, "/?done=signed-out", { "Set-Cookie": clearCookie() });
  }

  /** Whether this client and address may ask for another email now. Counts the request if so. */
  function mailAllowed(client: string, address: string): boolean {
    if (mailsPerIp.retryAfter(client) > 0) return false;
    mailsPerIp.record(client);
    const key = address.toLowerCase();
    if (mailsPerAddress.retryAfter(key) > 0) return false;
    mailsPerAddress.record(key);
    return true;
  }

  /** What /register shows while an admin has registration closed. */
  function registrationClosed(ctx: Ctx, status: number): void {
    page(
      ctx,
      status,
      messagePage(
        { nonce: ctx.nonce },
        "Not accepting new users",
        "Heimdall is currently not accepting new users. If an admin invited you, they will create your account.",
        { link: { href: "/", label: "Go to sign in" } },
      ),
    );
  }

  function getRegister(ctx: Ctx): void {
    if (ctx.current) return redirect(ctx.res, "/");
    if (!settings.registrationOpen()) return registrationClosed(ctx, 200);
    page(ctx, 200, registerPage({ nonce: ctx.nonce }, { next: safeNext(ctx.url.searchParams.get("next")) }));
  }

  async function postRegister(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    if (!sameOrigin(ctx.req)) return refuseForm(ctx);
    if (!settings.registrationOpen()) return registrationClosed(ctx, 403);
    const next = safeNext(form.get("next"));
    const values: RegisterValues = {
      username: (form.get("username") ?? "").trim().toLowerCase(),
      name: (form.get("name") ?? "").trim(),
      email: (form.get("email") ?? "").trim(),
      country: form.get("country") ?? "",
    };
    const password = form.get("password") ?? "";
    const fail = (status: number, error: string) =>
      page(ctx, status, registerPage({ nonce: ctx.nonce }, { error, values, next }));
    const sent = () =>
      page(
        ctx,
        200,
        messagePage(
          { nonce: ctx.nonce },
          "Check your inbox",
          `We sent a link to ${values.email}. Open it within 24 hours to finish creating your account, then sign in.`,
          { kind: "ok", link: { href: next ? `/?next=${encodeURIComponent(next)}` : "/", label: "Go to sign in" } },
        ),
      );

    // Bots fill in every field, the hidden one too. They are told it worked.
    if (form.get("website")) {
      console.warn(`Registration from ${ctx.ip} ignored: the hidden field was filled in`);
      return sent();
    }
    if (mailsPerIp.retryAfter(ctx.client) > 0) {
      return fail(429, "Too many accounts asked for from your network. Please try again in an hour.");
    }

    const username = values.username!;
    const email = values.email!;
    const problem =
      usernameProblem(username) ??
      nameProblem(values.name!) ??
      emailProblem(email) ??
      (isCountry(values.country) ? null : "Choose your country.") ??
      passwordProblem(password, username);
    if (problem) return fail(400, problem);
    if (users.byUsername(username)) return fail(409, "That username is taken. Please choose another.");

    const existing = users.byEmail(email);
    if (existing) {
      // Same answer as for a new address, so nobody learns which addresses have accounts here.
      if (mailAllowed(ctx.client, email)) {
        if (existing.emailConfirmedAt === null) {
          const token = tokens.create(existing.id, "confirm", CONFIRM_TTL_MS);
          await send(mails.confirmMail(existing.email, existing.name, link("/confirm", token)));
        } else {
          await send(mails.alreadyRegisteredMail(existing.email, publicOrigin));
        }
      }
      return sent();
    }

    if (!mailAllowed(ctx.client, email)) {
      return fail(429, "Too many emails asked for. Please try again in a few minutes.");
    }
    let user: User;
    const passwordHash = await hashPassword(password);
    try {
      user = users.create({
        username,
        name: values.name!,
        email,
        passwordHash,
        tier: "free",
        confirmed: false,
        country: values.country!,
      });
    } catch (err) {
      if ((err as { code?: string }).code === "ERR_SQLITE_ERROR" && /UNIQUE/.test(String(err))) {
        return fail(409, "That username is taken. Please choose another.");
      }
      throw err;
    }
    console.log(`${user.username} registered from ${ctx.ip}`);
    const token = tokens.create(user.id, "confirm", CONFIRM_TTL_MS);
    if (!(await send(mails.confirmMail(user.email, user.name, link("/confirm", token))))) {
      return page(
        ctx,
        503,
        messagePage(
          { nonce: ctx.nonce },
          "The email didn't go out",
          "Your account is made, but we couldn't send the link to confirm it. Try to sign in in a few minutes and choose “Send the link again”.",
          { kind: "error", link: { href: "/", label: "Go to sign in" } },
        ),
      );
    }
    sent();
  }

  async function postResend(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    if (!sameOrigin(ctx.req)) return refuseForm(ctx);
    const login = (form.get("login") ?? "").trim();
    const user = users.byLogin(login);
    if (user && user.emailConfirmedAt === null && mailAllowed(ctx.client, user.email)) {
      const token = tokens.create(user.id, "confirm", CONFIRM_TTL_MS);
      await send(mails.confirmMail(user.email, user.name, link("/confirm", token)));
    }
    page(
      ctx,
      200,
      unconfirmedPage(
        { nonce: ctx.nonce },
        login,
        "If that account is waiting for confirmation, a new link is on its way.",
      ),
    );
  }

  function expiredLink(ctx: Ctx, what: string): void {
    page(
      ctx,
      410,
      messagePage(pageCtx(ctx), "This link no longer works", `It has expired or was already used. ${what}`, {
        kind: "error",
        link: { href: "/", label: "Go to the start" },
      }),
    );
  }

  function getConfirm(ctx: Ctx): void {
    const token = ctx.url.searchParams.get("token") ?? "";
    if (!tokens.peek(token, "confirm")) return expiredLink(ctx, "Sign in to get a new one.");
    page(
      ctx,
      200,
      tokenActionPage(pageCtx(ctx), {
        title: "Confirm your email",
        text: "One click to finish creating your account.",
        action: "/confirm",
        token,
        button: "Confirm my email",
      }),
    );
  }

  async function postConfirm(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    if (!sameOrigin(ctx.req)) return refuseForm(ctx);
    const used = tokens.consume(form.get("token") ?? "", "confirm");
    if (!used) return expiredLink(ctx, "Sign in to get a new one.");
    users.confirmEmail(used.userId);
    console.log(`${users.byId(used.userId)?.username} confirmed their email`);
    redirect(ctx.res, "/?done=confirmed");
  }

  async function postForgot(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    if (!sameOrigin(ctx.req)) return refuseForm(ctx);
    const email = (form.get("email") ?? "").trim();
    const problem = emailProblem(email);
    if (problem) return page(ctx, 400, forgotPage({ nonce: ctx.nonce }, { error: problem, email }));
    if (mailsPerIp.retryAfter(ctx.client) > 0) {
      return page(
        ctx,
        429,
        forgotPage({ nonce: ctx.nonce }, { error: "Too many requests. Try again in an hour.", email }),
      );
    }
    const user = users.byEmail(email);
    if (mailAllowed(ctx.client, email) && user) {
      const token = tokens.create(user.id, "reset", RESET_TTL_MS);
      await send(mails.resetMail(user.email, user.name, link("/reset", token)));
    }
    page(
      ctx,
      200,
      messagePage(
        { nonce: ctx.nonce },
        "Check your inbox",
        `If an account uses ${email}, a link to choose a new password is on its way. It works for one hour.`,
        { kind: "ok", link: { href: "/", label: "Back to sign in" } },
      ),
    );
  }

  function getReset(ctx: Ctx): void {
    const token = ctx.url.searchParams.get("token") ?? "";
    const found = tokens.peek(token, "reset");
    const user = found && users.byId(found.userId);
    if (!user) return expiredLink(ctx, "Ask for a new one with “Forgot your password?”.");
    page(ctx, 200, resetPage(pageCtx(ctx), { token, username: user.username }));
  }

  async function postReset(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    if (!sameOrigin(ctx.req)) return refuseForm(ctx);
    const token = form.get("token") ?? "";
    const found = tokens.peek(token, "reset");
    const user = found && users.byId(found.userId);
    if (!user) return expiredLink(ctx, "Ask for a new one with “Forgot your password?”.");
    const password = form.get("password") ?? "";
    const problem =
      password !== (form.get("confirm") ?? "")
        ? "The two passwords are different."
        : passwordProblem(password, user.username);
    if (problem) return page(ctx, 400, resetPage(pageCtx(ctx), { token, username: user.username, error: problem }));
    if (!tokens.consume(token, "reset")) return expiredLink(ctx, "Ask for a new one with “Forgot your password?”.");
    users.setPasswordHash(user.id, await hashPassword(password));
    users.confirmEmail(user.id); // following the link proved the address
    tokens.cancel(user.id, "email"); // maybe asked for by whoever the old password got away to
    const ended = sessions.endAllForUser(user.id);
    console.log(`${user.username} set a new password by email; ${ended} session(s) ended`);
    redirect(ctx.res, "/?done=reset", ctx.current?.user.id === user.id ? { "Set-Cookie": clearCookie() } : {});
  }

  // ---- Signed in: home, Bifrost, plans ---------------------------------------------------------

  /** The signed-in user, or a trip to the sign-in page that comes back here. */
  function requireUser(ctx: Ctx): Current | null {
    if (ctx.current) {
      sessions.touch(ctx.current.session);
      return ctx.current;
    }
    const back = ctx.url.pathname;
    redirect(ctx.res, LOCAL_NEXT.has(back) && back !== "/" ? `/?next=${encodeURIComponent(back)}` : "/");
    return null;
  }

  function getHome(ctx: Ctx): void {
    const next = safeNext(ctx.url.searchParams.get("next"));
    const cur = ctx.current;
    if (cur) {
      sessions.touch(cur.session);
      if (next) return redirect(ctx.res, allowedNext(cur.user, next));
      return page(
        ctx,
        200,
        homePage(
          signedInCtx(ctx, cur),
          cur.session,
          sessions.usageSummary(cur.user.id),
          billing.status(cur.user.id),
          paypal !== null,
          takeFlash(cur.session),
        ),
      );
    }
    const done = ctx.url.searchParams.get("done");
    page(
      ctx,
      200,
      loginPage(
        { nonce: ctx.nonce },
        {
          next,
          notice: done ? DONE_NOTICES[done] : undefined,
          lockedMs: loginFailures.retryAfter(ctx.client),
          registerOpen: settings.registrationOpen(),
        },
      ),
    );
  }

  function getLogin(ctx: Ctx): void {
    const next = safeNext(ctx.url.searchParams.get("next"));
    const cur = ctx.current;
    if (!cur) return getHome(ctx);
    page(ctx, 200, signedInPage(signedInCtx(ctx, cur), next ? allowedNext(cur.user, next) : "/bifrost"));
  }

  function getApps(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    page(
      ctx,
      200,
      appsPage(
        signedInCtx(ctx, cur),
        cfg.modules,
        visitCounts(cur.user.id),
        favoriteModules(cur.user.id),
        christmasSeason(clock()),
      ),
    );
  }

  /** Marks a module as a favorite (on=1) or no longer (on=0); favorites come first in Bifrost. */
  async function postAppFavorite(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const key = form.get("module") ?? "";
    const module = cfg.modules.get(key);
    if (!module || !isVisible(cur.user.tier, module.tier)) return notFound(ctx);
    if (form.get("on") === "1") {
      cfg.db.prepare("INSERT OR IGNORE INTO app_favorites (user_id, module) VALUES (?, ?)").run(cur.user.id, key);
    } else {
      cfg.db.prepare("DELETE FROM app_favorites WHERE user_id = ? AND module = ?").run(cur.user.id, key);
    }
    redirect(ctx.res, `/bifrost#app-${key}`);
  }

  function getAppGo(ctx: Ctx, key: string): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    const module = cfg.modules.get(key);
    if (!module || !isVisible(cur.user.tier, module.tier)) return notFound(ctx);
    if (!canOpen(cur.user.tier, module.tier)) return redirect(ctx.res, upgradePath(key));
    recordVisit(cur.user.id, key);
    redirect(ctx.res, module.url);
  }

  function getUpgrade(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    const asked = cfg.modules.get(ctx.url.searchParams.get("module") ?? "");
    // Only a module this user may see is named on the page.
    const wanted = asked && isVisible(cur.user.tier, asked.tier) ? asked : undefined;
    page(
      ctx,
      200,
      upgradePage(
        signedInCtx(ctx, cur),
        cfg.modules,
        cfg.supportEmail,
        christmasSeason(clock()),
        paypal !== null,
        wanted,
      ),
    );
  }

  // ---- Signed in: Draupnir, where plans are paid for ------------------------------------------

  function getDraupnir(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    // Back from PayPal with "Cancel": that order will never be paid.
    if (ctx.url.searchParams.has("cancelled")) {
      const p = billing.byOrder(ctx.url.searchParams.get("token") ?? "");
      if (p?.userId === cur.user.id && billing.end(p.id, "expired")) {
        setFlash(cur.session, "The payment was cancelled. Nothing was charged.");
      }
      return redirect(ctx.res, "/draupnir");
    }
    const flash = takeFlash(cur.session);
    const isError = flash?.startsWith("!");
    const currency = cur.user.country && isCurrency(cur.user.currency) ? cur.user.currency : null;
    const quotes = currency
      ? (Object.fromEntries(PAID_TIERS.map((t) => [t, billing.quote(cur.user.id, t, currency)])) as NonNullable<
          Parameters<typeof draupnirPage>[1]["quotes"]
        >)
      : null;
    const body = draupnirPage(signedInCtx(ctx, cur), {
      status: billing.status(cur.user.id),
      granted: cur.user.grantedTier ?? cur.user.tier,
      currency,
      quotes,
      modules: cfg.modules,
      history: billing.history(cur.user.id),
      paymentsOpen: paypal !== null,
      supportEmail: cfg.supportEmail,
      christmas: christmasSeason(clock()),
      ...(isError ? { error: flash!.slice(1) } : { notice: flash }),
    });
    // Its forms lead on to PayPal's site, which the page's form-action must allow.
    page(ctx, 200, body, paypal ? securityHeaders(ctx.nonce, [...moduleOrigins, paypal.webOrigin]) : {});
  }

  async function postDraupnirPay(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const back = (message: string) => {
      setFlash(cur.session, message);
      redirect(ctx.res, "/draupnir");
    };
    if (!paypal) return back("!Payments aren't open yet.");
    const tier = form.get("tier");
    if (!isPaidTier(tier)) return back("!Choose Tier 1, Tier 2 or Tier 3.");
    const granted = cur.user.grantedTier ?? cur.user.tier;
    if (granted === "admin") return back("!As an admin you have every module already.");
    if (canOpen(granted, tier))
      return back(`!An admin gave you ${TIER_LABELS[granted]}, which includes ${TIER_LABELS[tier]}.`);
    if (!cur.user.country) return back("!Give your country first.");
    if (!isCurrency(cur.user.currency)) return back("!Choose the currency you pay in first.");
    const quote = billing.quote(cur.user.id, tier, cur.user.currency);
    if (quote.cents === 0) return back(`!There is nothing to pay for ${TIER_LABELS[tier]} now.`);
    if (form.get("cents") !== String(quote.cents) || form.get("currency") !== quote.currency) {
      return back(
        "!The price changed since the page was opened (a month began, your currency changed, or a payment went through). Check it and try again.",
      );
    }
    if (paymentsPerUser.retryAfter(cur.user.id) > 0)
      return back("!Too many payments started. Please try again in an hour.");
    paymentsPerUser.record(cur.user.id);

    const payment = billing.start(cur.user.id, quote);
    const months = payment.months.map(monthName).join(", ");
    let order: { id: string; approveUrl: string };
    try {
      order = await paypal.createOrder({
        paymentId: payment.id,
        cents: payment.cents,
        currency: payment.currency,
        description: `Axis ${TIER_LABELS[tier]}: ${months}`,
        returnUrl: `${publicOrigin}/draupnir/return`,
        cancelUrl: `${publicOrigin}/draupnir?cancelled=1`,
      });
    } catch (err) {
      billing.end(payment.id, "failed");
      console.error(`PayPal order for ${cur.user.username} failed:`, err instanceof Error ? err.message : err);
      return back("!PayPal didn't answer. Nothing was charged. Please try again in a few minutes.");
    }
    billing.attachOrder(payment.id, order.id);
    console.log(
      `${cur.user.username} is paying ${money(payment.cents, payment.currency)} for ${TIER_LABELS[tier]} (${months})`,
    );
    redirect(ctx.res, order.approveUrl);
  }

  /** PayPal sends the browser here after the buyer approved: the money is taken now. */
  async function getDraupnirReturn(ctx: Ctx): Promise<void> {
    const payment = billing.byOrder(ctx.url.searchParams.get("token") ?? "");
    if (!payment || !paypal) {
      return page(
        ctx,
        404,
        messagePage(pageCtx(ctx), "Payment not found", "Open Draupnir to see your payments.", {
          kind: "error",
          link: { href: "/draupnir", label: "Open Draupnir" },
        }),
      );
    }
    const result = await settle(payment);
    const cur = ctx.current;
    // Signed out meanwhile, or another account: the payment still counts for whoever made it.
    if (cur?.user.id !== payment.userId) return redirect(ctx.res, "/?next=/draupnir");
    const months = payment.months.map(monthName).join(" and ");
    const messages: Record<Settled, string> = {
      captured: `Thank you! ${TIER_LABELS[payment.tier]} is paid for ${months}.`,
      paid: `!${TIER_LABELS[payment.tier]} was already paid for ${months}, by another payment, so this one wasn't taken. Nothing was charged for it.`,
      repriced: `!Another payment went through for ${months} since this one was started, so this one wasn't taken and nothing was charged for it. Check the new price and pay again.`,
      pending: "PayPal is still working on your payment. It shows here as paid once it goes through.",
      expired: "!The payment wasn't finished. Nothing was charged.",
      failed: `!The payment didn't go through. If PayPal charged you anyway, write to ${cfg.supportEmail}.`,
    };
    setFlash(cur.session, messages[result]);
    redirect(ctx.res, "/draupnir");
  }

  /**
   * What became of a payment. Besides its status: "paid" and "repriced" when it wasn't taken because
   * another payment for its months went through first (its months were paid, or now cost another amount).
   */
  type Settled = Payment["status"] | "paid" | "repriced";

  /** Each user's payments are settled one at a time, so two can't both be taken for the same months. */
  const settlingFor = new Map<string, Promise<unknown>>();

  /**
   * Asks PayPal to capture a pending payment and records what happened. Safe to repeat and to run
   * twice at once: PayPal answers a repeated capture the same way, a payment counts only once, and a
   * user's payments wait for each other.
   */
  function settle(payment: Payment): Promise<Settled> {
    const userId = payment.userId;
    const run = (settlingFor.get(userId) ?? Promise.resolve()).then(() =>
      settleNow(billing.byId(payment.id) ?? payment),
    );
    const done = run.catch(() => undefined);
    settlingFor.set(userId, done);
    void done.then(() => {
      if (settlingFor.get(userId) === done) settlingFor.delete(userId);
    });
    return run;
  }

  async function settleNow(payment: Payment): Promise<Settled> {
    if (payment.status !== "pending" || !payment.paypalOrderId || !paypal) return payment.status;
    const who = users.byId(payment.userId)?.username ?? payment.userId;
    // Another payment for these months went through since this one was started (a second tab): taking
    // this one would charge twice. PayPal takes nothing until it is captured, so it is left uncaptured,
    // unless an earlier try did capture it and PayPal's answer was lost: then it is recorded, for a refund.
    const owed = billing.stillOwed(payment);
    if (owed !== payment.cents) {
      let standing;
      try {
        standing = await paypal.order(payment.paypalOrderId);
      } catch (err) {
        console.error(`Could not ask PayPal about ${who}'s payment:`, err instanceof Error ? err.message : err);
        return "pending";
      }
      if (standing.state === "waiting" && standing.for === "clearing") return "pending";
      if (standing.state === "completed") {
        if (billing.record(payment.id)) {
          const detail = `${money(payment.cents, payment.currency)} for ${TIER_LABELS[payment.tier]}, ${payment.months.join(" ")}, after another payment for those months; order ${payment.paypalOrderId}. Refund it in PayPal.`;
          audit(who, "paid twice", who, detail);
          console.error(`${who} paid twice: ${detail}`);
        }
        return "captured";
      }
      if (billing.end(payment.id, "expired")) {
        const detail = `${TIER_LABELS[payment.tier]}, ${payment.months.join(" ")}, ${money(payment.cents, payment.currency)}; another payment came first; order ${payment.paypalOrderId}`;
        audit(who, "payment not taken", who, detail);
        console.log(`Payment of ${who} not taken: ${detail}`);
      }
      return owed === 0 ? "paid" : "repriced";
    }
    let result;
    try {
      result = await paypal.capture(payment.paypalOrderId, payment.id);
    } catch (err) {
      console.error(`Could not ask PayPal about ${who}'s payment:`, err instanceof Error ? err.message : err);
      return "pending";
    }
    if (result.state === "completed") {
      if (result.currency !== payment.currency || result.cents !== payment.cents) {
        billing.end(payment.id, "failed");
        const detail = `PayPal took ${result.cents / 100} ${result.currency}, expected ${money(payment.cents, payment.currency)}; order ${payment.paypalOrderId}`;
        audit(who, "payment not counted", who, detail);
        console.error(`Payment of ${who} not counted: ${detail}`);
        return "failed";
      }
      if (billing.record(payment.id)) {
        audit(
          who,
          "paid",
          who,
          `${TIER_LABELS[payment.tier]}, ${payment.months.join(" ")}, ${money(payment.cents, payment.currency)}`,
        );
      }
      return billing.byId(payment.id)?.status ?? "captured";
    }
    if (result.state === "failed") {
      if (billing.end(payment.id, "failed")) audit(who, "payment failed", who, result.reason);
      return "failed";
    }
    // Never approved: PayPal drops such orders after a few hours.
    if (result.for === "approval" && clock() - payment.createdAt > 3 * HOUR) {
      billing.end(payment.id, "expired");
      return "expired";
    }
    return "pending";
  }

  let settling: Promise<void> | null = null;

  /** Settles every payment PayPal may still be working on. The sweep runs it. */
  function settlePending(): Promise<void> {
    settling ??= (async () => {
      try {
        billing.failOrderless(HOUR);
        for (const p of billing.pending()) await settle(p);
      } finally {
        settling = null;
      }
    })();
    return settling;
  }

  // ---- Signed in: the account page ----------------------------------------------------------

  function showAccount(ctx: Ctx, cur: Current, status: number, m: AccountMessages): void {
    page(
      ctx,
      status,
      accountPage(signedInCtx(ctx, cur), cur.session, sessions.forUser(cur.user.id), stoa.has(cur.user.id), m),
    );
  }

  function getAccount(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    showAccount(ctx, cur, 200, { notice: takeFlash(cur.session) });
  }

  // ---- Stoa -----------------------------------------------------------------------------------

  function getStoa(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    page(
      ctx,
      200,
      stoaPage({
        user: cur.user,
        csrf: cur.session.csrf,
        answers: stoa.get(cur.user.id),
        countries: STOA_COUNTRIES,
        change: ctx.url.searchParams.get("change") === "1",
        axis: sessions.activeTotal(cur.user.id),
      }),
      { "Content-Security-Policy": STOA_CSP },
    );
  }

  /** Keeps the answers. Stoa's script sends them, and only needs to know whether it worked. */
  async function postStoaAnswers(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const answers = parseAnswers(got.form.get("answers") ?? "", clock());
    if (!answers) return sendText(ctx.res, 400, "Those are not Stoa's answers");
    stoa.save(got.cur.user.id, answers);
    sendText(ctx.res, 200, "ok");
  }

  async function postStoaForget(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    stoa.forget(got.cur.user.id);
    setFlash(got.cur.session, "Your answers for Stoa are deleted.");
    redirect(ctx.res, "/account");
  }

  /** Reads a signed-in form: refused unless it comes from this session's own page. */
  async function signedInForm(ctx: Ctx): Promise<{ cur: Current; form: URLSearchParams } | null> {
    const form = await readForm(ctx.req);
    const cur = ctx.current;
    if (!cur) {
      redirect(ctx.res, "/");
      return null;
    }
    if (!sameOrigin(ctx.req) || !csrfOk(cur, form)) {
      refuseForm(ctx);
      return null;
    }
    sessions.touch(cur.session);
    return { cur, form };
  }

  async function postAccountName(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const name = (form.get("name") ?? "").trim();
    const problem = nameProblem(name);
    if (problem) return showAccount(ctx, cur, 400, { error: { section: "name", message: problem } });
    users.setName(cur.user.id, name);
    setFlash(cur.session, "Your name is saved.");
    redirect(ctx.res, "/account");
  }

  async function postAccountEmail(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const email = (form.get("email") ?? "").trim();
    const fail = (status: number, message: string) =>
      showAccount(ctx, cur, status, { error: { section: "email", message } });
    const problem = emailProblem(email);
    if (problem) return fail(400, problem);
    if (email.toLowerCase() === cur.user.email.toLowerCase()) return fail(400, "That is already your email.");
    if (loginFailures.retryAfter(ctx.client) > 0) return fail(429, "Too many wrong passwords. Please wait 15 minutes.");
    const ok = await guarded(ctx.client, () => checkPassword(cur.user, form.get("password") ?? ""));
    if (ok !== true) {
      loginFailures.record(ctx.client);
      return fail(401, "The password is wrong.");
    }
    if (!mailAllowed(ctx.client, email))
      return fail(429, "Too many emails asked for. Please try again in a few minutes.");
    if (users.byEmail(email)) {
      await send(mails.emailInUseMail(email));
    } else {
      const token = tokens.create(cur.user.id, "email", EMAIL_CHANGE_TTL_MS, email);
      if (!(await send(mails.emailChangeMail(email, cur.user.name, link("/email-change", token))))) {
        return fail(503, "We couldn't send the email. Please try again later.");
      }
      await send(mails.emailChangeNoticeMail(cur.user.email, cur.user.name, email));
    }
    setFlash(cur.session, `We sent a link to ${email}. Your email changes when you open it.`);
    redirect(ctx.res, "/account");
  }

  function getEmailChange(ctx: Ctx): void {
    const token = ctx.url.searchParams.get("token") ?? "";
    const found = tokens.peek(token, "email");
    if (!found) return expiredLink(ctx, "Ask for a new one on the Account page.");
    page(
      ctx,
      200,
      tokenActionPage(pageCtx(ctx), {
        title: "Confirm your new email",
        text: `Use ${found.newEmail} for your Axis account from now on.`,
        action: "/email-change",
        token,
        button: "Use this email",
      }),
    );
  }

  async function postEmailChange(ctx: Ctx): Promise<void> {
    const form = await readForm(ctx.req);
    if (!sameOrigin(ctx.req)) return refuseForm(ctx);
    const used = tokens.consume(form.get("token") ?? "", "email");
    if (!used?.newEmail) return expiredLink(ctx, "Ask for a new one on the Account page.");
    if (users.byEmail(used.newEmail)) {
      return page(
        ctx,
        409,
        messagePage(pageCtx(ctx), "Email not changed", "That address belongs to another account now.", {
          kind: "error",
        }),
      );
    }
    users.setEmail(used.userId, used.newEmail);
    tokens.cancel(used.userId, "reset"); // sent to the old address
    console.log(`${users.byId(used.userId)?.username} changed their email`);
    if (ctx.current?.user.id === used.userId) {
      setFlash(ctx.current.session, "Your email is changed.");
      return redirect(ctx.res, "/account");
    }
    redirect(ctx.res, "/?done=email-changed");
  }

  async function postAccountCountry(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const back = form.get("back") === "/draupnir" ? "/draupnir" : "/account";
    const country = form.get("country");
    if (!isCountry(country)) {
      if (back === "/account") {
        return showAccount(ctx, cur, 400, {
          error: { section: "country", message: "Choose a country from the list." },
        });
      }
      setFlash(cur.session, "!Choose a country from the list.");
      return redirect(ctx.res, back);
    }
    if (country !== cur.user.country) {
      users.setCountry(cur.user.id, country);
      console.log(`${cur.user.username} set their country to ${country}`);
    }
    setFlash(cur.session, `Your country is ${countryName(country)}.`);
    redirect(ctx.res, back);
  }

  async function postAccountCurrency(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const back = form.get("back") === "/draupnir" ? "/draupnir" : "/account";
    const currency = form.get("currency");
    if (!isCurrency(currency)) {
      if (back === "/account") {
        return showAccount(ctx, cur, 400, {
          error: { section: "currency", message: "Choose reais or US dollars." },
        });
      }
      setFlash(cur.session, "!Choose reais or US dollars.");
      return redirect(ctx.res, back);
    }
    if (currency !== cur.user.currency) {
      users.setCurrency(cur.user.id, currency);
      console.log(`${cur.user.username} chose to pay in ${currency}`);
    }
    setFlash(cur.session, `You pay in ${CURRENCY_LABELS[currency]}.`);
    redirect(ctx.res, back);
  }

  async function postAccountPassword(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const fail = (status: number, message: string) =>
      showAccount(ctx, cur, status, { error: { section: "password", message } });
    const password = form.get("password") ?? "";
    if (password !== (form.get("confirm") ?? "")) return fail(400, "The two new passwords are different.");
    const problem = passwordProblem(password, cur.user.username);
    if (problem) return fail(400, problem);
    if (loginFailures.retryAfter(ctx.client) > 0) return fail(429, "Too many wrong passwords. Please wait 15 minutes.");
    const ok = await guarded(ctx.client, () => checkPassword(cur.user, form.get("current") ?? ""));
    if (ok !== true) {
      loginFailures.record(ctx.client);
      return fail(401, "The current password is wrong.");
    }
    users.setPasswordHash(cur.user.id, await hashPassword(password));
    // Links asked for before the change may be someone else's doing.
    const cancelled = tokens.cancel(cur.user.id, "email");
    tokens.cancel(cur.user.id, "reset");
    const ended = sessions.endAllForUser(cur.user.id, cur.session.id);
    console.log(`${cur.user.username} changed their password; ${ended} other session(s) ended`);
    setFlash(
      cur.session,
      `Your password is changed.${ended > 0 ? ` ${ended} other device${ended === 1 ? " was" : "s were"} signed out.` : ""}${cancelled > 0 ? " The email change that was waiting is cancelled." : ""}`,
    );
    redirect(ctx.res, "/account");
  }

  async function postEndSession(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const id = form.get("session") ?? "";
    if (id !== cur.session.id && sessions.endById(cur.user.id, id)) setFlash(cur.session, "That device is signed out.");
    redirect(ctx.res, "/account");
  }

  async function postEndOtherSessions(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur } = got;
    const ended = sessions.endAllForUser(cur.user.id, cur.session.id);
    setFlash(cur.session, `${ended} other device${ended === 1 ? " is" : "s are"} signed out.`);
    redirect(ctx.res, "/account");
  }

  // ---- The admin panel ----------------------------------------------------------------------

  /** The signed-in admin, or a 404 for anyone else: the panel isn't named to non-admins. */
  function asAdmin(ctx: Ctx, cur: Current | null): cur is Current {
    if (cur?.user.tier === "admin") return true;
    notFound(ctx);
    return false;
  }

  function showAdmin(
    ctx: Ctx,
    cur: Current,
    status: number,
    o: { notice?: string | undefined; error?: string | undefined; values?: NewUserValues | undefined } = {},
  ): void {
    const search = (ctx.url.searchParams.get("q") ?? "").trim().slice(0, 100);
    page(
      ctx,
      status,
      adminPage(signedInCtx(ctx, cur), {
        users: users.list(search),
        search,
        audit: recentAudit(),
        registrationOpen: settings.registrationOpen(),
        paid: billing.latestForAll(),
        ...o,
      }),
    );
  }

  function getAdmin(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur || !asAdmin(ctx, cur)) return;
    if (!sessions.inSudo(cur.session)) return page(ctx, 200, sudoPage(signedInCtx(ctx, cur)));
    const flash = takeFlash(cur.session);
    const isError = flash?.startsWith("!");
    showAdmin(ctx, cur, 200, isError ? { error: flash!.slice(1) } : { notice: flash });
  }

  async function postSudo(ctx: Ctx): Promise<void> {
    const got = await signedInForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    if (!asAdmin(ctx, cur)) return;
    const locked = loginFailures.retryAfter(ctx.client);
    if (locked > 0) {
      return page(
        ctx,
        429,
        sudoPage(signedInCtx(ctx, cur), `Too many wrong passwords. Try again in ${waitText(locked)}.`),
      );
    }
    const ok = await guarded(ctx.client, () => checkPassword(cur.user, form.get("password") ?? ""));
    if (ok !== true) {
      loginFailures.record(ctx.client);
      return page(ctx, 401, sudoPage(signedInCtx(ctx, cur), "The password is wrong."));
    }
    loginFailures.clear(ctx.client);
    sessions.grantSudo(cur.session);
    redirect(ctx.res, "/admin");
  }

  /** A form of the admin panel: from this session's page, by an admin who entered their password lately. */
  async function adminForm(ctx: Ctx): Promise<{ cur: Current; form: URLSearchParams; target: User | null } | null> {
    const got = await signedInForm(ctx);
    if (!got) return null;
    const { cur, form } = got;
    if (!asAdmin(ctx, cur)) return null;
    if (!sessions.inSudo(cur.session)) {
      redirect(ctx.res, "/admin");
      return null;
    }
    const target = users.byId(form.get("user") ?? "");
    return { cur, form, target };
  }

  /** Back to the panel, with a message ("!" first for an error). */
  function backToAdmin(ctx: Ctx, cur: Current, message: string): void {
    setFlash(cur.session, message);
    redirect(ctx.res, "/admin");
  }

  async function postAdminCreate(ctx: Ctx): Promise<void> {
    const got = await adminForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const values: NewUserValues = {
      username: (form.get("username") ?? "").trim().toLowerCase(),
      name: (form.get("name") ?? "").trim(),
      email: (form.get("email") ?? "").trim(),
      tier: form.get("tier") ?? "",
      country: form.get("country") ?? "",
    };
    const fail = (error: string) => showAdmin(ctx, cur, 400, { error, values });
    const tier = values.tier;
    if (!isPublicTier(tier))
      return fail("Choose Free, Tier 1, Tier 2 or Tier 3. Admins are made with the server command.");
    const problem =
      usernameProblem(values.username!, { allowReserved: true }) ??
      nameProblem(values.name!) ??
      emailProblem(values.email!) ??
      (isCountry(values.country) ? null : "Choose the user's country.");
    if (problem) return fail(problem);
    if (users.byUsername(values.username!)) return fail("That username is taken.");
    if (users.byEmail(values.email!)) return fail("That email already belongs to an account.");
    const user = users.create({
      username: values.username!,
      name: values.name!,
      email: values.email!,
      passwordHash: null,
      tier,
      confirmed: true,
      country: values.country!,
    });
    audit(cur.user.username, "created user", user.username, TIER_LABELS[tier]);
    const token = tokens.create(user.id, "reset", WELCOME_TTL_MS);
    const mailed = await send(mails.welcomeMail(user.email, user.name, user.username, link("/reset", token)));
    backToAdmin(
      ctx,
      cur,
      mailed
        ? `${user.username} is created. They got an email to choose their password.`
        : `!${user.username} is created, but the email didn't go out. Use “Send password link” on their row later.`,
    );
  }

  async function postAdminRegistration(ctx: Ctx): Promise<void> {
    const got = await adminForm(ctx);
    if (!got) return;
    const { cur, form } = got;
    const open = form.get("open") === "1";
    if (open !== settings.registrationOpen()) {
      settings.setRegistrationOpen(open);
      audit(cur.user.username, open ? "opened registration" : "closed registration");
    }
    backToAdmin(ctx, cur, open ? "Registration is open: anyone can create a Free account." : "Registration is closed.");
  }

  async function postAdminTier(ctx: Ctx): Promise<void> {
    const got = await adminForm(ctx);
    if (!got) return;
    const { cur, form, target } = got;
    const tier = form.get("tier");
    if (!target) return backToAdmin(ctx, cur, "!That user no longer exists.");
    if (target.tier === "admin")
      return backToAdmin(ctx, cur, "!An admin's tier is changed only with the server command.");
    if (!isPublicTier(tier)) return backToAdmin(ctx, cur, "!Choose Free, Tier 1, Tier 2 or Tier 3.");
    if (tier !== target.tier) {
      users.setTier(target.id, tier);
      audit(cur.user.username, "changed plan", target.username, `${TIER_LABELS[target.tier]} → ${TIER_LABELS[tier]}`);
    }
    backToAdmin(ctx, cur, `${target.username} is on ${TIER_LABELS[tier]}.`);
  }

  async function postAdminDelete(ctx: Ctx): Promise<void> {
    const got = await adminForm(ctx);
    if (!got) return;
    const { cur, form, target } = got;
    if (!target) return backToAdmin(ctx, cur, "!That user no longer exists.");
    if (target.id === cur.user.id) return backToAdmin(ctx, cur, "!You can't delete your own account here.");
    if (target.tier === "admin") return backToAdmin(ctx, cur, "!Admins can't be deleted here. Use the server command.");
    if ((form.get("confirm") ?? "").trim().toLowerCase() !== target.username) {
      return backToAdmin(ctx, cur, `!Not deleted: type ${target.username} exactly to confirm.`);
    }
    users.delete(target.id);
    audit(cur.user.username, "deleted user", target.username, target.email);
    backToAdmin(ctx, cur, `${target.username} is deleted.`);
  }

  async function postAdminSignOut(ctx: Ctx): Promise<void> {
    const got = await adminForm(ctx);
    if (!got) return;
    const { cur, target } = got;
    if (!target) return backToAdmin(ctx, cur, "!That user no longer exists.");
    // Signing yourself out everywhere keeps this session, so the panel stays open.
    const ended = sessions.endAllForUser(target.id, target.id === cur.user.id ? cur.session.id : undefined);
    audit(cur.user.username, "signed out everywhere", target.username, `${ended} session(s)`);
    backToAdmin(ctx, cur, `${target.username} is signed out of ${ended} session${ended === 1 ? "" : "s"}.`);
  }

  async function postAdminReset(ctx: Ctx): Promise<void> {
    const got = await adminForm(ctx);
    if (!got) return;
    const { cur, target } = got;
    if (!target) return backToAdmin(ctx, cur, "!That user no longer exists.");
    const welcome = target.passwordHash === null;
    const token = tokens.create(target.id, "reset", welcome ? WELCOME_TTL_MS : RESET_TTL_MS);
    const resetLink = link("/reset", token);
    const mailed = await send(
      welcome
        ? mails.welcomeMail(target.email, target.name, target.username, resetLink)
        : mails.resetMail(target.email, target.name, resetLink),
    );
    audit(cur.user.username, "sent password link", target.username);
    backToAdmin(ctx, cur, mailed ? `A password link is on its way to ${target.email}.` : "!The email didn't go out.");
  }

  // ---- For the modules ----------------------------------------------------------------------

  /**
   * A module's server forwards the browser's Cookie header here on every request. 200 with the
   * user if they may use the module, 401 if nobody is signed in, 403 if their tier doesn't include
   * it. Only a 200 counts as use of the session. A name Heimdall doesn't know is a 400, as on the
   * /internal lookups: a module set up wrong, not a user without access.
   */
  function getWhoami(ctx: Ctx): void {
    const key = ctx.url.searchParams.get("module");
    if (!key) return sendJson(ctx.res, 400, { error: "Say which module is asking: /whoami?module=<name>" });
    const module = cfg.modules.get(key);
    if (!module) return sendJson(ctx.res, 400, { error: `No such module: ${key}`, module: key });
    const cur = ctx.current;
    if (!cur) return sendJson(ctx.res, 401, { error: "Not signed in" });
    if (!canOpen(cur.user.tier, module.tier)) {
      return sendJson(ctx.res, 403, { error: "No access", noAccess: true, module: key });
    }
    sessions.touch(cur.session);
    sendJson(ctx.res, 200, {
      id: cur.user.id,
      username: cur.user.username,
      name: cur.user.name,
      tier: cur.user.tier,
      tierLabel: TIER_LABELS[cur.user.tier],
      expiresAt: endsAt(cur.session),
    });
  }

  /**
   * The users deleted after ?after=<seq>, for modules to delete their data. Only for the modules'
   * servers on this machine: a request that came through Caddy (it adds X-Forwarded-For) or from
   * elsewhere gets a 404.
   */
  function getDeleted(ctx: Ctx): void {
    if (!fromThisMachine(ctx)) return notFound(ctx);
    const after = Number(ctx.url.searchParams.get("after") ?? 0);
    if (!Number.isSafeInteger(after) || after < 0)
      return sendJson(ctx.res, 400, { error: "after must be a number ≥ 0" });
    const deleted = users.deletedSince(after);
    sendJson(ctx.res, 200, { deleted, last: deleted.at(-1)?.seq ?? after });
  }

  /**
   * The email address and name of a confirmed account, for a module that mails its user on its
   * own (Hermod), looked up when it sends, since modules never store emails. Only for the
   * modules' servers on this machine, like /internal/deleted. Ids are random, so nobody can walk
   * through them. 404 { gone: true } for an account that doesn't exist (any more) or whose email
   * isn't confirmed.
   */
  function getEmail(ctx: Ctx): void {
    if (!fromThisMachine(ctx)) return notFound(ctx);
    const id = ctx.url.searchParams.get("id") ?? "";
    if (!id) return sendJson(ctx.res, 400, { error: "id is needed" });
    const user = users.byId(id);
    if (!user || user.emailConfirmedAt === null) return sendJson(ctx.res, 404, { error: "No such user", gone: true });
    sendJson(ctx.res, 200, { id: user.id, email: user.email, name: user.name });
  }

  /**
   * Which confirmed account has this email address (case ignored), and whether its plan includes
   * ?module=, for a module that takes mail from its users (Atman's gtd@ address). Only for the
   * modules' servers on this machine, like /internal/email. 404 { gone: true } when no confirmed
   * account has it.
   */
  function getUserByEmail(ctx: Ctx): void {
    if (!fromThisMachine(ctx)) return notFound(ctx);
    const email = (ctx.url.searchParams.get("email") ?? "").trim();
    const key = ctx.url.searchParams.get("module") ?? "";
    if (!email || !key) return sendJson(ctx.res, 400, { error: "email and module are needed" });
    const module = cfg.modules.get(key);
    if (!module) return sendJson(ctx.res, 400, { error: "No such module" });
    const user = users.byEmail(email);
    if (!user || user.emailConfirmedAt === null) return sendJson(ctx.res, 404, { error: "No such user", gone: true });
    sendJson(ctx.res, 200, { id: user.id, allowed: canOpen(user.tier, module.tier) });
  }

  /**
   * The confirmed account with exactly this username (case ignored), or this email address when
   * ?q= has an "@", and whether its plan includes ?module=, for a module that shares something with
   * the person its user typed. Never a search: one exact answer or 404 { gone: true }. Only for the
   * modules' servers on this machine, like /internal/email.
   */
  function getUserLookup(ctx: Ctx): void {
    if (!fromThisMachine(ctx)) return notFound(ctx);
    const q = (ctx.url.searchParams.get("q") ?? "").trim();
    const key = ctx.url.searchParams.get("module") ?? "";
    if (!q || !key) return sendJson(ctx.res, 400, { error: "q and module are needed" });
    const module = cfg.modules.get(key);
    if (!module) return sendJson(ctx.res, 400, { error: "No such module" });
    const user = users.byLogin(q);
    if (!user || user.emailConfirmedAt === null) return sendJson(ctx.res, 404, { error: "No such user", gone: true });
    sendJson(ctx.res, 200, {
      id: user.id,
      username: user.username,
      name: user.name,
      allowed: canOpen(user.tier, module.tier),
    });
  }

  /**
   * The current username and name of each of ?ids= (comma-separated, up to 200), for a module that
   * shows who something is shared with or by. Accounts that don't exist, or aren't confirmed, are
   * left out. Only for the modules' servers on this machine, like /internal/email.
   */
  function getNames(ctx: Ctx): void {
    if (!fromThisMachine(ctx)) return notFound(ctx);
    const ids = [...new Set((ctx.url.searchParams.get("ids") ?? "").split(",").filter(Boolean))];
    if (ids.length > MAX_NAMES) return sendJson(ctx.res, 400, { error: `At most ${MAX_NAMES} ids at a time` });
    const found = [];
    for (const id of ids) {
      const user = users.byId(id);
      if (user && user.emailConfirmedAt !== null) found.push({ id: user.id, username: user.username, name: user.name });
    }
    sendJson(ctx.res, 200, { users: found });
  }

  /** A request from a module's server here: loopback, and not through Caddy (it adds X-Forwarded-For). */
  function fromThisMachine(ctx: Ctx): boolean {
    const remote = ctx.req.socket.remoteAddress ?? "";
    const loopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
    return loopback && ctx.req.headers["x-forwarded-for"] === undefined;
  }

  function notFound(ctx: Ctx): void {
    sendText(ctx.res, 404, "Not found");
  }

  // ---- Routing ------------------------------------------------------------------------------

  type Route = (ctx: Ctx) => void | Promise<void>;
  const GET: Record<string, Route> = {
    "/": getHome,
    "/login": getLogin,
    "/register": getRegister,
    "/forgot": (ctx) => page(ctx, 200, forgotPage(pageCtx(ctx), {})),
    "/confirm": getConfirm,
    "/reset": getReset,
    "/email-change": getEmailChange,
    "/bifrost": getApps,
    "/upgrade": getUpgrade,
    "/draupnir": getDraupnir,
    "/draupnir/return": getDraupnirReturn,
    "/account": getAccount,
    "/admin": getAdmin,
    "/stoa": getStoa,
    "/whoami": getWhoami,
    "/internal/deleted": getDeleted,
    "/internal/email": getEmail,
    "/internal/user-by-email": getUserByEmail,
    "/internal/user-lookup": getUserLookup,
    "/internal/names": getNames,
    "/healthz": (ctx) => sendText(ctx.res, 200, "ok"),
  };
  const POST: Record<string, Route> = {
    "/login": postLogin,
    "/logout": postLogout,
    "/register": postRegister,
    "/confirm": postConfirm,
    "/confirm/resend": postResend,
    "/forgot": postForgot,
    "/reset": postReset,
    "/email-change": postEmailChange,
    "/bifrost/favorite": postAppFavorite,
    "/draupnir/pay": postDraupnirPay,
    "/account/name": postAccountName,
    "/account/email": postAccountEmail,
    "/account/country": postAccountCountry,
    "/account/currency": postAccountCurrency,
    "/account/password": postAccountPassword,
    "/account/sessions/end": postEndSession,
    "/account/sessions/end-others": postEndOtherSessions,
    "/stoa/answers": postStoaAnswers,
    "/stoa/forget": postStoaForget,
    "/admin/sudo": postSudo,
    "/admin/registration": postAdminRegistration,
    "/admin/users": postAdminCreate,
    "/admin/users/tier": postAdminTier,
    "/admin/users/delete": postAdminDelete,
    "/admin/users/sign-out": postAdminSignOut,
    "/admin/users/reset": postAdminReset,
  };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", publicOrigin);
    const token = readCookie(req, COOKIE_NAME);
    const found = sessions.get(token);
    const ip = clientIp(req);
    const ctx: Ctx = {
      req,
      res,
      url,
      nonce: randomBytes(16).toString("base64"),
      ip,
      client: clientKey(ip),
      token,
      current: found && token ? { ...found, user: withPaidTier(found.user), token } : null,
    };
    const method = req.method === "HEAD" ? "GET" : req.method;
    try {
      if (method === "GET") {
        const route = GET[url.pathname];
        if (route) return await route(ctx);
        if (url.pathname.startsWith("/bifrost/go/")) return getAppGo(ctx, url.pathname.slice("/bifrost/go/".length));
        const file = url.pathname.startsWith(ASSETS) && STOA_ASSETS.get(url.pathname.slice(ASSETS.length));
        if (file) return sendFile(req, res, file);
      } else if (method === "POST") {
        const route = POST[url.pathname];
        if (route) return await route(ctx);
      }
      notFound(ctx);
    } catch (err) {
      if (err instanceof BodyTooLarge) return sendText(res, 413, "Too much data");
      throw err;
    }
  }

  /**
   * Deletes ended sessions, used links, never-confirmed accounts and old counters, and asks PayPal
   * about unfinished payments. Run it now and then.
   */
  function sweep(): void {
    sessions.sweep();
    tokens.sweep();
    for (const username of users.purgeUnconfirmed()) console.log(`Deleted ${username}: email never confirmed`);
    for (const limiter of [loginFailures, mailsPerIp, mailsPerAddress, paymentsPerUser]) limiter.sweep();
    const old = clock() - HOUR;
    for (const [id, f] of flashes) if (f.at < old) flashes.delete(id);
    if (paypal) settlePending().catch((err: unknown) => console.error("Checking payments failed:", err));
  }

  return { handle, sweep, settlePending, users, sessions, tokens, settings, billing };
}
