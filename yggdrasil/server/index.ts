import { randomUUID } from "node:crypto";
import express from "express";
import { dirname, join } from "node:path";
import { findUser, heimdallAuth, userNames, watchDeletedUsers } from "@axis2/heimdall-client/server";
import { createAttachmentArchives, dataRoutes } from "@axis2/data-exchange/server";
import {
  IMAGE_TYPES,
  LIMITS,
  USER_HEADER,
  isUuid,
  type Person,
  type Share,
  type ShareResult,
  type Shares,
  type UploadedFile,
} from "../shared/protocol.ts";
import { createDataExchange } from "./data.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { createEvents } from "./events.ts";
import { FILES_DIR, TooLargeError, createFiles } from "./files.ts";
import { AccessError, BatchError, createTree } from "./tree.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4006);

const db = openDatabase(DB_FILE);
console.log(`Tree database: ${DB_FILE}`);
const tree = createTree(db);
const files = createFiles(FILES_DIR);
const events = createEvents();

// An upload is refused if it would leave less than this free on the disk, which other services
// (mail, say) share.
const MIN_FREE_BYTES = Number(process.env.YGGDRASIL_MIN_FREE_MB ?? 2048) * 1024 * 1024;

// The trees and files of users deleted from Heimdall go for good: checked now and every hour.
// The last deletion seen is saved with the tree, so each one is handled once. VACUUM gives the
// space back to the disk.
const data = createDataExchange(db, tree);
// Zips of a user's files, kept 48 hours, next to the files folder.
const archives = createAttachmentArchives({
  dir: join(dirname(FILES_DIR), "exports"),
  module: "yggdrasil",
  list: (owner) => data.files(owner).map((f) => ({ ...f, path: files.path(f.id) })),
  // A zip leaves as much disk free as uploads do.
  reserveBytes: MIN_FREE_BYTES,
});

const deletedUsers = watchDeletedUsers({
  lastSeq: () => tree.lastDeletedSeq(),
  onDeleted(ids, seq) {
    const { removed, fileIds } = tree.forgetOwners(ids, seq);
    archives.forgetOwners(ids);
    for (const id of fileIds) files.remove(id);
    for (const { owner, rows } of removed) console.log(`Deleted ${rows} bullets of ${owner}, deleted from Heimdall`);
    if (removed.length > 0 || fileIds.length > 0) db.exec("VACUUM");
  },
});

// Deleted bullets go for good after 30 days, and so do files no bullet has referred to for as
// long: checked now and once a day.
function purge() {
  const purged = tree.purge();
  if (purged > 0) console.log(`Purged ${purged} deleted bullets (and everything under them)`);
  const unused = tree.purgeFiles();
  for (const id of unused) files.remove(id);
  if (unused.length > 0) console.log(`Purged ${unused.length} files no bullet refers to any more`);
}
purge();
setInterval(purge, 24 * 60 * 60_000).unref();

// Files on disk the database doesn't know: uploads cut off by a restart, removed users' files.
const swept = files.sweep(tree.fileIds());
if (swept > 0) console.log(`Deleted ${swept} files on disk that no longer belong to anyone`);

const auth = heimdallAuth({ module: "yggdrasil" });
const app = express();
app.disable("x-powered-by");

// Liveness check for the installer and monitoring. Every module answers it.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

// ── Uploads ─────────────────────────────────────────────────────────────────────────────────
// A file is sent as it is (application/octet-stream), not as JSON, so these two routes come
// before sameOriginWrites and check the same things themselves. They also require the page's
// X-Yggdrasil-User header: a page on another site can't send a header like that without asking
// first (a CORS preflight), and nothing here ever says yes.

/**
 * Answers before the body has been read. The connection is closed afterwards, rather than
 * reading (and throwing away) up to 200 MB the browser is still sending.
 */
function refuse(res: express.Response, status: number, error: string) {
  res.set("Connection", "close").status(status).json({ error });
}

