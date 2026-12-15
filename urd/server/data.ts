// Your data: every project and session of a user as one JSON file, and such a file imported back
// in its place (see packages/data-exchange). The file is the truth: projects and sessions with one
// of the user's ids are overwritten, those without an id are added, and those the file leaves out
// are deleted. A session names its project by the project's id or name, which must be in the
// file. The days a session counts for are worked out again from its times and zone.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readChoice,
  readDataFile,
  readId,
  readList,
  readObject,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { dayOf, lastDayOf } from "../shared/days.ts";
import { LIMITS, type StopKind } from "../shared/protocol.ts";
import { instantOf, zoneName } from "../shared/zones.ts";
import { StoreError, projectName, seconds, tagList, taskName } from "./store.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (id: string) => UUID.test(id);
const STOPS: readonly StopKind[] = ["manual", "auto"];

export interface DataProject {
  id: string;
  name: string;
  /** seconds, from a minute to 100,000 hours; null = no estimate */
  estimate: number | null;
  archived: boolean;
  /** For reading only: every change to the estimate, oldest first. */
  estimateLog: { at: string; from: number | null; to: number | null }[];
}

export interface DataSession {
  id: string;
  /** the project's id or name, or null */
  project: string | null;
  task: string | null;
  tags: string[];
  startedAt: string;
  /** null while it runs: at most one session runs */
  endedAt: string | null;
  /** the time zone it was started in, whose midnights split its time between days */
  zone: string;
  /** "manual", or "auto" (sessions from before Urd 2.0.0); null while it runs */
  stop: StopKind | null;
  /** For reading only: the day it started, and its length in seconds. */
  day: string;
  seconds: number;
}

interface ProjectRow {
  id: string;
  name: string;
  estimate_s: number | null;
  archived_at: string | null;
}

interface SessionRow {
  id: string;
  project_id: string | null;
  task: string | null;
  tags: string;
  started_at: number;
  ended_at: number | null;
  zone: string;
  stop: StopKind | null;
}

interface InProject extends Incoming {
  key: string;
  name: string;
  estimate: number | null;
  archived: boolean;
}

interface InSession extends Incoming {
  project: string | null;
  task: string | null;
  tags: string[];
  start: number;
  end: number | null;
  zone: string;
  stop: StopKind | null;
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

function estimate(value: unknown, where: string): number | null {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || (value as number) < 60 || (value as number) > LIMITS.estimateSeconds) {
    throw new DataFileError(where, "must be a whole number of seconds, from a minute to 100,000 hours, or null");
  }
  return value as number;
}

