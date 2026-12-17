import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  BIN_DAYS,
  LIMITS,
  type AttachmentChanges,
  type Entry,
  type EntryFields,
  type EntrySummary,
  type Group,
  type TotpInfo,
  type Vault,
} from "../shared/protocol.ts";
import { formatOtpauth, parseTotpInput, totp, type TotpCode, type TotpParams } from "../shared/totp.ts";
import { createAttachments, fileBytes, fileName, type Attachments } from "./attachments.ts";
import { VaultError, invalid } from "./errors.ts";
import { OpenError, type Sealer } from "./seal.ts";
import { readSshKey } from "./sshkey.ts";

export { VaultError };

// The only place vaults are read and written. Every query names the owner (a Heimdall user id),
// so nobody reaches another user's groups or entries; a row that belongs to someone else answers
// exactly like one that doesn't exist.

/** The database was sealed with another key than the one the service has. */
export class KeyMismatchError extends Error {}

export interface GroupRow {
  id: string;
  owner: string;
  parent_id: string | null;
  data: Uint8Array;
  created_at: string;
  updated_at: string;
}

export interface EntryRow {
  id: string;
  owner: string;
  group_id: string | null;
  data: Uint8Array;
  totp: Uint8Array | null;
  rev: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export const FIELD_LIMITS: Record<keyof EntryFields, number> = {
  title: LIMITS.titleChars,
  username: LIMITS.usernameChars,
  password: LIMITS.passwordChars,
  url: LIMITS.urlChars,
  notes: LIMITS.notesChars,
};
export const FIELD_NAMES = Object.keys(FIELD_LIMITS) as (keyof EntryFields)[];
export const EMPTY_FIELDS: EntryFields = { title: "", username: "", password: "", url: "", notes: "" };

/** The largest file that is looked at to see whether it is an SSH key. */
const SSH_KEY_MAX_BYTES = 64 * 1024;

const KEY_CHECK = "key_check";
const KEY_CHECK_CONTEXT = "meta:key_check";

// What each sealed value is bound to (see seal.ts).
export const groupContext = (row: { owner: string; id: string }) => `groups:${row.owner}:${row.id}`;
export const dataContext = (row: { owner: string; id: string }) => `entries.data:${row.owner}:${row.id}`;
export const totpContext = (row: { owner: string; id: string }) => `entries.totp:${row.owner}:${row.id}`;

function objectBody(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    invalid("The request body must be a JSON object");
  }
  return input as Record<string, unknown>;
}

export function text(value: unknown, name: string, max: number): string {
  if (typeof value !== "string") invalid(`${name} must be text`);
  if (value.length > max) invalid(`${name} is longer than ${max} characters`);
  return value;
}

export function groupName(value: unknown): string {
  const name = text(value, "The group name", LIMITS.groupNameChars).trim();
  if (!name) invalid("The group name is empty");
  return name;
}

/** The entry fields present in a request body. */
export function entryFields(b: Record<string, unknown>): Partial<EntryFields> {
  const fields: Partial<EntryFields> = {};
  for (const name of FIELD_NAMES) {
    if (b[name] !== undefined) fields[name] = text(b[name], name, FIELD_LIMITS[name]);
  }
  return fields;
}

export function totpParams(value: unknown): TotpParams {
  const parsed = parseTotpInput(text(value, "totp", LIMITS.totpInputChars));
  if (typeof parsed === "string") invalid(parsed);
  return parsed;
}

/** The attachment changes in a request body, checked. */
function attachmentChanges(value: unknown): { add: { name: string; bytes: Buffer }[]; remove: string[] } {
  if (value === undefined) return { add: [], remove: [] };
  const b = objectBody(value) as { [K in keyof AttachmentChanges]: unknown };
  const list = (v: unknown, name: string): unknown[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) invalid(`attachments.${name} must be a list`);
    return v;
  };
  return {
    add: list(b.add, "add").map((item) => {
      const file = objectBody(item);
      const name = fileName(file.name);
      return { name, bytes: fileBytes(file.data, name) };
    }),
    remove: list(b.remove, "remove").map((id) => text(id, "An attachment's id", 100)),
  };
}

