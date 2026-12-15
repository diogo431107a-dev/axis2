// The data file every module exports and imports: its envelope, the checks that say where a file
// is wrong, and `mirror`, which decides what an import adds, changes and deletes. The rules are in
// ../README.md; every module follows them through these functions.

/** How long a ready attachments zip is kept on the server: 48 hours. The one place this is set. */
export const ARCHIVE_LIFETIME_MS = 48 * 60 * 60_000;

/** The version of the data file. Version 1 files were backups without ids. */
export const DATA_FILE_VERSION = 2;

/** What an import did, or would do, to one kind of item. */
export interface Counts {
  added: number;
  changed: number;
  deleted: number;
  unchanged: number;
}

/** Counts by kind of item, in the order the module lists them: `{ notes: {…} }`. */
export type ImportSummary = Record<string, Counts>;

/** What PUT /api/data answers. */
export interface ImportResult {
  /** True when nothing was written (`?preview=1`). */
  preview: boolean;
  summary: ImportSummary;
}

/** The fields every data file starts with. */
export interface DataFileHeader {
  format: string;
  version: typeof DATA_FILE_VERSION;
  exportedAt: string;
}

/** A file that can't be imported, and where in it the problem is. Answered with 400. */
export class DataFileError extends Error {
  readonly where: string;
  constructor(where: string, message: string) {
    super(where ? `${where}: ${message}` : message);
    this.where = where;
  }
}

/** The envelope around a module's data: `{ format, version, exportedAt, ...body }`. */
export function dataFile<B extends object>(format: string, body: B, now: Date = new Date()): DataFileHeader & B {
  return { format, version: DATA_FILE_VERSION, exportedAt: now.toISOString(), ...body };
}

/** `<module>-YYYY-MM-DD.<ext>` */
export function dataFileName(module: string, ext = "json", now: Date = new Date()): string {
  return `${module}-${now.toISOString().slice(0, 10)}.${ext}`;
}

/** The text of a data file: 2-space indents and a final newline, so line-based tools work. */
export function dataFileText(file: object): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

/**
 * Checks the envelope of an uploaded file and returns it as an object, ready for the module to
 * read its own fields. Refuses another module's file and the old version 1 backups.
 */
export function readDataFile(input: unknown, format: string): Record<string, unknown> {
  if (!isObject(input) || typeof input.format !== "string") {
    throw new DataFileError("", `This is not an Axis 2 data file (it should start with "format": "${format}")`);
  }
  if (input.format !== format) {
    throw new DataFileError("", `This is a ${input.format} file, not a ${format} file`);
  }
  if (input.version === 1) {
    throw new DataFileError(
      "",
      "This is an old backup (version 1), which has no ids, so it can't replace your data. Export again to get a file you can edit and import",
    );
  }
  if (input.version !== DATA_FILE_VERSION) {
    throw new DataFileError(
      "",
      `This file is version ${String(input.version)}; this module reads version ${DATA_FILE_VERSION}`,
    );
  }
  return input;
}

// ---- Reading fields, each error naming where it is -------------------------------------------

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An object, or an error at `where`. */
export function readObject(value: unknown, where: string): Record<string, unknown> {
  if (!isObject(value)) throw new DataFileError(where, "must be an object { … }");
  return value;
}

/** A list, at most `max` long, or an error at `where`. A missing list is an empty one only if `optional`. */
export function readList(value: unknown, where: string, options: { max?: number; optional?: boolean } = {}): unknown[] {
  if (value === undefined && options.optional) return [];
  if (!Array.isArray(value)) throw new DataFileError(where, "must be a list [ … ]");
  if (options.max !== undefined && value.length > options.max) {
    throw new DataFileError(where, `at most ${options.max} items`);
  }
  return value;
}

/** Text of at most `max` characters. `empty: false` refuses blank text. Missing text is "" if `optional`. */
export function readText(
  value: unknown,
  where: string,
  options: { max: number; empty?: boolean; optional?: boolean; trim?: boolean },
): string {
  if (value === undefined && options.optional) return "";
  if (typeof value !== "string") throw new DataFileError(where, "must be text in quotes");
  const text = options.trim ? value.trim() : value;
  if (options.empty === false && text.trim() === "") throw new DataFileError(where, "can't be empty");
  if (text.length > options.max) throw new DataFileError(where, `at most ${options.max} characters`);
  return text;
}

/** Text, or null when missing or null. */
export function readOptionalText(value: unknown, where: string, options: { max: number }): string | null {
  if (value === undefined || value === null) return null;
  return readText(value, where, options);
}

/** true or false. Missing is `fallback` when one is given. */
export function readBoolean(value: unknown, where: string, fallback?: boolean): boolean {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "boolean") throw new DataFileError(where, "must be true or false");
  return value;
}

/** A whole number within [min, max]. Missing is `fallback` when one is given. */
export function readInteger(
  value: unknown,
  where: string,
  options: { min: number; max: number; fallback?: number },
): number {
  if (value === undefined && options.fallback !== undefined) return options.fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < options.min || value > options.max) {
    throw new DataFileError(where, `must be a whole number from ${options.min} to ${options.max}`);
  }
  return value;
}