export function createDataExchange(db: DatabaseSync, clock: () => number = Date.now) {
  const selectProjects = db.prepare(
    "SELECT id, name, estimate_s, archived_at FROM projects WHERE owner = ? ORDER BY name COLLATE NOCASE",
  );
  const selectChanges = db.prepare(`
    SELECT c.project_id, c.at, c.from_s, c.to_s FROM estimate_changes c JOIN projects p ON p.id = c.project_id
    WHERE p.owner = ? ORDER BY c.id`);
  const selectSessions = db.prepare(`
    SELECT s.id, s.project_id, s.task, s.started_at, s.ended_at, s.zone, s.stop,
      (SELECT json_group_array(tag) FROM
        (SELECT tag FROM session_tags t WHERE t.session_id = s.id ORDER BY position)) AS tags
    FROM sessions s WHERE s.owner = ? ORDER BY s.started_at, s.id`);
  const projectOwner = db.prepare("SELECT owner FROM projects WHERE id = ?");
  const sessionOwner = db.prepare("SELECT owner FROM sessions WHERE id = ?");
  const insertProject = db.prepare(
    `INSERT INTO projects (id, owner, name, estimate_s, archived_at, created_at, updated_at)
     VALUES ($id, $owner, $name, $estimate, $archived, $now, $now)`,
  );
  const updateProject = db.prepare(
    "UPDATE projects SET name = $name, estimate_s = $estimate, archived_at = $archived, updated_at = $now WHERE id = $id",
  );
  const renameProject = db.prepare("UPDATE projects SET name = ? WHERE id = ?");
  const deleteProjects = db.prepare("DELETE FROM projects WHERE id IN (SELECT value FROM json_each(?))");
  const insertChange = db.prepare("INSERT INTO estimate_changes (project_id, at, from_s, to_s) VALUES (?, ?, ?, ?)");
  const insertSession = db.prepare(
    `INSERT INTO sessions (id, owner, project_id, task, started_at, ended_at, zone, day, end_day, stop, created_at, updated_at)
     VALUES ($id, $owner, $project, $task, $start, $end, $zone, $day, $end_day, $stop, $now, $now)`,
  );
  const updateSession = db.prepare(
    `UPDATE sessions SET project_id = $project, task = $task, started_at = $start, ended_at = $end, zone = $zone,
       day = $day, end_day = $end_day, stop = $stop, updated_at = $now WHERE id = $id`,
  );
  const deleteSessions = db.prepare("DELETE FROM sessions WHERE id IN (SELECT value FROM json_each(?))");
  const deleteTags = db.prepare("DELETE FROM session_tags WHERE session_id = ?");
  const insertTag = db.prepare("INSERT INTO session_tags (session_id, position, tag) VALUES (?, ?, ?)");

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

  const usedBy = (owner: string, stmt: typeof projectOwner) => (id: string) => {
    const row = stmt.get(id) as { owner: string } | undefined;
    return row !== undefined && row.owner !== owner;
  };

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "urd");
    const names = new Map<string, InProject>();
    const projects: InProject[] = readList(body.projects, "projects", { max: LIMITS.projects }).map((value, i) => {
      const where = `projects[${i}]`;
      const o = readObject(value, where);
      const id = readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null;
      const name = at(`${where}.name`, () => projectName(o.name));
      if (name === null) throw new DataFileError(`${where}.name`, "a project needs a name");
      const key = name.toLowerCase();
      if (names.has(key))
        throw new DataFileError(`${where}.name`, `there is already a project called “${name}” in the file`);
      const project: InProject = {
        id,
        where,
        key: id ?? randomUUID(),
        name,
        estimate: estimate(o.estimate, `${where}.estimate`),
        archived: o.archived === true,
      };
      if (o.archived !== undefined && typeof o.archived !== "boolean") {
        throw new DataFileError(`${where}.archived`, "must be true or false");
      }
      names.set(key, project);
      return project;
    });
    const byId = new Map(projects.map((p) => [p.key, p]));

    const now = Math.floor(clock() / 1000);
    let running: string | null = null;
    const sessions: InSession[] = readList(body.sessions, "sessions").map((value, i) => {
      const where = `sessions[${i}]`;
      const o = readObject(value, where);
      let project: string | null = null;
      if (o.project !== undefined && o.project !== null && o.project !== "") {
        if (typeof o.project !== "string")
          throw new DataFileError(`${where}.project`, "must be a project's id or name");
        const ref = o.project.trim();
        project = (byId.get(ref.toLowerCase()) ?? names.get(ref.replace(/\s+/g, " ").toLowerCase()))?.key ?? null;
        if (project === null)
          throw new DataFileError(`${where}.project`, "must be the id or name of a project in the file");
      }
      const zone = zoneName(o.zone);
      if (!zone) throw new DataFileError(`${where}.zone`, "must be a named time zone, such as America/Sao_Paulo");
      const start = at(`${where}.startedAt`, () => seconds(o.startedAt, "startedAt"));
      const end =
        o.endedAt === null || o.endedAt === undefined
          ? null
          : at(`${where}.endedAt`, () => seconds(o.endedAt, "endedAt"));
      if (start > now) throw new DataFileError(`${where}.startedAt`, "can't be in the future");
      if (end !== null && end > now) throw new DataFileError(`${where}.endedAt`, "can't be in the future");
      if (end !== null && end < start) throw new DataFileError(`${where}.endedAt`, "can't be before startedAt");
      if (end === null) {
        if (running !== null) throw new DataFileError(where, `only one session can run; ${running} runs too`);
        running = where;
      }
      return {
        id: readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null,
        where,
        project,
        task: at(`${where}.task`, () => (o.task === undefined ? null : taskName(o.task))),
        tags: at(`${where}.tags`, () => (o.tags === undefined ? [] : tagList(o.tags))),
        start,
        end,
        zone,
        stop: end === null ? null : readChoice(o.stop ?? "manual", `${where}.stop`, STOPS),
      };
    });
    return { projects, sessions };
  }

  return {
    exportData(owner: string) {
      const changes = new Map<string, DataProject["estimateLog"]>();
      for (const c of selectChanges.all(owner) as {
        project_id: string;
        at: number;
        from_s: number | null;
        to_s: number | null;
      }[]) {
        const log = changes.get(c.project_id) ?? [];
        log.push({ at: instantOf(c.at * 1000), from: c.from_s, to: c.to_s });
        changes.set(c.project_id, log);
      }
      const projects: DataProject[] = (selectProjects.all(owner) as unknown as ProjectRow[]).map((p) => ({
        id: p.id,
        name: p.name,
        estimate: p.estimate_s,
        archived: p.archived_at !== null,
        estimateLog: changes.get(p.id) ?? [],
      }));
      const now = Math.floor(clock() / 1000);
      const sessions: DataSession[] = (selectSessions.all(owner) as unknown as SessionRow[]).map((s) => ({
        id: s.id,
        project: s.project_id,
        task: s.task,
        tags: JSON.parse(s.tags) as string[],
        startedAt: instantOf(s.started_at * 1000),
        endedAt: s.ended_at === null ? null : instantOf(s.ended_at * 1000),
        zone: s.zone,
        stop: s.stop,
        day: dayOf(s.started_at * 1000, s.zone),
        seconds: Math.max(0, (s.ended_at ?? now) - s.started_at),
      }));
      return dataFile("urd", { projects, sessions });
    },

    /** Makes the owner's projects and sessions what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const file = readFile(input);
      return previewOrApply(transaction, preview, () => {
        const projectRows = selectProjects.all(owner) as unknown as ProjectRow[];
        const projects = mirror<ProjectRow, InProject>({
          existing: new Map(projectRows.map((p) => [p.id, p])),
          incoming: file.projects,
          same: (row, p) =>
            row.name === p.name && row.estimate_s === p.estimate && (row.archived_at !== null) === p.archived,
          usedElsewhere: usedBy(owner, projectOwner),
        });
        const sessionRows = selectSessions.all(owner) as unknown as SessionRow[];
        const sessions = mirror<SessionRow, InSession>({
          existing: new Map(sessionRows.map((s) => [s.id, s])),
          incoming: file.sessions,
          same: (row, s) =>
            row.project_id === s.project &&
            row.task === s.task &&
            row.tags === JSON.stringify(s.tags) &&
            row.started_at === s.start &&
            row.ended_at === s.end &&
            row.zone === s.zone &&
            row.stop === s.stop,
          usedElsewhere: usedBy(owner, sessionOwner),
        });
        const summary = { projects: projects.counts, sessions: sessions.counts };
        if (!changesAnything(summary)) return summary;

        const $now = new Date(clock()).toISOString();
        const nowS = Math.floor(clock() / 1000);
        // Sessions that go first (so does a running one the file stops naming), then the projects;
        // names are unique, so changed ones are parked under their ids before taking their own.
        deleteSessions.run(JSON.stringify(sessions.remove));
        deleteProjects.run(JSON.stringify(projects.remove));
        for (const { item } of projects.change) renameProject.run(item.key, item.key);
        const saved = new Map(projectRows.map((p) => [p.id, p]));
        for (const { item: p } of projects.change) {
          const row = saved.get(p.key)!;
          const archived = p.archived ? (row.archived_at ?? $now) : null;
          updateProject.run({ $id: p.key, $name: p.name, $estimate: p.estimate, $archived: archived, $now });
          if (row.estimate_s !== p.estimate) insertChange.run(p.key, nowS, row.estimate_s, p.estimate);
        }
        for (const p of projects.add) {
          insertProject.run({
            $id: p.key,
            $owner: owner,
            $name: p.name,
            $estimate: p.estimate,
            $archived: p.archived ? $now : null,
            $now,
          });
          if (p.estimate !== null) insertChange.run(p.key, nowS, null, p.estimate);
        }
        // A running session that becomes another one: the one running now stops being it first.
        const write = (s: InSession, id: string, isNew: boolean) => {
          const values = {
            $id: id,
            $project: s.project,
            $task: s.task,
            $start: s.start,
            $end: s.end,
            $zone: s.zone,
            $day: dayOf(s.start * 1000, s.zone),
            $end_day: s.end === null ? null : lastDayOf(s.start * 1000, s.end * 1000, s.zone),
            $stop: s.stop,
            $now,
          };
          if (isNew) insertSession.run({ ...values, $owner: owner });
          else updateSession.run(values);
          deleteTags.run(id);
          s.tags.forEach((tag, i) => insertTag.run(id, i, tag));
        };
        const ordered = [...sessions.change.map((c) => ({ s: c.item as InSession, id: c.item.id, isNew: false }))];
        ordered.sort((a, b) => (a.s.end === null ? 1 : 0) - (b.s.end === null ? 1 : 0));
        for (const { s, id, isNew } of ordered) write(s, id, isNew);
        for (const s of sessions.add) write(s, s.id ?? randomUUID(), true);
        return summary;
      });
    },
  };
}
