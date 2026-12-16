// Every read and write of notes goes through here. A note belongs to one user, its owner, who can
// share it with other people: to read it, or also to change it. Deleting and sharing it stay the
// owner's.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  dataFile,
  mirror,
  previewOrApply,
  readDataFile,
  readId,
  readList,
  readObject,
  readText,
  type DataFileHeader,
  type ImportResult,
} from "@axis2/data-exchange/server";

/** The signed-in user's access to a note: theirs, shared with them to change, or to read. */
export type Role = "owner" | "editor" | "viewer";

/** What someone a note is shared with may do. */
export type Permission = "read" | "write";

/** Someone a note is shared with. */
export interface Share {
  /** Heimdall's id for them. */
  username: string;
  permission: Permission;
}

/** A refused request about a note, with the HTTP status to answer. */
export class NoteError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A note as the list shows it: the start of its content instead of all of it. */
export interface NoteSummary {
  id: string;
  title: string;
  /** The first PREVIEW_CHARS characters of the content. */
  preview: string;
  createdAt: string;
  updatedAt: string;
  /** Heimdall's id for the note's owner. */
  owner: string;
  role: Role;
  /** Shared with anyone at all (told only to its owner; false for the others). */
  shared: boolean;
}

export interface Note extends NoteSummary {
  content: string;
}

export interface NoteFields {
  title: string;
  content: string;
}

/** Loggbok's data file (GET /api/data): every note, oldest first. */
export interface LoggbokFile extends DataFileHeader {
  notes: { id: string; title: string; content: string; createdAt: string; updatedAt: string }[];
}

