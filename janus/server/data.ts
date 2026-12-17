// Your data: the whole vault in plain text, groups nested with their entries, as one JSON file;
// and such a file imported back in its place (see packages/data-exchange). The file is the truth:
// groups and entries with one of the user's ids are overwritten (an entry moves to the group the
// file puts it in), those without an id are added, entries the file leaves out go to the recycle
// bin (one there whose id is in the file comes back), and groups it leaves out are deleted.
//
// Attachments are in the file with their contents, unlike in the suite's other modules: a zip of
// them would leave private keys unencrypted on the server's disk. An entry without a list of
// attachments keeps the ones it has, so a file exported before there were any deletes none.
//
// Also the add-only import that KeePassXC's CSV uses (csv.ts): groups matched by their path of
// names, entries identical to one already in their group skipped, nothing changed or deleted.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readDataFile,
  readId,
  readList,
  readObject,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { LIMITS, type EntryFields } from "../shared/protocol.ts";
import { formatOtpauth, type TotpParams } from "../shared/totp.ts";
import { createAttachments, fileBytes, fileName, type StoredFile } from "./attachments.ts";
import type { Sealer } from "./seal.ts";
import {
  EMPTY_FIELDS,
  FIELD_NAMES,
  VaultError,
  dataContext,
  entryFields,
  groupContext,
  groupName,
  totpContext,
  totpParams,
  type EntryRow,
  type GroupRow,
} from "./vault.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (id: string) => UUID.test(id);
/** How deep groups may nest in a file. */
const MAX_DEPTH = 100;

export interface DataAttachment {
  id: string;
  name: string;
  /** in bytes; ignored when importing */
  size: number;
  /** the contents, in base64; left out, a file that is in the vault keeps what it has */
  data: string;
}

export interface DataEntry extends EntryFields {
  id: string;
  /** otpauth:// link, or null; a bare Base32 secret is read too */
  totp: string | null;
  attachments: DataAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface DataGroup {
  id: string;
  name: string;
  entries: DataEntry[];
  groups: DataGroup[];
}

export interface JanusFile {
  format: string;
  version: number;
  exportedAt: string;
  /** entries at the top level, outside any group */
  entries: DataEntry[];
  groups: DataGroup[];
}

/** An entry for the add-only import: its group by path of names ([] = top level). */
export interface AddedEntry {
  group: string[];
  fields: EntryFields;
  totp: TotpParams | null;
  times: { createdAt: string; updatedAt: string };
}

interface InGroup extends Incoming {
  key: string;
  name: string;
  parent: string | null;
  depth: number;
}

interface InEntry extends Incoming {
  key: string;
  group: string | null;
  fields: EntryFields;
  totp: TotpParams | null;
  /** whether the file lists its attachments; if not, they stay as they are */
  listsFiles: boolean;
}

interface InFile extends Incoming {
  /** its entry's key */
  entry: string;
  name: string;
  /** null = not in the file: as it is */
  bytes: Buffer | null;
}

/** Runs a vault check, saying where in the file it failed. */
function at<T>(where: string, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof VaultError) throw new DataFileError(where, err.message);
    throw err;
  }
}

const otpauth = (p: TotpParams | null) => (p ? formatOtpauth(p) : null);
const sameFields = (a: EntryFields, b: EntryFields) => FIELD_NAMES.every((f) => a[f] === b[f]);