const uploadGuard: express.RequestHandler = (req, res, next) => {
  const origin = req.get("origin");
  if (origin) {
    let host: string | undefined;
    try {
      host = new URL(origin).host;
    } catch {
      // malformed: treat as foreign
    }
    if (host !== req.get("host")) return void refuse(res, 403, "Cross-origin request refused");
  }
  const expected = req.get(USER_HEADER);
  if (!expected) return void refuse(res, 403, `${USER_HEADER} is required`);
  if (expected !== auth.user(req).id) return void refuse(res, 409, "Someone else is signed in now");
  if (req.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/octet-stream")
    return void refuse(res, 415, "Expected application/octet-stream");
  res.set("Cache-Control", "no-store");
  next();
};

/** The length the request announces, if it is within `limit`; otherwise answers and returns null. */
function bodyLength(req: express.Request, res: express.Response, limit: number): number | null {
  const header = req.get("content-length");
  const length = Number(header);
  if (!header || !Number.isSafeInteger(length) || length < 0) {
    refuse(res, 411, "Content-Length is required");
    return null;
  }
  if (length > limit) {
    refuse(res, 413, `Files can be at most ${Math.round(limit / 1024 / 1024)} MB`);
    return null;
  }
  return length;
}

/** A file name as given, made safe to show and to send back in a header. */
function cleanName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  // oxlint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim();
  return clean && clean.length <= LIMITS.fileNameChars ? clean : null;
}

/** Whether an upload failed because the browser stopped sending (the tab was closed, say). */
const cutOff = (req: express.Request, err: unknown) =>
  req.destroyed || (err as NodeJS.ErrnoException).code === "ERR_STREAM_PREMATURE_CLOSE";

// Upload a file into a bullet the user may change: POST /api/files?node=<id>&name=<file name>
app.post("/api/files", auth.requireUser, uploadGuard, async (req, res) => {
  const { id: user } = auth.user(req);
  const node = req.query.node;
  const name = cleanName(req.query.name);
  if (!isUuid(node)) return void refuse(res, 400, "node must be a bullet's id");
  if (!name) return void refuse(res, 400, `name must be 1 to ${LIMITS.fileNameChars} characters`);
  const length = bodyLength(req, res, LIMITS.fileBytes);
  if (length === null) return;
  if (files.freeBytes() - length < MIN_FREE_BYTES) {
    return void refuse(res, 507, "The server is running out of disk space, so it takes no more files");
  }
  let owner: string;
  try {
    owner = tree.uploadOwner(user, node);
  } catch (err) {
    if (err instanceof AccessError) return void refuse(res, err.status, err.message);
    throw err;
  }
  const id = randomUUID();
  try {
    const { size, type } = await files.save(req, id, LIMITS.fileBytes);
    tree.addFile({ id, owner, uploader: user, name, type, size });
    res.status(201).json({ id, name, type, size } satisfies UploadedFile);
  } catch (err) {
    files.remove(id);
    if (err instanceof TooLargeError) return void refuse(res, 413, "The file is larger than it said");
    if (cutOff(req, err)) return; // nobody is left to answer
    throw err;
  }
});

// An image's preview, made by the browser that uploaded it: PUT /api/files/<id>/preview
app.put("/api/files/:id/preview", auth.requireUser, uploadGuard, async (req, res) => {
  const id = String(req.params.id).toLowerCase();
  if (!isUuid(id)) return void refuse(res, 404, "No such file");
  try {
    tree.previewTarget(auth.user(req).id, id);
  } catch (err) {
    if (err instanceof AccessError) return void refuse(res, err.status, err.message);
    throw err;
  }
  if (bodyLength(req, res, LIMITS.previewBytes) === null) return;
  try {
    const { type } = await files.save(req, id, LIMITS.previewBytes, true);
    if (type !== "image/webp" && type !== "image/jpeg") {
      files.removePreview(id);
      return void refuse(res, 415, "A preview must be a WebP or JPEG image");
    }
    tree.setPreview(id);
    res.status(204).end();
  } catch (err) {
    files.removePreview(id);
    if (err instanceof TooLargeError) return void refuse(res, 413, "The preview is larger than it said");
    if (cutOff(req, err)) return;
    throw err;
  }
});

app.use("/api", auth.sameOriginWrites, auth.requireUser, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // A page names the user (their Heimdall id) whose tree it shows. If someone else has signed in since (in another
  // tab), its changes must not land in their tree: 409 makes it reload as the new user.
  const expected = req.get(USER_HEADER) ?? req.query.user;
  if (typeof expected === "string" && expected !== auth.user(req).id) {
    return void res.status(409).json({ error: "Someone else is signed in now" });
  }
  next();
});
// Bodies are read only once the user is known: anyone could send large ones otherwise.
// An imported data file holds the whole outline; an OPML import sends a few thousand bullets.
app.use("/api/data", express.json({ limit: "64mb" }));
app.use("/api", express.json({ limit: "10mb" }));

