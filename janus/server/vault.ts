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
  type Permission,
  type Role,
  type SecurityReport,
  type Share,
  type Strength,
  type TotpInfo,
  type Vault,
} from "../shared/protocol.ts";
import { formatOtpauth, parseTotpInput, totp, type TotpCode, type TotpParams } from "../shared/totp.ts";
import { createAttachments, fileBytes, fileName, type Attachments } from "./attachments.ts";
import { VaultError, forbidden, invalid } from "./errors.ts";
import { OpenError, type Sealer } from "./seal.ts";
import { readSshKey } from "./sshkey.ts";
import { strengthRater } from "./strength.ts";

export { VaultError };

// The only place vaults are read and written, and the only one that decides who may. A user (a
// Heimdall user id) reaches their own groups and entries, and the groups other people share with
// them, with everything in those; a row they can't reach answers exactly like one that doesn't
// exist. What someone adds to a group shared with them is its owner's. Every row is sealed for its
// owner, so once groupFor() or entryFor() has let the user through, all work uses the row's owner.

/** The host of an entry's URL without "www.", or "" if it has none. People often leave https:// out. */
function siteOf(url: string): string {
  const text = url.trim();
  if (!text) return "";
  try {
    const { hostname } = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return hostname.replace(/^www\./, "");
  } catch {
    return text.toLowerCase();
  }
}

