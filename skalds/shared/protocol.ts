// What the server and the pages agree on: the address, the limits, and the API's shapes.

/** Skalds lives in this folder of its site (https://www.gansoazul.com.br/blog), in development too. */
export const BASE = "/blog";

export const LIMITS = {
  title: 140,
  tag: 30,
  body: 100_000,
  /** Posts, edits, deletes and undos a user may make in an hour. */
  writesPerHour: 20,
  /** Posts in one imported file. */
  importPosts: 5_000,
} as const;

/** A deleted post can be brought back for this long. */
export const UNDO_MS = 10 * 60_000;

/** The tag of a post that has none. */
export const DEFAULT_TAG = "Notes";

/** GET /api/me. */
export interface SkaldsMe {
  id: string;
  name: string;
  tierLabel?: string;
  accountUrl: string;
  /** An admin edits and deletes anyone's posts. */
  admin: boolean;
  /** This user's public author key, once they have posted. */
  authorKey: string | null;
}

/** What the editor sends. */
export interface PostFields {
  title: string;
  tag: string;
  body: string;
  pal: number;
  seed: number;
}

/** GET /api/posts/:id, for the editor. */
export interface EditablePost extends PostFields {
  id: string;
  slug: string;
  authorKey: string;
  authorName: string;
  createdAt: string;
}