// The signed-in user
app.get("/api/me", auth.me);

/**
 * The current names of these Heimdall ids. When Heimdall can't be asked, nobody's names: the
 * page then says "someone" rather than failing to load the tree.
 */
async function people(ids: Iterable<string>): Promise<Map<string, Person>> {
  try {
    return await userNames(ids);
  } catch (err) {
    console.error("Could not ask Heimdall for names:", err instanceof Error ? err.message : err);
    return new Map();
  }
}

/** The lists of shares with the names of everyone in them. */
async function withPeople(shares: Shares): Promise<Shares> {
  const ids = new Set<string>();
  for (const b of shares.byMe) for (const s of b.shares) ids.add(s.id);
  for (const s of shares.withMe) ids.add(s.owner);
  if (ids.size === 0) return shares;
  return { ...shares, people: Object.fromEntries(await people(ids)) };
}

/** Shares with the current names of the people in them. */
async function named(shares: Share[]): Promise<Share[]> {
  const names = await people(shares.map((s) => s.id));
  return shares.map((s) => ({ ...s, person: names.get(s.id) ?? null }));
}

// The whole tree, as the page loads it
app.get("/api/tree", async (req, res) => {
  const loaded = tree.load(auth.user(req).id);
  res.json({ ...loaded, shares: await withPeople(loaded.shares) });
});

// What changed after a revision the page already has
app.get("/api/changes", async (req, res) => {
  const since = Number(req.query.since);
  if (!Number.isSafeInteger(since) || since < 0)
    return void res.status(400).json({ error: "since must be a revision" });
  const changes = tree.changesSince(auth.user(req).id, since);
  res.json(changes.reset ? changes : { ...changes, shares: await withPeople(changes.shares) });
});

// A batch of changes, saved as one revision and announced to the user's other tabs
app.post("/api/ops", (req, res) => {
  const { clientId, ops } = (req.body ?? {}) as { clientId?: unknown; ops?: unknown };
  if (typeof clientId !== "string" || !clientId || clientId.length > LIMITS.clientIdChars) {
    return void res.status(400).json({ error: "clientId must be a short string" });
  }
  const { id: user } = auth.user(req);
  try {
    const notify = new Set<string>();
    const result = tree.applyOps(user, ops, notify);
    // The user's other tabs, and whoever else sees the bullets changed.
    if (result.rev !== null) for (const u of notify) events.publish(u, { rev: result.rev, clientId });
    res.json(result);
  } catch (err) {
    if (err instanceof BatchError) return void res.status(400).json({ error: err.message });
    throw err;
  }
});

// Sharing. The owner names someone by their exact username or email address; Heimdall says who
// that is (never a search), and the share keeps their id. Every change reaches the pages of
// whoever it concerns as a "rev" event.
const announce = (notify: Set<string>) => {
  const rev = tree.currentRev();
  for (const u of notify) events.publish(u, { rev, clientId: "share" });
};

