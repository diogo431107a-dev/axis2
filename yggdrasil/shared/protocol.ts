// What the browser and the API send each other: a node of the tree, and the operations that
// change it. The server and the web app both import this file, so it uses no Node or DOM APIs.

/** One bullet. Siblings are ordered by (rank, id), compared with plain < (never localeCompare). */
export interface Node {
  /** A UUID, made by the browser that created the node. */
  id: string;
  /** null for a top-level bullet. */
  parentId: string | null;
  /** Fractional index among the siblings (the fractional-indexing package). */
  rank: string;
  /** One line of inline markdown. */
  content: string;
  /** Any number of lines. */
  note: string;
  /** ISO timestamp, or null while not completed. */
  completedAt: string | null;
  collapsed: boolean;
  starred: boolean;
  /** Set on the root of a deleted subtree only. Its descendants stay as they were. */
  deletedAt: string | null;
}

/** The fields an update may change. */
export interface NodeFields {
  content: string;
  note: string;
  completedAt: string | null;
  collapsed: boolean;
  starred: boolean;
}

export type FieldName = keyof NodeFields;
export const FIELD_NAMES: readonly FieldName[] = ["content", "note", "completedAt", "collapsed", "starred"];

/**
 * A change to one node. Every op can be applied twice with the same result, so a batch whose
 * answer got lost can simply be sent again. A create of an id the user already has changes
 * nothing: it was sent before, and the node may have been edited since. (Redoing an undone
 * create is a restore.)
 */
export type Op =
  | ({ op: "create"; id: string; parentId: string | null; rank: string } & Partial<NodeFields>)
  | ({ op: "update"; id: string } & Partial<NodeFields>)
  | { op: "move"; id: string; parentId: string | null; rank: string }
  | { op: "delete"; id: string }
  | { op: "restore"; id: string };

/**
 * Every API request from the page names the user whose tree it shows, in this header (the event
 * stream, which can't send headers, uses ?user=). The API answers 409 if someone else is signed in.
 */
export const USER_HEADER = "X-Yggdrasil-User";

/** POST /api/ops */
export interface OpsRequest {
  /** Identifies the browser tab, so it can recognise its own changes in the event stream. */
  clientId: string;
  ops: Op[];
}

/** The answer to POST /api/ops: the ops refused, and the revision the batch was saved as. */
export interface OpsResponse {
  /** null if the batch changed nothing, e.g. because it was sent before and already applied. */
  rev: number | null;
  rejected: { index: number; reason: string }[];
}

/** What someone a bullet is shared with may do: read it, or also change it. */
export type Permission = "read" | "write";

/** The signed-in user's access to a bullet: theirs, shared with them to edit, or to read. */
export type Role = "owner" | "editor" | "viewer";

/** Someone a bullet is shared with. */
export interface Share {
  /** Heimdall's id for the person (the field keeps its Axis 1 name). */
  username: string;
  permission: Permission;
  /** Their current names, added by the server in the share dialog; null when Heimdall doesn't know them. */
  person?: Person | null;
}

/** Someone's username and display name as Heimdall has them now. */
export interface Person {
  username: string;
  name: string;
}

/** POST /api/nodes/:id/shares: someone to share with, by exact username or email address. */
export interface ShareRequest {
  q: string;
  permission: Permission;
}

/** What POST /api/nodes/:id/shares answers. */
export interface ShareResult {
  shares: Share[];
  /** The person just added or changed, and whether their plan includes Yggdrasil. */
  added: Person & { id: string; allowed: boolean };
}

/** A bullet someone else shares with the signed-in user. Everything under it comes with it. */
export interface SharedWithMe {
  id: string;
  /** Heimdall's id for its owner. */
  owner: string;
  permission: Permission;
}

/**
 * The bullets the user shares (with whom) and those shared with them. A bullet shared with them
 * comes with parentId null: the rest of its owner's tree isn't theirs to see.
 */
export interface Shares {
  byMe: { id: string; shares: Share[] }[];
  withMe: SharedWithMe[];
  /** The current names of everyone in byMe and withMe, by Heimdall id, added by the server. */
  people?: Record<string, Person>;
}

/** GET /api/tree: every node the user can see. */
export interface TreeResponse {
  rev: number;
  nodes: Node[];
  shares: Shares;
}

/**
 * GET /api/changes?since=N: every node changed after revision N, deleted ones included. reset
 * means nodes were purged since then, or the bullets shared with the user changed, so the
 * browser must load the whole tree again.
 */
