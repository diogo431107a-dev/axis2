// Every route of Heimdall 2. createApp() takes its settings and database as arguments, so the tests
// can run it against a throwaway database and a fake clock; index.ts gives it the real ones.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { BodyTooLarge, readCookie, readForm, redirect, securityHeaders, sendJson, sendPage, sendText } from "./http.ts";
import type { Html } from "./html.ts";
import type { Mail, Mailer } from "./mail.ts";
import type { ModuleEntry } from "./modules.ts";
import { burnTime, hashPassword, needsRehash, verifyPassword } from "./password.ts";
import { LONG_MAX_MS, Sessions, endsAt, type Session } from "./sessions.ts";
import { Settings } from "./settings.ts";
import { Limiter } from "./throttle.ts";
import { TIER_LABELS, canOpen, isPublicTier, isVisible } from "./tiers.ts";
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
import { appsPage, homePage, upgradePage } from "./views/home.ts";
import type { PageContext } from "./views/layout.ts";

export const COOKIE_NAME = "heimdall2_sid";

export interface AppConfig {
  db: DatabaseSync;
  /** Where browsers reach Heimdall 2, e.g. https://heimdall2.example.com. Forms must come from here. */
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

/** Pages inside Heimdall 2 that ?next= may name. */
const LOCAL_NEXT = new Set(["/", "/bifrost", "/upgrade", "/account", "/admin"]);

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
  token: string | undefined;
  current: Current | null;
}

