// Every query of Skalds's posts and authors. Reading is for everyone; every change names the
// author (or an admin) it is made for, and app.ts checks who may make it.
import { randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  dataFile,
  mirror,
  previewOrApply,
  readDataFile,
  readId,
  readInteger,
  readList,
  readObject,
  readText,
  type ImportResult,
} from "@axis2/data-exchange/server";
import { PALETTES, SEED_MAX } from "../shared/cover.ts";
import { DEFAULT_TAG, LIMITS, UNDO_MS, type PostFields } from "../shared/protocol.ts";

export interface Author {
  key: string;
  heimdallId: string | null;
  name: string;
}

export interface Post extends PostFields {
  id: string;
  slug: string;
  authorKey: string;
  authorName: string;
  createdAt: string;
  updatedAt: string | null;
  deletedAt: string | null;
}

interface PostRow {
  id: string;
  slug: string;
  author_key: string;
  author_name: string;
  title: string;
  tag: string;
  body: string;
  pal: number;
  seed: number;
  created_at: string;
  updated_at: string | null;
  deleted_at: string | null;
}

const toPost = (r: PostRow): Post => ({
  id: r.id,
  slug: r.slug,
  authorKey: r.author_key,
  authorName: r.author_name,
  title: r.title,
  tag: r.tag,
  body: r.body,
  pal: r.pal,
  seed: r.seed,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  deletedAt: r.deleted_at,
});

const SELECT = `SELECT p.*, a.name AS author_name FROM posts p JOIN authors a ON a.key = p.author_key`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A post's fields from a request body, cleaned, or a message saying what is wrong. */
export function readFields(body: unknown): PostFields | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.title !== "string" || typeof b.body !== "string") return "A post needs a title and a story.";
  const title = b.title.trim();
  const text = b.body.trim();
  const tag = typeof b.tag === "string" ? b.tag.trim() : "";
  if (!title || !text) return "A post needs a title and a story.";
  if (title.length > LIMITS.title) return `The title can have at most ${LIMITS.title} characters.`;
  if (tag.length > LIMITS.tag) return `The tag can have at most ${LIMITS.tag} characters.`;
  if (text.length > LIMITS.body) return `The story can have at most ${LIMITS.body.toLocaleString("en-US")} characters.`;
  const pal = Number(b.pal);
  const seed = Number(b.seed);
  if (!Number.isInteger(pal) || pal < 0 || pal >= PALETTES.length) return "Choose one of the cover's palettes.";
  if (!Number.isInteger(seed) || seed < 0 || seed > SEED_MAX) return "The cover's shapes are out of range.";
  return { title, tag: tag || DEFAULT_TAG, body: text, pal, seed };
}

/** "My first post!" → "my-first-post", at most 50 characters. */
export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50)
      .replace(/-$/, "") || "post"
  );
}

const shortId = () => randomBytes(4).readUInt32BE(0).toString(36).padStart(5, "0").slice(-5);

/** `% _ \` taken literally in a LIKE pattern. */
const likeText = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export interface ListOptions {
  q?: string;
  tag?: string;
  by?: string;
  offset: number;
  limit: number;
}

