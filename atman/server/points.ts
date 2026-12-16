// Cultivation points: how much the user engages with the five GTD stages (capture, clarify,
// organize, reflect, engage), scored by comparing each save with the copy stored before it. The
// page knows nothing about points, so every way of changing the system counts the same.
//
// The rules reward the method, not busyness: adding tasks earns little, completions are capped each
// day, a finished project earns more than its actions, and the weekly review earns most. Nothing is
// ever taken away: points only drain, half in HALF_LIFE_DAYS, like an hourglass (the page does that
// sum). Each event has a key that can earn points once, so undo and redo, or a restore from Trash,
// never pays twice.

export const HALF_LIFE_DAYS = 30;

export type Stage = "capture" | "clarify" | "organize" | "reflect" | "engage";

/** What can earn points; each kind belongs to one stage. */
export const KINDS = {
  capture: { stage: "capture" },
  clarify: { stage: "clarify" },
  organize: { stage: "organize" },
  review: { stage: "reflect" },
  zero: { stage: "reflect" },
  step: { stage: "reflect" },
  done: { stage: "engage" },
  project: { stage: "engage" },
} as const satisfies Record<string, { stage: Stage }>;

export type Kind = keyof typeof KINDS;

export const RULES = {
  /** A new item in an Inbox: 1 each, for the first 10 of the day. */
  capture: { pts: 1, perDay: 10 },
  /** An item leaves the Inbox, whatever was decided: 2 each, for the first 20 of the day. */
  clarify: { pts: 2, perDay: 20 },
  /** Contexts, projects, planning, reference, agendas, horizons: 1 each, 20 a day. */
  organize: { pts: 1, perDay: 20 },
  /** A finished weekly review: once per workspace per ISO week, at most 3 a week. */
  review: { pts: 60, perWeek: 3 },
  /** A workspace's Inbox emptied: once per workspace per day, at most 3 a day. */
  zero: { pts: 25, perDay: 3 },
  /** A weekly review step checked: once per step per workspace per week. */
  step: { pts: 1 },
  /** A completed action: 5 each for the first 5 of the day, then 1 each for 10 more. */
  done: {
    tiers: [
      [5, 5],
      [10, 1],
    ] as [count: number, pts: number][],
  },
  /** A completed project with at least one completed action: 10 + 5 per action, at most 50. */
  project: { base: 10, perAction: 5, max: 50 },
} as const;

/** Something a save did that may earn points; `pts` is set when it doesn't depend on the day. */
export interface Candidate {
  kind: Kind;
  key: string;
  pts?: number;
}

