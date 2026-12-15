// Every read and write of letters goes through here. A letter belongs to one user, its owner, and
// only they can see it. Once scheduled it is sealed: nobody can read, change, move or cancel it
// until it has been sent. Only its subject can be asked for, on its own. Afterwards it is kept as
// a copy that can be read and deleted, never changed.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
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
import { addDays, isDate, localDate } from "../shared/dates.ts";
import { LIMITS, SEND_HOUR, SEND_TIME, deliveryProblem, deliveryWindow } from "../shared/rules.ts";

/**
 * scheduled: waiting, and can still be changed. sending: its moment has come, so it can't be
 * changed any more (it is going out, or Hermod keeps trying). sent: gone out; this is the copy.
 */
export type LetterStatus = "scheduled" | "sending" | "sent";

/**
 * A letter that hasn't been sent yet, as the page gets it: its dates and nothing of what it says.
 * The subject is only given by GET /api/letters/:id/subject.
 */
export interface SealedLetter {
  id: string;
  sealed: true;
  deliverOn: string;
  createdAt: string;
  status: "scheduled" | "sending";
  /** Sending has failed at least once, and Hermod tries again at this time. */
  retryAt: string | null;
}

/** A sent letter as the list shows it: the start of its body instead of all of it. */
export interface SentSummary {
  id: string;
  sealed: false;
  subject: string;
  /** The first PREVIEW_CHARS characters of the body. */
  preview: string;
  deliverOn: string;
  createdAt: string;
  updatedAt: string;
  sentAt: string;
  status: "sent";
  retryAt: null;
}

export interface SentLetter extends SentSummary {
  body: string;
}

export type LetterSummary = SealedLetter | SentSummary;
export type Letter = SealedLetter | SentLetter;

/** Everything about a letter, for the store's own checks. Never sent to the page while sealed. */
interface StoredLetter {
  id: string;
  subject: string;
  body: string;
  deliverOn: string;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  status: LetterStatus;
}

export interface LetterFields {
  subject: string;
  body: string;
  deliverOn: string;
}

/** Hermod's data file (GET /api/data): every letter, by delivery date. */
export interface HermodFile extends DataFileHeader {
  letters: {
    id: string;
    subject: string;
    body: string;
    deliverOn: string;
    createdAt: string;
    updatedAt: string;
    sentAt: string | null;
  }[];
}

