// The API's wire format: what the server sends and accepts, and the limits it enforces.
// Uses no Node or DOM APIs, so both the server and the page import it.

import type { TotpAlgorithm } from "./totp.ts";

/** Sent with every request: the user the page belongs to. The API answers 409 if someone else is signed in. */
export const USER_HEADER = "X-Janus-User";

export const LIMITS = {
  groupNameChars: 200,
  titleChars: 500,
  usernameChars: 1000,
  passwordChars: 10_000,
  urlChars: 4000,
  notesChars: 100_000,
  totpInputChars: 2000,
  /** entries in one import (Your data's JSON or a KeePassXC CSV) */
  importEntries: 20_000,
  fileNameChars: 255,
  /** one attachment */
  fileBytes: 1024 ** 2,
  /** attachments of one entry: all of them, as base64, fit in one request */
  entryFiles: 20,
  entryFileBytes: 5 * 1024 ** 2,
  /** all of a user's attachments, recycle bin included: they fit in one import of Your data */
  userFileBytes: 20 * 1024 ** 2,
  /** people one group can be shared with */
  sharesPerGroup: 50,
} as const;

/** How long a deleted entry stays in the recycle bin. */
export const BIN_DAYS = 30;

/** The signed-in user's access to a group or entry: theirs, shared with them to change, or to read. */
export type Role = "owner" | "editor" | "viewer";

/** What someone a group is shared with may do with what is in it. */
export type Permission = "read" | "write";

/** Someone's username and display name as Heimdall has them now. */
export interface Person {
  username: string;
  name: string;
}

/** Someone a group is shared with. */
export interface Share {
  /** Heimdall's id for them */
  id: string;
  permission: Permission;
  /** their current names, added by the server; null when Heimdall doesn't know them */
  person?: Person | null;
}

/** What POST /api/groups/:id/shares answers. */
export interface ShareResult {
  shares: Share[];
  /** the person just added or changed, and whether their plan includes Janus */
  added: Person & { id: string; allowed: boolean };
}

export interface Group {
  id: string;
  /** null = top level, or inside a group of the owner's that isn't shared with the user */
  parentId: string | null;
  name: string;
  /** Heimdall's id for its owner */
  owner: string;
  role: Role;
  /** whether this group itself is shared with anyone (not just a group it is in) */
  shared: boolean;
  /** the owner's current names, for a group shared with the user; null when Heimdall can't tell */
  ownerPerson?: Person | null;
  createdAt: string;
  updatedAt: string;
}

/** The fields of an entry that people type. */
export interface EntryFields {
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
}

/** An entry as the vault lists it: no password, notes or TOTP secret. */
export interface EntrySummary {
  id: string;
  /** null = top level */
  groupId: string | null;
  /** Heimdall's id for its owner */
  owner: string;
  role: Role;
  title: string;
  username: string;
  url: string;
  hasTotp: boolean;
  /** how many files are attached */
  attachments: number;
  /** goes up by one with every change; PATCH sends it back to detect edits made elsewhere */
  rev: number;
  createdAt: string;
  updatedAt: string;
  /** set while the entry is in the recycle bin */
  deletedAt: string | null;
}

/** A TOTP's settings, without its secret. */
export interface TotpInfo {
  issuer: string;
  label: string;
  algorithm: TotpAlgorithm;
  digits: number;
  period: number;
}

/** What Janus can tell about an attachment that is an SSH key. */
export interface SshKeyInfo {
  kind: "private" | "public";
  /** "ED25519", "RSA 3072", "ECDSA 256"; null if it can't be read without the passphrase */
  type: string | null;
  /** "SHA256:…", as ssh-keygen -l shows it; null if the public key can't be read */
  fingerprint: string | null;
  /** the line for authorized_keys; null if it can't be read */
  publicKey: string | null;
  /** a private key with a passphrase */
  encrypted: boolean;
  /** the file is text, so it can be copied and pasted (DER is not) */
  text: boolean;
}

/** An attached file, without its contents. */
export interface EntryFile {
  id: string;
  name: string;
  /** in bytes */
  size: number;
  createdAt: string;
  /** null if it isn't an SSH key */
  ssh: SshKeyInfo | null;
}

/** Changes to an entry's attachments, made when the entry is saved. */
export interface AttachmentChanges {
  /** `data`: the file's bytes in base64 */
  add?: { name: string; data: string }[];
  /** ids; one that is already gone is ignored */
  remove?: string[];
}

/** A whole entry, as GET /api/entries/:id, POST and PATCH answer. */
export interface Entry extends EntrySummary {
  password: string;
  notes: string;
  totp: TotpInfo | null;
  files: EntryFile[];
}

/** GET /api/vault */
export interface Vault {
  /** the user's own, and those shared with them */
  groups: Group[];
  /** those in the groups; of the user's own, the recycle bin included (deletedAt set) */
  entries: EntrySummary[];
}

/** How easily a password is guessed: almost at once, or with some effort. */
export type Strength = "critical" | "weak";

/** GET /api/security: the user's own entries whose passwords need changing. Never the passwords. */
export interface SecurityReport {
  /** how many entries with a password were looked at */
  checked: number;
  entries: {
    id: string;
    /** null if it is strong enough */
    strength: Strength | null;
    /** the same number on entries with the same password; null if no other account has it */
    reuse: number | null;
  }[];
}

/** POST /api/groups */
export interface GroupCreate {
  name: string;
  parentId: string | null;
}

/** PATCH /api/groups/:id: rename and/or move */
export type GroupPatch = Partial<GroupCreate>;

/** POST /api/entries */
export interface EntryCreate extends Partial<EntryFields> {
  groupId: string | null;
  /** an otpauth:// link or a bare base32 secret */
  totp?: string | null;
  attachments?: AttachmentChanges;
}

/** POST /api/entries/:id/copy */
export interface EntryCopy {
  /** null = the top level of the user's own vault */
  groupId: string | null;
}

/** PATCH /api/entries/:id: only the fields that are present change. */
export interface EntryPatch extends Partial<EntryFields> {
  groupId?: string | null;
  /** an otpauth:// link or a bare secret sets the TOTP; null removes it */
  totp?: string | null;
  attachments?: AttachmentChanges;
  /** the rev the page edited; 409 { code: "conflict" } if the entry changed since */
  rev?: number;
}

export type ErrorCode = "invalid" | "not-found" | "conflict" | "not-empty" | "other-user" | "not-in-bin" | "forbidden";

/** Every error answer: a sentence for people and, for the ones a page reacts to, a code. */
export interface ApiError {
  error: string;
  code?: ErrorCode;
}
