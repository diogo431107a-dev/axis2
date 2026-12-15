// A user's attachments as one zip to download. The zip is built in the background into the
// module's exports folder, kept for ARCHIVE_LIFETIME_MS after it is ready, and then deleted by
// a sweep that runs at start and every hour. One zip per user per module; asking again replaces
// it. One build at a time per module, so a small server isn't swamped.
import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { ARCHIVE_LIFETIME_MS, type ArchiveStatus } from "./file.ts";
import { writeZip, type ZipEntry } from "./zip.ts";

/** Free disk space a build must leave behind. */
export const DISK_RESERVE_BYTES = 2 * 1024 ** 3;

/** One attachment, as the module knows it. */
export interface AttachmentFile {
  /** The id the data file uses for it. */
  id: string;
  /** Its name as the user gave it. */
  name: string;
  /** Where its bytes are, absolute. */
  path: string;
}

/** Refused: answered with `status` and `{ error }`. */
export class ArchiveError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface AttachmentArchivesOptions {
  /** The module's exports folder, e.g. $STATE_DIRECTORY/exports. Made if missing. */
  dir: string;
  /** The module's name, for the zip's file name. */
  module: string;
  /** The owner's attachments now. */
  list: (owner: string) => AttachmentFile[];
  lifetimeMs?: number;
  reserveBytes?: number;
  /** The clock, for tests. */
  now?: () => number;
  /** Free bytes on the disk of `dir`, for tests. */
  freeBytes?: (dir: string) => number;
  /** How often to delete expired zips. 0: never on a timer (tests call sweep()). Default: hourly. */
  sweepEveryMs?: number;
}

export interface AttachmentArchives {
  status(owner: string): ArchiveStatus;
  /** Starts building the owner's zip, replacing any earlier one. Throws ArchiveError. */
  start(owner: string): ArchiveStatus;
  /** Sends the ready zip, whole or one byte range of it (so downloads can resume). */
  send(req: IncomingMessage, res: ServerResponse, owner: string): void;
  /** Deletes the owner's zip now, and drops a build that is under way. */
  remove(owner: string): void;
  /** Deletes the zips of users deleted from Heimdall 2. */
  forgetOwners(ids: readonly string[]): void;
  /** Deletes expired zips and leftovers of interrupted builds. Returns how many files went. */
  sweep(): number;
  /** Resolves once every build asked for so far is finished (for tests). */
  idle(): Promise<void>;
  stop(): void;
}

/** A file name for the owner that reveals nothing and needs no escaping. */
const keyOf = (owner: string) => createHash("sha256").update(owner).digest("hex").slice(0, 32);

/** A user's file name made safe as one part of a path inside the zip. */
export function safeName(name: string): string {
  const cleaned = name
    // oxlint-disable-next-line no-control-regex -- control characters are what it removes
    .replace(/[/\\\u0000-\u001f\u007f]/g, "_")
    .trim()
    .slice(0, 200);
  return cleaned === "" || cleaned === "." || cleaned === ".." ? "file" : cleaned;
}

