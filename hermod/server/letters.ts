// Every read and write of letters goes through here. A letter belongs to one user, its owner, and
// only they can see it. It waits until its day, goes out once, and is kept afterwards as a copy
// that can be read and deleted, never changed.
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

/** A letter as the list shows it: the start of its body instead of all of it. */
export interface LetterSummary {
  id: string;
  subject: string;
  /** The first PREVIEW_CHARS characters of the body. */
  preview: string;
  deliverOn: string;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  status: LetterStatus;
  /** Sending has failed at least once, and Hermod tries again at this time. */
  retryAt: string | null;
}

export interface Letter extends LetterSummary {
  body: string;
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
  readonly body: { error: string; letter?: Letter };
  constructor(status: number, error: string, letter?: Letter) {
    super(error);
    this.status = status;
    this.body = letter ? { error, letter } : { error };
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
  const updateLetter = db.prepare(
    `UPDATE letters SET subject = ?, body = ?, deliver_on = ?, updated_at = ?
     WHERE id = ? AND owner = ? AND sent_at IS NULL`,
  );
  const deleteLetter = db.prepare("DELETE FROM letters WHERE id = ? AND owner = ?");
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

  function toLetter(row: LetterRow, cutoff: string = dueCutoff()): Letter {
    return {
      id: row.id,
      subject: row.subject,
      preview: row.preview,
      deliverOn: row.deliver_on,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      sentAt: row.sent_at,
      status: statusOf(row, cutoff),
      retryAt: row.sent_at === null && row.attempts > 0 ? row.next_try_at : null,
      body: row.body,
    };
  }

  function summaryOf({ body: _body, ...summary }: Letter): LetterSummary {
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

  /** The owner's letter, or null if it doesn't exist or isn't theirs. */
  function findLetter(id: string, owner: string): Letter | null {
    const row = findRow(id, owner);
    return row ? toLetter(row) : null;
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
   * Saves a waiting letter. With baseUpdatedAt (the version the page started from), a letter saved
   * since then (in another tab) answers 409 with that version instead of being overwritten. A new
   * delivery date must be within today's window; the one it already has may stay, even if it is
   * now less than a month away. A letter whose moment has come can't be changed (409).
   */
  function updateLetterFields(id: string, owner: string, input: unknown, baseUpdatedAt: string | null): Letter {
    const fields = readFields(input);
    return transaction(() => {
      const row = findRow(id, owner);
      if (!row) throw new LetterError(404, "Letter not found");
      const current = toLetter(row);
      if (current.status === "sent") throw new LetterError(409, "This letter has been sent.", current);
      if (current.status === "sending") {
        throw new LetterError(409, "This letter's day has come: it is being sent and can't be changed.", current);
      }
      if (baseUpdatedAt !== null && baseUpdatedAt !== row.updated_at) {
        throw new LetterError(409, "This letter was changed somewhere else.", current);
      }
      if (fields.deliverOn !== row.deliver_on) {
        const problem = deliveryProblem(fields.deliverOn, today());
        if (problem) throw new LetterError(400, problem);
      }
      updateLetter.run(fields.subject, fields.body, fields.deliverOn, clock().toISOString(), id, owner);
      return toLetter(findRow(id, owner)!);
    });
  }

  /** Cancels a waiting letter, or deletes the copy of a sent one. False if it isn't the owner's. */
  function deleteLetterById(id: string, owner: string): boolean {
    return Number(deleteLetter.run(id, owner).changes) > 0;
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
   * Replaces the owner's letters with the file's. A waiting letter can be changed or added under
   * the usual rules (a new or moved delivery date at least a month away); a sent letter, or one
   * being sent, can only be kept as it is or left out (deleted). `sentAt`, `createdAt` and
   * `updatedAt` are read-only, so an old export can never send a letter a second time: a sent
   * letter that is no longer here comes back as a new one, and its past date is refused.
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
        (listRows.all(owner) as unknown as LetterRow[]).map((r) => [r.id, toLetter(r, cutoff)] as const),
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
        if (saved.status !== "scheduled") {
          throw new DataFileError(
            item.where,
            `this letter has ${saved.status === "sent" ? "been sent" : "reached its day"} and can't be changed; keep it as it is or leave it out`,
          );
        }
        if (item.deliverOn !== saved.deliverOn) {
          const problem = deliveryProblem(item.deliverOn, day);
          if (problem) throw new DataFileError(`${item.where}.deliverOn`, problem);
        }
      }
      const now = clock().toISOString();
      for (const id of plan.remove) deleteLetter.run(id, owner);
      for (const { item } of plan.change)
        updateLetter.run(item.subject, item.body, item.deliverOn, now, item.id, owner);
      for (const l of plan.add) insertLetter.run(l.id ?? randomUUID(), owner, l.subject, l.body, l.deliverOn, now, now);
      const { n } = countWaiting.get(owner) as { n: number };
      if (n > LIMITS.scheduled) {
        throw new DataFileError(
          "letters",
          `at most ${LIMITS.scheduled} letters can wait to be sent; this file leaves ${n}`,
        );
      }
      return { letters: plan.counts };
    });
  }

  return {
    rules,
    listLetters,
    findLetter,
    createLetter,
    updateLetter: updateLetterFields,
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
