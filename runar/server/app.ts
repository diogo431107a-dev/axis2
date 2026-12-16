// Runar, built as an Express app so tests can run it against a stand-in Heimdall. index.ts starts
// it with the settings from the environment.
//
// Everything is under /wiki (BASE): the public pages, which need no account, and /wiki/api, where
// only a Heimdall user whose plan includes Runar (Tier 2 and up) may write. Admins also delete.
import express from "express";
import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { heimdallAuth, type HeimdallOptions, type HeimdallUser } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import { BASE, LIMITS, pageUrl, UNDO_MS, type EditablePage, type RunarMe } from "../shared/protocol.ts";
import { HOME, isSlug } from "../shared/slug.ts";
import { WEB_DIR } from "./assets.ts";
import type { Html } from "./html.ts";
import {
  allPagesPage,
  diffPage,
  historyPage,
  missingPage,
  readPage,
  recentPage,
  revisionPage,
  searchPage,
  shellPage,
  type Side,
} from "./pages.ts";
import { createWiki, readFields, WikiError, type Author, type Wiki } from "./wiki.ts";

export interface AppOptions {
  db: DatabaseSync;
  /** Overrides for the Heimdall client, e.g. a stand-in's address in tests. */
  heimdall?: HeimdallOptions;
  clock?: () => number;
}

const PAGE_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

/** Public pages: anyone may keep them, but must ask again each time (ETag), so edits show at once. */
const PUBLIC_CACHE = "public, no-cache";

/** Heimdall's session cookie. Without it nobody is signed in, and Heimdall needn't be asked. */
const HAS_SESSION = /(?:^|;\s*)heimdall2_sid=/;

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Pages in the sidebar; the rest are on /wiki/pages. */
const SIDE_PAGES = 200;

