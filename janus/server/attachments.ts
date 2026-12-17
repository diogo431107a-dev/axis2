// Files attached to entries, such as SSH keys: the only place their rows are read and written.
// Names and contents are sealed like everything people type; how big a file is can be seen from
// the length of its sealed contents, so the limits are checked without opening any.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { LIMITS } from "../shared/protocol.ts";
import { invalid } from "./errors.ts";
import { SEAL_OVERHEAD, type Sealer } from "./seal.ts";

/** An attachment without its contents. */
export interface StoredFile {
  id: string;
  name: string;
  size: number;
  createdAt: string;
}

interface FileRow {
  id: string;
  owner: string;
  entry_id: string;
  meta: Uint8Array;
  size: number;
  created_at: string;
}

const metaContext = (row: { owner: string; id: string }) => `attachments.meta:${row.owner}:${row.id}`;
const dataContext = (row: { owner: string; id: string }) => `attachments.data:${row.owner}:${row.id}`;

const MB = 1024 ** 2;

/** A file name: 1 to 255 characters, no slashes, control characters or broken Unicode. */
export function fileName(value: unknown): string {
  if (typeof value !== "string") invalid("An attachment's name must be text");
  const name = value.trim();
  if (!name) invalid("An attachment's name is empty");
  if (name.length > LIMITS.fileNameChars) {
    invalid(`An attachment's name is longer than ${LIMITS.fileNameChars} characters`);
  }
  if (/[/\\\p{Cc}\p{Cs}]/u.test(name)) invalid("An attachment's name can't have slashes or control characters");
  return name;
}

/** A file's bytes from base64. Strict, so a damaged file is refused instead of cut short. */
export function fileBytes(value: unknown, name: string): Buffer {
  if (typeof value !== "string") invalid(`The contents of "${name}" must be base64 text`);
  if (value.length > Math.ceil(LIMITS.fileBytes / 3) * 4) tooBig(name);
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) invalid(`The contents of "${name}" aren't valid base64`);
  if (bytes.length > LIMITS.fileBytes) tooBig(name);
  return bytes;
}

function tooBig(name: string): never {
  invalid(`"${name}" is bigger than ${LIMITS.fileBytes / MB} MB`);
}