export function createDataExchange(db: DatabaseSync, sealer: Sealer) {
  const attachments = createAttachments(db, sealer);
  const selectGroups = db.prepare("SELECT * FROM groups WHERE owner = ? ORDER BY created_at, id");
  const selectEntries = db.prepare("SELECT * FROM entries WHERE owner = ? ORDER BY created_at, id");
  const groupOwner = db.prepare("SELECT owner FROM groups WHERE id = ?");
  const entryOwner = db.prepare("SELECT owner FROM entries WHERE id = ?");
  const insertGroup = db.prepare(
    "INSERT INTO groups (id, owner, parent_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const updateGroup = db.prepare("UPDATE groups SET parent_id = ?, data = ?, updated_at = ? WHERE id = ?");
  const deleteGroup = db.prepare("DELETE FROM groups WHERE id = ?");
  // Entries in the recycle bin may still name a group being deleted; restored, they land at the top.
  const releaseBinEntries = db.prepare("UPDATE entries SET group_id = NULL, rev = rev + 1 WHERE group_id = ?");
  const insertEntry = db.prepare(
    `INSERT INTO entries (id, owner, group_id, data, totp, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const updateEntry = db.prepare(
    `UPDATE entries SET group_id = ?, data = ?, totp = ?, deleted_at = NULL, rev = rev + 1, updated_at = ?
     WHERE id = ?`,
  );
  const touchEntry = db.prepare("UPDATE entries SET rev = rev + 1, updated_at = ? WHERE id = ?");
  const binEntry = db.prepare("UPDATE entries SET deleted_at = ?, rev = rev + 1 WHERE id = ?");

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

  const openName = (row: GroupRow) => sealer.open<{ name: string }>(row.data, groupContext(row)).name;
  const openFields = (row: EntryRow) => sealer.open<EntryFields>(row.data, dataContext(row));
  const openTotp = (row: EntryRow) => (row.totp ? sealer.open<TotpParams>(row.totp, totpContext(row)) : null);
  const usedBy = (owner: string, stmt: typeof groupOwner) => (id: string) => {
    const row = stmt.get(id) as { owner: string } | undefined;
    return row !== undefined && row.owner !== owner;
  };

  function writeGroup(owner: string, id: string, parent: string | null, name: string, now: string, isNew: boolean) {
    const data = sealer.seal({ name }, groupContext({ owner, id }));
    if (isNew) insertGroup.run(id, owner, parent, data, now, now);
    else updateGroup.run(parent, data, now, id);
  }

  function writeEntry(owner: string, id: string, e: InEntry | AddedEntry, groupId: string | null) {
    const where = { owner, id };
    return [
      groupId,
      sealer.seal(e.fields, dataContext(where)),
      e.totp && sealer.seal(e.totp, totpContext(where)),
    ] as const;
  }

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "janus");
    const groups: InGroup[] = [];
    const entries: InEntry[] = [];
    const files: InFile[] = [];
    const readFiles = (value: unknown, where: string, entry: string) => {
      for (const [i, item] of readList(value, where).entries()) {
        const at_ = `${where}[${i}]`;
        const o = readObject(item, at_);
        const name = at(`${at_}.name`, () => fileName(o.name));
        files.push({
          id: readId(o.id, `${at_}.id`, isUuid)?.toLowerCase() ?? null,
          where: at_,
          entry,
          name,
          bytes: o.data === undefined || o.data === null ? null : at(`${at_}.data`, () => fileBytes(o.data, name)),
        });
      }
    };
    const readEntries = (value: unknown, where: string, group: string | null) => {
      for (const [i, item] of readList(value, where, { optional: true }).entries()) {
        const at_ = `${where}[${i}]`;
        const o = readObject(item, at_);
        if (entries.length === LIMITS.importEntries) {
          throw new DataFileError(at_, `a file can hold at most ${LIMITS.importEntries} entries`);
        }
        const id = readId(o.id, `${at_}.id`, isUuid)?.toLowerCase() ?? null;
        const key = id ?? randomUUID();
        const listsFiles = o.attachments !== undefined && o.attachments !== null;
        if (listsFiles) readFiles(o.attachments, `${at_}.attachments`, key);
        entries.push({
          id,
          where: at_,
          key,
          listsFiles,
          group,
          fields: { ...EMPTY_FIELDS, ...at(at_, () => entryFields(o)) },
          totp:
            o.totp === undefined || o.totp === null || o.totp === ""
              ? null
              : at(`${at_}.totp`, () => totpParams(o.totp)),
        });
      }
    };
    readEntries(body.entries, "entries", null);
    const readGroups = (value: unknown, where: string, parent: string | null, depth: number) => {
      for (const [i, item] of readList(value, where, { optional: true }).entries()) {
        const at_ = `${where}[${i}]`;
        if (depth > MAX_DEPTH) throw new DataFileError(at_, `groups can nest at most ${MAX_DEPTH} deep`);
        const o = readObject(item, at_);
        const id = readId(o.id, `${at_}.id`, isUuid)?.toLowerCase() ?? null;
        const group: InGroup = {
          id,
          where: at_,
          key: id ?? randomUUID(),
          name: at(`${at_}.name`, () => groupName(o.name)),
          parent,
          depth,
        };
        groups.push(group);
        readEntries(o.entries, `${at_}.entries`, group.key);
        readGroups(o.groups, `${at_}.groups`, group.key, depth + 1);
      }
    };
    readGroups(body.groups, "groups", null, 1);
    return { groups, entries, files };
  }

  return {
    /** The owner's vault without the recycle bin. `attachments: false` leaves them out (for the CSV). */
    exportData(owner: string, options: { attachments: boolean } = { attachments: true }): JanusFile {
      const groupRows = selectGroups.all(owner) as unknown as GroupRow[];
      const made = new Map<string, DataGroup>(
        groupRows.map((g) => [g.id, { id: g.id, name: openName(g), entries: [], groups: [] }]),
      );
      const top: DataGroup[] = [];
      for (const g of groupRows) (g.parent_id ? made.get(g.parent_id)!.groups : top).push(made.get(g.id)!);
      const loose: DataEntry[] = [];
      for (const row of selectEntries.all(owner) as unknown as EntryRow[]) {
        if (row.deleted_at) continue;
        const entry: DataEntry = {
          id: row.id,
          ...openFields(row),
          totp: otpauth(openTotp(row)),
          attachments: options.attachments
            ? attachments.list(owner, row.id).map(({ id, name, size }) => ({
                id,
                name,
                size,
                data: attachments.bytes(owner, id).toString("base64"),
              }))
            : [],
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
        (row.group_id ? made.get(row.group_id)!.entries : loose).push(entry);
      }
      return dataFile("janus", { entries: loose, groups: top });
    },

    /** Makes the owner's vault what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const file = readFile(input);
      return previewOrApply(transaction, preview, () => {
        const groupRows = selectGroups.all(owner) as unknown as GroupRow[];
        const groups = mirror<GroupRow & { name: string }, InGroup>({
          existing: new Map(groupRows.map((g) => [g.id, { ...g, name: openName(g) }])),
          incoming: file.groups,
          same: (s, g) => s.name === g.name && s.parent_id === g.parent,
          usedElsewhere: usedBy(owner, groupOwner),
        });
        const entryRows = selectEntries.all(owner) as unknown as EntryRow[];
        const inBin = new Set(entryRows.filter((e) => e.deleted_at).map((e) => e.id));
        const entries = mirror<EntryRow, InEntry>({
          existing: new Map(entryRows.filter((e) => !e.deleted_at).map((e) => [e.id, e])),
          incoming: file.entries,
          same: (s, e) =>
            s.group_id === e.group && sameFields(openFields(s), e.fields) && otpauth(openTotp(s)) === otpauth(e.totp),
          usedElsewhere: usedBy(owner, entryOwner),
        });
        // The attachments the file speaks for: those of the entries that list theirs, and any it
        // names. Those of an entry that goes to the recycle bin go and come back with it.
        const listed = new Set(file.entries.filter((e) => e.listsFiles).map((e) => e.key));
        const named = new Set(file.files.map((f) => f.id));
        const savedFiles = new Map(
          attachments
            .all(owner)
            .filter((f) => listed.has(f.entryId) || named.has(f.id))
            .map((f) => [f.id, f]),
        );
        const files = mirror<StoredFile & { entryId: string }, InFile>({
          existing: savedFiles,
          incoming: file.files,
          same: (s, f) =>
            s.entryId === f.entry &&
            s.name === f.name &&
            (!f.bytes || (f.bytes.length === s.size && f.bytes.equals(attachments.bytes(owner, s.id)))),
          usedElsewhere: (id) => attachments.usedElsewhere(owner, id),
        });
        for (const f of files.add) {
          if (!f.bytes) throw new DataFileError(`${f.where}.data`, "is missing: a new attachment needs its contents");
        }
        const summary = { groups: groups.counts, entries: entries.counts, attachments: files.counts };
        if (!changesAnything(summary)) return summary;

        const now = new Date().toISOString();
        // Groups: new and changed ones, parents first (the file lists them so); entries; then the
        // groups that go, children first, once nothing live is in them.
        const known = new Set(groupRows.map((g) => g.id));
        for (const g of file.groups) {
          const isNew = !known.has(g.key);
          const changed = groups.change.some((c) => c.item === g);
          if (isNew || changed) writeGroup(owner, g.key, g.parent, g.name, now, isNew);
        }
        for (const { item } of entries.change) {
          const [group, data, totp] = writeEntry(owner, item.id, item, item.group);
          updateEntry.run(group, data, totp, now, item.id);
        }
        for (const e of entries.add) {
          const id = e.key;
          const [group, data, totp] = writeEntry(owner, id, e, e.group);
          if (inBin.has(id)) updateEntry.run(group, data, totp, now, id);
          else insertEntry.run(id, owner, group, data, totp, now, now);
        }
        for (const id of entries.remove) binEntry.run(now, id);

        // Attachments, once every entry is there. Their entries get a new rev, so a page that is
        // editing one notices.
        const touched = new Set<string>();
        for (const id of files.remove) {
          const { entryId } = savedFiles.get(id)!;
          attachments.remove(owner, entryId, id);
          touched.add(entryId);
        }
        for (const { item, saved } of files.change) {
          attachments.change(owner, item.id, { entryId: item.entry, name: item.name, bytes: item.bytes });
          touched.add(saved.entryId).add(item.entry);
        }
        for (const f of files.add) {
          attachments.add(owner, f.entry, f.name, f.bytes!, f.id ?? undefined);
          touched.add(f.entry);
        }
        attachments.checkLimits(owner, touched);
        const written = new Set([...entries.change.map((c) => c.item.id), ...entries.add.map((e) => e.key)]);
        for (const id of touched) if (!written.has(id)) touchEntry.run(now, id);

        const depth = (id: string): number => {
          let d = 0;
          for (
            let g = groupRows.find((r) => r.id === id);
            g?.parent_id;
            g = groupRows.find((r) => r.id === g!.parent_id)
          )
            d++;
          return d;
        };
        for (const id of [...groups.remove].sort((a, b) => depth(b) - depth(a))) {
          releaseBinEntries.run(id);
          deleteGroup.run(id);
        }
        return summary;
      });
    },

    /**
     * Adds entries to the vault without changing or deleting anything (KeePassXC's CSV). Groups
     * are matched by their path of names and made when missing; an entry identical to one
     * already in its group is skipped, so importing the same file twice adds nothing.
     */
    addEntries(owner: string, incoming: readonly AddedEntry[], preview: boolean): ImportResult {
      return previewOrApply(transaction, preview, () => {
        const groupRows = selectGroups.all(owner) as unknown as GroupRow[];
        const byId = new Map(groupRows.map((g) => [g.id, { row: g, name: openName(g) }]));
        const pathOf = (id: string): string[] => {
          const g = byId.get(id)!;
          return [...(g.row.parent_id ? pathOf(g.row.parent_id) : []), g.name];
        };
        // With two groups of the same name side by side, the first one wins.
        const idOf = new Map<string, string | null>([["[]", null]]);
        for (const g of groupRows) {
          const key = JSON.stringify(pathOf(g.id));
          if (!idOf.has(key)) idOf.set(key, g.id);
        }
        const now = new Date().toISOString();
        const counts = {
          groups: { added: 0, changed: 0, deleted: 0, unchanged: 0 },
          entries: { added: 0, changed: 0, deleted: 0, unchanged: 0 },
        };
        const ensure = (names: string[]): string | null => {
          const key = JSON.stringify(names);
          const found = idOf.get(key);
          if (found !== undefined) return found;
          const parent = ensure(names.slice(0, -1));
          const id = randomUUID();
          writeGroup(owner, id, parent, names[names.length - 1]!, now, true);
          counts.groups.added++;
          idOf.set(key, id);
          return id;
        };
        const fingerprint = (groupId: string | null, fields: EntryFields, params: TotpParams | null) =>
          JSON.stringify([groupId, ...FIELD_NAMES.map((f) => fields[f]), otpauth(params)]);
        const existing = new Set(
          (selectEntries.all(owner) as unknown as EntryRow[])
            .filter((row) => !row.deleted_at)
            .map((row) => fingerprint(row.group_id, openFields(row), openTotp(row))),
        );
        for (const e of incoming) {
          const groupId = ensure(e.group);
          const print = fingerprint(groupId, e.fields, e.totp);
          if (existing.has(print)) {
            counts.entries.unchanged++;
            continue;
          }
          existing.add(print);
          const id = randomUUID();
          const [group, data, totp] = writeEntry(owner, id, e, groupId);
          insertEntry.run(id, owner, group, data, totp, e.times.createdAt, e.times.updatedAt);
          counts.entries.added++;
        }
        return counts;
      });
    },
  };
}