app.get("/api/nodes/:id/shares", async (req, res) => {
  try {
    res.json(await named(tree.shares(auth.user(req).id, req.params.id)));
  } catch (err) {
    if (err instanceof AccessError) return void res.status(err.status).json({ error: err.message });
    throw err;
  }
});
app.post("/api/nodes/:id/shares", async (req, res) => {
  const { id: user } = auth.user(req);
  const body = (req.body ?? {}) as { q?: unknown; permission?: unknown };
  const q = typeof body.q === "string" ? body.q.trim() : "";
  if (!q || q.length > 320) return void res.status(400).json({ error: "Type a username or an email address" });
  try {
    tree.shares(user, req.params.id); // only the owner gets as far as asking Heimdall
    let person;
    try {
      person = await findUser(q, "yggdrasil");
    } catch (err) {
      console.error("Could not ask Heimdall who to share with:", err instanceof Error ? err.message : err);
      return void res.status(503).json({ error: "Heimdall can't be asked right now. Try again in a moment." });
    }
    if (!person) return void res.status(404).json({ error: "No user by that name or address." });
    const notify = new Set<string>();
    const shares = tree.putShare(user, req.params.id, person.id, body.permission, notify);
    announce(notify);
    res.json({ shares: await named(shares), added: person } satisfies ShareResult);
  } catch (err) {
    if (err instanceof AccessError) return void res.status(err.status).json({ error: err.message });
    throw err;
  }
});
app.put("/api/nodes/:id/shares/:person", async (req, res) => {
  const { id: user } = auth.user(req);
  const { permission } = (req.body ?? {}) as { permission?: unknown };
  try {
    if (!tree.shares(user, req.params.id).some((s) => s.id === req.params.person))
      return void res.status(404).json({ error: "The bullet isn't shared with them" });
    const notify = new Set<string>();
    const shares = tree.putShare(user, req.params.id, req.params.person, permission, notify);
    announce(notify);
    res.json(await named(shares));
  } catch (err) {
    if (err instanceof AccessError) return void res.status(err.status).json({ error: err.message });
    throw err;
  }
});
// "me" takes a bullet shared with the user off their list.
app.delete("/api/nodes/:id/shares/:person", (req, res) => {
  const { id: user } = auth.user(req);
  try {
    const notify = new Set<string>();
    tree.removeShare(user, req.params.id, req.params.person === "me" ? user : req.params.person, notify);
    announce(notify);
    res.status(204).end();
  } catch (err) {
    if (err instanceof AccessError) return void res.status(err.status).json({ error: err.message });
    throw err;
  }
});

/** A file name for Content-Disposition (RFC 5987). */
const headerName = (name: string) =>
  encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// A file (or an image's preview): to its owner, its uploader, and whoever sees a bullet that
// refers to it. Others get 404, as for a file that doesn't exist.
function sendFile(req: express.Request, res: express.Response, wantPreview: boolean) {
  const id = String(req.params.id).toLowerCase();
  const file = isUuid(id) ? tree.fileFor(auth.user(req).id, id) : null;
  if (!file) return void res.status(404).json({ error: "No such file" });
  const preview = wantPreview && file.has_preview === 1;
  const type = preview ? files.typeOf(files.path(id, true)) : file.type;
  // Only images are shown in the page; anything else (HTML and SVG included) is downloaded, so no
  // uploaded file ever runs as a page of Yggdrasil's. The sandbox stops scripts even so.
  const disposition = IMAGE_TYPES.has(type) ? "inline" : "attachment";
  res.sendFile(
    files.path(id, preview),
    {
      cacheControl: false,
      headers: {
        "Content-Type": type,
        "Content-Disposition": `${disposition}; filename*=UTF-8''${headerName(file.name)}`,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        // A file never changes: a new upload is a new id.
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    },
    (err) => {
      // Its bytes are gone (deleted by hand, say), or the download was cut off.
      if (err && !res.headersSent) res.status(404).json({ error: "No such file" });
    },
  );
}

app.get("/api/files/:id", (req, res) => sendFile(req, res, false));
app.get("/api/files/:id/preview", (req, res) => sendFile(req, res, true));

// Your data: the whole outline as one JSON file, imported back in its place, and a zip of the
// files. After an import every page showing part of the tree loads it again (its revision
// resets them), and the bytes of files the import deleted go.
app.use(
  dataRoutes({
    module: "yggdrasil",
    owner: (req) => auth.user(req).id,
    exportData: (owner) => data.exportData(owner),
    importData: (owner, file, preview) =>
      data.importData(owner, file, preview, ({ rev, notify, removedFiles }) => {
        for (const id of removedFiles) files.remove(id);
        for (const u of notify) events.publish(u, { rev, clientId: "import" });
      }),
    archives,
  }),
);

// Live updates: a "rev" event each time the user's tree, or a bullet shared with them, changes
app.get("/api/events", (req, res) => {
  events.subscribe(auth.user(req).id, req, res);
});

// Express 5 hands a failure to listen (e.g. the port is taken) to this callback. Exiting with an
// error lets systemd see it (Restart=on-failure) instead of a quiet, successful exit.
const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not listen on ${HOST}:${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Listening on http://${HOST}:${PORT}`);
});
// Node gives up on a request after 5 minutes; a 200 MB upload over a slow line takes longer.
server.requestTimeout = 60 * 60_000;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // Event streams never end on their own, so they are closed first.
    deletedUsers.stop();
    archives.stop();
    events.closeAll();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
