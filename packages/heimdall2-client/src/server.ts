// Server side: Node.js middleware (Express- and Connect-compatible) that asks Heimdall 2 who is
// signed in. It forwards the browser's cookie to Heimdall 2's GET /whoami on every request, so
// signing out in Heimdall 2 signs the user out of every module at once.
import type { IncomingMessage, ServerResponse } from "node:http";

export interface Heimdall2User {
  /** Never changes. Store this as the owner of a module's data, never the username or name. */
  id: string;
  /** Unique, but may change. For showing, not for storing. */
  username: string;
  /** Display name. It can change at any time. */
  name: string;
  /**
   * The user's plan, for showing: "free", "1", "2", "3" or "admin". Heimdall 2 alone decides what
   * it opens. Missing when Heimdall 2 is older than this client.
   */
  tier?: string;
  /** How to show the tier: "Free", "Tier 2", "Admin". Missing when Heimdall 2 is older than this client. */
  tierLabel?: string;
}

export interface Heimdall2Options {
  /** Where this server reaches Heimdall 2. Default: $HEIMDALL2_INTERNAL_URL, else http://127.0.0.1:4000. */
  internalUrl?: string;
  /** Where browsers reach Heimdall 2 to sign in. Default: $HEIMDALL2_PUBLIC_URL, else http://127.0.0.1:4000. */
  publicUrl?: string;
  /** How long to wait for Heimdall 2 before answering 503. Default: 5000. */
  timeoutMs?: number;
  /**
   * This module's name in deploy/modules.conf, which Heimdall 2 checks against the user's plan.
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

export function heimdall2Auth(options: Heimdall2Options = {}) {
  const internalUrl = options.internalUrl ?? defaultUrl(process.env.HEIMDALL2_INTERNAL_URL);
  const publicUrl = options.publicUrl ?? defaultUrl(process.env.HEIMDALL2_PUBLIC_URL);
  const timeoutMs = options.timeoutMs ?? 5000;
  const moduleName = (options.module ?? process.env.AXIS_MODULE ?? process.env.npm_package_name ?? "").trim();
  if (!moduleName) throw new Error("heimdall2Auth() needs the module's name: options.module or $AXIS_MODULE.");
  const whoami = new URL("/whoami", internalUrl);
  whoami.searchParams.set("module", moduleName);
  const users = new WeakMap<IncomingMessage, Heimdall2User>();

  /**
   * Answers 401 { error, loginUrl } unless someone is signed in whose plan includes this module.
   * Then user(req) returns them. The browser helper (./browser) turns that 401 into a trip to
   * Heimdall 2, which signs them in, or shows a signed-in user without access how to get it.
   */
  const requireUser: Middleware = async (req, res, next) => {
    let r: Response;
    try {
      r = await fetch(whoami, {
        headers: { cookie: req.headers.cookie ?? "" },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      console.error("Heimdall 2 unreachable:", err instanceof Error ? err.message : err);
      return sendJson(res, 503, { error: "Sign-in service unavailable" });
    }
    if (r.status === 401) return sendJson(res, 401, { error: "Not signed in", loginUrl: publicUrl });
    if (r.status === 403) {
      // Signed in, but not on a plan that includes this module. Sending the page to Heimdall 2
      // shows them the plans page instead of signing them in again.
      return sendJson(res, 401, { error: "No access to this module", loginUrl: publicUrl, noAccess: true });
    }
    const body = r.ok ? ((await r.json().catch(() => null)) as Partial<Heimdall2User> | null) : null;
    if (typeof body?.id !== "string" || typeof body.username !== "string" || typeof body.name !== "string") {
      console.error(`Heimdall 2 /whoami answered ${r.status} without a user`);
      return sendJson(res, 503, { error: "Sign-in service unavailable" });
    }
    const found: Heimdall2User = { id: body.id, username: body.username, name: body.name };
    if (typeof body.tier === "string") found.tier = body.tier;
    if (typeof body.tierLabel === "string") found.tierLabel = body.tierLabel;
    users.set(req, found);
    next();
  };

  /**
   * The Heimdall 2 cookie is sent by every sibling subdomain, so writes must come from this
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
  function user(req: IncomingMessage): Heimdall2User {
    const found = users.get(req);
    if (!found) throw new Error("user(req) called on a route that requireUser doesn't cover");
    return found;
  }

  /** GET /api/me: the signed-in user, and where they manage their account. */
  const me: Handler = (req, res) => sendJson(res, 200, { ...user(req), accountUrl: publicUrl });

  return { requireUser, sameOriginWrites, user, me, publicUrl, internalUrl };
}

export interface DeletedUsersOptions {
  /** Where this server reaches Heimdall 2. Default: $HEIMDALL2_INTERNAL_URL, else http://127.0.0.1:4000. */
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
 * Asks Heimdall 2 for the users deleted since the module last asked, now and then every hour, and
 * hands their ids to onDeleted. This is the only way a module learns to delete a user's data.
 * Returns a function that stops it, and `check`, which asks once (also for tests).
 */
export function watchDeletedUsers(options: DeletedUsersOptions): { stop: () => void; check: () => Promise<number> } {
  const internalUrl = options.internalUrl ?? defaultUrl(process.env.HEIMDALL2_INTERNAL_URL);

  /** Asks until Heimdall 2 has nothing more. Returns how many users were handed over. */
  async function check(): Promise<number> {
    let handled = 0;
    for (;;) {
      const after = await options.lastSeq();
      const url = new URL("/internal/deleted", internalUrl);
      url.searchParams.set("after", String(after));
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`Heimdall 2 /internal/deleted answered ${r.status}`);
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
      console.error("Could not ask Heimdall 2 for deleted users:", err instanceof Error ? err.message : err),
    );
  void run();
  const timer = setInterval(run, options.intervalMs ?? 60 * 60_000);
  timer.unref();
  return { stop: () => clearInterval(timer), check };
}