export function createApp(cfg: AppConfig) {
  const clock = cfg.clock ?? Date.now;
  const users = new Users(cfg.db, clock);
  const sessions = new Sessions(cfg.db, clock);
  const tokens = new Tokens(cfg.db, clock);
  const settings = new Settings(cfg.db);
  const publicOrigin = new URL(cfg.publicUrl).origin;
  const moduleOrigins = [...new Set([...cfg.modules.values()].map((m) => m.url))];

  // Sign-in (and the admin panel's password prompt): 5 failures per address, then 15 minutes' wait.
  const loginFailures = new Limiter(5, 15 * MINUTE, 15 * MINUTE, clock);
  // Emails asked for (registration, links sent again, forgotten passwords): per client and per address.
  const mailsPerIp = new Limiter(5, HOUR, HOUR, clock);
  const mailsPerAddress = new Limiter(1, 5 * MINUTE, 5 * MINUTE, clock);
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

  function sessionCookie(token: string, remember: boolean): string {
    return [
      `${COOKIE_NAME}=${token}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      // Without "Keep me signed in" the browser forgets it when closed. With it, the cookie lasts
      // as long as the session at most; the database ends the session sooner if it goes unused.
      ...(remember ? [`Max-Age=${LONG_MAX_MS / 1000}`] : []),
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

  function pageCtx(ctx: Ctx): PageContext {
    return { nonce: ctx.nonce, user: ctx.current?.user, csrf: ctx.current?.session.csrf };
  }

  function signedInCtx(ctx: Ctx, cur: Current): PageContext & { user: User; csrf: string } {
    return { nonce: ctx.nonce, user: cur.user, csrf: cur.session.csrf };
  }

  /**
   * A form may only come from Heimdall 2's own pages. The cookie reaches every sibling subdomain, so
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

  /** A ?next= that may be followed: a page of Heimdall 2, or an address of an installed module. */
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

  function moduleAt(url: string): ModuleEntry | undefined {
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      return undefined;
    }
    return [...cfg.modules.values()].find((m) => m.url === origin);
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
  async function guarded<T>(ip: string, fn: () => Promise<T>): Promise<T | "busy"> {
    if (inFlight.has(ip)) return "busy";
    inFlight.add(ip);
    try {
      return await fn();
    } finally {
      inFlight.delete(ip);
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

    const locked = loginFailures.retryAfter(ctx.ip);
    if (locked > 0) return show(429, { lockedMs: locked });

    const user = users.byLogin(login);
    const ok = await guarded(ctx.ip, () => checkPassword(user, password));
    if (ok === "busy") return show(429, { error: "A sign-in is already in progress. Please wait a moment." });
    if (!ok || !user) {
      const { remaining, blockedMs } = loginFailures.record(ctx.ip);
      if (blockedMs > 0) {
        console.warn(`${ctx.ip} must wait ${blockedMs / MINUTE} minutes after failed sign-ins`);
        return show(429, { lockedMs: blockedMs });
      }
      return show(401, {
        error: `Wrong username or password. ${remaining} attempt${remaining === 1 ? "" : "s"} left before a 15-minute wait.`,
      });
    }
    loginFailures.clear(ctx.ip);

    if (user.emailConfirmedAt === null) return page(ctx, 403, unconfirmedPage({ nonce: ctx.nonce }, login));

    sessions.end(ctx.token); // never keep a session id from before signing in
    const { token } = sessions.create(user.id, remember, String(ctx.req.headers["user-agent"] ?? ""), ctx.ip);
    console.log(`${user.username} signed in from ${ctx.ip}${remember ? " (kept signed in)" : ""}`);
    redirect(ctx.res, next ? allowedNext(user, next) : "/", { "Set-Cookie": sessionCookie(token, remember) });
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
  function mailAllowed(ip: string, address: string): boolean {
    if (mailsPerIp.retryAfter(ip) > 0) return false;
    mailsPerIp.record(ip);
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
        "Heimdall 2 is currently not accepting new users. If an admin invited you, they will create your account.",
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
    if (mailsPerIp.retryAfter(ctx.ip) > 0) {
      return fail(429, "Too many accounts asked for from your network. Please try again in an hour.");
    }

    const username = values.username!;
    const email = values.email!;
    const problem =
      usernameProblem(username) ??
      nameProblem(values.name!) ??
      emailProblem(email) ??
      passwordProblem(password, username);
    if (problem) return fail(400, problem);
    if (users.byUsername(username)) return fail(409, "That username is taken. Please choose another.");

    const existing = users.byEmail(email);
    if (existing) {
      // Same answer as for a new address, so nobody learns which addresses have accounts here.
      if (mailAllowed(ctx.ip, email)) {
        if (existing.emailConfirmedAt === null) {
          const token = tokens.create(existing.id, "confirm", CONFIRM_TTL_MS);
          await send(mails.confirmMail(existing.email, existing.name, link("/confirm", token)));
        } else {
          await send(mails.alreadyRegisteredMail(existing.email, publicOrigin));
        }
      }
      return sent();
    }

    if (!mailAllowed(ctx.ip, email)) {
      return fail(429, "Too many emails asked for. Please try again in a few minutes.");
    }
    let user: User;
    const passwordHash = await hashPassword(password);
    try {
      user = users.create({ username, name: values.name!, email, passwordHash, tier: "free", confirmed: false });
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
    if (user && user.emailConfirmedAt === null && mailAllowed(ctx.ip, user.email)) {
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
    if (mailsPerIp.retryAfter(ctx.ip) > 0) {
      return page(
        ctx,
        429,
        forgotPage({ nonce: ctx.nonce }, { error: "Too many requests. Try again in an hour.", email }),
      );
    }
    const user = users.byEmail(email);
    if (mailAllowed(ctx.ip, email) && user) {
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
      return page(ctx, 200, homePage(signedInCtx(ctx, cur), cur.session, takeFlash(cur.session)));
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
          lockedMs: loginFailures.retryAfter(ctx.ip),
          registerOpen: settings.registrationOpen(),
        },
      ),
    );
  }

  function getLogin(ctx: Ctx): void {
    const next = safeNext(ctx.url.searchParams.get("next"));
    const cur = ctx.current;
    if (!cur) return getHome(ctx);
    page(ctx, 200, signedInPage(signedInCtx(ctx, cur), next ? allowedNext(cur.user, next) : "/"));
  }

  function getApps(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    page(ctx, 200, appsPage(signedInCtx(ctx, cur), cfg.modules, visitCounts(cur.user.id), christmasSeason(clock())));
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
    page(ctx, 200, upgradePage(signedInCtx(ctx, cur), cfg.modules, cfg.supportEmail, christmasSeason(clock()), wanted));
  }

  // ---- Signed in: the account page ----------------------------------------------------------

  function showAccount(ctx: Ctx, cur: Current, status: number, m: AccountMessages): void {
    page(ctx, status, accountPage(signedInCtx(ctx, cur), cur.session, sessions.forUser(cur.user.id), m));
  }

  function getAccount(ctx: Ctx): void {
    const cur = requireUser(ctx);
    if (!cur) return;
    showAccount(ctx, cur, 200, { notice: takeFlash(cur.session) });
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
    if (loginFailures.retryAfter(ctx.ip) > 0) return fail(429, "Too many wrong passwords. Please wait 15 minutes.");
    const ok = await guarded(ctx.ip, () => checkPassword(cur.user, form.get("password") ?? ""));
    if (ok !== true) {
      loginFailures.record(ctx.ip);
      return fail(401, "The password is wrong.");
    }
    if (!mailAllowed(ctx.ip, email)) return fail(429, "Too many emails asked for. Please try again in a few minutes.");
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
    console.log(`${users.byId(used.userId)?.username} changed their email`);
    if (ctx.current?.user.id === used.userId) {
      setFlash(ctx.current.session, "Your email is changed.");
      return redirect(ctx.res, "/account");
    }
    redirect(ctx.res, "/?done=email-changed");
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
    if (loginFailures.retryAfter(ctx.ip) > 0) return fail(429, "Too many wrong passwords. Please wait 15 minutes.");
    const ok = await guarded(ctx.ip, () => checkPassword(cur.user, form.get("current") ?? ""));
    if (ok !== true) {
      loginFailures.record(ctx.ip);
      return fail(401, "The current password is wrong.");
    }
    users.setPasswordHash(cur.user.id, await hashPassword(password));
    const ended = sessions.endAllForUser(cur.user.id, cur.session.id);
    console.log(`${cur.user.username} changed their password; ${ended} other session(s) ended`);
    setFlash(
      cur.session,
      `Your password is changed.${ended > 0 ? ` ${ended} other device${ended === 1 ? " was" : "s were"} signed out.` : ""}`,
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
    const locked = loginFailures.retryAfter(ctx.ip);
    if (locked > 0) {
      return page(
        ctx,
        429,
        sudoPage(signedInCtx(ctx, cur), `Too many wrong passwords. Try again in ${waitText(locked)}.`),
      );
    }
    const ok = await guarded(ctx.ip, () => checkPassword(cur.user, form.get("password") ?? ""));
    if (ok !== true) {
      loginFailures.record(ctx.ip);
      return page(ctx, 401, sudoPage(signedInCtx(ctx, cur), "The password is wrong."));
    }
    loginFailures.clear(ctx.ip);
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
    };
    const fail = (error: string) => showAdmin(ctx, cur, 400, { error, values });
    const tier = values.tier;
    if (!isPublicTier(tier))
      return fail("Choose Free, Tier 1, Tier 2 or Tier 3. Admins are made with the server command.");
    const problem =
      usernameProblem(values.username!, { allowReserved: true }) ??
      nameProblem(values.name!) ??
      emailProblem(values.email!);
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
   * it. Only a 200 counts as use of the session.
   */
  function getWhoami(ctx: Ctx): void {
    const key = ctx.url.searchParams.get("module");
    if (!key) return sendJson(ctx.res, 400, { error: "Say which module is asking: /whoami?module=<name>" });
    const cur = ctx.current;
    if (!cur) return sendJson(ctx.res, 401, { error: "Not signed in" });
    const module = cfg.modules.get(key);
    if (!module || !canOpen(cur.user.tier, module.tier)) {
      return sendJson(ctx.res, 403, { error: "No access", noAccess: true, module: key });
    }
    sessions.touch(cur.session);
    sendJson(ctx.res, 200, {
      id: cur.user.id,
      username: cur.user.username,
      name: cur.user.name,
      expiresAt: endsAt(cur.session),
    });
  }

  /**
   * The users deleted after ?after=<seq>, for modules to delete their data. Only for the modules'
   * servers on this machine: a request that came through Caddy (it adds X-Forwarded-For) or from
   * elsewhere gets a 404.
   */
  function getDeleted(ctx: Ctx): void {
    const remote = ctx.req.socket.remoteAddress ?? "";
    const loopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
    if (!loopback || ctx.req.headers["x-forwarded-for"] !== undefined) return notFound(ctx);
    const after = Number(ctx.url.searchParams.get("after") ?? 0);
    if (!Number.isSafeInteger(after) || after < 0)
      return sendJson(ctx.res, 400, { error: "after must be a number ≥ 0" });
    const deleted = users.deletedSince(after);
    sendJson(ctx.res, 200, { deleted, last: deleted.at(-1)?.seq ?? after });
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
    "/account": getAccount,
    "/admin": getAdmin,
    "/whoami": getWhoami,
    "/internal/deleted": getDeleted,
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
    "/account/name": postAccountName,
    "/account/email": postAccountEmail,
    "/account/password": postAccountPassword,
    "/account/sessions/end": postEndSession,
    "/account/sessions/end-others": postEndOtherSessions,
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
    const ctx: Ctx = {
      req,
      res,
      url,
      nonce: randomBytes(16).toString("base64"),
      ip: clientIp(req),
      token,
      current: found && token ? { ...found, token } : null,
    };
    const method = req.method === "HEAD" ? "GET" : req.method;
    try {
      if (method === "GET") {
        const route = GET[url.pathname];
        if (route) return await route(ctx);
        if (url.pathname.startsWith("/bifrost/go/")) return getAppGo(ctx, url.pathname.slice("/bifrost/go/".length));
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

  /** Deletes ended sessions, used links, never-confirmed accounts and old counters. Run it now and then. */
  function sweep(): void {
    sessions.sweep();
    tokens.sweep();
    for (const username of users.purgeUnconfirmed()) console.log(`Deleted ${username}: email never confirmed`);
    for (const limiter of [loginFailures, mailsPerIp, mailsPerAddress]) limiter.sweep();
    const old = clock() - HOUR;
    for (const [id, f] of flashes) if (f.at < old) flashes.delete(id);
  }

  return { handle, sweep, users, sessions, tokens, settings };
}