const totpInfo = ({ secret: _secret, ...info }: TotpParams): TotpInfo => info;

export const isoOr = (value: unknown, fallback: string) =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : fallback;

export function createVault(db: DatabaseSync, sealer: Sealer) {
  const files: Attachments = createAttachments(db, sealer);
  // The key check comes first: with the wrong key, nothing below could be read.
  const check = db.prepare("SELECT value FROM meta WHERE key = ?").get(KEY_CHECK) as { value: Uint8Array } | undefined;
  if (!check) {
    db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run(KEY_CHECK, sealer.seal("janus", KEY_CHECK_CONTEXT));
  } else {
    try {
      sealer.open(check.value, KEY_CHECK_CONTEXT);
    } catch (err) {
      if (!(err instanceof OpenError)) throw err;
      throw new KeyMismatchError(
        "The database was encrypted with a different key. Restore the key it was made with " +
          "(/etc/axis2/janus.key on a server, data/janus.key in development).",
      );
    }
  }

  const selectGroups = db.prepare("SELECT * FROM groups WHERE owner = ?");
  const selectGroup = db.prepare("SELECT * FROM groups WHERE id = ? AND owner = ?");
  const insertGroup = db.prepare(
    "INSERT INTO groups (id, owner, parent_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *",
  );
  const updateGroupRow = db.prepare(
    "UPDATE groups SET parent_id = ?, data = ?, updated_at = ? WHERE id = ? AND owner = ? RETURNING *",
  );
  const deleteGroupRow = db.prepare("DELETE FROM groups WHERE id = ? AND owner = ?");
  const countSubgroups = db.prepare("SELECT count(*) AS n FROM groups WHERE parent_id = ? AND owner = ?");
  const countLiveEntries = db.prepare(
    "SELECT count(*) AS n FROM entries WHERE group_id = ? AND owner = ? AND deleted_at IS NULL",
  );
  // Entries in the recycle bin may still name a group being deleted; restored, they land at the top.
  const releaseBinEntries = db.prepare(
    "UPDATE entries SET group_id = NULL, rev = rev + 1 WHERE group_id = ? AND owner = ?",
  );

  const selectEntries = db.prepare("SELECT * FROM entries WHERE owner = ?");
  const selectEntry = db.prepare("SELECT * FROM entries WHERE id = ? AND owner = ?");
  const insertEntry = db.prepare(
    `INSERT INTO entries (id, owner, group_id, data, totp, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  );
  const updateEntryRow = db.prepare(
    `UPDATE entries SET group_id = ?, data = ?, totp = ?, deleted_at = ?, rev = rev + 1, updated_at = ?
     WHERE id = ? AND owner = ? RETURNING *`,
  );
  const deleteEntryRow = db.prepare("DELETE FROM entries WHERE id = ? AND owner = ?");
  const purgeBin = db.prepare("DELETE FROM entries WHERE deleted_at IS NOT NULL AND deleted_at < ?");
  // $ids: a JSON array of Heimdall user ids.
  const DELETED_OWNER = "owner IN (SELECT value FROM json_each($ids))";
  const countDeletedOwners = db.prepare(`
    SELECT owner, sum(entry) AS entries, sum(1 - entry) AS groups FROM (
      SELECT owner, 1 AS entry FROM entries WHERE ${DELETED_OWNER}
      UNION ALL
      SELECT owner, 0 AS entry FROM groups WHERE ${DELETED_OWNER}
    ) GROUP BY owner ORDER BY owner`);
  // Entries first: they point at the groups. Their attachments go with them (ON DELETE CASCADE).
  // Each group points only at groups of its own owner, and the foreign keys are checked once the
  // whole statement is done.
  const deleteDeletedEntries = db.prepare(`DELETE FROM entries WHERE ${DELETED_OWNER}`);
  const deleteDeletedGroups = db.prepare(`DELETE FROM groups WHERE ${DELETED_OWNER}`);
  // The last of Heimdall's user deletions handled: meta's 'deleted_seq', 0 until the first.
  const getDeletedSeq = db.prepare("SELECT value FROM meta WHERE key = 'deleted_seq'");
  const setDeletedSeq = db.prepare(
    "INSERT INTO meta (key, value) VALUES ('deleted_seq', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  );

  /** Runs `fn` in one transaction. */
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

  const openGroupName = (row: GroupRow) => sealer.open<{ name: string }>(row.data, groupContext(row)).name;
  const openFields = (row: EntryRow) => sealer.open<EntryFields>(row.data, dataContext(row));
  const openTotp = (row: EntryRow) => (row.totp ? sealer.open<TotpParams>(row.totp, totpContext(row)) : null);

  function toGroup(row: GroupRow): Group {
    return {
      id: row.id,
      parentId: row.parent_id,
      name: openGroupName(row),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function toSummary(
    row: EntryRow,
    fields: EntryFields = openFields(row),
    attachments: number = files.count(row.owner, row.id),
  ): EntrySummary {
    return {
      id: row.id,
      groupId: row.group_id,
      title: fields.title,
      username: fields.username,
      url: fields.url,
      hasTotp: row.totp !== null,
      attachments,
      rev: row.rev,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
    };
  }

  function toEntry(row: EntryRow): Entry {
    const fields = openFields(row);
    const params = openTotp(row);
    return {
      ...toSummary(row, fields),
      password: fields.password,
      notes: fields.notes,
      totp: params && totpInfo(params),
      files: files.list(row.owner, row.id).map((file) => ({
        ...file,
        // Keys are small: anything bigger isn't opened to look.
        ssh: file.size <= SSH_KEY_MAX_BYTES ? readSshKey(files.bytes(row.owner, file.id)) : null,
      })),
    };
  }

  function groupRow(owner: string, id: string): GroupRow {
    const row = selectGroup.get(id, owner) as GroupRow | undefined;
    if (!row) throw new VaultError(404, "No such group", "not-found");
    return row;
  }

  function entryRow(owner: string, id: string): EntryRow {
    const row = selectEntry.get(id, owner) as EntryRow | undefined;
    if (!row) throw new VaultError(404, "No such entry", "not-found");
    return row;
  }

  /** A group id from a request: null (top level) or one of the owner's groups. */
  function groupRef(owner: string, value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== "string" || !selectGroup.get(value, owner)) invalid("No such group");
    return value;
  }

  function writeEntry(
    row: EntryRow,
    changes: { groupId: string | null; fields: EntryFields; totp: Uint8Array | null; deletedAt: string | null },
  ): EntryRow {
    return updateEntryRow.get(
      changes.groupId,
      sealer.seal(changes.fields, dataContext(row)),
      changes.totp,
      changes.deletedAt,
      new Date().toISOString(),
      row.id,
      row.owner,
    ) as unknown as EntryRow;
  }

  /** Makes the changes to an entry's attachments; refuses them (throws) over the limits. */
  function changeFiles(owner: string, entryId: string, changes: ReturnType<typeof attachmentChanges>): void {
    for (const id of changes.remove) files.remove(owner, entryId, id);
    for (const { name, bytes } of changes.add) files.add(owner, entryId, name, bytes);
    if (changes.add.length > 0) files.checkLimits(owner, [entryId]);
  }

  function addEntry(
    owner: string,
    groupId: string | null,
    fields: EntryFields,
    params: TotpParams | null,
    times?: { createdAt: string; updatedAt: string },
  ): EntryRow {
    const id = randomUUID();
    const now = new Date().toISOString();
    const at = { owner, id };
    return insertEntry.get(
      id,
      owner,
      groupId,
      sealer.seal(fields, dataContext(at)),
      params && sealer.seal(params, totpContext(at)),
      times?.createdAt ?? now,
      times?.updatedAt ?? now,
    ) as unknown as EntryRow;
  }

  function addGroup(owner: string, parentId: string | null, name: string): GroupRow {
    const id = randomUUID();
    const now = new Date().toISOString();
    return insertGroup.get(
      id,
      owner,
      parentId,
      sealer.seal({ name }, groupContext({ owner, id })),
      now,
      now,
    ) as unknown as GroupRow;
  }

  return {
    /** Everything the page shows: groups, and entries without their secrets (recycle bin included). */
    load(owner: string): Vault {
      const counts = files.counts(owner);
      return {
        groups: (selectGroups.all(owner) as unknown as GroupRow[]).map(toGroup),
        entries: (selectEntries.all(owner) as unknown as EntryRow[]).map((row) =>
          toSummary(row, openFields(row), counts.get(row.id) ?? 0),
        ),
      };
    },

    createGroup(owner: string, input: unknown): Group {
      const b = objectBody(input);
      return toGroup(addGroup(owner, groupRef(owner, b.parentId), groupName(b.name)));
    },

    /** Renames and/or moves a group. */
    updateGroup(owner: string, id: string, input: unknown): Group {
      const row = groupRow(owner, id);
      const b = objectBody(input);
      const name = b.name === undefined ? openGroupName(row) : groupName(b.name);
      let parentId = row.parent_id;
      if (b.parentId !== undefined) {
        parentId = groupRef(owner, b.parentId);
        // Walk up from the new parent: meeting the group itself means it would end up inside itself.
        for (let p = parentId; p; p = (selectGroup.get(p, owner) as GroupRow | undefined)?.parent_id ?? null) {
          if (p === id) invalid("A group can't go inside itself");
        }
      }
      const data = sealer.seal({ name }, groupContext(row));
      return toGroup(updateGroupRow.get(parentId, data, new Date().toISOString(), id, owner) as unknown as GroupRow);
    },

    /** Deletes a group that holds no subgroups and no entries (outside the recycle bin). */
    deleteGroup(owner: string, id: string): void {
      groupRow(owner, id);
      const n = (stmt: typeof countSubgroups) => (stmt.get(id, owner) as { n: number }).n;
      if (n(countSubgroups) > 0 || n(countLiveEntries) > 0) {
        throw new VaultError(
          409,
          "Only an empty group can be deleted. Move or delete what is in it first.",
          "not-empty",
        );
      }
      transaction(() => {
        releaseBinEntries.run(id, owner);
        deleteGroupRow.run(id, owner);
      });
    },

    getEntry(owner: string, id: string): Entry {
      return toEntry(entryRow(owner, id));
    },

    createEntry(owner: string, input: unknown): Entry {
      const b = objectBody(input);
      const groupId = groupRef(owner, b.groupId);
      const fields = { ...EMPTY_FIELDS, ...entryFields(b) };
      const params = b.totp === undefined || b.totp === null ? null : totpParams(b.totp);
      const changes = attachmentChanges(b.attachments);
      return transaction(() => {
        const row = addEntry(owner, groupId, fields, params);
        changeFiles(owner, row.id, changes);
        return toEntry(row);
      });
    },

    /** Changes the fields present in the request. With `rev`, refuses (409) if the entry changed since. */
    updateEntry(owner: string, id: string, input: unknown): Entry {
      const row = entryRow(owner, id);
      const b = objectBody(input);
      if (b.rev !== undefined) {
        if (!Number.isSafeInteger(b.rev)) invalid("rev must be a number");
        if (b.rev !== row.rev) {
          throw new VaultError(409, "This entry was changed somewhere else since you opened it.", "conflict");
        }
      }
      const groupId = b.groupId === undefined ? row.group_id : groupRef(owner, b.groupId);
      const fields = { ...openFields(row), ...entryFields(b) };
      // An unchanged TOTP keeps its sealed value as it is.
      let sealedTotp = row.totp;
      if (b.totp === null) sealedTotp = null;
      else if (b.totp !== undefined) sealedTotp = sealer.seal(totpParams(b.totp), totpContext(row));
      const changes = attachmentChanges(b.attachments);
      return transaction(() => {
        changeFiles(owner, id, changes);
        return toEntry(writeEntry(row, { groupId, fields, totp: sealedTotp, deletedAt: row.deleted_at }));
      });
    },

    /** An attached file, as it was given. */
    attachment(owner: string, entryId: string, fileId: string): { name: string; bytes: Buffer } {
      const file = files.get(owner, entryId, fileId);
      if (!file) throw new VaultError(404, "No such attachment", "not-found");
      return { name: file.name, bytes: files.bytes(owner, fileId) };
    },

    /** Moves an entry to the recycle bin. */
    deleteEntry(owner: string, id: string): EntrySummary {
      const row = entryRow(owner, id);
      if (row.deleted_at) return toSummary(row);
      const fields = openFields(row);
      const deletedAt = new Date().toISOString();
      return toSummary(writeEntry(row, { groupId: row.group_id, fields, totp: row.totp, deletedAt }), fields);
    },

    /** Takes an entry out of the recycle bin. */
    restoreEntry(owner: string, id: string): EntrySummary {
      const row = entryRow(owner, id);
      if (!row.deleted_at) return toSummary(row);
      const fields = openFields(row);
      return toSummary(writeEntry(row, { groupId: row.group_id, fields, totp: row.totp, deletedAt: null }), fields);
    },

    /** Deletes an entry for good. Only from the recycle bin, so one click never loses a password. */
    purgeEntry(owner: string, id: string): void {
      const row = entryRow(owner, id);
      if (!row.deleted_at) throw new VaultError(409, "Move the entry to the recycle bin first.", "not-in-bin");
      deleteEntryRow.run(id, owner);
    },

    /** The entry's current TOTP code. The secret itself never leaves the server here. */
    async totpCode(owner: string, id: string, now: number = Date.now()): Promise<TotpCode> {
      const params = openTotp(entryRow(owner, id));
      if (!params) throw new VaultError(404, "This entry has no TOTP", "not-found");
      return totp(params, now);
    },

    /** The entry's TOTP as an otpauth:// link, to set it up in another authenticator. */
    totpUri(owner: string, id: string): string {
      const params = openTotp(entryRow(owner, id));
      if (!params) throw new VaultError(404, "This entry has no TOTP", "not-found");
      return formatOtpauth(params);
    },

    /** Empties the recycle bin of entries deleted more than BIN_DAYS ago. Returns how many went. */
    purge(now: number = Date.now()): number {
      const before = new Date(now - BIN_DAYS * 24 * 60 * 60_000).toISOString();
      return Number(purgeBin.run(before).changes);
    },

    /** The last of Heimdall's user deletions handled, for watchDeletedUsers. */
    lastDeletedSeq(): number {
      return Number((getDeletedSeq.get() as { value: number } | undefined)?.value ?? 0);
    },

    /**
     * Deletes for good the vaults (groups and entries, recycle bin included) of the users with
     * these Heimdall ids, deleted from Heimdall, and records `seq` as handled, in the same
     * transaction. Returns how much each of them had.
     */
    forgetOwners(ids: readonly string[], seq: number): { owner: string; entries: number; groups: number }[] {
      const $ids = JSON.stringify(ids);
      return transaction(() => {
        const removed = countDeletedOwners.all({ $ids }) as { owner: string; entries: number; groups: number }[];
        deleteDeletedEntries.run({ $ids });
        deleteDeletedGroups.run({ $ids });
        setDeletedSeq.run(seq);
        return removed;
      });
    },
  };
}

export type VaultStore = ReturnType<typeof createVault>;
