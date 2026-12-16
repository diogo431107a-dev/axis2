// What the server and the pages agree on: the address, the limits, and the API's shapes.
import { HOME } from "./slug.ts";

/** Runar lives in this folder of its site (https://www.gansoazul.com.br/wiki), in development too. */
export const BASE = "/wiki";

export const LIMITS = {
  title: 120,
  body: 200_000,
  summary: 200,
  /** Saves, restores, deletes and undos a user may make in an hour. */
  writesPerHour: 60,
} as const;

/** An admin's delete has Undo for this long. */
export const UNDO_MS = 10 * 60_000;
/** A deleted page can be brought back for this long, then it is gone with its history. */
export const KEEP_DELETED_MS = 30 * 24 * 60 * 60_000;

/** Where a page is read. The Home page is the wiki's front page. */
export const pageUrl = (slug: string): string => (slug === HOME ? `${BASE}/` : `${BASE}/${slug}`);

/** Where a page that doesn't exist yet is written. */
export const newPageUrl = (title: string): string => `${BASE}/new${title ? `?title=${encodeURIComponent(title)}` : ""}`;

/** Why a title can't be used, or null. */
export function titleProblem(title: string): string | null {
  if (!title) return "Give the page a title.";
  if (title.length > LIMITS.title) return `A title holds at most ${LIMITS.title} characters.`;
  if (/[[\]|]/.test(title)) return "Titles can’t contain [ ] or |.";
  return null;
}

/** A title as it is kept: trimmed, with single spaces. */
export const cleanTitle = (title: string): string => title.trim().replace(/\s+/g, " ");

/** GET /api/me. */
export interface RunarMe {
  id: string;
  name: string;
  tierLabel?: string;
  accountUrl: string;
  /** An admin also deletes pages and brings them back. */
  admin: boolean;
}

/** GET /api/titles: every page, for the editor's preview. */
export interface TitleEntry {
  slug: string;
  title: string;
}

/** GET /api/pages/:slug, for the editor. */
export interface EditablePage {
  slug: string;
  title: string;
  body: string;
  rev: number;
}

/** What the editor sends. baseRev is the revision it started from (PUT only). */
export interface PageFields {
  title: string;
  body: string;
  summary: string;
  baseRev?: number;
  force?: boolean;
}

/** GET /api/deleted, for admins. */
export interface DeletedPage {
  slug: string;
  title: string;
  deletedAt: string;
  deletedBy: string;
  /** After this it is gone for good. */
  keptUntil: string;
}
