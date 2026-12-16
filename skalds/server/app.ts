// Skalds, built as an Express app so tests can run it against a stand-in Heimdall. index.ts starts
// it with the settings from the environment.
//
// Everything is under /blog (BASE): the public pages, which need no account, and /blog/api, where
// only a Heimdall user whose plan includes Skalds (Tier 2 and up) may write.
import express from "express";
import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { heimdallAuth, type HeimdallOptions, type HeimdallUser } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import { BASE, LIMITS, UNDO_MS, type EditablePost, type SkaldsMe } from "../shared/protocol.ts";
import { WEB_DIR } from "./assets.ts";
import type { Html } from "./html.ts";
import { dataPage, editorPage, frontPage, notFoundPage, postPage, postUrl } from "./pages.ts";
import { createPosts, readFields, type Post, type Posts } from "./posts.ts";

export interface AppOptions {
  db: DatabaseSync;
  /** Overrides for the Heimdall client, e.g. a stand-in's address in tests. */
  heimdall?: HeimdallOptions;
  clock?: () => number;
}

/** Posts on a page of the front page. */
export const PAGE_SIZE = 24;

const PAGE_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

/** Heimdall's session cookie. Without it nobody is signed in, and Heimdall needn't be asked. */
const HAS_SESSION = /(?:^|;\s*)heimdall2_sid=/;

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