export function createAttachments(db: DatabaseSync, sealer: Sealer) {
  // `size` without reading the contents: SQLite knows a blob's length from the row's header.
  const COLUMNS = `id, owner, entry_id, meta, length(data) - ${SEAL_OVERHEAD} AS size, created_at`;
  const selectAll = db.prepare(`SELECT ${COLUMNS} FROM attachments WHERE owner = ? ORDER BY created_at, rowid`);
  const selectOfEntry = db.prepare(
    `SELECT ${COLUMNS} FROM attachments WHERE entry_id = ? AND owner = ? ORDER BY created_at, rowid`,
  );
  const selectOne = db.prepare(`SELECT ${COLUMNS} FROM attachments WHERE id = ? AND entry_id = ? AND owner = ?`);
  const selectData = db.prepare("SELECT data FROM attachments WHERE id = ? AND owner = ?");
  const selectOwner = db.prepare("SELECT owner FROM attachments WHERE id = ?");
  const countAll = db.prepare("SELECT entry_id, count(*) AS n FROM attachments WHERE owner = ? GROUP BY entry_id");
  const sizeOfEntry = db.prepare(
    `SELECT count(*) AS n, coalesce(sum(length(data) - ${SEAL_OVERHEAD}), 0) AS bytes
     FROM attachments WHERE entry_id = ? AND owner = ?`,
  );
  const sizeOfAll = db.prepare(
    `SELECT coalesce(sum(length(data) - ${SEAL_OVERHEAD}), 0) AS bytes FROM attachments WHERE owner = ?`,
  );
  const insert = db.prepare(
    "INSERT INTO attachments (id, owner, entry_id, meta, data, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const updateMeta = db.prepare("UPDATE attachments SET entry_id = ?, meta = ? WHERE id = ? AND owner = ?");
  const updateData = db.prepare("UPDATE attachments SET data = ? WHERE id = ? AND owner = ?");
  const deleteOne = db.prepare("DELETE FROM attachments WHERE id = ? AND entry_id = ? AND owner = ?");

  const toFile = (row: FileRow): StoredFile & { entryId: string } => ({
    id: row.id,
    entryId: row.entry_id,
    name: sealer.open<{ name: string }>(row.meta, metaContext(row)).name,
    size: row.size,
    createdAt: row.created_at,
  });

  return {
    /** How many files each of the owner's entries has (entries without any are left out). */
    counts(owner: string): Map<string, number> {
      return new Map((countAll.all(owner) as { entry_id: string; n: number }[]).map((r) => [r.entry_id, r.n]));
    },

    count: (owner: string, entryId: string) => (sizeOfEntry.get(entryId, owner) as { n: number }).n,

    /** An entry's files, in the order they were added. */
    list(owner: string, entryId: string): StoredFile[] {
      return (selectOfEntry.all(entryId, owner) as unknown as FileRow[]).map((row) => {
        const { entryId: _entry, ...file } = toFile(row);
        return file;
      });
    },

    /** Every file of the owner's, recycle bin included, with its entry. */
    all: (owner: string) => (selectAll.all(owner) as unknown as FileRow[]).map(toFile),

    get(owner: string, entryId: string, id: string): StoredFile | null {
      const row = selectOne.get(id, entryId, owner) as FileRow | undefined;
      return row ? toFile(row) : null;
    },

    /** The contents of one of the owner's files, which must exist. */
    bytes(owner: string, id: string): Buffer {
      const row = selectData.get(id, owner) as { data: Uint8Array } | undefined;
      if (!row) throw new Error(`No attachment ${id}`);
      return sealer.openBytes(row.data, dataContext({ owner, id }));
    },

    /** Whether an id is taken by someone else's file. */
    usedElsewhere(owner: string, id: string): boolean {
      const row = selectOwner.get(id) as { owner: string } | undefined;
      return row !== undefined && row.owner !== owner;
    },

    add(owner: string, entryId: string, name: string, bytes: Uint8Array, id: string = randomUUID()): void {
      const at = { owner, id };
      insert.run(
        id,
        owner,
        entryId,
        sealer.seal({ name }, metaContext(at)),
        sealer.sealBytes(bytes, dataContext(at)),
        new Date().toISOString(),
      );
    },

    /** Renames a file, moves it to an entry and, with `bytes`, replaces its contents. */
    change(owner: string, id: string, to: { entryId: string; name: string; bytes: Uint8Array | null }): void {
      const at = { owner, id };
      updateMeta.run(to.entryId, sealer.seal({ name: to.name }, metaContext(at)), id, owner);
      if (to.bytes) updateData.run(sealer.sealBytes(to.bytes, dataContext(at)), id, owner);
    },

    /** Deletes a file of an entry for good; nothing happens if it is gone already. */
    remove(owner: string, entryId: string, id: string): void {
      deleteOne.run(id, entryId, owner);
    },

    /**
     * Refuses (throws) if these entries, or the owner's whole vault, hold more than LIMITS allow.
     * Call it inside the transaction that added the files, so they go again. `user` is who adds them,
     * if not the owner.
     */
    checkLimits(owner: string, entryIds: Iterable<string>, user: string = owner): void {
      for (const id of entryIds) {
        const { n, bytes } = sizeOfEntry.get(id, owner) as { n: number; bytes: number };
        if (n > LIMITS.entryFiles) invalid(`An entry can have at most ${LIMITS.entryFiles} attachments`);
        if (bytes > LIMITS.entryFileBytes) {
          invalid(`An entry's attachments can take at most ${LIMITS.entryFileBytes / MB} MB together`);
        }
      }
      if ((sizeOfAll.get(owner) as { bytes: number }).bytes > LIMITS.userFileBytes) {
        invalid(
          `${user === owner ? "Your" : "The owner's"} attachments can take at most ${LIMITS.userFileBytes / MB} MB ` +
            "in all, those of entries in the recycle bin included",
        );
      }
    },
  };
}

export type Attachments = ReturnType<typeof createAttachments>;
