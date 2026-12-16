// Every query of Runar's pages, revisions and authors. Reading is for everyone; every change names
// the author it is made by, and app.ts checks who may make it (Tier 2 to write, admins to delete).
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dataFile } from "@axis2/data-exchange/server";
import { plainText, wikiTargets, type Resolve } from "../shared/markdown.ts";
import {
  cleanTitle,
  KEEP_DELETED_MS,
  LIMITS,
  titleProblem,
  type DeletedPage,
  type PageFields,
  type TitleEntry,
} from "../shared/protocol.ts";
import { slugify } from "../shared/slug.ts";

/** The name of an author whose Heimdall display name was empty. */
export const NAMELESS = "A rune-carver";

export interface Author {
  key: string;
  heimdallId: string | null;
  name: string;
}

export interface Page {
  slug: string;
  title: string;
  body: string;
  rev: number;
  createdAt: string;
  updatedAt: string;
  /** Who saved the current revision. */
  authorName: string;
  deletedAt: string | null;
}

export interface Revision {
  slug: string;
  n: number;
  title: string;
  body: string;
  summary: string;
  authorName: string;
  createdAt: string;
}

export interface Change {
  slug: string;
  /** The page's title now. */
  title: string;
  n: number;
  summary: string;
  authorName: string;
  createdAt: string;
}

export interface SearchHit {
  slug: string;
  title: string;
  body: string;
}

/** A refused change: the status and message app.ts answers with. */
export class WikiError extends Error {
  readonly status: number;
  readonly extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** A page's fields from a request body, cleaned, or a message saying what is wrong. */
export function readFields(body: unknown): PageFields | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.title !== "string" || typeof b.body !== "string") return "A page needs a title and a text.";
  const title = cleanTitle(b.title);
  const problem = titleProblem(title);
  if (problem) return problem;
  if (b.body.length > LIMITS.body) return `A page holds at most ${LIMITS.body.toLocaleString("en-US")} characters.`;
  const summary = typeof b.summary === "string" ? b.summary.trim().replace(/\s+/g, " ") : "";
  if (summary.length > LIMITS.summary) return `A summary holds at most ${LIMITS.summary} characters.`;
  const fields: PageFields = { title, body: b.body.replace(/\r\n?/g, "\n"), summary };
  if (b.baseRev !== undefined) {
    const baseRev = Number(b.baseRev);
    if (!Number.isInteger(baseRev) || baseRev < 0) return "The version you started from is unknown.";
    fields.baseRev = baseRev;
  }
  if (b.force === true) fields.force = true;
  return fields;
}

const newKey = () => randomBytes(9).toString("base64url");

interface PageRow {
  slug: string;
  title: string;
  rev: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  body: string;
  author_name: string;
}

const PAGE_SELECT = `
  SELECT p.slug, p.title, p.rev, p.created_at, p.updated_at, p.deleted_at, r.body, a.name AS author_name
  FROM pages p
  JOIN revisions r ON r.page_slug = p.slug AND r.n = p.rev
  JOIN authors a ON a.key = r.author_key`;

const toPage = (r: PageRow): Page => ({
  slug: r.slug,
  title: r.title,
  body: r.body,
  rev: r.rev,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  authorName: r.author_name,
  deletedAt: r.deleted_at,
});

interface RevisionRow {
  page_slug: string;
  n: number;
  title: string;
  body: string;
  summary: string;
  author_name: string;
  created_at: string;
}

const toRevision = (r: RevisionRow): Revision => ({
  slug: r.page_slug,
  n: r.n,
  title: r.title,
  body: r.body,
  summary: r.summary,
  authorName: r.author_name,
  createdAt: r.created_at,
});

const REVISION_SELECT = `
  SELECT r.page_slug, r.n, r.title, r.body, r.summary, r.created_at, a.name AS author_name
  FROM revisions r JOIN authors a ON a.key = r.author_key`;

