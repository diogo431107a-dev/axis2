// An entry being edited (or created), and what saving it sends.
import type {
  AttachmentChanges,
  Entry,
  EntryCreate,
  EntryFields,
  EntryFile,
  EntryPatch,
  Role,
  TotpInfo,
} from "../../shared/protocol.ts";

export const FIELD_NAMES = [
  "title",
  "username",
  "password",
  "url",
  "notes",
] as const satisfies readonly (keyof EntryFields)[];

/** A file to attach when the entry is saved. */
export interface NewFile {
  /** tells new files apart on the page; not sent */
  key: string;
  name: string;
  /** in bytes */
  size: number;
  /** base64 */
  data: string;
}

export interface Draft {
  /** null for a new entry */
  id: string | null;
  /** the rev the editing started from */
  rev: number | null;
  /** whose the entry is (their id); null for a new one, which is whoever's group it goes in */
  owner: string | null;
  role: Role;
  groupId: string | null;
  fields: EntryFields;
  /** undefined: unchanged; null: remove it; a string: the otpauth:// link of a new one */
  totp: string | null | undefined;
  /** the TOTP the entry has now (without its secret) */
  totpInfo: TotpInfo | null;
  /** the files attached now */
  files: EntryFile[];
  addFiles: NewFile[];
  /** ids of the files to remove */
  removeFiles: string[];
  /** as the entry was when editing started, to send only what changed */
  original: { groupId: string | null; fields: EntryFields };
  /** set when saving found the entry changed somewhere else */
  conflict: boolean;
}

const EMPTY: EntryFields = { title: "", username: "", password: "", url: "", notes: "" };

export function newDraft(groupId: string | null): Draft {
  return {
    id: null,
    rev: null,
    owner: null,
    role: "owner",
    groupId,
    fields: EMPTY,
    totp: undefined,
    totpInfo: null,
    files: [],
    addFiles: [],
    removeFiles: [],
    original: { groupId, fields: EMPTY },
    conflict: false,
  };
}

export function draftOf(entry: Entry): Draft {
  const fields: EntryFields = {
    title: entry.title,
    username: entry.username,
    password: entry.password,
    url: entry.url,
    notes: entry.notes,
  };
  return {
    id: entry.id,
    rev: entry.rev,
    owner: entry.owner,
    role: entry.role,
    groupId: entry.groupId,
    fields,
    totp: undefined,
    totpInfo: entry.totp,
    files: entry.files,
    addFiles: [],
    removeFiles: [],
    original: { groupId: entry.groupId, fields },
    conflict: false,
  };
}

export function isDirty(d: Draft): boolean {
  return (
    d.totp !== undefined ||
    d.addFiles.length > 0 ||
    d.removeFiles.length > 0 ||
    d.groupId !== d.original.groupId ||
    FIELD_NAMES.some((f) => d.fields[f] !== d.original.fields[f])
  );
}

/** The attachments to add and remove, if any. */
function fileChanges(d: Draft): { attachments?: AttachmentChanges } {
  const attachments: AttachmentChanges = {};
  if (d.addFiles.length > 0) attachments.add = d.addFiles.map(({ name, data }) => ({ name, data }));
  if (d.removeFiles.length > 0) attachments.remove = d.removeFiles;
  return attachments.add || attachments.remove ? { attachments } : {};
}

export function createBody(d: Draft): EntryCreate {
  return {
    groupId: d.groupId,
    ...d.fields,
    title: d.fields.title.trim() || "Untitled",
    ...(d.totp ? { totp: d.totp } : {}),
    ...fileChanges(d),
  };
}

/**
 * Only what changed, with the rev it started from. After a conflict, `rev` is the entry's new rev:
 * the fields changed here then replace the ones changed elsewhere, and the rest keeps those.
 */
export function patchBody(d: Draft, rev: number | null = d.rev): EntryPatch {
  const body: EntryPatch = fileChanges(d);
  if (rev !== null) body.rev = rev;
  for (const f of FIELD_NAMES) if (d.fields[f] !== d.original.fields[f]) body[f] = d.fields[f];
  if (body.title !== undefined && !body.title.trim()) body.title = "Untitled";
  if (d.groupId !== d.original.groupId) body.groupId = d.groupId;
  if (d.totp !== undefined) body.totp = d.totp;
  return body;
}