export function createApp(options: AppOptions): { app: express.Express; wiki: Wiki } {
  const clock = options.clock ?? Date.now;
  const wiki = createWiki(options.db, clock);
  const auth = heimdallAuth({ module: "runar", ...options.heimdall });
  const app = express();
  app.disable("x-powered-by");
  const router = express.Router();

  // Liveness check for the installer (which asks the service directly) and monitoring.
  const healthz: express.RequestHandler = (_req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store").send("ok");
  };
  app.get("/healthz", healthz);
  router.get("/healthz", healthz);

  // Only /wiki is Runar's: the rest of its site is someone else's (the start page, on the server).
  app.get("/", (_req, res) => res.redirect(302, `${BASE}/`));
  app.use(BASE, router);

  // ---- Built files ----------------------------------------------------------------------------

  // Their names carry a hash of their content, so they never change.
  router.use(
    "/assets",
    express.static(join(WEB_DIR, "assets"), { immutable: true, maxAge: "365d", index: false, fallthrough: false }),
  );
  router.get("/favicon.svg", (_req, res) => {
    res.set("Cache-Control", "public, max-age=86400").sendFile(join(WEB_DIR, "favicon.svg"));
  });

  // ---- The API: writing, for Tier 2 and up -------------------------------------------------------

  router.use(
    "/api",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (HAS_SESSION.test(req.headers.cookie ?? "")) return next();
      res.status(401).json({ error: "Not signed in", loginUrl: auth.publicUrl });
    },
    auth.sameOriginWrites,
    auth.requireUser,
    express.json({ limit: "1mb" }),
  );

  const user = (req: express.Request): HeimdallUser => auth.user(req);
  const isAdmin = (u: HeimdallUser) => u.tier === "admin";
  const author = (u: HeimdallUser): Author => wiki.ensureAuthor(u.id, u.name);

  // Each user may make LIMITS.writesPerHour changes an hour.
  const writes = new Map<string, number[]>();
  function tooMany(u: HeimdallUser): boolean {
    const since = clock() - 60 * 60_000;
    const recent = (writes.get(u.id) ?? []).filter((t) => t > since);
    if (recent.length >= LIMITS.writesPerHour) {
      writes.set(u.id, recent);
      return true;
    }
    recent.push(clock());
    writes.set(u.id, recent);
    return false;
  }

  /** Runs a write, answering a refused one (WikiError) with its status and message. */
  function attempt(res: express.Response, u: HeimdallUser, fn: () => void): void {
    if (tooMany(u)) {
      res.status(429).json({ error: `At most ${LIMITS.writesPerHour} changes an hour. Please try again later.` });
      return;
    }
    try {
      fn();
    } catch (err) {
      if (!(err instanceof WikiError)) throw err;
      res.status(err.status).json({ error: err.message, ...err.extra });
    }
  }

  const adminOnly: express.RequestHandler = (req, res, next) => {
    if (isAdmin(user(req))) return next();
    res.status(403).json({ error: "Only admins delete pages and bring them back." });
  };

  const slugParam = (req: express.Request) => String(req.params.slug);

  router.get("/api/me", (req, res) => {
    const u = user(req);
    const me: RunarMe = {
      id: u.id,
      name: u.name,
      ...(u.tierLabel ? { tierLabel: u.tierLabel } : {}),
      accountUrl: auth.publicUrl,
      admin: isAdmin(u),
    };
    res.json(me);
  });

  router.get("/api/titles", (_req, res) => {
    res.json(wiki.titles());
  });

  router.get("/api/pages/:slug", (req, res) => {
    const p = wiki.page(slugParam(req));
    if (!p) return res.status(404).json({ error: "Page not found" });
    const editable: EditablePage = { slug: p.slug, title: p.title, body: p.body, rev: p.rev };
    res.json(editable);
  });

  router.post("/api/pages", (req, res) => {
    const u = user(req);
    const fields = readFields(req.body);
    if (typeof fields === "string") return res.status(400).json({ error: fields });
    attempt(res, u, () => {
      const p = wiki.create(author(u), fields);
      console.log(`${u.username} made page ${p.slug} (version ${p.rev})`);
      res.status(201).json({ slug: p.slug, rev: p.rev, url: pageUrl(p.slug) });
    });
  });

  router.put("/api/pages/:slug", (req, res) => {
    const u = user(req);
    const fields = readFields(req.body);
    if (typeof fields === "string") return res.status(400).json({ error: fields });
    attempt(res, u, () => {
      const { page: p, saved } = wiki.save(author(u), slugParam(req), fields);
      if (saved) console.log(`${u.username} edited page ${p.slug} (version ${p.rev})`);
      res.json({ slug: p.slug, rev: p.rev, url: pageUrl(p.slug), saved });
    });
  });

  router.post("/api/pages/:slug/restore-rev", (req, res) => {
    const u = user(req);
    const n = Number((req.body as { n?: unknown } | undefined)?.n);
    if (!Number.isInteger(n) || n < 1) return res.status(400).json({ error: "Which version?" });
    attempt(res, u, () => {
      const p = wiki.restoreRevision(author(u), slugParam(req), n);
      console.log(`${u.username} restored version ${n} of page ${p.slug} (version ${p.rev})`);
      res.json({ slug: p.slug, rev: p.rev, url: pageUrl(p.slug) });
    });
  });

  router.delete("/api/pages/:slug", adminOnly, (req, res) => {
    const u = user(req);
    attempt(res, u, () => {
      const p = wiki.remove(author(u), slugParam(req));
      console.log(`${u.username} deleted page ${p.slug}`);
      res.json({ slug: p.slug, title: p.title, undoUntil: new Date(clock() + UNDO_MS).toISOString() });
    });
  });

  router.get("/api/deleted", adminOnly, (_req, res) => {
    res.json(wiki.deleted());
  });

  router.post("/api/pages/:slug/undelete", adminOnly, (req, res) => {
    const u = user(req);
    attempt(res, u, () => {
      const p = wiki.undelete(slugParam(req));
      console.log(`${u.username} brought back page ${p.slug}`);
      res.json({ slug: p.slug, url: pageUrl(p.slug) });
    });
  });

  // Your data: every revision the user wrote, as one JSON file. Pages are everyone's, so there is
  // no import (405), as the owner chose.
  router.use(
    dataRoutes({
      module: "runar",
      owner: (req) => auth.user(req).id,
      exportData: (owner) => wiki.exportData(owner),
    }),
  );

  router.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // ---- The public pages ----------------------------------------------------------------------

  function send(res: express.Response, status: number, page: Html, cache = PUBLIC_CACHE): void {
    res.status(status).set(PAGE_HEADERS).set("Cache-Control", cache).type("html").send(`${page}`);
  }

  const side = (current = ""): Side => {
    const titles = wiki.titles();
    return { pages: titles.slice(0, SIDE_PAGES), total: titles.length, recent: wiki.recent(6), current };
  };

  /** A page that doesn't exist: maybe the address is a title ("Runes of Power"), else a 404. */
  function missing(res: express.Response, slug: string): void {
    const found = wiki.resolve(slug);
    if (found && found !== slug) return res.redirect(301, pageUrl(found));
    send(res, 404, missingPage(slug, side()));
  }

  router.get("/", (req, res) => {
    // /wiki and /wiki/ are the same page: keep one address.
    if (req.originalUrl === BASE || req.originalUrl.startsWith(`${BASE}?`)) {
      return res.redirect(301, `${BASE}/${req.originalUrl.slice(BASE.length)}`);
    }
    const p = wiki.page(HOME);
    if (!p) return send(res, wiki.count() === 0 ? 200 : 404, missingPage(HOME, side(HOME), wiki.count() === 0));
    send(res, 200, readPage(p, wiki.linkedFrom(p), wiki.resolve, side(HOME)));
  });

  router.get("/search", (req, res) => {
    const q = text(req.query.q, 100);
    send(res, 200, searchPage(q, q ? wiki.search(q) : [], q ? wiki.resolve(q) : null, side()));
  });
  router.get("/pages", (_req, res) => send(res, 200, allPagesPage(wiki.titles(), side())));
  router.get("/recent", (_req, res) => send(res, 200, recentPage(wiki.recent(100), side())));

  // The editor, the admins' list of deleted pages and Your data are the same page for everyone;
  // their script asks who is there.
  router.get("/new", (req, res) => {
    send(res, 200, shellPage("editor", "New page", { title: text(req.query.title, LIMITS.title) }, side()), "no-store");
  });
  router.get("/deleted", (_req, res) => send(res, 200, shellPage("deleted", "Deleted pages", {}, side()), "no-store"));
  router.get("/your-data", (_req, res) => send(res, 200, shellPage("data", "Your data", {}, side()), "no-store"));

  router.get("/:slug", (req, res) => {
    const slug = slugParam(req);
    if (slug === HOME) return res.redirect(301, `${BASE}/`);
    const p = isSlug(slug) ? wiki.page(slug) : null;
    if (!p) return missing(res, slug);
    send(res, 200, readPage(p, wiki.linkedFrom(p), wiki.resolve, side(p.slug)));
  });

  router.get("/:slug/edit", (req, res) => {
    const p = wiki.page(slugParam(req));
    if (!p) return missing(res, slugParam(req));
    send(res, 200, shellPage("editor", `Edit ${p.title}`, { slug: p.slug }, side(p.slug)), "no-store");
  });

  router.get("/:slug/history", (req, res) => {
    const p = wiki.page(slugParam(req));
    if (!p) return missing(res, slugParam(req));
    send(res, 200, historyPage(p, wiki.revisions(p.slug), side(p.slug)));
  });

  const revNumber = (req: express.Request) => {
    const raw = String(req.params.n);
    return /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : 0;
  };

  router.get("/:slug/rev/:n", (req, res) => {
    const p = wiki.page(slugParam(req));
    const r = p ? wiki.revision(p.slug, revNumber(req)) : null;
    if (!p || !r) return send(res, 404, missingPage("", side()));
    send(res, 200, revisionPage(p, r, wiki.resolve, side(p.slug)));
  });

  router.get("/:slug/diff/:n", (req, res) => {
    const p = wiki.page(slugParam(req));
    const n = revNumber(req);
    const r = p ? wiki.revision(p.slug, n) : null;
    if (!p || !r) return send(res, 404, missingPage("", side()));
    send(res, 200, diffPage(p, n > 1 ? wiki.revision(p.slug, n - 1) : null, r, side(p.slug)));
  });

  router.use((_req, res) => send(res, 404, missingPage("", side())));

  return { app, wiki };
}