/** A point event as stored: candidates that were new, with their points after the limits. */
export interface PointEvent {
  stage: Stage;
  kind: Kind;
  key: string;
  pts: number;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Keys stay short, whatever the text they name. */
const short = (s: string): string => s.trim().slice(0, 80);

/** "2026-12-16" → "2026-W51": the ISO week the day belongs to. */
export function isoWeek(day: string): string {
  const d = new Date(day + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow + 3); // the Thursday of that week names its year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The Monday of the ISO week `day` is in, as YYYY-MM-DD. */
export function weekStart(day: string): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The user's day: the one their page sends, if it is a real day within one day of the server's
 * UTC date (time zones), else the server's UTC date.
 */
export function pickDay(sent: unknown, now: number): string {
  const utc = new Date(now).toISOString().slice(0, 10);
  if (typeof sent !== "string" || !DAY.test(sent)) return utc;
  const t = Date.parse(sent + "T00:00:00Z");
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== sent) return utc;
  return Math.abs(t - Date.parse(utc + "T00:00:00Z")) <= 86_400_000 ? sent : utc;
}

function byId(v: unknown): Map<string, Json> {
  const m = new Map<string, Json>();
  for (const x of list(v)) if (isObject(x) && typeof x.id === "string") m.set(x.id, x);
  return m;
}

const inboxCount = (items: Map<string, Json>, ws: string): number => {
  let n = 0;
  for (const i of items.values()) if (i.ws === ws && i.list === "inbox") n++;
  return n;
};

/** Active lists an item can be organized between (the Inbox is clarifying, Done is engaging). */
const ORGANIZED = new Set(["next", "waiting", "scheduled", "someday"]);
const PLAN_FIELDS = ["purpose", "principles", "outcome", "area"] as const;
const HORIZONS = ["areas", "goals", "vision"] as const;

/**
 * What changed between the stored system and the new one that may earn points. Nothing when there
 * was no stored system yet, or when either is the sample data.
 */
export function candidates(prevText: string | null, nextValue: unknown, day: string): Candidate[] {
  if (prevText === null || !isObject(nextValue)) return [];
  let prev: unknown;
  try {
    prev = JSON.parse(prevText);
  } catch {
    return [];
  }
  if (!isObject(prev) || prev.sample === true || nextValue.sample === true) return [];
  const next = nextValue;
  const out: Candidate[] = [];
  const add = (kind: Kind, key: string, pts?: number) =>
    out.push(pts === undefined ? { kind, key } : { kind, key, pts });

  const before = byId(prev.items);
  const after = byId(next.items);

  // Capture, clarify, engage and organize, item by item.
  for (const [id, i] of after) {
    const o = before.get(id);
    if (!o) {
      if (i.list === "inbox") add("capture", `capture:${id}`);
      else if (i.list === "done") add("done", `done:${id}`);
      continue;
    }
    if (o.list === "inbox" && i.list !== "inbox") add("clarify", `clarify:${id}`);
    if (o.list !== "done" && i.list === "done") add("done", `done:${id}`);
    if (o.list !== "inbox" && i.list !== "inbox" && i.list !== "done" && i.list !== "trash") {
      const ctx = str(i.ctx),
        proj = str(i.proj);
      if ((ctx && ctx !== str(o.ctx)) || (proj && proj !== str(o.proj))) {
        add("organize", `org:item:${id}:${short(ctx)}|${proj}`);
      }
      if (i.list !== o.list && ORGANIZED.has(str(i.list)) && ORGANIZED.has(str(o.list))) {
        add("organize", `org:list:${id}:${str(i.list)}`);
      }
    }
  }
  // An Inbox item that is gone outright went to an agenda or to Reference: clarified.
  for (const [id, o] of before) if (o.list === "inbox" && !after.has(id)) add("clarify", `clarify:${id}`);

  // Inbox zero, per workspace that had something in its Inbox and has nothing now.
  const wsIds = list(next.ws).flatMap((w) => (isObject(w) && typeof w.id === "string" ? [w.id] : []));
  for (const ws of wsIds) {
    if (inboxCount(before, ws) > 0 && inboxCount(after, ws) === 0) add("zero", `zero:${ws}:${day}`);
  }

  // Projects: new ones, their planning, and finishing them.
  const pBefore = byId(prev.projects);
  for (const [id, p] of byId(next.projects)) {
    const o = pBefore.get(id);
    if (!o) {
      if (p.status !== "trashed") add("organize", `org:proj:${id}`);
    } else if (o.status !== "done" && p.status === "done") {
      let n = 0;
      for (const i of after.values()) if (i.proj === id && i.list === "done") n++;
      const r = RULES.project;
      if (n > 0) add("project", `project:${id}`, Math.min(r.max, r.base + r.perAction * n));
    }
    for (const f of PLAN_FIELDS) if (str(p[f]).trim() && !str(o?.[f]).trim()) add("organize", `org:pf:${id}:${f}`);
    const bsBefore = byId(o?.bs);
    for (const b of byId(p.bs).keys()) if (!bsBefore.has(b)) add("organize", `org:bs:${b}`);
    const supBefore = byId(o?.support);
    for (const s of byId(p.support).keys()) if (!supBefore.has(s)) add("organize", `org:sup:${s}`);
    const groupsBefore = new Set(list(o?.groups).map(str));
    for (const g of list(p.groups).map(str))
      if (g && !groupsBefore.has(g)) add("organize", `org:grp:${id}:${short(g)}`);
  }

  // Reference filed, agendas and their topics, horizons.
  const rBefore = byId(prev.refs);
  for (const id of byId(next.refs).keys()) if (!rBefore.has(id)) add("organize", `org:ref:${id}`);
  const aBefore = byId(prev.agendas);
  for (const [id, g] of byId(next.agendas)) {
    const o = aBefore.get(id);
    if (!o) add("organize", `org:agenda:${id}`);
    const had = new Set(list(o?.items).map(str));
    for (const t of list(g.items).map(str)) if (t && !had.has(t)) add("organize", `org:ag:${id}:${short(t)}`);
  }
  const hzBefore = isObject(prev.hz) ? prev.hz : {};
  const hzAfter = isObject(next.hz) ? next.hz : {};
  for (const [ws, h] of Object.entries(hzAfter)) {
    if (!isObject(h)) continue;
    const o = isObject(hzBefore[ws]) ? hzBefore[ws] : {};
    for (const k of HORIZONS) {
      const had = new Set(list(o[k]).map(str));
      for (const t of list(h[k]).map(str)) if (t && !had.has(t)) add("organize", `org:hz:${ws}:${k}:${short(t)}`);
    }
    if (str(h.purpose).trim() && !str(o.purpose).trim()) add("organize", `org:hz:${ws}:purpose`);
  }

  // The weekly review: steps checked, and finishing it.
  const week = isoWeek(day);
  const rvBefore = isObject(prev.review) ? prev.review : {};
  const rvAfter = isObject(next.review) ? next.review : {};
  for (const [ws, r] of Object.entries(rvAfter)) {
    if (!isObject(r)) continue;
    const o = isObject(rvBefore[ws]) ? rvBefore[ws] : {};
    const doneBefore = isObject(o.done) ? o.done : {};
    if (isObject(r.done)) {
      for (const [k, v] of Object.entries(r.done))
        if (v === true && doneBefore[k] !== true) add("step", `step:${ws}:${week}:${short(k)}`);
    }
    if (str(r.last) && str(r.last) !== str(o.last)) add("review", `review:${ws}:${week}`);
  }
  return out;
}

/** How many events of a kind the user has since a day (inclusive), and which keys they have. */
export interface Ledger {
  count(kind: Kind, sinceDay: string): number;
  has(key: string): boolean;
}

/**
 * Turns candidates into point events: drops keys already earned (and repeats within the save), then
 * applies each kind's limit for the day or week. Over the limit an event is still kept, at 0 points,
 * so the statistics count what was done.
 */
export function award(cands: Candidate[], ledger: Ledger, day: string): PointEvent[] {
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  const monday = weekStart(day);
  const nth = (kind: Kind, since: string) => {
    const k = `${kind}@${since}`;
    const n = (counts.get(k) ?? ledger.count(kind, since)) + 1;
    counts.set(k, n);
    return n;
  };
  const out: PointEvent[] = [];
  for (const c of cands) {
    if (seen.has(c.key) || ledger.has(c.key)) continue;
    seen.add(c.key);
    let pts: number;
    switch (c.kind) {
      case "capture":
      case "clarify":
      case "organize": {
        const r = RULES[c.kind];
        pts = nth(c.kind, day) <= r.perDay ? r.pts : 0;
        break;
      }
      case "zero":
        pts = nth("zero", day) <= RULES.zero.perDay ? RULES.zero.pts : 0;
        break;
      case "review":
        pts = nth("review", monday) <= RULES.review.perWeek ? RULES.review.pts : 0;
        break;
      case "step":
        pts = RULES.step.pts;
        break;
      case "done": {
        let n = nth("done", day);
        pts = 0;
        for (const [count, each] of RULES.done.tiers) {
          if (n <= count) {
            pts = each;
            break;
          }
          n -= count;
        }
        break;
      }
      case "project":
        pts = c.pts ?? 0;
        break;
    }
    out.push({ stage: KINDS[c.kind].stage, kind: c.kind, key: c.key, pts });
  }
  return out;
}
