// Your data: every contact with its groups, and the settings, as one JSON file; and such a file
// imported back in their place (see packages/data-exchange). The file is the truth: contacts and
// groups with one of the user's ids are overwritten, those without an id are added, contacts the
// file leaves out go to the recycle bin (one there whose id is in the file comes back), and groups
// it leaves out are deleted. The recycle bin itself is not exported.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readBoolean,
  readDataFile,
  readId,
  readList,
  readObject,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { searchText } from "../shared/contact.ts";
import { DEFAULT_SETTINGS, LIMITS, type Color, type Settings } from "../shared/protocol.ts";
import { StoreError, color, fieldsOf, groupName, nameKey, settingsValue, type Fields } from "./store.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (id: string) => UUID.test(id);

export interface DataGroup {
  id: string;
  name: string;
  color: Color;
}

export interface DataContact extends Fields {
  id: string;
  favorite: boolean;
  /** ids of the file's groups (a script may give a group's name instead) */
  groups: string[];
  createdAt: string;
  updatedAt: string;
}

export interface VinrFile {
  format: string;
  version: number;
  exportedAt: string;
  settings: Settings;
  groups: DataGroup[];
  contacts: DataContact[];
}

interface ContactRow {
  id: string;
  owner: string;
  first_name: string;
  last_name: string;
  nickname: string;
  company: string;
  title: string;
  birthday: string | null;
  phones: string;
  emails: string;
  addresses: string;
  websites: string;
  dates: string;
  memo: string;
  favorite: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  group_ids: string;
}

interface GroupRow {
  id: string;
  name: string;
  color: Color;
}

interface InGroup extends Incoming {
  key: string;
  name: string;
  color: Color;
}

interface InContact extends Incoming {
  fields: Fields;
  favorite: boolean;
  /** group keys, sorted */
  groups: string[];
}

/** Runs a store check, saying where in the file it failed. */
function at<T>(where: string, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof StoreError) throw new DataFileError(where, err.message);
    throw err;
  }
}

const fieldsOfRow = (r: ContactRow): Fields => ({
  firstName: r.first_name,
  lastName: r.last_name,
  nickname: r.nickname,
  company: r.company,
  title: r.title,
  birthday: r.birthday,
  phones: JSON.parse(r.phones) as Fields["phones"],
  emails: JSON.parse(r.emails) as Fields["emails"],
  addresses: JSON.parse(r.addresses) as Fields["addresses"],
  websites: JSON.parse(r.websites) as Fields["websites"],
  dates: JSON.parse(r.dates) as Fields["dates"],
  memo: r.memo,
});

/** Field by field, in a fixed order, so the comparison doesn't depend on how keys were written. */
const sameFields = (a: Fields, b: Fields) => JSON.stringify(fieldsOf(a)) === JSON.stringify(fieldsOf(b));