/** How long security() may keep other requests waiting before it lets them in. */
const SLICE_MS = 25;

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
  const selectGroup = db.prepare("SELECT * FROM groups WHERE id = ?");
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
  const selectEntry = db.prepare("SELECT * FROM entries WHERE id = ?");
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
  // Nothing stays shared with them either. (What they shared goes with their groups.)
  const deleteDeletedShares = db.prepare(
    "DELETE FROM group_shares WHERE person IN (SELECT value FROM json_each($ids))",
  );

  // What a person may do in a group: the best of its shares with them and those of every group it
  // is in. 1 = change, 0 = read, NULL = nothing.
  const selectPermission = db.prepare(`
    WITH RECURSIVE up (id, parent_id) AS (
      SELECT id, parent_id FROM groups WHERE id = ?
      UNION SELECT g.id, g.parent_id FROM groups g JOIN up ON g.id = up.parent_id
    ) SELECT max(s.permission = 'write') AS writes FROM up JOIN group_shares s ON s.group_id = up.id
      WHERE s.person = ?`);
  // Every group a person reaches through a share, each with the best of their permissions on it.
  const selectReached = db.prepare(`
    WITH RECURSIVE down (id, writes) AS (
      SELECT group_id, permission = 'write' FROM group_shares WHERE person = ?
      UNION SELECT g.id, down.writes FROM groups g JOIN down ON g.parent_id = down.id
    ) SELECT g.*, max(down.writes) AS writes FROM down JOIN groups g ON g.id = down.id GROUP BY g.id`);
  // $groups: a JSON array of group ids.
  const selectEntriesIn = db.prepare(
    "SELECT * FROM entries WHERE deleted_at IS NULL AND group_id IN (SELECT value FROM json_each($groups))",
  );
  const selectSharedIds = db.prepare("SELECT DISTINCT group_id AS id FROM group_shares");
  const selectShares = db.prepare(
    "SELECT person AS id, permission FROM group_shares WHERE group_id = ? ORDER BY created_at, person",
  );
  const putShareRow = db.prepare(
    `INSERT INTO group_shares (group_id, person, permission, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (group_id, person) DO UPDATE SET permission = excluded.permission`,
  );
  const deleteShareRow = db.prepare("DELETE FROM group_shares WHERE group_id = ? AND person = ?");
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

  // Ratings by entry, kept in memory: rating takes a few milliseconds each, and a rating holds for
  // as long as the entry doesn't change.
  const ratings = new Map<string, { rev: number; strength: Strength | null }>();

  const sharesOf = (groupId: string) => selectShares.all(groupId) as unknown as Share[];
  const roleOf = (writes: number): Role => (writes ? "editor" : "viewer");

  /** What a share lets `user` do in a group of someone else's; null = nothing, as far as they know it isn't there. */
  function sharedRole(user: string, groupId: string | null): Role | null {
    if (!groupId) return null;
    const { writes } = selectPermission.get(groupId, user) as { writes: number | null };
    return writes === null ? null : roleOf(writes);
  }

  /** A group as `user` sees it. `known` saves looking up what load() has for every group already. */
  function toGroup(row: GroupRow, role: Role, user: string, known?: { shared: boolean; parent: boolean }): Group {
    // Where the owner keeps a shared group is theirs to know, unless that is shared too.
    const parent = known?.parent ?? (role === "owner" || sharedRole(user, row.parent_id) !== null);
    return {
      id: row.id,
      parentId: parent ? row.parent_id : null,
      name: openGroupName(row),
      owner: row.owner,
      role,
      shared: known?.shared ?? sharesOf(row.id).length > 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function toSummary(
    row: EntryRow,
    role: Role,
    fields: EntryFields = openFields(row),
    attachments: number = files.count(row.owner, row.id),
  ): EntrySummary {
    return {
      id: row.id,
      groupId: row.group_id,
      owner: row.owner,
      role,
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

  function toEntry(row: EntryRow, role: Role): Entry {
    const fields = openFields(row);
    const params = openTotp(row);
    return {
      ...toSummary(row, role, fields),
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

  /** A group `user` can reach, and how; refused (403) if it takes more than they may do. */
  function groupFor(user: string, id: string, need: "read" | "write"): { row: GroupRow; role: Role } {
    const row = selectGroup.get(id) as GroupRow | undefined;
    const role = !row ? null : row.owner === user ? "owner" : sharedRole(user, id);
    if (!row || !role) throw new VaultError(404, "No such group", "not-found");
    if (need === "write" && role === "viewer") forbidden("This group is shared with you to read only");
    return { row, role };
  }

  /** A group of the user's own, for what only its owner may do. */
  function ownGroup(user: string, id: string): GroupRow {
    const { row, role } = groupFor(user, id, "read");
    if (role !== "owner") forbidden("Only its owner can share this group");
    return row;
  }

  /**
   * An entry `user` can reach, and how; refused (403) if it takes more than they may do. The
   * recycle bin is the owner's: for anyone else an entry in it isn't there, except to take back
   * out (`fromBin`) by someone who could have put it there.
   */
  function entryFor(
    user: string,
    id: string,
    need: "read" | "write",
    { fromBin = false } = {},
  ): { row: EntryRow; role: Role } {
    const row = selectEntry.get(id) as EntryRow | undefined;
    let role = !row ? null : row.owner === user ? "owner" : sharedRole(user, row.group_id);
    if (row?.deleted_at && role !== "owner" && !(fromBin && role === "editor")) role = null;
    if (!row || !role) throw new VaultError(404, "No such entry", "not-found");
    if (need === "write" && role === "viewer") forbidden("This entry is shared with you to read only");
    return { row, role };
  }

  /**
   * Where a request puts something: the top level of the user's own vault (null), or a group they
   * may change. Whoever owns that group owns what goes in it.
   */
  function target(user: string, value: unknown): { owner: string; groupId: string | null; role: Role } {
    if (value === null || value === undefined) return { owner: user, groupId: null, role: "owner" };
    if (typeof value !== "string") invalid("No such group");
    try {
      const { row, role } = groupFor(user, value, "write");
      return { owner: row.owner, groupId: row.id, role };
    } catch (err) {
      // The group is part of the request here, not what it is about: 400 rather than 404.
      if (err instanceof VaultError && err.status === 404) invalid("No such group");
      throw err;
    }
  }

  /** The same for moving something of `owner`'s, which stays theirs. */
  function moveTarget(user: string, owner: string, value: unknown): string | null {
    const to = target(user, value);
    if (to.owner === owner) return to.groupId;
    if (to.groupId === null) forbidden("Only the owner can take this out of the group it is shared in");
    invalid("Nothing can move between two people's vaults. Make a new entry there instead.");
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

  /**
   * Makes the changes `user` sends to an entry's attachments; refuses them (throws) over the limits.
   * A removed file is gone for good, with no recycle bin, so only the entry's owner removes any.
   */
  function changeFiles(user: string, row: EntryRow, changes: ReturnType<typeof attachmentChanges>): void {
    if (changes.remove.length > 0 && row.owner !== user) forbidden("Only its owner can remove an attachment");
    for (const id of changes.remove) files.remove(row.owner, row.id, id);
    for (const { name, bytes } of changes.add) files.add(row.owner, row.id, name, bytes);
    if (changes.add.length > 0) files.checkLimits(row.owner, [row.id], user);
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
    /**
     * Everything the page shows: the user's groups and those shared with them, and the entries in
     * them without their secrets (the user's own recycle bin included).
     */
    load(user: string): Vault {
      const sharedIds = new Set((selectSharedIds.all() as { id: string }[]).map((r) => r.id));
      const reached = selectReached.all(user) as unknown as (GroupRow & { writes: number })[];
      const roles = new Map(reached.map((g) => [g.id, roleOf(g.writes)]));
      const counts = new Map<string, Map<string, number>>();
      const summary = (row: EntryRow, role: Role) => {
        let ofOwner = counts.get(row.owner);
        if (!ofOwner) counts.set(row.owner, (ofOwner = files.counts(row.owner)));
        return toSummary(row, role, openFields(row), ofOwner.get(row.id) ?? 0);
      };
      return {
        groups: [
          ...(selectGroups.all(user) as unknown as GroupRow[]).map((g) =>
            toGroup(g, "owner", user, { shared: sharedIds.has(g.id), parent: true }),
          ),
          ...reached.map((g) =>
            toGroup(g, roleOf(g.writes), user, {
              shared: sharedIds.has(g.id),
              parent: g.parent_id !== null && roles.has(g.parent_id),
            }),
          ),
        ],
        entries: [
          ...(selectEntries.all(user) as unknown as EntryRow[]).map((e) => summary(e, "owner")),
          ...(selectEntriesIn.all({ $groups: JSON.stringify([...roles.keys()]) }) as unknown as EntryRow[]).map((e) =>
            summary(e, roles.get(e.group_id!)!),
          ),
        ],
      };
    },

    /** Makes a group. In a group shared with the user to change, it is that group's owner's. */
    createGroup(user: string, input: unknown): Group {
      const b = objectBody(input);
      const { owner, groupId, role } = target(user, b.parentId);
      return toGroup(addGroup(owner, groupId, groupName(b.name)), role, user);
    },

    /** Renames and/or moves a group. */
    updateGroup(user: string, id: string, input: unknown): Group {
      const { row, role } = groupFor(user, id, "write");
      if (role !== "owner" && sharesOf(id).length > 0) forbidden("Only its owner can rename or move a shared group");
      const b = objectBody(input);
      const name = b.name === undefined ? openGroupName(row) : groupName(b.name);
      let parentId = row.parent_id;
      if (b.parentId !== undefined) {
        parentId = moveTarget(user, row.owner, b.parentId);
        // Walk up from the new parent: meeting the group itself means it would end up inside itself.
        for (let p = parentId; p; p = (selectGroup.get(p) as GroupRow | undefined)?.parent_id ?? null) {
          if (p === id) invalid("A group can't go inside itself");
        }
      }
      const data = sealer.seal({ name }, groupContext(row));
      const now = new Date().toISOString();
      return toGroup(updateGroupRow.get(parentId, data, now, id, row.owner) as unknown as GroupRow, role, user);
    },

    /**
     * Deletes a group that holds no subgroups and no entries (outside the recycle bin). It is
     * shared with nobody any more.
     */
    deleteGroup(user: string, id: string): void {
      const { row, role } = groupFor(user, id, "write");
      if (role !== "owner" && sharesOf(id).length > 0) forbidden("Only its owner can delete a shared group");
      const n = (stmt: typeof countSubgroups) => (stmt.get(id, row.owner) as { n: number }).n;
      if (n(countSubgroups) > 0 || n(countLiveEntries) > 0) {
        throw new VaultError(
          409,
          "Only an empty group can be deleted. Move or delete what is in it first.",
          "not-empty",
        );
      }
      transaction(() => {
        releaseBinEntries.run(id, row.owner);
        deleteGroupRow.run(id, row.owner);
      });
    },

    // A group is shared with everything in it, its subgroups too; an entry never on its own.

    /** Who a group of the user's own is shared with. */
    shares(user: string, id: string): Share[] {
      ownGroup(user, id);
      return sharesOf(id);
    },

    /**
     * Shares the user's group with one more person (`person`: their Heimdall id), or changes what
     * they may do. Returns everyone it is shared with.
     */
    putShare(user: string, id: string, person: string, permission: unknown): Share[] {
      if (permission !== "read" && permission !== "write") invalid('permission must be "read" or "write"');
      if (person === user) invalid("This group is yours already");
      return transaction(() => {
        ownGroup(user, id);
        const before = sharesOf(id);
        if (before.length >= LIMITS.sharesPerGroup && !before.some((s) => s.id === person)) {
          invalid(`A group can be shared with at most ${LIMITS.sharesPerGroup} people`);
        }
        putShareRow.run(id, person, permission satisfies Permission, new Date().toISOString());
        return sharesOf(id);
      });
    },

    /** Stops sharing a group with someone: its owner with anyone, anyone else only with themselves. */
    removeShare(user: string, id: string, person: string): void {
      const { role } = groupFor(user, id, "read");
      if (role !== "owner" && person !== user) forbidden("Only its owner can share this group");
      if (Number(deleteShareRow.run(id, person).changes) === 0) {
        throw new VaultError(404, "The group isn't shared with them", "not-found");
      }
    },

    /**
     * Which of the user's own entries, outside the recycle bin, have a password that is easily
     * guessed or that another account of theirs has too. Entries with the same username and site
     * are one account (a copy in another group, say), so they don't count as reuse.
     */
    async security(user: string): Promise<SecurityReport> {
      const rate = await strengthRater();
      const rows = (selectEntries.all(user) as unknown as EntryRow[]).filter((row) => !row.deleted_at);
      const checked: { id: string; strength: Strength | null; password: string }[] = [];
      const accounts = new Map<string, Set<string>>();
      if (ratings.size > 100_000) ratings.clear(); // of entries long gone, mostly
      let since = performance.now();
      for (const row of rows) {
        const { title, username, password, url } = openFields(row);
        if (!password) continue;
        const site = siteOf(url);
        let rated = ratings.get(row.id);
        if (rated?.rev !== row.rev) {
          rated = { rev: row.rev, strength: rate(password, [username, title, site].filter(Boolean)) };
          ratings.set(row.id, rated);
        }
        checked.push({ id: row.id, strength: rated.strength, password });
        const account = JSON.stringify([username.trim().toLowerCase(), site || title.trim().toLowerCase()]);
        accounts.set(password, (accounts.get(password) ?? new Set()).add(account));
        if (performance.now() - since < SLICE_MS) continue;
        await new Promise((resolve) => setImmediate(resolve));
        since = performance.now();
      }
      const reused = new Map([...accounts].filter(([, a]) => a.size > 1).map(([password], i) => [password, i]));
      return {
        checked: checked.length,
        entries: checked
          .map(({ id, strength, password }) => ({ id, strength, reuse: reused.get(password) ?? null }))
          .filter((e) => e.strength !== null || e.reuse !== null),
      };
    },

    getEntry(user: string, id: string): Entry {
      const { row, role } = entryFor(user, id, "read");
      return toEntry(row, role);
    },

    /** Makes an entry. In a group shared with the user to change, it is that group's owner's. */
    createEntry(user: string, input: unknown): Entry {
      const b = objectBody(input);
      const { owner, groupId, role } = target(user, b.groupId);
      const fields = { ...EMPTY_FIELDS, ...entryFields(b) };
      const params = b.totp === undefined || b.totp === null ? null : totpParams(b.totp);
      const changes = attachmentChanges(b.attachments);
      return transaction(() => {
        const row = addEntry(owner, groupId, fields, params);
        changeFiles(user, row, changes);
        return toEntry(row, role);
      });
    },

    /**
     * Copies an entry, its TOTP and attachments included, to a group or the top level of the user's
     * own vault. The copy is whoever's the group is: this is how something gets from one person's
     * vault to another's. Someone who may only read the entry gets no TOTP with it, since a copy of
     * their own would show them its secret.
     */
    copyEntry(user: string, id: string, input: unknown): EntrySummary {
      const { row: from, role: may } = entryFor(user, id, "read");
      if (from.deleted_at) invalid("Take the entry out of the recycle bin first");
      const { owner, groupId, role } = target(user, objectBody(input).groupId);
      return transaction(() => {
        const row = addEntry(owner, groupId, openFields(from), may === "viewer" ? null : openTotp(from));
        for (const file of files.list(from.owner, from.id)) {
          files.add(owner, row.id, file.name, files.bytes(from.owner, file.id));
        }
        files.checkLimits(owner, [row.id], user);
        return toSummary(row, role);
      });
    },

    /** Changes the fields present in the request. With `rev`, refuses (409) if the entry changed since. */
    updateEntry(user: string, id: string, input: unknown): Entry {
      const { row, role } = entryFor(user, id, "write");
      const b = objectBody(input);
      if (b.rev !== undefined) {
        if (!Number.isSafeInteger(b.rev)) invalid("rev must be a number");
        if (b.rev !== row.rev) {
          throw new VaultError(409, "This entry was changed somewhere else since you opened it.", "conflict");
        }
      }
      const groupId = b.groupId === undefined ? row.group_id : moveTarget(user, row.owner, b.groupId);
      const fields = { ...openFields(row), ...entryFields(b) };
      // An unchanged TOTP keeps its sealed value as it is.
      let sealedTotp = row.totp;
      if (b.totp === null) sealedTotp = null;
      else if (b.totp !== undefined) sealedTotp = sealer.seal(totpParams(b.totp), totpContext(row));
      const changes = attachmentChanges(b.attachments);
      return transaction(() => {
        changeFiles(user, row, changes);
        return toEntry(writeEntry(row, { groupId, fields, totp: sealedTotp, deletedAt: row.deleted_at }), role);
      });
    },

    /** An attached file, as it was given. */
    attachment(user: string, entryId: string, fileId: string): { name: string; bytes: Buffer } {
      const { row } = entryFor(user, entryId, "read");
      const file = files.get(row.owner, entryId, fileId);
      if (!file) throw new VaultError(404, "No such attachment", "not-found");
      return { name: file.name, bytes: files.bytes(row.owner, fileId) };
    },

    /** Moves an entry to its owner's recycle bin. */
    deleteEntry(user: string, id: string): EntrySummary {
      const { row, role } = entryFor(user, id, "write");
      if (row.deleted_at) return toSummary(row, role);
      const fields = openFields(row);
      const deletedAt = new Date().toISOString();
      return toSummary(writeEntry(row, { groupId: row.group_id, fields, totp: row.totp, deletedAt }), role, fields);
    },

    /** Takes an entry out of the recycle bin. */
    restoreEntry(user: string, id: string): EntrySummary {
      const { row, role } = entryFor(user, id, "write", { fromBin: true });
      if (!row.deleted_at) return toSummary(row, role);
      const fields = openFields(row);
      const changes = { groupId: row.group_id, fields, totp: row.totp, deletedAt: null };
      return toSummary(writeEntry(row, changes), role, fields);
    },

    /**
     * Deletes an entry for good: only its owner, and only from the recycle bin, so one click never
     * loses a password.
     */
    purgeEntry(user: string, id: string): void {
      const { row, role } = entryFor(user, id, "read");
      if (role !== "owner") forbidden("Only its owner can delete an entry for good");
      if (!row.deleted_at) throw new VaultError(409, "Move the entry to the recycle bin first.", "not-in-bin");
      deleteEntryRow.run(id, row.owner);
    },

    /** The entry's current TOTP code. The secret itself never leaves the server here. */
    async totpCode(user: string, id: string, now: number = Date.now()): Promise<TotpCode> {
      const params = openTotp(entryFor(user, id, "read").row);
      if (!params) throw new VaultError(404, "This entry has no TOTP", "not-found");
      return totp(params, now);
    },

    /**
     * The entry's TOTP as an otpauth:// link, to set it up in another authenticator. Not for those
     * it is shared with to read: with the secret they could make codes after the sharing stops.
     */
    totpUri(user: string, id: string): string {
      const params = openTotp(entryFor(user, id, "write").row);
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
     * these Heimdall ids, deleted from Heimdall, and their shares, and records `seq` as handled, in the same
     * transaction. Returns how much each of them had.
     */
    forgetOwners(ids: readonly string[], seq: number): { owner: string; entries: number; groups: number }[] {
      const $ids = JSON.stringify(ids);
      return transaction(() => {
        const removed = countDeletedOwners.all({ $ids }) as { owner: string; entries: number; groups: number }[];
        deleteDeletedEntries.run({ $ids });
        deleteDeletedGroups.run({ $ids });
        deleteDeletedShares.run({ $ids });
        setDeletedSeq.run(seq);
        return removed;
      });
    },
  };
}

export type VaultStore = ReturnType<typeof createVault>;