export type ChangesResponse = { rev: number; nodes: Node[]; shares: Shares; reset?: undefined } | { reset: true };

/** The data of a "rev" event on GET /api/events: the user's tree, or a bullet shared with them, changed. */
export interface RevEvent {
  rev: number;
  /** The tab that made the change. */
  clientId: string;
}

export const LIMITS = {
  /** Characters in content or note. */
  fieldChars: 100_000,
  /** Ops in one POST /api/ops. */
  opsPerBatch: 5_000,
  /** Characters in a rank. Keys grow slowly; this is far beyond what editing produces. */
  rankChars: 1_000,
  /** Characters in a client id. */
  clientIdChars: 100,
  /** Bytes in an uploaded file. */
  fileBytes: 200 * 1024 * 1024,
  /** Bytes in an image's preview, which the browser makes. */
  previewBytes: 1024 * 1024,
  /** Characters in an uploaded file's name. */
  fileNameChars: 255,
  /** People one bullet can be shared with. */
  sharesPerBullet: 50,
} as const;

/**
 * An uploaded file, as text refers to it: `![photo.jpg](/api/files/<id>)` shows an image,
 * `[report.pdf](/api/files/<id>)` a file to download. Only these addresses are files.
 */
export const FILE_PATH = "/api/files/";
const FILE_URLS = /\/api\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

/** The ids of every file a text refers to, lowercased, each once. */
export function fileIdsIn(text: string): string[] {
  if (!text.includes(FILE_PATH)) return [];
  return [...new Set([...text.matchAll(FILE_URLS)].map((m) => m[1]!.toLowerCase()))];
}

/** The types the page shows as images. Any other file is only ever downloaded. */
export const IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
]);

/** POST /api/files: the file just saved. */
export interface UploadedFile {
  id: string;
  name: string;
  /** Its type, as read from its first bytes. */
  type: string;
  size: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RANK = /^[0-9A-Za-z]+$/;
// An ISO timestamp as Date.prototype.toISOString() writes it, or a date-only form.
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/;

export const isUuid = (x: unknown): x is string => typeof x === "string" && UUID.test(x);

/** Sibling order: by rank, then id. Plain < agrees with SQLite's BINARY collation. */
export function compareSiblings(a: { rank: string; id: string }, b: { rank: string; id: string }): number {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Why a field value is invalid, or null if it is fine. */
function fieldError(name: FieldName, value: unknown): string | null {
  switch (name) {
    case "content":
    case "note":
      if (typeof value !== "string") return `${name} must be a string`;
      return value.length > LIMITS.fieldChars ? `${name} is longer than ${LIMITS.fieldChars} characters` : null;
    case "completedAt":
      return value === null || (typeof value === "string" && value.length <= 40 && TIMESTAMP.test(value))
        ? null
        : "completedAt must be a timestamp or null";
    case "collapsed":
    case "starred":
      return typeof value === "boolean" ? null : `${name} must be true or false`;
  }
}

function placeError(o: Record<string, unknown>): string | null {
  if (o.parentId !== null && !isUuid(o.parentId)) return "parentId must be a UUID or null";
  if (typeof o.rank !== "string" || !RANK.test(o.rank) || o.rank.length > LIMITS.rankChars) return "invalid rank";
  return null;
}

/**
 * Checks the shape of one op from the network: an Op holding only known keys, or the reason it
 * is refused. Whether the user may apply it is for the server to decide.
 */
export function parseOp(x: unknown): Op | string {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return "not an object";
  const o = x as Record<string, unknown>;
  if (!isUuid(o.id)) return "id must be a UUID";
  const id = o.id;
  const fields = (): Partial<NodeFields> | string => {
    const out: Partial<NodeFields> = {};
    for (const name of FIELD_NAMES) {
      if (o[name] === undefined) continue;
      const err = fieldError(name, o[name]);
      if (err) return err;
      (out as Record<string, unknown>)[name] = o[name];
    }
    return out;
  };
  switch (o.op) {
    case "create": {
      const err = placeError(o);
      if (err) return err;
      const f = fields();
      return typeof f === "string"
        ? f
        : { op: "create", id, parentId: o.parentId as string | null, rank: o.rank as string, ...f };
    }
    case "update": {
      const f = fields();
      return typeof f === "string" ? f : { op: "update", id, ...f };
    }
    case "move": {
      const err = placeError(o);
      return err ?? { op: "move", id, parentId: o.parentId as string | null, rank: o.rank as string };
    }
    case "delete":
    case "restore":
      return { op: o.op, id };
    default:
      return "unknown op";
  }
}