export function createAttachmentArchives(options: AttachmentArchivesOptions): AttachmentArchives {
  const { dir, module } = options;
  const lifetime = options.lifetimeMs ?? ARCHIVE_LIFETIME_MS;
  const reserve = options.reserveBytes ?? DISK_RESERVE_BYTES;
  const now = options.now ?? Date.now;
  const freeBytes =
    options.freeBytes ??
    ((d: string) => {
      const s = statfsSync(d);
      return s.bavail * s.bsize;
    });
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  const building = new Map<string, { files: number; bytes: number; cancelled: boolean }>();
  const failed = new Map<string, string>();
  let queue: Promise<void> = Promise.resolve();

  const zipOf = (key: string) => join(dir, `${key}.zip`);
  const tmpOf = (key: string) => join(dir, `${key}.zip.tmp`);

  const readyFile = (key: string) => {
    try {
      const st = statSync(zipOf(key));
      if (st.mtimeMs + lifetime <= now()) {
        rmSync(zipOf(key), { force: true });
        return null;
      }
      return st;
    } catch {
      return null;
    }
  };

  function status(owner: string): ArchiveStatus {
    const key = keyOf(owner);
    const job = building.get(key);
    if (job) return { state: "working", files: job.files, bytes: job.bytes };
    const error = failed.get(key);
    if (error !== undefined) return { state: "failed", error };
    const st = readyFile(key);
    if (!st) return { state: "none" };
    return {
      state: "ready",
      bytes: st.size,
      readyAt: new Date(st.mtimeMs).toISOString(),
      expiresAt: new Date(st.mtimeMs + lifetime).toISOString(),
    };
  }

  function start(owner: string): ArchiveStatus {
    const key = keyOf(owner);
    if (building.has(key)) return status(owner);
    const entries: ZipEntry[] = [];
    for (const file of options.list(owner)) {
      try {
        const st = statSync(file.path);
        entries.push({
          name: `${safeName(file.id)}/${safeName(file.name)}`,
          path: file.path,
          size: st.size,
          modifiedAt: st.mtime,
        });
      } catch {
        console.error(`Attachment ${file.id} of ${owner} has no file at ${file.path}; left out of the zip`);
      }
    }
    if (entries.length === 0) throw new ArchiveError(409, "You have no attachments to download");
    const bytes = entries.reduce((sum, e) => sum + e.size, 0);
    const estimate = bytes + entries.reduce((sum, e) => sum + 200 + 2 * Buffer.byteLength(e.name), 0) + 1024;
    if (freeBytes(dir) - estimate < reserve) {
      throw new ArchiveError(
        507,
        `The server is short of disk space for this zip (${Math.ceil(estimate / 1024 ** 2)} MB). Try again later`,
      );
    }
    failed.delete(key);
    rmSync(zipOf(key), { force: true });
    const job = { files: entries.length, bytes, cancelled: false };
    building.set(key, job);
    queue = queue.then(async () => {
      try {
        if (job.cancelled) return;
        await writeZip(entries, tmpOf(key));
        if (job.cancelled) rmSync(tmpOf(key), { force: true });
        else renameSync(tmpOf(key), zipOf(key));
      } catch (err) {
        rmSync(tmpOf(key), { force: true });
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Could not build the attachments zip of ${owner}: ${message}`);
        if (!job.cancelled) failed.set(key, "The zip could not be made. Try again");
      } finally {
        if (building.get(key) === job) building.delete(key);
      }
    });
    return status(owner);
  }

  function send(req: IncomingMessage, res: ServerResponse, owner: string): void {
    const key = keyOf(owner);
    const st = building.has(key) ? null : readyFile(key);
    if (!st) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "There is no zip ready. Prepare one first", code: "not-found" }));
      return;
    }
    const size = st.size;
    const etag = `"${size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const name = `${module}-attachments-${new Date(st.mtimeMs).toISOString().slice(0, 10)}.zip`;
    const headers: Record<string, string | number> = {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Accept-Ranges": "bytes",
      "Last-Modified": new Date(st.mtimeMs).toUTCString(),
      ETag: etag,
      "Cache-Control": "no-store",
    };
    let start = 0;
    let end = size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    const ifRange = req.headers["if-range"];
    if (range && (!ifRange || ifRange === etag) && (range[1] !== "" || range[2] !== "")) {
      if (range[1] === "") {
        start = Math.max(size - Number(range[2]), 0); // the last N bytes
      } else {
        start = Number(range[1]);
        if (range[2] !== "") end = Math.min(Number(range[2]), size - 1);
      }
      if (start > end || start >= size) {
        res.writeHead(416, { "Content-Range": `bytes */${size}` });
        res.end();
        return;
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    headers["Content-Length"] = end - start + 1;
    res.writeHead(status, headers);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    pipeline(createReadStream(zipOf(key), { start, end }), res).catch(() => {
      // The browser went away or paused the download: nothing to do.
    });
  }

  function remove(owner: string): void {
    const key = keyOf(owner);
    const job = building.get(key);
    if (job) {
      job.cancelled = true;
      building.delete(key);
    }
    failed.delete(key);
    rmSync(zipOf(key), { force: true });
  }

  function sweep(): number {
    let removed = 0;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return 0;
    }
    for (const name of names) {
      const key = name.replace(/\.zip(\.tmp)?$/, "");
      if (key === name) continue;
      const path = join(dir, name);
      try {
        if (name.endsWith(".tmp")) {
          if (building.has(key)) continue;
        } else if (statSync(path).mtimeMs + lifetime > now()) {
          continue;
        }
        rmSync(path, { force: true });
        removed++;
      } catch {
        // gone already
      }
    }
    return removed;
  }

  const runSweep = () => {
    const n = sweep();
    if (n > 0) console.log(`Deleted ${n} expired attachment zip${n === 1 ? "" : "s"}`);
  };
  runSweep();
  const every = options.sweepEveryMs ?? 60 * 60_000;
  const timer = every > 0 ? setInterval(runSweep, every) : null;
  timer?.unref();

  return {
    status,
    start,
    send,
    remove,
    forgetOwners: (ids) => ids.forEach(remove),
    sweep,
    idle: () => queue,
    stop: () => {
      if (timer) clearInterval(timer);
    },
  };
}
