// Your data: the user's whole GTD system as one JSON file, and such a file imported back in its
// place (see packages/data-exchange). Atman keeps each system as one document, so importing puts
// the file's system in place of the stored one; the counts compare workspaces, items, projects,
// agendas and reference by id. Things without an id are given one. The page's own export, and the
// Atman GTD artifact's, wrap a system as { data: {...} }: those still import.
import { randomUUID } from "node:crypto";
import { DataFileError, dataFile, readDataFile, type Counts, type ImportResult } from "@axis2/data-exchange/server";
import { MAX_STATE_BYTES, isState, itemIds } from "./app.ts";
import type { Store } from "./store.ts";

/** The page puts ids into its HTML as they are, so they stay plain. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The lists counted, and what each is called in the counts. */
const KINDS = [
  ["ws", "workspaces"],
  ["items", "items"],
  ["projects", "projects"],
  ["agendas", "agendas"],
  ["refs", "reference"],
] as const;

/** Where each workspace is looking: the tab's business, not a change to the system. */
const VIEW_KEYS = new Set(["view", "scroll"]);

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** JSON with sorted keys, so two copies that differ only in key order compare equal. */
function canonical(value: unknown, skip?: ReadonlySet<string>): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v)).join(",")}]`;
  if (isObject(value)) {
    const keys = Object.keys(value)
      .filter((k) => !skip?.has(k) && value[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Checks a system from a file, giving ids to things without one. Throws a DataFileError. */
function readSystem(value: unknown): Json {
  if (!isObject(value)) throw new DataFileError("system", "must be an object { … }");
  const system = structuredClone(value);
  if (!Array.isArray(system.ws) || system.ws.length === 0) {
    throw new DataFileError("system.ws", "must be a list of at least one workspace");
  }
  for (const key of ["items", "projects"]) {
    if (!Array.isArray(system[key])) throw new DataFileError(`system.${key}`, "must be a list [ … ]");
  }
  // Every id anywhere in the system stays plain, nested ones (a project's support, …) included.
  const stack: { v: unknown; at: string }[] = [{ v: system, at: "system" }];
  while (stack.length > 0) {
    const { v, at } = stack.pop()!;
    if (Array.isArray(v)) v.forEach((x, i) => stack.push({ v: x, at: `${at}[${i}]` }));
    else if (isObject(v)) {
      if (v.id !== undefined && v.id !== null && (typeof v.id !== "string" || !SAFE_ID.test(v.id))) {
        throw new DataFileError(`${at}.id`, "must be letters, digits, - and _ (up to 64); leave it out to add");
      }
      for (const [k, x] of Object.entries(v)) stack.push({ v: x, at: `${at}.${k}` });
    }
  }
  const workspaces = new Set<string>();
  for (const [key] of KINDS) {
    const list = system[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new DataFileError(`system.${key}`, "must be a list [ … ]");
    const seen = new Set<string>();
    list.forEach((thing, i) => {
      const at = `system.${key}[${i}]`;
      if (!isObject(thing)) throw new DataFileError(at, "must be an object { … }");
      if (thing.id === undefined || thing.id === null) thing.id = randomUUID();
      const id = thing.id as string;
      if (seen.has(id)) throw new DataFileError(`${at}.id`, `the id "${id}" is used twice in the file`);
      seen.add(id);
      if (key === "ws") workspaces.add(id);
      else if (typeof thing.ws !== "string" || !workspaces.has(thing.ws)) {
        throw new DataFileError(`${at}.ws`, "must be the id of a workspace in the file");
      }
    });
  }
  if (!isState(system)) throw new DataFileError("system", "isn't a whole GTD system");
  if (Buffer.byteLength(JSON.stringify(system)) > MAX_STATE_BYTES) {
    throw new DataFileError("system", `a system can be at most ${MAX_STATE_BYTES / 1024 / 1024} MB`);
  }
  return system;
}

function counts(before: Json | null, after: Json): Record<string, Counts> {
  const summary: Record<string, Counts> = {};
  for (const [key, name] of KINDS) {
    const skip = key === "ws" ? VIEW_KEYS : undefined;
    const old = new Map(
      (Array.isArray(before?.[key]) ? (before[key] as Json[]) : []).filter(isObject).map((t) => [t.id, t]),
    );
    const c: Counts = { added: 0, changed: 0, deleted: 0, unchanged: 0 };
    const kept = new Set<unknown>();
    for (const thing of (after[key] as Json[] | undefined) ?? []) {
      const saved = old.get(thing.id);
      if (saved === undefined) c.added++;
      else {
        kept.add(thing.id);
        if (canonical(saved, skip) === canonical(thing, skip)) c.unchanged++;
        else c.changed++;
      }
    }
    c.deleted = [...old.keys()].filter((id) => !kept.has(id)).length;
    summary[name] = c;
  }
  // Horizons of focus, review history, contexts and the rest: one count for everything else.
  const rest = (s: Json | null) => {
    if (s === null) return null;
    const r: Json = { ...s, active: undefined };
    for (const [key] of KINDS) r[key] = undefined;
    return canonical(r);
  };
  const was = rest(before);
  summary.other = {
    added: was === null ? 1 : 0,
    changed: was !== null && was !== rest(after) ? 1 : 0,
    deleted: 0,
    unchanged: was !== null && was === rest(after) ? 1 : 0,
  };
  return summary;
}

export function createDataExchange(store: Store) {
  return {
    exportData(owner: string) {
      const doc = store.get(owner);
      return dataFile("atman", { system: doc.data === null ? null : (JSON.parse(doc.data) as Json) });
    },

    /** Puts the file's system in place of the owner's (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const legacy = isObject(input) && input.version === undefined && isObject(input.data);
      const body = legacy ? { system: (input as Json).data } : readDataFile(input, "atman");
      const system = readSystem(body.system);
      const doc = store.get(owner);
      const summary = counts(doc.data === null ? null : (JSON.parse(doc.data) as Json), system);
      const changes = Object.values(summary).some((c) => c.added + c.changed + c.deleted > 0);
      if (!preview && changes) {
        store.replace(owner, JSON.stringify(system));
        store.ackMail(owner, itemIds(system));
      }
      return { preview, summary };
    },
  };
}