export function createWiki(db: DatabaseSync, clock: () => number = Date.now) {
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

  // ---- Which page a title means ----------------------------------------------------------------
  //
  // As in the prototype: [[T]] is the live page whose address is slugify(T), else the one whose
  // title makes that address. A page keeps its address when renamed, so links written with its
  // old title still find it. The index is rebuilt after any change.

  let index: Map<string, string> | null = null;
  const changed = () => {
    index = null;
  };

  function titleIndex(): Map<string, string> {
    if (index) return index;
    const rows = db.prepare("SELECT slug, title FROM pages WHERE deleted_at IS NULL").all() as unknown as TitleEntry[];
    const map = new Map<string, string>();
    for (const r of rows) map.set(r.slug, r.slug);
    for (const r of rows) {
      const s = slugify(r.title);
      if (!map.has(s)) map.set(s, r.slug);
    }
    index = map;
    return map;
  }

  const resolve: Resolve = (title) => titleIndex().get(slugify(title)) ?? null;

  // ---- Authors ---------------------------------------------------------------------------------

  function authorOf(heimdallId: string): Author | null {
    const r = db.prepare("SELECT key, heimdall_id, name FROM authors WHERE heimdall_id = ?").get(heimdallId) as
      { key: string; heimdall_id: string; name: string } | undefined;
    return r ? { key: r.key, heimdallId: r.heimdall_id, name: r.name } : null;
  }

  /** This account's author row, made on their first edit with the display name they have then. */
  function ensureAuthor(heimdallId: string, name: string): Author {
    const found = authorOf(heimdallId);
    if (found) return found;
    const author: Author = { key: newKey(), heimdallId, name: name.trim().slice(0, 80) || NAMELESS };
    db.prepare("INSERT INTO authors (key, heimdall_id, name, created_at) VALUES (?, ?, ?, ?)").run(
      author.key,
      heimdallId,
      author.name,
      now(),
    );
    return author;
  }

  // ---- Reading ---------------------------------------------------------------------------------

  /** A live page, or null (also for a deleted one). */
  function page(slug: string): Page | null {
    const r = db.prepare(`${PAGE_SELECT} WHERE p.slug = ? AND p.deleted_at IS NULL`).get(slug) as PageRow | undefined;
    return r ? toPage(r) : null;
  }

  function pageAny(slug: string): Page | null {
    const r = db.prepare(`${PAGE_SELECT} WHERE p.slug = ?`).get(slug) as PageRow | undefined;
    return r ? toPage(r) : null;
  }

  /** Every live page, A to Z by title. */
  function titles(): TitleEntry[] {
    const rows = db.prepare("SELECT slug, title FROM pages WHERE deleted_at IS NULL").all() as unknown as TitleEntry[];
    return rows.map((r) => ({ slug: r.slug, title: r.title })).sort((a, b) => a.title.localeCompare(b.title, "en"));
  }

  function count(): number {
    return (db.prepare("SELECT count(*) AS n FROM pages WHERE deleted_at IS NULL").get() as { n: number }).n;
  }

  /** A live page's revisions, newest first. */
  function revisions(slug: string): Revision[] {
    const rows = db
      .prepare(
        `${REVISION_SELECT} JOIN pages p ON p.slug = r.page_slug WHERE r.page_slug = ? AND p.deleted_at IS NULL ORDER BY r.n DESC`,
      )
      .all(slug) as unknown as RevisionRow[];
    return rows.map(toRevision);
  }

  function revision(slug: string, n: number): Revision | null {
    const r = db
      .prepare(
        `${REVISION_SELECT} JOIN pages p ON p.slug = r.page_slug WHERE r.page_slug = ? AND r.n = ? AND p.deleted_at IS NULL`,
      )
      .get(slug, n) as RevisionRow | undefined;
    return r ? toRevision(r) : null;
  }

  /** The latest changes to live pages, newest first. */
  function recent(limit: number): Change[] {
    const rows = db
      .prepare(
        `SELECT r.page_slug, r.n, r.summary, r.created_at, a.name AS author_name, p.title
         FROM revisions r JOIN pages p ON p.slug = r.page_slug JOIN authors a ON a.key = r.author_key
         WHERE p.deleted_at IS NULL ORDER BY r.created_at DESC, r.n DESC LIMIT ?`,
      )
      .all(limit) as unknown as (Omit<RevisionRow, "body"> & { title: string })[];
    return rows.map((r) => ({
      slug: r.page_slug,
      title: r.title,
      n: r.n,
      summary: r.summary,
      authorName: r.author_name,
      createdAt: r.created_at,
    }));
  }

  /** Live pages whose text links to this one, A to Z. */
  function linkedFrom(p: Page): TitleEntry[] {
    const rows = db
      .prepare(
        `SELECT p.slug, p.title, l.target FROM links l JOIN pages p ON p.slug = l.from_slug
         WHERE l.target IN (?, ?) AND p.deleted_at IS NULL AND p.slug <> ?`,
      )
      .all(p.slug, slugify(p.title), p.slug) as unknown as (TitleEntry & { target: string })[];
    // A link means the page its target resolves to, which may be another page with that address.
    const seen = new Map<string, TitleEntry>();
    for (const r of rows) {
      if (titleIndex().get(r.target) === p.slug) seen.set(r.slug, { slug: r.slug, title: r.title });
    }
    return [...seen.values()].sort((a, b) => a.title.localeCompare(b.title, "en"));
  }

  /** Pages matching q, best first, scored as the prototype did. */
  function search(q: string, limit = 50): SearchHit[] {
    const ql = q.toLowerCase();
    if (!ql) return [];
    const hits: (SearchHit & { score: number })[] = [];
    const rows = db
      .prepare(
        `SELECT p.slug, p.title, r.body FROM pages p JOIN revisions r ON r.page_slug = p.slug AND r.n = p.rev WHERE p.deleted_at IS NULL`,
      )
      .iterate() as Iterable<{ slug: string; title: string; body: string }>;
    for (const r of rows) {
      const t = r.title.toLowerCase();
      const b = plainText(r.body).toLowerCase();
      const score = (t === ql ? 100 : 0) + (t.includes(ql) ? 10 : 0) + Math.min(b.split(ql).length - 1, 20);
      if (score > 0) hits.push({ slug: r.slug, title: r.title, body: r.body, score });
    }
    hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "en"));
    return hits.slice(0, limit).map(({ slug, title, body }) => ({ slug, title, body }));
  }

  // ---- Writing ---------------------------------------------------------------------------------

  function writeRevision(slug: string, n: number, f: PageFields, author: Author, at: string): void {
    db.prepare(
      "INSERT INTO revisions (page_slug, n, title, body, summary, author_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(slug, n, f.title, f.body, f.summary, author.key, at);
    db.prepare("DELETE FROM links WHERE from_slug = ?").run(slug);
    const add = db.prepare("INSERT OR IGNORE INTO links (from_slug, target) VALUES (?, ?)");
    for (const t of new Set(wikiTargets(f.body).map(slugify))) add.run(slug, t);
  }

  /** The live page other than `self` that already answers to this title, if any. */
  function taken(title: string, self: string | null): Page | null {
    const other = resolve(title);
    return other && other !== self ? page(other) : null;
  }

  /**
   * A new page. A deleted page with the same address comes back with the new text, its history
   * continued.
   */
  function create(author: Author, f: PageFields): Page {
    return transaction(() => {
      const clash = taken(f.title, null);
      if (clash) {
        throw new WikiError(409, "A page with that title already exists.", { slug: clash.slug, title: clash.title });
      }
      const slug = slugify(f.title);
      const at = now();
      const old = pageAny(slug);
      if (old) {
        db.prepare(
          "UPDATE pages SET title = ?, rev = ?, updated_at = ?, deleted_at = NULL, deleted_by = NULL WHERE slug = ?",
        ).run(f.title, old.rev + 1, at, slug);
        writeRevision(slug, old.rev + 1, f, author, at);
      } else {
        db.prepare("INSERT INTO pages (slug, title, rev, created_at, updated_at) VALUES (?, ?, 1, ?, ?)").run(
          slug,
          f.title,
          at,
          at,
        );
        writeRevision(slug, 1, f, author, at);
      }
      changed();
      return page(slug)!;
    });
  }

  /**
   * A new revision of a live page. Refused with 409 if someone saved since baseRev (unless
   * forced), or if the new title belongs to another page. Saving the same text adds nothing.
   */
  function save(author: Author, slug: string, f: PageFields): { page: Page; saved: boolean } {
    return transaction(() => {
      const p = page(slug);
      if (!p) throw new WikiError(404, "This page was deleted.", { gone: true });
      if (!f.force && f.baseRev !== undefined && f.baseRev !== p.rev) {
        throw new WikiError(409, "Someone else saved this page while you were editing.", {
          conflict: true,
          rev: p.rev,
        });
      }
      const clash = taken(f.title, slug);
      if (clash) {
        throw new WikiError(409, "Another page already uses that title.", { slug: clash.slug, title: clash.title });
      }
      if (p.title === f.title && p.body === f.body) return { page: p, saved: false };
      const at = now();
      db.prepare("UPDATE pages SET title = ?, rev = ?, updated_at = ? WHERE slug = ?").run(
        f.title,
        p.rev + 1,
        at,
        slug,
      );
      writeRevision(slug, p.rev + 1, f, author, at);
      changed();
      return { page: page(slug)!, saved: true };
    });
  }

  /** Makes revision n the page's text again, as a new revision. Keeps today's title if n's is taken. */
  function restoreRevision(author: Author, slug: string, n: number): Page {
    const p = page(slug);
    const r = p ? revision(slug, n) : null;
    if (!p || !r) throw new WikiError(404, "That version doesn't exist.");
    const title = taken(r.title, slug) ? p.title : r.title;
    return save(author, slug, { title, body: r.body, summary: `Restored version ${n}` }).page;
  }

  /** Deletes a page (admins): it can be brought back for 30 days. */
  function remove(author: Author, slug: string): Page {
    const p = page(slug);
    if (!p) throw new WikiError(404, "Page not found.");
    db.prepare("UPDATE pages SET deleted_at = ?, deleted_by = ? WHERE slug = ?").run(now(), author.key, slug);
    changed();
    return p;
  }

  /** Brings a deleted page back (admins), unless another page has taken its title meanwhile. */
  function undelete(slug: string): Page {
    return transaction(() => {
      const p = pageAny(slug);
      if (!p || !p.deletedAt) throw new WikiError(404, "There's no deleted page at that address.");
      if (Date.parse(p.deletedAt) + KEEP_DELETED_MS < clock())
        throw new WikiError(410, "It's too late to bring this page back.");
      const clash = taken(p.title, slug);
      if (clash) throw new WikiError(409, `Another page now has the title “${clash.title}”. Rename it first.`);
      db.prepare("UPDATE pages SET deleted_at = NULL, deleted_by = NULL WHERE slug = ?").run(slug);
      changed();
      return page(slug)!;
    });
  }

  function deleted(): DeletedPage[] {
    const rows = db
      .prepare(
        `SELECT p.slug, p.title, p.deleted_at, coalesce(a.name, '') AS deleted_by FROM pages p
         LEFT JOIN authors a ON a.key = p.deleted_by WHERE p.deleted_at IS NOT NULL ORDER BY p.deleted_at DESC`,
      )
      .all() as unknown as { slug: string; title: string; deleted_at: string; deleted_by: string }[];
    return rows.map((r) => ({
      slug: r.slug,
      title: r.title,
      deletedAt: r.deleted_at,
      deletedBy: r.deleted_by,
      keptUntil: new Date(Date.parse(r.deleted_at) + KEEP_DELETED_MS).toISOString(),
    }));
  }

  /** Pages deleted more than 30 days ago go for good, with their history. */
  function purge(): number {
    const before = new Date(clock() - KEEP_DELETED_MS).toISOString();
    const n = Number(
      db.prepare("DELETE FROM pages WHERE deleted_at IS NOT NULL AND deleted_at < ?").run(before).changes,
    );
    if (n > 0) changed();
    return n;
  }

  // ---- Accounts deleted in Heimdall ---------------------------------------------------------------

  function lastDeletedSeq(): number {
    const r = db.prepare("SELECT value FROM meta WHERE key = 'deleted_seq'").get() as { value: string } | undefined;
    return r ? Number(r.value) : 0;
  }

  /** Forgets these Heimdall ids. Their revisions stay, under the kept name. */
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

  // ---- Your data ---------------------------------------------------------------------------------

  /** Every revision this account wrote that Runar still keeps, oldest first. */
  function exportData(heimdallId: string) {
    const author = authorOf(heimdallId);
    const rows = author
      ? (db
          .prepare(
            `SELECT r.page_slug, r.n, r.title, r.body, r.summary, r.created_at FROM revisions r
             WHERE r.author_key = ? ORDER BY r.created_at, r.page_slug, r.n`,
          )
          .all(author.key) as unknown as Omit<RevisionRow, "author_name">[])
      : [];
    return dataFile(
      "runar",
      {
        revisions: rows.map((r) => ({
          page: r.page_slug,
          n: r.n,
          title: r.title,
          body: r.body,
          summary: r.summary,
          createdAt: r.created_at,
        })),
      },
      new Date(clock()),
    );
  }

  return {
    resolve,
    authorOf,
    ensureAuthor,
    page,
    titles,
    count,
    revisions,
    revision,
    recent,
    linkedFrom,
    search,
    create,
    save,
    restoreRevision,
    remove,
    undelete,
    deleted,
    purge,
    lastDeletedSeq,
    forgetAccounts,
    exportData,
  };
}

export type Wiki = ReturnType<typeof createWiki>;