/** What an imported file may hold. The editor's API takes notes of up to 1 MB, so a note's title or content can't be longer. */
export const LIMITS = {
  fieldChars: 1_000_000,
  /** People one note can be shared with. */
  sharesPerNote: 50,
  /** Notes in one imported file. */
  importNotes: 100_000,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface NoteRow {
  id: string;
  owner: string;
  title: string;
  preview: string;
  content?: string;
  created_at: string;
  updated_at: string;
  /** The signed-in user's permission, when the note is shared with them. */
  shared_as: Permission | null;
  /** Shared with anyone at all. */
  shared: number;
}

// The list only shows a line of each note, so it gets this much of the content, not all of it.
const PREVIEW_CHARS = 160;
// A note with the signed-in user's ($user) access to it.
const SEEN_COLUMNS = `n.id, n.owner, n.title, substr(n.content, 1, ${PREVIEW_CHARS}) AS preview, n.created_at, n.updated_at,
  s.permission AS shared_as, EXISTS (SELECT 1 FROM note_shares x WHERE x.note_id = n.id) AS shared`;
const SEEN_FROM = `notes n LEFT JOIN note_shares s ON s.note_id = n.id AND s.username = $user
  WHERE (n.owner = $user OR s.username IS NOT NULL)`;

const roleOf = (r: NoteRow, user: string): Role =>
  r.owner === user ? "owner" : r.shared_as === "write" ? "editor" : "viewer";

const toSummary = (r: NoteRow, user: string): NoteSummary => ({
  id: r.id,
  title: r.title,
  preview: r.preview,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  owner: r.owner,
  role: roleOf(r, user),
  shared: r.owner === user && r.shared === 1,
});

const toNote = (r: NoteRow, user: string): Note => ({ ...toSummary(r, user), content: r.content ?? "" });

/** Loggbok's notes in `db`. Every function takes the signed-in user's Heimdall id. */
export function createNotes(db: DatabaseSync) {
  // Compiled once.
  // The user's own notes and those shared with them.
  const listAll = db.prepare(`SELECT ${SEEN_COLUMNS} FROM ${SEEN_FROM} ORDER BY n.updated_at DESC`);
  const listMatching = db.prepare(
    `SELECT ${SEEN_COLUMNS} FROM ${SEEN_FROM} AND (n.title LIKE $q OR n.content LIKE $q) ORDER BY n.updated_at DESC`,
  );
  const selectNote = db.prepare(`SELECT ${SEEN_COLUMNS}, n.content FROM ${SEEN_FROM} AND n.id = $id`);
  const selectOwner = db.prepare("SELECT owner FROM notes WHERE id = ?");
  const selectShares = db.prepare(
    "SELECT username, permission FROM note_shares WHERE note_id = ? ORDER BY created_at, username",
  );
  const insertShare = db.prepare(
    "INSERT INTO note_shares (note_id, username, permission, created_at) VALUES (?, ?, ?, ?)",
  );
  const updateShare = db.prepare("UPDATE note_shares SET permission = ? WHERE note_id = ? AND username = ?");
  const deleteShare = db.prepare("DELETE FROM note_shares WHERE note_id = ? AND username = ?");
  const deleteUserShares = db.prepare("DELETE FROM note_shares WHERE username = ?");
  const insertNote = db.prepare(
    "INSERT INTO notes (id, owner, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  // With $base, only if the note hasn't been saved since that version (from another tab, say, or
  // by someone it is shared with). Who may change it is checked before.
  const updateNoteRow = db.prepare(
    `UPDATE notes SET title = $title, content = $content, updated_at = $now
     WHERE id = $id AND ($base IS NULL OR updated_at = $base)`,
  );
  const deleteNoteRow = db.prepare("DELETE FROM notes WHERE id = ? AND owner = ?");
  const deleteOwnerNotes = db.prepare("DELETE FROM notes WHERE owner = ?");
  const exportRows = db.prepare(
    "SELECT id, title, content, created_at, updated_at FROM notes WHERE owner = ? ORDER BY created_at, id",
  );
  const ownerOfId = db.prepare("SELECT owner FROM notes WHERE id = ?");
  const insertWithId = db.prepare(
    "INSERT INTO notes (id, owner, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const overwriteNote = db.prepare(
    "UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ? AND owner = ?",
  );
  const selectSeq = db.prepare("SELECT value FROM meta WHERE key = 'deleted_seq'");
  const saveSeq = db.prepare(
    "INSERT INTO meta (key, value) VALUES ('deleted_seq', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  );

  // Runs fn in one transaction that no other writer can interleave with.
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

  /** The user's own notes and those shared with them, the latest changed first. */
  function listNotes(user: string, q: string): NoteSummary[] {
    const rows = (q
      ? listMatching.all({ $user: user, $q: `%${q}%` })
      : listAll.all({ $user: user })) as unknown as NoteRow[];
    return rows.map((r) => toSummary(r, user));
  }

  /** The note, or null if it doesn't exist or the user can't see it. */
  function findNote(id: string, user: string): Note | null {
    const row = selectNote.get({ $id: id, $user: user }) as NoteRow | undefined;
    return row ? toNote(row, user) : null;
  }

  function createNote(owner: string, { title, content }: NoteFields): Note {
    const now = new Date().toISOString();
    const id = randomUUID();
    insertNote.run(id, owner, title, content, now, now);
    return findNote(id, owner)!;
  }

  /**
   * Saves the note for its owner, or for someone it is shared with to change. 404 when the user
   * can't see it, 403 when they may only read it. Returns null when `baseUpdatedAt` is given and
   * the note has been saved since that version.
   */
  function updateNote(
    id: string,
    user: string,
    { title, content }: NoteFields,
    baseUpdatedAt: string | null,
  ): Note | null {
    return transaction(() => {
      const note = findNote(id, user);
      if (!note) throw new NoteError(404, "Note not found");
      if (note.role === "viewer") throw new NoteError(403, "This note is shared with you to read only");
      const changes = updateNoteRow.run({
        $id: id,
        $title: title,
        $content: content,
        $now: new Date().toISOString(),
        $base: baseUpdatedAt,
      }).changes;
      return Number(changes) > 0 ? findNote(id, user) : null;
    });
  }

  /** Deletes the owner's note. 404 when the user can't see it, 403 when it is someone else's. */
  function deleteNote(id: string, user: string): void {
    transaction(() => {
      const note = findNote(id, user);
      if (!note) throw new NoteError(404, "Note not found");
      if (note.role !== "owner") throw new NoteError(403, "Only its owner can delete this note");
      deleteNoteRow.run(id, user);
    });
  }

  /** The owner's note, for a change only they may make. */
  function ownNote(user: string, id: string): void {
    const note = findNote(id, user);
    if (!note) throw new NoteError(404, "Note not found");
    if (note.role !== "owner") throw new NoteError(403, "Only its owner can share this note");
  }

  /** Who a note of the user's own is shared with. */
  function shares(user: string, id: string): Share[] {
    ownNote(user, id);
    return selectShares.all(id) as unknown as Share[];
  }

  /**
   * Shares the user's note with one more person (`person`: their Heimdall id), or changes what
   * they may do. Returns everyone it is shared with.
   */
  function putShare(user: string, id: string, person: string, permission: unknown): Share[] {
    if (permission !== "read" && permission !== "write")
      throw new NoteError(400, "permission must be 'read' or 'write'");
    if (person === user) throw new NoteError(400, "A note can't be shared with its owner");
    return transaction(() => {
      const before = new Map(shares(user, id).map((s) => [s.username, s.permission]));
      if (!before.has(person)) {
        if (before.size >= LIMITS.sharesPerNote)
          throw new NoteError(400, `A note can be shared with at most ${LIMITS.sharesPerNote} people`);
        insertShare.run(id, person, permission, new Date().toISOString());
      } else if (before.get(person) !== permission) updateShare.run(permission, id, person);
      return selectShares.all(id) as unknown as Share[];
    });
  }

  /** Stops sharing a note with one person. Its owner can remove anyone; anyone can remove themselves. */
  function removeShare(user: string, id: string, person: string): void {
    transaction(() => {
      if (!findNote(id, user)) throw new NoteError(404, "Note not found");
      const owner = (selectOwner.get(id) as { owner: string }).owner;
      if (owner !== user && person !== user) throw new NoteError(403, "Only its owner can change who sees this note");
      if (Number(deleteShare.run(id, person).changes) === 0)
        throw new NoteError(404, "The note isn't shared with them");
    });
  }

  /** The last seq of Heimdall's deleted users handled, 0 before the first. */
  function lastDeletedSeq(): number {
    const row = selectSeq.get() as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  /**
   * Deletes for good the notes of users deleted in Heimdall, and remembers `seq`, in one
   * transaction. The only place Loggbok deletes a user's data. Returns how many notes each had.
   */
  function forgetOwners(ids: readonly string[], seq: number): { owner: string; rows: number }[] {
    return transaction(() => {
      const removed = [];
      for (const owner of new Set(ids)) {
        const rows = Number(deleteOwnerNotes.run(owner).changes);
        if (rows > 0) removed.push({ owner, rows });
        // Nothing stays shared with them either.
        deleteUserShares.run(owner);
      }
      saveSeq.run(String(seq));
      return removed;
    });
  }

  /** Every note of the owner, oldest first, for GET /api/data. */
  function exportData(owner: string): LoggbokFile {
    const rows = exportRows.all(owner) as unknown as Required<NoteRow>[];
    return dataFile("loggbok", {
      notes: rows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  }

  /**
   * Replaces the owner's notes with the file's: a note with one of their ids is overwritten, a
   * note without an id is added, and their notes the file leaves out are deleted. A preview
   * counts the same and writes nothing. A bad file changes nothing.
   */
  function importData(owner: string, input: unknown, preview: boolean): ImportResult {
    const file = readDataFile(input, "loggbok");
    const incoming = readList(file.notes, "notes", { max: LIMITS.importNotes }).map((value, i) => {
      const where = `notes[${i}]`;
      const note = readObject(value, where);
      return {
        where,
        id: readId(note.id, `${where}.id`, (id) => UUID.test(id)),
        title: readText(note.title, `${where}.title`, { max: LIMITS.fieldChars, optional: true }),
        content: readText(note.content, `${where}.content`, { max: LIMITS.fieldChars, optional: true }),
      };
    });
    return previewOrApply(transaction, preview, () => {
      const existing = new Map(
        (exportRows.all(owner) as unknown as Required<NoteRow>[]).map((r) => [r.id, r] as const),
      );
      const plan = mirror({
        existing,
        incoming,
        same: (saved, item) => saved.title === item.title && saved.content === item.content,
        usedElsewhere: (id) => ownerOfId.get(id) !== undefined,
      });
      const now = new Date().toISOString();
      for (const note of plan.add) insertWithId.run(note.id ?? randomUUID(), owner, note.title, note.content, now, now);
      for (const { item } of plan.change) overwriteNote.run(item.title, item.content, now, item.id, owner);
      for (const id of plan.remove) deleteNoteRow.run(id, owner);
      return { notes: plan.counts };
    });
  }

  return {
    listNotes,
    findNote,
    createNote,
    updateNote,
    deleteNote,
    shares,
    putShare,
    removeShare,
    lastDeletedSeq,
    forgetOwners,
    exportData,
    importData,
  };
}

export type Notes = ReturnType<typeof createNotes>;