export function createPosts(db: DatabaseSync, clock: () => number = Date.now) {
  const now = () => new Date(clock()).toISOString();

  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  // ---- Authors ------------------------------------------------------------------------------

  function authorOf(heimdallId: string): Author | null {
    const r = db.prepare("SELECT key, heimdall_id, name FROM authors WHERE heimdall_id = ?").get(heimdallId) as
      { key: string; heimdall_id: string; name: string } | undefined;
    return r ? { key: r.key, heimdallId: r.heimdall_id, name: r.name } : null;
  }

  /** This account's author row, made on their first post with the name they have then. */
  function ensureAuthor(heimdallId: string, name: string): Author {
    const found = authorOf(heimdallId);
    if (found) return found;
    const author: Author = { key: shortId() + shortId(), heimdallId, name: name.trim() || "A skald" };
    db.prepare("INSERT INTO authors (key, heimdall_id, name, created_at) VALUES (?, ?, ?, ?)").run(
      author.key,
      heimdallId,
      author.name,
      now(),
    );
    return author;
  }

  /** The authors with posts to read, by name. */
  function authors(): { key: string; name: string }[] {
    return db
      .prepare(
        `SELECT DISTINCT a.key, a.name FROM authors a JOIN posts p ON p.author_key = a.key
         WHERE p.deleted_at IS NULL ORDER BY a.name COLLATE NOCASE`,
      )
      .all() as { key: string; name: string }[];
  }

  // ---- Reading ------------------------------------------------------------------------------

  /** Posts to read, newest first, with how many match in all. */
  function list(o: ListOptions): { posts: Post[]; total: number } {
    const where = ["p.deleted_at IS NULL"];
    const args: string[] = [];
    if (o.tag) {
      where.push("p.tag = ?");
      args.push(o.tag);
    }
    if (o.by) {
      where.push("p.author_key = ?");
      args.push(o.by);
    }
    const q = o.q?.trim();
    if (q) {
      where.push(
        "(p.title LIKE ? ESCAPE '\\' OR p.body LIKE ? ESCAPE '\\' OR p.tag LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\')",
      );
      const pattern = likeText(q);
      args.push(pattern, pattern, pattern, pattern);
    }
    const sql = `${SELECT} WHERE ${where.join(" AND ")}`;
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM (${sql})`).get(...args) as { n: number }).n;
    const rows = db
      .prepare(`${sql} ORDER BY p.created_at DESC, p.id LIMIT ? OFFSET ?`)
      .all(...args, o.limit, o.offset) as unknown as PostRow[];
    return { posts: rows.map(toPost), total };
  }

  /** Every tag in use, by name. */
  function tags(): string[] {
    return (
      db.prepare("SELECT DISTINCT tag FROM posts WHERE deleted_at IS NULL ORDER BY tag COLLATE NOCASE").all() as {
        tag: string;
      }[]
    ).map((r) => r.tag);
  }

  function counts(): { posts: number; authors: number } {
    return db
      .prepare("SELECT COUNT(*) AS posts, COUNT(DISTINCT author_key) AS authors FROM posts WHERE deleted_at IS NULL")
      .get() as { posts: number; authors: number };
  }

  function bySlug(slug: string): Post | null {
    const r = db.prepare(`${SELECT} WHERE p.slug = ? AND p.deleted_at IS NULL`).get(slug) as PostRow | undefined;
    return r ? toPost(r) : null;
  }

  /** A post, deleted or not. */
  function byId(id: string): Post | null {
    const r = db.prepare(`${SELECT} WHERE p.id = ?`).get(id) as PostRow | undefined;
    return r ? toPost(r) : null;
  }

  /** What to read after `post`: the same author's previous post, else the previous one, else the newest. */
  function readNext(post: Post): Post | null {
    const older = (extra: string, ...args: string[]) =>
      db
        .prepare(
          `${SELECT} WHERE p.deleted_at IS NULL AND p.id <> ? AND p.created_at <= ? ${extra}
           ORDER BY p.created_at DESC LIMIT 1`,
        )
        .get(post.id, post.createdAt, ...args) as PostRow | undefined;
    const r =
      older("AND p.author_key = ?", post.authorKey) ??
      older("") ??
      (db
        .prepare(`${SELECT} WHERE p.deleted_at IS NULL AND p.id <> ? ORDER BY p.created_at DESC LIMIT 1`)
        .get(post.id) as PostRow | undefined);
    return r ? toPost(r) : null;
  }

  // ---- Writing ------------------------------------------------------------------------------

  function newSlug(title: string): string {
    const base = slugify(title);
    for (;;) {
      const slug = `${base}-${shortId()}`;
      if (!db.prepare("SELECT 1 FROM posts WHERE slug = ?").get(slug)) return slug;
    }
  }

  function insert(id: string, author: Author, f: PostFields, createdAt: string): void {
    db.prepare(
      `INSERT INTO posts (id, slug, author_key, title, tag, body, pal, seed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, newSlug(f.title), author.key, f.title, f.tag, f.body, f.pal, f.seed, createdAt);
  }

  function create(author: Author, f: PostFields): Post {
    const id = randomUUID();
    insert(id, author, f, now());
    return byId(id)!;
  }

  /** Changes a post's words and cover. Its address stays, so links to it keep working. */
  function update(id: string, f: PostFields): Post {
    db.prepare("UPDATE posts SET title = ?, tag = ?, body = ?, pal = ?, seed = ?, updated_at = ? WHERE id = ?").run(
      f.title,
      f.tag,
      f.body,
      f.pal,
      f.seed,
      now(),
      id,
    );
    return byId(id)!;
  }

  /** Takes a post off the blog. It can be brought back for UNDO_MS. */
  function remove(id: string): void {
    db.prepare("UPDATE posts SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").run(now(), id);
  }

  /** Brings back a post deleted less than UNDO_MS ago. False when it is too late. */
  function restore(id: string): boolean {
    const since = new Date(clock() - UNDO_MS).toISOString();
    const r = db.prepare("UPDATE posts SET deleted_at = NULL WHERE id = ? AND deleted_at >= ?").run(id, since);
    return Number(r.changes) > 0;
  }

  /** Deletes for good the posts deleted more than a day ago. */
  function purge(): number {
    const before = new Date(clock() - 24 * 60 * 60_000).toISOString();
    return Number(db.prepare("DELETE FROM posts WHERE deleted_at < ?").run(before).changes);
  }

  // ---- Accounts deleted in Heimdall ---------------------------------------------------------

  function lastDeletedSeq(): number {
    const r = db.prepare("SELECT value FROM meta WHERE key = 'deleted_seq'").get() as { value: string } | undefined;
    return r ? Number(r.value) : 0;
  }

  /**
   * Forgets these Heimdall accounts: their posts stay under the name they had, and nobody can act
   * as their author again. Saves `seq` in the same transaction.
   */
  function forgetAccounts(ids: string[], seq: number): number {
    return transaction(() => {
      let forgotten = 0;
      const clear = db.prepare("UPDATE authors SET heimdall_id = NULL WHERE heimdall_id = ?");
      for (const id of ids) forgotten += Number(clear.run(id).changes);
      db.prepare(
        "INSERT INTO meta (key, value) VALUES ('deleted_seq', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      ).run(String(seq));
      return forgotten;
    });
  }

  // ---- Your data ----------------------------------------------------------------------------

  function ownRows(heimdallId: string): Post[] {
    return (
      db
        .prepare(`${SELECT} WHERE a.heimdall_id = ? AND p.deleted_at IS NULL ORDER BY p.created_at, p.id`)
        .all(heimdallId) as unknown as PostRow[]
    ).map(toPost);
  }

  /** The user's own posts, as a data file. */
  function exportData(heimdallId: string) {
    return dataFile("skalds", {
      posts: ownRows(heimdallId).map((p) => ({
        id: p.id,
        title: p.title,
        tag: p.tag,
        body: p.body,
        palette: p.pal,
        seed: p.seed,
        address: p.slug,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
    });
  }

  /**
   * Replaces the user's posts with the file's: an id of theirs is overwritten, a post without an
   * id is published, and their posts the file leaves out are deleted. `name` is the byline for a
   * user who hasn't posted yet.
   */
  function importData(heimdallId: string, name: string, input: unknown, preview: boolean): ImportResult {
    const file = readDataFile(input, "skalds");
    const incoming = readList(file.posts, "posts", { max: LIMITS.importPosts }).map((value, i) => {
      const where = `posts[${i}]`;
      const p = readObject(value, where);
      const fields = {
        title: readText(p.title, `${where}.title`, { max: LIMITS.title, empty: false, trim: true }),
        tag: readText(p.tag, `${where}.tag`, { max: LIMITS.tag, optional: true, trim: true }) || DEFAULT_TAG,
        body: readText(p.body, `${where}.body`, { max: LIMITS.body, empty: false, trim: true }),
        pal: readInteger(p.palette, `${where}.palette`, { min: 0, max: PALETTES.length - 1, fallback: 0 }),
        seed: readInteger(p.seed, `${where}.seed`, { min: 0, max: SEED_MAX, fallback: 1 }),
      };
      return { where, id: readId(p.id, `${where}.id`, (id) => UUID.test(id)), ...fields };
    });
    return previewOrApply(transaction, preview, () => {
      const existing = new Map(ownRows(heimdallId).map((p) => [p.id, p] as const));
      const plan = mirror({
        existing,
        incoming,
        same: (s, f) =>
          s.title === f.title && s.tag === f.tag && s.body === f.body && s.pal === f.pal && s.seed === f.seed,
        // A post of theirs deleted lately may come back with its id; anyone else's id is refused.
        usedElsewhere: (id) => {
          const r = db
            .prepare(
              "SELECT a.heimdall_id AS owner, p.deleted_at FROM posts p JOIN authors a ON a.key = p.author_key WHERE p.id = ?",
            )
            .get(id) as { owner: string | null; deleted_at: string | null } | undefined;
          return r !== undefined && !(r.owner === heimdallId && r.deleted_at !== null);
        },
      });
      if (plan.add.length > 0) {
        const author = ensureAuthor(heimdallId, name);
        const dropDeleted = db.prepare("DELETE FROM posts WHERE id = ? AND deleted_at IS NOT NULL AND author_key = ?");
        for (const p of plan.add) {
          if (p.id) dropDeleted.run(p.id, author.key);
          insert(p.id ?? randomUUID(), author, p, now());
        }
      }
      for (const { item } of plan.change) update(item.id, item);
      for (const id of plan.remove) remove(id);
      return { posts: plan.counts };
    });
  }

  return {
    authorOf,
    ensureAuthor,
    authors,
    list,
    tags,
    counts,
    bySlug,
    byId,
    readNext,
    create,
    update,
    remove,
    restore,
    purge,
    lastDeletedSeq,
    forgetAccounts,
    exportData,
    importData,
  };
}

export type Posts = ReturnType<typeof createPosts>;