/** A request the store refuses, with the HTTP status and body to answer. */
export class LetterError extends Error {
  readonly status: number;
  readonly body: { error: string };
  constructor(status: number, error: string) {
    super(error);
    this.status = status;
    this.body = { error };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface LetterRow {
  id: string;
  owner: string;
  subject: string;
  body: string;
  preview: string;
  deliver_on: string;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  attempts: number;
  next_try_at: string | null;
  last_error: string | null;
}

/** A letter due to go out, as the sender needs it. */
export interface DueLetter {
  id: string;
  owner: string;
  subject: string;
  body: string;
  deliverOn: string;
  createdAt: string;
  attempts: number;
}

// The list only shows a line of each letter, so it gets this much of the body, not all of it.
const PREVIEW_CHARS = 160;
const PREVIEW = `substr(body, 1, ${PREVIEW_CHARS}) AS preview`;

/** How long to wait after the nth failed attempt (1, 2, …): 5 min, 15 min, 1 h, 3 h, then every 6 h. */
export function retryDelayMs(attempts: number): number {
  const minutes = [5, 15, 60, 180][attempts - 1] ?? 360;
  return minutes * 60_000;
}

/** Hermod's letters in `db`. Every function takes the owner's Heimdall id. `clock` is for tests. */
export function createLetters(db: DatabaseSync, clock: () => Date = () => new Date()) {
  const listRows = db.prepare(`SELECT *, ${PREVIEW} FROM letters WHERE owner = ? ORDER BY deliver_on, created_at, id`);
  const selectLetter = db.prepare(`SELECT *, ${PREVIEW} FROM letters WHERE id = ? AND owner = ?`);
  const countWaiting = db.prepare("SELECT count(*) AS n FROM letters WHERE owner = ? AND sent_at IS NULL");
  const insertLetter = db.prepare(
    `INSERT INTO letters (id, owner, subject, body, deliver_on, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const deleteLetter = db.prepare("DELETE FROM letters WHERE id = ? AND owner = ?");
  // Only a sent letter's copy can be deleted: a sealed one stays until it goes out.
  const deleteSentLetter = db.prepare("DELETE FROM letters WHERE id = ? AND owner = ? AND sent_at IS NOT NULL");
  const deleteOwnerLetters = db.prepare("DELETE FROM letters WHERE owner = ?");
  const ownerOfId = db.prepare("SELECT owner FROM letters WHERE id = ?");
  const selectDue = db.prepare(
    `SELECT * FROM letters
     WHERE sent_at IS NULL AND deliver_on <= $cutoff AND (next_try_at IS NULL OR next_try_at <= $now)
     ORDER BY deliver_on, created_at, id LIMIT $limit`,
  );
  const setSent = db.prepare(
    "UPDATE letters SET sent_at = ?, next_try_at = NULL, last_error = NULL WHERE id = ? AND sent_at IS NULL",
  );
  const setFailed = db.prepare(
    "UPDATE letters SET attempts = attempts + 1, next_try_at = ?, last_error = ? WHERE id = ? AND sent_at IS NULL",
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

  /** Today, in the server's time zone. */
  const today = () => localDate(clock());

  /** Letters whose day is on or before this date have reached their moment. */
  function dueCutoff(): string {
    const now = clock();
    return now.getHours() >= SEND_HOUR ? localDate(now) : addDays(localDate(now), -1);
  }

  function statusOf(row: LetterRow, cutoff: string): LetterStatus {
    if (row.sent_at) return "sent";
    return row.deliver_on <= cutoff ? "sending" : "scheduled";
  }

  function stored(row: LetterRow, cutoff: string): StoredLetter {
    return {
      id: row.id,
      subject: row.subject,
      body: row.body,
      deliverOn: row.deliver_on,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      sentAt: row.sent_at,
      status: statusOf(row, cutoff),
    };
  }

  /**
   * A letter as the page may see it. Every answer about a letter goes through here, so a letter
   * that hasn't been sent never shows its subject or a word of its body.
   */
  function toLetter(row: LetterRow, cutoff: string = dueCutoff()): Letter {
    if (row.sent_at === null) {
      return {
        id: row.id,
        sealed: true,
        deliverOn: row.deliver_on,
        createdAt: row.created_at,
        status: statusOf(row, cutoff) as SealedLetter["status"],
        retryAt: row.attempts > 0 ? row.next_try_at : null,
      };
    }
    return {
      id: row.id,
      sealed: false,
      subject: row.subject,
      preview: row.preview,
      deliverOn: row.deliver_on,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      sentAt: row.sent_at,
      status: "sent",
      retryAt: null,
      body: row.body,
    };
  }

  function summaryOf(letter: Letter): LetterSummary {
    if (letter.sealed) return letter;
    const { body: _body, ...summary } = letter;
    return summary;
  }

  const findRow = (id: string, owner: string) => selectLetter.get(id, owner) as LetterRow | undefined;

  /** The rules and today's delivery window, for the page. */
  function rules() {
    const day = today();
    // The zone's name, to say when letters go out; not used to format anything.
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return { today: day, ...deliveryWindow(day), sendTime: SEND_TIME, timeZone, limits: LIMITS };
  }

  /** Subject, body and date from a request body, or a 400. */
  function readFields(input: unknown): LetterFields {
    const { subject, body, deliverOn } = (input ?? {}) as Record<string, unknown>;
    if (typeof subject !== "string" || typeof body !== "string" || typeof deliverOn !== "string") {
      throw new LetterError(400, "subject, body and deliverOn must be strings");
    }
    if (subject.length > LIMITS.subjectChars) {
      throw new LetterError(400, `The subject can be at most ${LIMITS.subjectChars} characters long.`);
    }
    if (body.length > LIMITS.bodyChars) {
      throw new LetterError(
        400,
        `A letter can be at most ${LIMITS.bodyChars.toLocaleString("en-US")} characters long.`,
      );
    }
    if (!subject.trim() && !body.trim()) throw new LetterError(400, "The letter is empty.");
    if (!isDate(deliverOn)) throw new LetterError(400, "The delivery date must be a date as YYYY-MM-DD.");
    return { subject, body, deliverOn };
  }

  function listLetters(owner: string): LetterSummary[] {
    const cutoff = dueCutoff();
    return (listRows.all(owner) as unknown as LetterRow[]).map((r) => summaryOf(toLetter(r, cutoff)));
  }

  /** The owner's letter, or null if it doesn't exist or isn't theirs. Sealed until it is sent. */
  function findLetter(id: string, owner: string): Letter | null {
    const row = findRow(id, owner);
    return row ? toLetter(row) : null;
  }

  /** Only the subject of the owner's letter, sealed or not; null if it isn't theirs. */
  function findSubject(id: string, owner: string): string | null {
    return findRow(id, owner)?.subject ?? null;
  }

  function createLetter(owner: string, input: unknown): Letter {
    const fields = readFields(input);
    const problem = deliveryProblem(fields.deliverOn, today());
    if (problem) throw new LetterError(400, problem);
    return transaction(() => {
      const { n } = countWaiting.get(owner) as { n: number };
      if (n >= LIMITS.scheduled) {
        throw new LetterError(
          409,
          `You have ${LIMITS.scheduled} letters waiting, the most Hermod keeps. Delete one to write another.`,
        );
      }
      const now = clock().toISOString();
      const id = randomUUID();
      insertLetter.run(id, owner, fields.subject, fields.body, fields.deliverOn, now, now);
      return toLetter(findRow(id, owner)!);
    });
  }

  /**
   * Deletes the copy of a sent letter. False if it isn't the owner's. A sealed letter can't be
   * cancelled (409): it waits for its day.
   */
  function deleteLetterById(id: string, owner: string): boolean {
    return transaction(() => {
      const row = findRow(id, owner);
      if (!row) return false;
      if (row.sent_at === null) {
        throw new LetterError(409, "This letter is sealed until it is sent: it can't be cancelled.");
      }
      return Number(deleteSentLetter.run(id, owner).changes) > 0;
    });
  }

  // ---- For the sender -------------------------------------------------------------------------

  /** Letters whose moment has come and that aren't waiting for a retry, oldest day first. */
  function dueLetters(limit = 20): DueLetter[] {
    const rows = selectDue.all({
      $cutoff: dueCutoff(),
      $now: clock().toISOString(),
      $limit: limit,
    }) as unknown as LetterRow[];
    return rows.map((r) => ({
      id: r.id,
      owner: r.owner,
      subject: r.subject,
      body: r.body,
      deliverOn: r.deliver_on,
      createdAt: r.created_at,
      attempts: r.attempts,
    }));
  }

  function markSent(id: string): void {
    setSent.run(clock().toISOString(), id);
  }

  /** Records a failed attempt; the letter is tried again after retryDelayMs. */
  function markFailed(letter: DueLetter, error: string): void {
    const next = new Date(clock().getTime() + retryDelayMs(letter.attempts + 1));
    setFailed.run(next.toISOString(), error.slice(0, 500), letter.id);
  }

  // ---- Deleted users ---------------------------------------------------------------------------

  /** The last seq of Heimdall's deleted users handled, 0 before the first. */
  function lastDeletedSeq(): number {
    const row = selectSeq.get() as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  /**
   * Deletes for good the letters of users deleted in Heimdall, waiting or sent, and remembers
   * `seq`, in one transaction. The only place Hermod deletes a user's data without being asked.
   */
  function forgetOwners(ids: readonly string[], seq: number): { owner: string; rows: number }[] {
    return transaction(() => {
      const removed = [];
      for (const owner of new Set(ids)) {
        const rows = Number(deleteOwnerLetters.run(owner).changes);
        if (rows > 0) removed.push({ owner, rows });
      }
      saveSeq.run(String(seq));
      return removed;
    });
  }

  // ---- Your data -------------------------------------------------------------------------------

  /** Every letter of the owner, waiting and sent, by delivery date, for GET /api/data. */
  function exportData(owner: string): HermodFile {
    const rows = listRows.all(owner) as unknown as LetterRow[];
    return dataFile("hermod", {
      letters: rows.map((r) => ({
        id: r.id,
        subject: r.subject,
        body: r.body,
        deliverOn: r.deliver_on,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        sentAt: r.sent_at,
      })),
    });
  }

  /**
   * Replaces the owner's letters with the file's. New letters are added under the usual rules (a
   * delivery date at least a month away), and are sealed like any other. A sealed letter can't be
   * changed, and stays even when the file leaves it out. A sent copy can be kept as it is or left
   * out (deleted). `sentAt`, `createdAt` and `updatedAt` are read-only, so an old export can never
   * send a letter a second time: a sent letter that is no longer here comes back as a new one, and
   * its past date is refused.
   */
  function importData(owner: string, input: unknown, preview: boolean): ImportResult {
    const file = readDataFile(input, "hermod");
    const incoming = readList(file.letters, "letters", { max: 10_000 }).map((value, i) => {
      const where = `letters[${i}]`;
      const letter = readObject(value, where);
      const deliverOn = readText(letter.deliverOn, `${where}.deliverOn`, { max: 10 });
      if (!isDate(deliverOn)) throw new DataFileError(`${where}.deliverOn`, "must be a date as YYYY-MM-DD");
      const item = {
        where,
        id: readId(letter.id, `${where}.id`, (id) => UUID.test(id)),
        subject: readText(letter.subject, `${where}.subject`, { max: LIMITS.subjectChars, optional: true }),
        body: readText(letter.body, `${where}.body`, { max: LIMITS.bodyChars, optional: true }),
        deliverOn,
      };
      if (!item.subject.trim() && !item.body.trim()) throw new DataFileError(where, "the letter is empty");
      return item;
    });
    return previewOrApply(transaction, preview, () => {
      const cutoff = dueCutoff();
      const day = today();
      const existing = new Map(
        (listRows.all(owner) as unknown as LetterRow[]).map((r) => [r.id, stored(r, cutoff)] as const),
      );
      const plan = mirror({
        existing,
        incoming,
        same: (saved, item) =>
          saved.subject === item.subject && saved.body === item.body && saved.deliverOn === item.deliverOn,
        usedElsewhere: (id) => ownerOfId.get(id) !== undefined,
      });
      for (const item of plan.add) {
        const problem = deliveryProblem(item.deliverOn, day);
        if (problem) throw new DataFileError(`${item.where}.deliverOn`, problem);
      }
      for (const { item, saved } of plan.change) {
        throw new DataFileError(
          item.where,
          saved.status === "sent"
            ? "this letter has been sent and can't be changed; keep it as it is or leave it out"
            : "this letter is sealed until it is sent and can't be changed; keep it as it is",
        );
      }
      // A sealed letter the file leaves out stays: it can't be cancelled, by a file or otherwise.
      const remove = plan.remove.filter((id) => existing.get(id)!.status === "sent");
      const kept = plan.remove.length - remove.length;
      const now = clock().toISOString();
      for (const id of remove) deleteLetter.run(id, owner);
      for (const l of plan.add) insertLetter.run(l.id ?? randomUUID(), owner, l.subject, l.body, l.deliverOn, now, now);
      const { n } = countWaiting.get(owner) as { n: number };
      if (n > LIMITS.scheduled) {
        throw new DataFileError(
          "letters",
          `at most ${LIMITS.scheduled} letters can wait to be sent; this file leaves ${n}`,
        );
      }
      return {
        letters: { ...plan.counts, deleted: remove.length, unchanged: plan.counts.unchanged + kept },
      };
    });
  }

  return {
    rules,
    listLetters,
    findLetter,
    findSubject,
    createLetter,
    deleteLetter: deleteLetterById,
    dueLetters,
    markSent,
    markFailed,
    lastDeletedSeq,
    forgetOwners,
    exportData,
    importData,
  };
}

export type Letters = ReturnType<typeof createLetters>;
