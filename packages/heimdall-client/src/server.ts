// Server side: Node.js middleware (Express- and Connect-compatible) that asks Heimdall who is
// signed in. It forwards the browser's cookie to Heimdall's GET /whoami on every request, so
// signing out in Heimdall signs the user out of every module at once.
import type { IncomingMessage, ServerResponse } from "node:http";

export interface HeimdallUser {
  /** Never changes. Store this as the owner of a module's data, never the username or name. */
  id: string;
  /** Unique, but may change. For showing, not for storing. */
  username: string;
  /** Display name. It can change at any time. */
  name: string;
  /**
   * The user's plan, for showing: "free", "1", "2", "3" or "admin". Heimdall alone decides what
   * it opens. Missing when Heimdall is older than this client.
   */
  tier?: string;
  /** How to show the tier: "Free", "Tier 2", "Admin". Missing when Heimdall is older than this client. */
  tierLabel?: string;
}

export interface HeimdallOptions {
  /** Where this server reaches Heimdall. Default: $HEIMDALL_INTERNAL_URL, else http://127.0.0.1:4000. */
  internalUrl?: string;
  /** Where browsers reach Heimdall to sign in. Default: $HEIMDALL_PUBLIC_URL, else http://127.0.0.1:4000. */
  publicUrl?: string;
  /** How long to wait for Heimdall before answering 503. Default: 5000. */
  timeoutMs?: number;
  /**
   * This module's name in deploy/modules.conf, which Heimdall checks against the user's plan.
   * Default: $AXIS_MODULE (written by deploy/install.sh), else the package name pnpm sets when
   * running a script.
   */
  module?: string;
}

type Next = (err?: unknown) => void;
export type Middleware = (req: IncomingMessage, res: ServerResponse, next: Next) => void | Promise<void>;
export type Handler = (req: IncomingMessage, res: ServerResponse) => void;

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

const defaultUrl = (value: string | undefined) => value ?? "http://127.0.0.1:4000";

