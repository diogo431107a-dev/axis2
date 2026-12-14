// Every read and write of notes goes through here. A note belongs to one user, its owner, and
// only they can see it.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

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

  return { listNotes, findNote, createNote, updateNote, deleteNote, lastDeletedSeq, forgetOwners };
}

export type Notes = ReturnType<typeof createNotes>;
