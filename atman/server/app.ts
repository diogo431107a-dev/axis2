// Atman's HTTP server: the page and its files, open to anyone (they hold no data), and the JSON
// API under /api, which only a signed-in user whose plan includes Atman reaches.
import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { heimdallAuth, type HeimdallOptions, type Middleware } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import { createDataExchange } from "./data.ts";
import { candidates, HALF_LIFE_DAYS, pickDay } from "./points.ts";
import type { Store } from "./store.ts";
import { VERSIONS } from "./versions.ts";

/** The largest system a user may save: far more than years of actions take. */
export const MAX_STATE_BYTES = 5 * 1024 * 1024;

export interface AppOptions {
  store: Store;
  /** Passed to heimdallAuth(). The module's name defaults to "atman". */
  heimdall?: HeimdallOptions;
  /** Where index.html, app.css and app.js are. Default: the module's public/ folder. */
  publicDir?: string;
}

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

const PAGE_HEADERS = {
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
};

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  woff2: "font/woff2",
};

/** public/ sits next to server/ in the checkout, and next to dist/ once built. */
function defaultPublicDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [join(here, "..", "public"), join(here, "..", "..", "public")]) {
    if (existsSync(join(candidate, "index.html"))) return candidate;
  }
  throw new Error(`Atman's public/ folder wasn't found near ${here}`);
}

// The browser half of Heimdall's client, always its compiled JavaScript: the export is
// <package>/dist/browser.js, or <package>/src/browser.ts in development, which browsers can't run.
const CLIENT_FILE = join(
  dirname(dirname(fileURLToPath(import.meta.resolve("@axis2/heimdall-client/browser")))),
  "dist",
  "browser.js",
);

const FONTS_DIR = join(fileURLToPath(new URL(".", import.meta.resolve("@fontsource/archivo/package.json"))), "files");

/** The font files app.css asks for: Archivo in four weights, Latin and Latin Extended. */
const FONT_NAME = /^archivo-latin(-ext)?-(400|500|700|800)-normal\.woff2$/;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

class BodyTooLarge extends Error {}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new BodyTooLarge());
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Runs a Connect-style middleware; resolves true if it called next(), false if it answered. */
function pass(mw: Middleware, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  return new Promise((resolve, reject) => {
    Promise.resolve(mw(req, res, (err) => (err ? reject(err) : resolve(true))))
      .then(() => {
        if (res.headersSent || res.writableEnded) resolve(false);
      })
      .catch(reject);
  });
}

/** The shape every saved system must have; the rest is the browser's business. */
export function isState(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Array.isArray(v.ws) && v.ws.length > 0 && Array.isArray(v.items) && Array.isArray(v.projects);
}