export function createApp(options: AppOptions): { app: express.Express; posts: Posts } {
  const clock = options.clock ?? Date.now;
  const posts = createPosts(options.db, clock);
  const auth = heimdallAuth({ module: "skalds", ...options.heimdall });
  const app = express();
  app.disable("x-powered-by");
  const blog = express.Router();

  // Liveness check for the installer (which asks the service directly) and monitoring.
  const healthz: express.RequestHandler = (_req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store").send("ok");
  };
  app.get("/healthz", healthz);
  blog.get("/healthz", healthz);

  // Only /blog is Skalds's: the rest of its site is someone else's (the start page, on the server).
  app.get("/", (_req, res) => res.redirect(302, `${BASE}/`));
  app.use(BASE, blog);

  // ---- Built files ----------------------------------------------------------------------------

  // Their names carry a hash of their content, so they never change.
  blog.use(
    "/assets",
    express.static(join(WEB_DIR, "assets"), { immutable: true, maxAge: "365d", index: false, fallthrough: false }),
  );
  blog.get("/favicon.svg", (_req, res) => {
    res.set("Cache-Control", "public, max-age=86400").sendFile(join(WEB_DIR, "favicon.svg"));
  });

  // ---- The API: writing, for Tier 2 and up ------------------------------------------------------

  blog.use(
    "/api",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (HAS_SESSION.test(req.headers.cookie ?? "")) return next();
      res.status(401).json({ error: "Not signed in", loginUrl: auth.publicUrl });
    },
    auth.sameOriginWrites,
    auth.requireUser,
  );
  blog.use("/api/data", express.json({ limit: "64mb" }));
  blog.use("/api", express.json({ limit: "1mb" }));

  const user = (req: express.Request): HeimdallUser => auth.user(req);
  const isAdmin = (u: HeimdallUser) => u.tier === "admin";

  /** Whether this user may edit and delete this post: its author, or an admin. */
  const mayChange = (u: HeimdallUser, p: Post) => isAdmin(u) || posts.authorOf(u.id)?.key === p.authorKey;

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
  const slowDown = (res: express.Response) =>
    res
      .status(429)
      .json({ error: `At most ${LIMITS.writesPerHour} posts and changes an hour. Please try again later.` });

  blog.get("/api/me", (req, res) => {
    const u = user(req);
    const me: SkaldsMe = {
      id: u.id,
      name: u.name,
      ...(u.tierLabel ? { tierLabel: u.tierLabel } : {}),
      accountUrl: auth.publicUrl,
      admin: isAdmin(u),
      authorKey: posts.authorOf(u.id)?.key ?? null,
    };
    res.json(me);
  });

  blog.get("/api/tags", (_req, res) => {
    res.json(posts.tags());
  });

  /** A post this user may change, or a 404 for any other (as for one that doesn't exist). */
  function changeable(req: express.Request, res: express.Response): Post | null {
    const p = posts.byId(String(req.params.id));
    if (!p || p.deletedAt || !mayChange(user(req), p)) {
      res.status(404).json({ error: "Post not found" });
      return null;
    }
    return p;
  }

  const saved = (p: Post) => ({ id: p.id, slug: p.slug, url: postUrl(p.slug) });

  blog.get("/api/posts/:id", (req, res) => {
    const p = changeable(req, res);
    if (!p) return;
    const editable: EditablePost = {
      id: p.id,
      slug: p.slug,
      title: p.title,
      tag: p.tag,
      body: p.body,
      pal: p.pal,
      seed: p.seed,
      authorKey: p.authorKey,
      authorName: p.authorName,
      createdAt: p.createdAt,
    };
    res.json(editable);
  });

  blog.post("/api/posts", (req, res) => {
    const u = user(req);
    const fields = readFields(req.body);
    if (typeof fields === "string") return res.status(400).json({ error: fields });
    if (tooMany(u)) return slowDown(res);
    const p = posts.create(posts.ensureAuthor(u.id, u.name), fields);
    console.log(`${u.username} published "${p.title}" (${p.slug})`);
    res.status(201).json(saved(p));
  });

  blog.put("/api/posts/:id", (req, res) => {
    const p = changeable(req, res);
    if (!p) return;
    const fields = readFields(req.body);
    if (typeof fields === "string") return res.status(400).json({ error: fields });
    if (tooMany(user(req))) return slowDown(res);
    res.json(saved(posts.update(p.id, fields)));
  });

  blog.delete("/api/posts/:id", (req, res) => {
    const p = changeable(req, res);
    if (!p) return;
    const u = user(req);
    if (tooMany(u)) return slowDown(res);
    posts.remove(p.id);
    console.log(`${u.username} deleted "${p.title}" (${p.slug})`);
    res.json({ id: p.id, title: p.title, undoUntil: new Date(clock() + UNDO_MS).toISOString() });
  });

  blog.post("/api/posts/:id/restore", (req, res) => {
    const u = user(req);
    const p = posts.byId(String(req.params.id));
    if (!p || !p.deletedAt || !mayChange(u, p)) return res.status(404).json({ error: "Post not found" });
    if (!posts.restore(p.id)) return res.status(410).json({ error: "It's too late to bring this post back." });
    res.json(saved(p));
  });

  // Your data: the user's own posts as a JSON file, and back. dataRoutes hands importData only the
  // user's id; the byline of someone who hasn't posted yet is their Heimdall name, as for a first
  // post, noted by owner(), which dataRoutes asks first on the same request.
  const nameOf = new Map<string, string>();
  blog.use(
    dataRoutes({
      module: "skalds",
      owner: (req) => {
        const u = auth.user(req);
        nameOf.set(u.id, u.name);
        return u.id;
      },
      exportData: (owner) => posts.exportData(owner),
      importData: (owner, file, preview) => posts.importData(owner, nameOf.get(owner) ?? "", file, preview),
    }),
  );

  blog.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // ---- The public pages ----------------------------------------------------------------------

  function send(res: express.Response, status: number, page: Html, cache = "public, max-age=60"): void {
    res.status(status).set(PAGE_HEADERS).set("Cache-Control", cache).type("html").send(`${page}`);
  }

  blog.get("/", (req, res) => {
    // /blog and /blog/ are the same page: keep one address.
    if (req.originalUrl === BASE || req.originalUrl.startsWith(`${BASE}?`)) {
      return res.redirect(301, `${BASE}/${req.originalUrl.slice(BASE.length)}`);
    }
    const q = text(req.query.q, 100);
    const tag = text(req.query.tag, LIMITS.tag);
    const by = text(req.query.by, 40);
    const page = Math.max(1, Math.min(10_000, Number.parseInt(String(req.query.page ?? "1"), 10) || 1));
    const found = posts.list({ q, tag, by, offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE });
    send(
      res,
      200,
      frontPage({
        posts: found.posts,
        total: found.total,
        page,
        pages: Math.max(1, Math.ceil(found.total / PAGE_SIZE)),
        q,
        tag,
        by,
        tags: posts.tags(),
        authors: posts.authors(),
        counts: posts.counts(),
      }),
    );
  });

  // The editor and Your data are the same page for everyone; their script asks who is there.
  blog.get("/write", (_req, res) => send(res, 200, editorPage(null), "no-store"));
  blog.get("/edit/:id", (req, res) => send(res, 200, editorPage(String(req.params.id)), "no-store"));
  blog.get("/your-data", (_req, res) => send(res, 200, dataPage(), "no-store"));

  blog.get("/:slug", (req, res) => {
    const p = posts.bySlug(String(req.params.slug));
    if (!p) return send(res, 404, notFoundPage(posts.counts()));
    send(res, 200, postPage(p, posts.readNext(p), posts.counts()));
  });

  blog.use((_req, res) => send(res, 404, notFoundPage(posts.counts())));

  return { app, posts };
}
