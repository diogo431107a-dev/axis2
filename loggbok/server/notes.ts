// Every read and write of notes goes through here. A note belongs to one user, its owner, and
// only they can see it.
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

/** A note as the list shows it: the start of its content instead of all of it. */
export interface NoteSummary {
  id: string;
  title: string;
  /** The first PREVIEW_CHARS characters of the content. */
  preview: string;
  createdAt: string;
  updatedAt: string;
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
  /** Notes in one imported file. */
  importNotes: 100_000,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface NoteRow {
  id: string;
  title: string;
  preview: string;
  content?: string;
  created_at: string;
  updated_at: string;
}

// The list only shows a line of each note, so it gets this much of the content, not all of it.
const PREVIEW_CHARS = 160;
const PREVIEW = `substr(content, 1, ${PREVIEW_CHARS}) AS preview`;
const SUMMARY_COLUMNS = `id, title, ${PREVIEW}, created_at, updated_at`;

const toSummary = (r: NoteRow): NoteSummary => ({
  id: r.id,
  title: r.title,
  preview: r.preview,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toNote = (r: NoteRow): Note => ({ ...toSummary(r), content: r.content ?? "" });

/** Loggbok's notes in `db`. Every function takes the owner's Heimdall 2 id. */
export function createNotes(db: DatabaseSync) {
  // Compiled once.
  const listAll = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM notes WHERE owner = ? ORDER BY updated_at DESC`);
  const listMatching = db.prepare(
    `SELECT ${SUMMARY_COLUMNS} FROM notes
     WHERE owner = $owner AND (title LIKE $q OR content LIKE $q) ORDER BY updated_at DESC`,
  );
  const selectNote = db.prepare(`SELECT *, ${PREVIEW} FROM notes WHERE id = ? AND owner = ?`);
  const insertNote = db.prepare(
    `INSERT INTO notes (id, owner, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     RETURNING *, ${PREVIEW}`,
  );
  // With $base, only if the note hasn't been saved since that version (from another tab, say).
  const updateNoteRow = db.prepare(
    `UPDATE notes SET title = $title, content = $content, updated_at = $now
     WHERE id = $id AND owner = $owner AND ($base IS NULL OR updated_at = $base) RETURNING *, ${PREVIEW}`,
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

  function listNotes(owner: string, q: string): NoteSummary[] {
    const rows = (q ? listMatching.all({ $owner: owner, $q: `%${q}%` }) : listAll.all(owner)) as unknown as NoteRow[];
    return rows.map(toSummary);
  }

  /** The owner's note, or null if it doesn't exist or isn't theirs. */
  function findNote(id: string, owner: string): Note | null {
    const row = selectNote.get(id, owner) as NoteRow | undefined;
    return row ? toNote(row) : null;
  }

  function createNote(owner: string, { title, content }: NoteFields): Note {
    const now = new Date().toISOString();
    return toNote(insertNote.get(randomUUID(), owner, title, content, now, now) as unknown as NoteRow);
  }

  /**
   * Saves the note, or returns null when it isn't the owner's, or when `baseUpdatedAt` is given
   * and the note has been saved since that version.
   */
  function updateNote(id: string, owner: string, { title, content }: NoteFields, baseUpdatedAt: string | null) {
    const row = updateNoteRow.get({
      $id: id,
      $owner: owner,
      $title: title,
      $content: content,
      $now: new Date().toISOString(),
      $base: baseUpdatedAt,
    }) as NoteRow | undefined;
    return row ? toNote(row) : null;
  }

  /** False if the note doesn't exist or isn't the owner's. */
  function deleteNote(id: string, owner: string): boolean {
    return Number(deleteNoteRow.run(id, owner).changes) > 0;
  }

  /** The last seq of Heimdall 2's deleted users handled, 0 before the first. */
  function lastDeletedSeq(): number {
    const row = selectSeq.get() as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  /**
   * Deletes for good the notes of users deleted in Heimdall 2, and remembers `seq`, in one
   * transaction. The only place Loggbok deletes a user's data. Returns how many notes each had.
   */
  function forgetOwners(ids: readonly string[], seq: number): { owner: string; rows: number }[] {
    return transaction(() => {
      const removed = [];
      for (const owner of new Set(ids)) {
        const rows = Number(deleteOwnerNotes.run(owner).changes);
        if (rows > 0) removed.push({ owner, rows });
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
    lastDeletedSeq,
    forgetOwners,
    exportData,
    importData,
  };
}

export type Notes = ReturnType<typeof createNotes>;