/** The ids of a saved system's items, in any list. */
export function itemIds(state: unknown): string[] {
  const items = (state as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((i) => {
    const id = (i as { id?: unknown } | null)?.id;
    return typeof id === "string" ? [id] : [];
  });
}

export function createApp(options: AppOptions) {
  const { store } = options;
  const auth = heimdallAuth({ module: "atman", ...options.heimdall });
  const publicDir = options.publicDir ?? defaultPublicDir();
  const data = createDataExchange(store);
  const yourData = dataRoutes({
    module: "atman",
    owner: (req) => auth.user(req).id,
    exportData: (id) => data.exportData(id),
    importData: (id, file, preview) => data.importData(id, file, preview),
  });

  async function sendFile(res: ServerResponse, file: string, headers: Record<string, string> = {}): Promise<void> {
    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const ext = file.slice(file.lastIndexOf(".") + 1);
    res.writeHead(200, {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    });
    res.end(body);
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (!(await pass(auth.sameOriginWrites, req, res))) return;
    if (!(await pass(auth.requireUser, req, res))) return;
    const user = auth.user(req);

    if (path === "/api/me" && req.method === "GET") return auth.me(req, res);

    // Your data: the whole system as one JSON file, and such a file imported in its place.
    if (path === "/api/data" || path.startsWith("/api/data/")) {
      if (req.method === "PUT") {
        let text: string;
        try {
          // A file may be pretty-printed; the system in it is checked against MAX_STATE_BYTES.
          text = await readBody(req, 4 * MAX_STATE_BYTES);
        } catch (err) {
          if (err instanceof BodyTooLarge) return sendJson(res, 413, { error: "Too large to import" });
          throw err;
        }
        try {
          (req as IncomingMessage & { body?: unknown }).body = JSON.parse(text);
        } catch {
          return sendJson(res, 400, { error: "That file isn't JSON", code: "invalid" });
        }
      }
      return yourData(req, res, () => sendJson(res, 404, { error: "No such API" }));
    }

    // Capture by email: mail sent to gtd@, waiting for the page to put it in the Inbox.
    if (path === "/api/mail" && req.method === "GET") {
      return sendJson(res, 200, { mail: store.pendingMail(user.id) });
    }

    // Cultivation points: every day's events by kind, for the Statistics page.
    if (path === "/api/points" && req.method === "GET") {
      const today = pickDay(new URL(req.url ?? "/", "http://atman.invalid").searchParams.get("day"), Date.now());
      return sendJson(res, 200, { halfLifeDays: HALF_LIFE_DAYS, today, days: store.pointsByDay(user.id) });
    }

    if (path === "/api/state" && req.method === "GET") {
      const doc = store.get(user.id);
      return sendJson(res, 200, { rev: doc.rev, data: doc.data === null ? null : JSON.parse(doc.data) });
    }

    if (path === "/api/state" && req.method === "PUT") {
      let text: string;
      try {
        text = await readBody(req, MAX_STATE_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLarge) return sendJson(res, 413, { error: "Too large to save" });
        throw err;
      }
      let body: { rev?: unknown; data?: unknown; day?: unknown };
      try {
        body = JSON.parse(text) as typeof body;
      } catch {
        return sendJson(res, 400, { error: "Not JSON" });
      }
      if (!Number.isSafeInteger(body?.rev) || (body.rev as number) < 0 || !isState(body.data)) {
        return sendJson(res, 400, { error: "Expected { rev, data } with a whole GTD system" });
      }
      // The save is scored against the stored copy, on the user's own day (see points.ts).
      const day = pickDay(body.day, Date.now());
      const result = store.put(user.id, body.rev as number, JSON.stringify(body.data), {
        day,
        scorer: (prev) => candidates(prev, body.data, day),
      });
      if (result.ok) {
        // Mail the page has put in the Inbox stops waiting.
        store.ackMail(user.id, itemIds(body.data));
        return sendJson(res, 200, { rev: result.rev });
      }
      const cur = result.current;
      return sendJson(res, 409, { rev: cur.rev, data: cur.data === null ? null : JSON.parse(cur.data) });
    }

    sendJson(res, 404, { error: "No such API" });
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://atman.invalid");
    const path = url.pathname;
    if (path.startsWith("/api/")) return api(req, res, path);

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      return;
    }
    if (path === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      res.end("ok");
      return;
    }
    if (path === "/" || path === "/index.html") {
      return sendFile(res, join(publicDir, "index.html"), { ...PAGE_HEADERS, "Cache-Control": "no-cache" });
    }
    if (path === "/app.css" || path === "/app.js" || path === "/opml.js") {
      return sendFile(res, join(publicDir, path.slice(1)), { "Cache-Control": "no-cache" });
    }
    // Atman's version and Axis 2's, for the About box. Public, like Heimdall's.
    if (path === "/versions.json") {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(VERSIONS));
      return;
    }
    if (path === "/lib/heimdall-client.js") return sendFile(res, CLIENT_FILE, { "Cache-Control": "no-cache" });
    const font = path.startsWith("/fonts/") ? path.slice("/fonts/".length) : "";
    if (FONT_NAME.test(font)) {
      return sendFile(res, join(FONTS_DIR, font), { "Cache-Control": "public, max-age=31536000, immutable" });
    }
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }

  return { handle };
}