export function heimdallAuth(options: HeimdallOptions = {}) {
  const internalUrl = options.internalUrl ?? defaultUrl(process.env.HEIMDALL_INTERNAL_URL);
  const publicUrl = options.publicUrl ?? defaultUrl(process.env.HEIMDALL_PUBLIC_URL);
  const timeoutMs = options.timeoutMs ?? 5000;
  const moduleName = (options.module ?? process.env.AXIS_MODULE ?? process.env.npm_package_name ?? "").trim();
  if (!moduleName) throw new Error("heimdallAuth() needs the module's name: options.module or $AXIS_MODULE.");
  const whoami = new URL("/whoami", internalUrl);
  whoami.searchParams.set("module", moduleName);
  const users = new WeakMap<IncomingMessage, HeimdallUser>();

  /**
   * Answers 401 { error, loginUrl } unless someone is signed in whose plan includes this module.
   * Then user(req) returns them. The browser helper (./browser) turns that 401 into a trip to
   * Heimdall, which signs them in, or shows a signed-in user without access how to get it.
   */
  const requireUser: Middleware = async (req, res, next) => {
    let r: Response;
    try {
      r = await fetch(whoami, {
        headers: { cookie: req.headers.cookie ?? "" },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      console.error("Heimdall unreachable:", err instanceof Error ? err.message : err);
      return sendJson(res, 503, { error: "Sign-in service unavailable" });
    }
    if (r.status === 401) return sendJson(res, 401, { error: "Not signed in", loginUrl: publicUrl });
    if (r.status === 403) {
      // Signed in, but not on a plan that includes this module. Sending the page to Heimdall
      // shows them the plans page instead of signing them in again.
      return sendJson(res, 401, { error: "No access to this module", loginUrl: publicUrl, noAccess: true });
    }
    const body = (await r.json().catch(() => null)) as (Partial<HeimdallUser> & { error?: unknown }) | null;
    if (!r.ok || typeof body?.id !== "string" || typeof body.username !== "string" || typeof body.name !== "string") {
      // Heimdall's reason, when it gives one, e.g. "No such module: calendr" for a module set up
      // with a name Heimdall doesn't know.
      const why = !r.ok && typeof body?.error === "string" ? `: ${body.error}` : " without a user";
      console.error(`Heimdall /whoami answered ${r.status}${why}`);
      return sendJson(res, 503, { error: "Sign-in service unavailable" });
    }
    const found: HeimdallUser = { id: body.id, username: body.username, name: body.name };
    if (typeof body.tier === "string") found.tier = body.tier;
    if (typeof body.tierLabel === "string") found.tierLabel = body.tierLabel;
    users.set(req, found);
    next();
  };

  /**
   * The Heimdall cookie is sent by every sibling subdomain, so writes must come from this
   * module's own pages: a foreign Origin is refused, and bodies must be JSON, which needs a
   * CORS preflight that is never granted.
   */
  const sameOriginWrites: Middleware = (req, res, next) => {
    const method = req.method ?? "GET";
    if (READ_METHODS.has(method)) return next();
    const origin = req.headers.origin;
    if (origin) {
      let host: string | undefined;
      try {
        host = new URL(origin).host;
      } catch {
        // malformed: treat as foreign
      }
      if (host !== req.headers.host) return sendJson(res, 403, { error: "Cross-origin request refused" });
    }
    const type = req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
    if (BODY_METHODS.has(method) && type !== "application/json") {
      return sendJson(res, 415, { error: "Expected application/json" });
    }
    next();
  };

  /** The signed-in user. Only valid in handlers that run after requireUser. */
  function user(req: IncomingMessage): HeimdallUser {
    const found = users.get(req);
    if (!found) throw new Error("user(req) called on a route that requireUser doesn't cover");
    return found;
  }

  /** GET /api/me: the signed-in user, and where they manage their account. */
  const me: Handler = (req, res) => sendJson(res, 200, { ...user(req), accountUrl: publicUrl });

  return { requireUser, sameOriginWrites, user, me, publicUrl, internalUrl };
}

export interface UserEmail {
  /** The confirmed address, as it is now. Use it to send, then forget it: never store it. */
  email: string;
  /** Display name, as it is now. */
  name: string;
}

/**
 * The current email address and name of a user, for a module that mails its user on its own
 * (Hermod), asked right before sending. null when Heimdall says the account is gone, or its email
 * isn't confirmed. Throws when Heimdall can't be reached or answers anything else, so the caller
 * tries again later. Only works from a server on Heimdall's machine.
 */
export async function userEmail(
  id: string,
  options: { internalUrl?: string; timeoutMs?: number } = {},
): Promise<UserEmail | null> {
  const url = new URL("/internal/email", options.internalUrl ?? defaultUrl(process.env.HEIMDALL_INTERNAL_URL));
  url.searchParams.set("id", id);
  const r = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
  const body = (await r.json().catch(() => null)) as { email?: unknown; name?: unknown; gone?: unknown } | null;
  if (r.status === 404 && body?.gone === true) return null;
  if (!r.ok || typeof body?.email !== "string" || typeof body.name !== "string")
    throw new Error(`Heimdall /internal/email answered ${r.status}`);
  return { email: body.email, name: body.name };
}

export interface UserByEmail {
  /** Heimdall's id for the account: store this, never the address. */
  id: string;
  /** Whether the account's plan includes the module that asked. */
  allowed: boolean;
}

/**
 * The confirmed account that has this email address (case ignored), and whether its plan includes
 * `module`, for a module that takes mail from its users (Atman). null when no confirmed account has
 * it. Throws when Heimdall can't be reached or answers anything else, so the caller tries again
 * later. Only works from a server on Heimdall's machine.
 */
export async function userByEmail(
  email: string,
  module: string,
  options: { internalUrl?: string; timeoutMs?: number } = {},
): Promise<UserByEmail | null> {
  const url = new URL("/internal/user-by-email", options.internalUrl ?? defaultUrl(process.env.HEIMDALL_INTERNAL_URL));
  url.searchParams.set("email", email);
  url.searchParams.set("module", module);
  const r = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
  const body = (await r.json().catch(() => null)) as { id?: unknown; allowed?: unknown; gone?: unknown } | null;
  if (r.status === 404 && body?.gone === true) return null;
  if (!r.ok || typeof body?.id !== "string" || typeof body.allowed !== "boolean")
    throw new Error(`Heimdall /internal/user-by-email answered ${r.status}`);
  return { id: body.id, allowed: body.allowed };
}

export interface FoundUser {
  /** Heimdall's id for the account: store this, never the username or address. */
  id: string;
  /** Username and display name as they are now, to show back to the user who typed them. */
  username: string;
  name: string;
  /** Whether the account's plan includes the module that asked. */
  allowed: boolean;
}

/**
 * The confirmed account with exactly this username (case ignored), or this email address when
 * `q` has an "@", and whether its plan includes `module`: for sharing with the person a user
 * typed. Never a search. null when there is no such account. Throws when Heimdall can't be reached
 * or answers anything else. Only works from a server on Heimdall's machine.
 */
export async function findUser(
  q: string,
  module: string,
  options: { internalUrl?: string; timeoutMs?: number } = {},
): Promise<FoundUser | null> {
  const url = new URL("/internal/user-lookup", options.internalUrl ?? defaultUrl(process.env.HEIMDALL_INTERNAL_URL));
  url.searchParams.set("q", q);
  url.searchParams.set("module", module);
  const r = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
  const body = (await r.json().catch(() => null)) as Partial<Record<keyof FoundUser | "gone", unknown>> | null;
  if (r.status === 404 && body?.gone === true) return null;
  if (
    !r.ok ||
    typeof body?.id !== "string" ||
    typeof body.username !== "string" ||
    typeof body.name !== "string" ||
    typeof body.allowed !== "boolean"
  )
    throw new Error(`Heimdall /internal/user-lookup answered ${r.status}`);
  return { id: body.id, username: body.username, name: body.name, allowed: body.allowed };
}

export interface UserName {
  username: string;
  name: string;
}

const NAMES_TTL_MS = 5 * 60_000;
const NAMES_BATCH = 200;
const namesCache = new Map<string, { value: UserName | null; at: number }>();

/**
 * The current username and name of each id, for showing who something is shared with or by. An id
 * whose account is gone is missing from the map. Answers are kept for five minutes, so a renamed
 * user may show their old name for that long. Throws when Heimdall can't be reached or answers
 * anything else. Only works from a server on Heimdall's machine.
 */
export async function userNames(
  ids: Iterable<string>,
  options: { internalUrl?: string; timeoutMs?: number; now?: () => number } = {},
): Promise<Map<string, UserName>> {
  const now = (options.now ?? Date.now)();
  const wanted = [...new Set(ids)];
  const missing = wanted.filter((id) => {
    const hit = namesCache.get(id);
    return !hit || now - hit.at >= NAMES_TTL_MS;
  });
  if (missing.length > 0 && namesCache.size > 10_000) {
    for (const [id, hit] of namesCache) if (now - hit.at >= NAMES_TTL_MS) namesCache.delete(id);
  }
  const internalUrl = options.internalUrl ?? defaultUrl(process.env.HEIMDALL_INTERNAL_URL);
  for (let i = 0; i < missing.length; i += NAMES_BATCH) {
    const batch = missing.slice(i, i + NAMES_BATCH);
    const url = new URL("/internal/names", internalUrl);
    url.searchParams.set("ids", batch.join(","));
    const r = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
    const body = (await r.json().catch(() => null)) as { users?: unknown } | null;
    if (!r.ok || !Array.isArray(body?.users)) throw new Error(`Heimdall /internal/names answered ${r.status}`);
    const found = new Map<string, UserName>();
    for (const u of body.users as { id?: unknown; username?: unknown; name?: unknown }[]) {
      if (typeof u.id === "string" && typeof u.username === "string" && typeof u.name === "string")
        found.set(u.id, { username: u.username, name: u.name });
    }
    for (const id of batch) namesCache.set(id, { value: found.get(id) ?? null, at: now });
  }
  const out = new Map<string, UserName>();
  for (const id of wanted) {
    const value = namesCache.get(id)?.value;
    if (value) out.set(id, value);
  }
  return out;
}

/** Forgets every name userNames() has kept, e.g. between tests. */
export function forgetUserNames(): void {
  namesCache.clear();
}

export interface DeletedUsersOptions {
  /** Where this server reaches Heimdall. Default: $HEIMDALL_INTERNAL_URL, else http://127.0.0.1:4000. */
  internalUrl?: string;
  /** The last `seq` handled, as saved by the module (0 the first time). */
  lastSeq: () => number | Promise<number>;
  /**
   * Deletes everything of these users, then saves `seq` as the new lastSeq, ideally in the same
   * transaction. Called again with the same ids if it throws.
   */
  onDeleted: (ids: string[], seq: number) => void | Promise<void>;
  /** How often to ask. Default: every hour. */
  intervalMs?: number;
}

/**
 * Asks Heimdall for the users deleted since the module last asked, now and then every hour, and
 * hands their ids to onDeleted. This is the only way a module learns to delete a user's data.
 * Returns a function that stops it, and `check`, which asks once (also for tests).
 */
export function watchDeletedUsers(options: DeletedUsersOptions): { stop: () => void; check: () => Promise<number> } {
  const internalUrl = options.internalUrl ?? defaultUrl(process.env.HEIMDALL_INTERNAL_URL);

  /** Asks until Heimdall has nothing more. Returns how many users were handed over. */
  async function check(): Promise<number> {
    let handled = 0;
    for (;;) {
      const after = await options.lastSeq();
      const url = new URL("/internal/deleted", internalUrl);
      url.searchParams.set("after", String(after));
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`Heimdall /internal/deleted answered ${r.status}`);
      const body = (await r.json()) as { deleted: { seq: number; id: string }[]; last: number };
      if (body.deleted.length === 0) return handled;
      await options.onDeleted(
        body.deleted.map((d) => d.id),
        body.last,
      );
      handled += body.deleted.length;
    }
  }

  const run = () =>
    check().catch((err: unknown) =>
      console.error("Could not ask Heimdall for deleted users:", err instanceof Error ? err.message : err),
    );
  void run();
  const timer = setInterval(run, options.intervalMs ?? 60 * 60_000);
  timer.unref();
  return { stop: () => clearInterval(timer), check };
}