export function createDataExchange(db: DatabaseSync) {
  const GROUP_IDS =
    "(SELECT coalesce(json_group_array(group_id), '[]') FROM contact_groups g WHERE g.contact_id = c.id)";
  const selectContacts = db.prepare(
    `SELECT c.*, ${GROUP_IDS} AS group_ids FROM contacts c WHERE c.owner = ? ORDER BY c.created_at, c.id`,
  );
  const selectGroups = db.prepare(
    "SELECT id, name, color FROM groups WHERE owner = ? ORDER BY name COLLATE NOCASE, id",
  );
  const contactOwner = db.prepare("SELECT owner FROM contacts WHERE id = ?");
  const groupOwner = db.prepare("SELECT owner FROM groups WHERE id = ?");
  const countContacts = db.prepare("SELECT count(*) AS n FROM contacts WHERE owner = ?");
  const insertGroup = db.prepare(
    "INSERT INTO groups (id, owner, name, color, created_at, updated_at) VALUES ($id, $owner, $name, $color, $now, $now)",
  );
  const updateGroup = db.prepare("UPDATE groups SET name = $name, color = $color, updated_at = $now WHERE id = $id");
  const deleteGroup = db.prepare("DELETE FROM groups WHERE id = ?");
  const insertContact = db.prepare(
    `INSERT INTO contacts (id, owner, first_name, last_name, nickname, company, title, birthday, phones, emails,
       addresses, websites, dates, memo, favorite, search, rev, created_at, updated_at)
     VALUES ($id, $owner, $first_name, $last_name, $nickname, $company, $title, $birthday, $phones, $emails,
       $addresses, $websites, $dates, $memo, $favorite, $search, $rev, $now, $now)`,
  );
  const updateContact = db.prepare(
    `UPDATE contacts SET first_name = $first_name, last_name = $last_name, nickname = $nickname, company = $company,
       title = $title, birthday = $birthday, phones = $phones, emails = $emails, addresses = $addresses,
       websites = $websites, dates = $dates, memo = $memo, favorite = $favorite, search = $search, rev = $rev,
       updated_at = $now, deleted_at = NULL
     WHERE id = $id`,
  );
  const binContact = db.prepare("UPDATE contacts SET deleted_at = ? WHERE id = ?");
  const deleteMemberships = db.prepare("DELETE FROM contact_groups WHERE contact_id = ?");
  const insertMembership = db.prepare("INSERT OR IGNORE INTO contact_groups (contact_id, group_id) VALUES (?, ?)");
  const nextRev = db.prepare("UPDATE meta SET value = value + 1 WHERE key = 'rev' RETURNING value");
  const selectSettings = db.prepare("SELECT data FROM settings WHERE owner = ?");
  const upsertSettings = db.prepare(
    "INSERT INTO settings (owner, data) VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET data = excluded.data",
  );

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

  function settingsOf(owner: string): Settings {
    const row = selectSettings.get(owner) as { data: string } | undefined;
    return row ? { ...DEFAULT_SETTINGS, ...(JSON.parse(row.data) as Partial<Settings>) } : { ...DEFAULT_SETTINGS };
  }

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "vinr");
    const names = new Map<string, InGroup>();
    const groups = readList(body.groups, "groups", { max: LIMITS.groups, optional: true }).map((value, i) => {
      const where = `groups[${i}]`;
      const o = readObject(value, where);
      const id = readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null;
      const group: InGroup = {
        id,
        where,
        key: id ?? randomUUID(),
        name: at(`${where}.name`, () => groupName(o.name)),
        color: at(`${where}.color`, () => color(o.color)),
      };
      const clash = names.get(nameKey(group.name));
      if (clash) {
        throw new DataFileError(
          `${where}.name`,
          `${clash.where} is also called ${group.name}; group names must differ`,
        );
      }
      names.set(nameKey(group.name), group);
      return group;
    });
    const byId = new Map(groups.filter((g) => g.id !== null).map((g) => [g.id!, g]));
    const contacts = readList(body.contacts, "contacts", { max: LIMITS.contacts }).map((value, i): InContact => {
      const where = `contacts[${i}]`;
      const o = readObject(value, where);
      const groupKeys = readList(o.groups, `${where}.groups`, { optional: true, max: LIMITS.groups }).map((ref, g) => {
        const found = typeof ref === "string" ? (byId.get(ref.toLowerCase()) ?? names.get(nameKey(ref))) : undefined;
        if (!found)
          throw new DataFileError(`${where}.groups[${g}]`, "isn't the id or name of one of the file's groups");
        return found.key;
      });
      return {
        id: readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null,
        where,
        fields: at(where, () => fieldsOf(o)),
        favorite: readBoolean(o.favorite, `${where}.favorite`, false),
        groups: [...new Set(groupKeys)].sort(),
      };
    });
    const settings = body.settings === undefined ? null : at("settings", () => settingsValue(body.settings));
    return { groups, contacts, settings };
  }

  return {
    exportData(owner: string): VinrFile {
      const rows = selectContacts.all(owner) as unknown as ContactRow[];
      return dataFile("vinr", {
        settings: settingsOf(owner),
        groups: selectGroups.all(owner) as unknown as DataGroup[],
        contacts: rows
          .filter((r) => r.deleted_at === null)
          .map((r) => ({
            id: r.id,
            ...fieldsOfRow(r),
            favorite: r.favorite === 1,
            groups: (JSON.parse(r.group_ids) as string[]).sort(),
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          })),
      });
    },

    /** Makes the owner's contacts, groups and settings what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const file = readFile(input);
      return previewOrApply(transaction, preview, () => {
        const usedBy = (stmt: typeof contactOwner) => (id: string) => {
          const row = stmt.get(id) as { owner: string } | undefined;
          return row !== undefined && row.owner !== owner;
        };
        const groups = mirror<GroupRow, InGroup>({
          existing: new Map((selectGroups.all(owner) as unknown as GroupRow[]).map((g) => [g.id, g])),
          incoming: file.groups,
          same: (s, g) => s.name === g.name && s.color === g.color,
          usedElsewhere: usedBy(groupOwner),
        });
        const rows = selectContacts.all(owner) as unknown as ContactRow[];
        const inBin = new Set(rows.filter((r) => r.deleted_at !== null).map((r) => r.id));
        const contacts = mirror<ContactRow, InContact>({
          existing: new Map(rows.filter((r) => r.deleted_at === null).map((r) => [r.id, r])),
          incoming: file.contacts,
          same: (s, c) =>
            (s.favorite === 1) === c.favorite &&
            JSON.stringify((JSON.parse(s.group_ids) as string[]).sort()) === JSON.stringify(c.groups) &&
            sameFields(fieldsOfRow(s), c.fields),
          // One of the owner's own in the recycle bin is not someone else's: it comes back.
          usedElsewhere: usedBy(contactOwner),
        });
        const before = settingsOf(owner);
        const settingsChanged =
          file.settings !== null &&
          (before.sortBy !== file.settings.sortBy || before.countryCode !== file.settings.countryCode);
        const summary = {
          contacts: contacts.counts,
          groups: groups.counts,
          settings: { added: 0, changed: settingsChanged ? 1 : 0, deleted: 0, unchanged: settingsChanged ? 0 : 1 },
        };
        if (!changesAnything(summary)) return summary;

        const fresh = contacts.add.filter((c) => c.id === null || !inBin.has(c.id)).length;
        const { n } = countContacts.get(owner) as { n: number };
        if (n + fresh > LIMITS.contacts) {
          throw new DataFileError("contacts", `at most ${LIMITS.contacts} contacts (the recycle bin counts too)`);
        }

        const now = new Date().toISOString();
        for (const { item } of groups.change)
          updateGroup.run({ $id: item.id, $name: item.name, $color: item.color, $now: now });
        for (const g of groups.add)
          insertGroup.run({ $id: g.key, $owner: owner, $name: g.name, $color: g.color, $now: now });
        for (const id of groups.remove) deleteGroup.run(id);

        const values = (c: InContact) => ({
          $first_name: c.fields.firstName,
          $last_name: c.fields.lastName,
          $nickname: c.fields.nickname,
          $company: c.fields.company,
          $title: c.fields.title,
          $birthday: c.fields.birthday,
          $phones: JSON.stringify(c.fields.phones),
          $emails: JSON.stringify(c.fields.emails),
          $addresses: JSON.stringify(c.fields.addresses),
          $websites: JSON.stringify(c.fields.websites),
          $dates: JSON.stringify(c.fields.dates),
          $memo: c.fields.memo,
          $favorite: c.favorite ? 1 : 0,
          $search: searchText(c.fields),
          $rev: (nextRev.get() as { value: number }).value,
          $now: now,
        });
        const setGroups = (id: string, keys: readonly string[]) => {
          deleteMemberships.run(id);
          for (const k of keys) insertMembership.run(id, k);
        };
        for (const { item } of contacts.change) {
          updateContact.run({ ...values(item), $id: item.id });
          setGroups(item.id, item.groups);
        }
        for (const c of contacts.add) {
          const id = c.id ?? randomUUID();
          if (inBin.has(id)) updateContact.run({ ...values(c), $id: id });
          else insertContact.run({ ...values(c), $id: id, $owner: owner });
          setGroups(id, c.groups);
        }
        for (const id of contacts.remove) binContact.run(now, id);

        if (settingsChanged) upsertSettings.run(owner, JSON.stringify(file.settings));
        return summary;
      });
    },
  };
}