/** One of `allowed`. */
export function readChoice<T extends string>(value: unknown, where: string, allowed: readonly T[], fallback?: T): T {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new DataFileError(where, `must be one of ${allowed.map((a) => JSON.stringify(a)).join(", ")}`);
  }
  return value as T;
}

const ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * An item's id: null when missing or null (a new item), else text of letters, digits, - and _.
 * `valid` adds the module's own rule, such as "a UUID".
 */
export function readId(value: unknown, where: string, valid?: (id: string) => boolean): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !ID.test(value) || (valid && !valid(value))) {
    throw new DataFileError(where, "this id isn't one this module makes; leave it out to add a new item");
  }
  return value;
}

// ---- What an import changes ------------------------------------------------------------------

/** One item read from the file. `id` is null for a new item. */
export interface Incoming {
  id: string | null;
  /** Where it is in the file, for errors: "boards[2].lists[0]". */
  where: string;
}

export interface MirrorOptions<E, I extends Incoming> {
  /** The owner's items of this kind now, by id. */
  existing: ReadonlyMap<string, E>;
  /** The items of this kind in the file. */
  incoming: readonly I[];
  /** Whether an item in the file says the same as the one saved, so it is left alone. */
  same: (saved: E, item: I) => boolean;
  /** Whether an id that isn't the owner's is already used, by someone else's item. */
  usedElsewhere: (id: string) => boolean;
}

export interface MirrorPlan<E, I extends Incoming> {
  /** New items. Those whose id was null keep null: the module makes one. */
  add: I[];
  /** Items whose saved version differs, with what is saved now. */
  change: { item: I & { id: string }; saved: E }[];
  /** Ids of the owner's items that the file leaves out. */
  remove: string[];
  /** How many items are the same in the file and the database. */
  unchanged: number;
  counts: Counts;
}

/**
 * The file is the truth: an item whose id is the owner's overwrites it, an item without an id is
 * added, an id nobody uses is added with that id (so an old export brings deleted items back), and
 * every item of the owner's that the file leaves out is removed. An id twice in the file, or an id
 * of someone else's item, is refused.
 */
export function mirror<E, I extends Incoming>(options: MirrorOptions<E, I>): MirrorPlan<E, I> {
  const add: I[] = [];
  const change: { item: I & { id: string }; saved: E }[] = [];
  const seen = new Set<string>();
  let unchanged = 0;
  for (const item of options.incoming) {
    if (item.id === null) {
      add.push(item);
      continue;
    }
    if (seen.has(item.id)) throw new DataFileError(item.where, `the id "${item.id}" is used twice in the file`);
    seen.add(item.id);
    const saved = options.existing.get(item.id);
    if (saved === undefined) {
      if (options.usedElsewhere(item.id)) {
        throw new DataFileError(
          item.where,
          `the id "${item.id}" belongs to someone else; leave it out to add a new item`,
        );
      }
      add.push(item);
    } else if (options.same(saved, item)) {
      unchanged++;
    } else {
      change.push({ item: item as I & { id: string }, saved });
    }
  }
  const remove = [...options.existing.keys()].filter((id) => !seen.has(id));
  return {
    add,
    change,
    remove,
    unchanged,
    counts: { added: add.length, changed: change.length, deleted: remove.length, unchanged },
  };
}

/** Counts of nothing, for a kind with no items on either side. */
export const NO_CHANGES: Counts = Object.freeze({ added: 0, changed: 0, deleted: 0, unchanged: 0 });

/** Whether an import changes anything. */
export function changesAnything(summary: ImportSummary): boolean {
  return Object.values(summary).some((c) => c.added + c.changed + c.deleted > 0);
}

/** Thrown inside a preview's transaction so it rolls back. Caught by `previewOrApply`. */
class PreviewRollback extends Error {}

/**
 * Runs `work` in `transaction` and keeps its writes, or, for a preview, runs it the same way and
 * undoes them, so a preview counts exactly what the import would do. `transaction` is the
 * module's own helper (BEGIN … COMMIT, ROLLBACK on a throw).
 */
export function previewOrApply(
  transaction: <T>(fn: () => T) => T,
  preview: boolean,
  work: () => ImportSummary,
): ImportResult {
  let summary: ImportSummary | undefined;
  try {
    transaction(() => {
      summary = work();
      if (preview) throw new PreviewRollback();
    });
  } catch (err) {
    if (!(err instanceof PreviewRollback)) throw err;
  }
  return { preview, summary: summary! };
}

/** What GET /api/data/attachments answers. */
export interface ArchiveStatus {
  state: "none" | "working" | "ready" | "failed";
  /** While working: how many files, and their bytes. */
  files?: number;
  /** While working: the files' bytes; once ready: the zip's. */
  bytes?: number;
  readyAt?: string;
  /** When the server deletes the zip. */
  expiresAt?: string;
  /** Why it failed. */
  error?: string;
}
