// The GTD system as an OPML outline, and outlines read back in. Yggdrasil (and Dynalist) keep only a
// bullet's text, its note and whether it is checked, so everything is written as text a person can
// read and change there, and nothing relies on ids:
//
//   Work
//     Inbox, Next actions, Waiting for, Scheduled, Someday/Maybe    the actions without a project
//       Renew licences @computer !(2026-12-29)                      note: "Waiting for: Legal", blank line, note
//     Projects > title [#someday]
//       Outcome: …, Purpose: …, Principles: …, Area of focus: …
//       Ideas, Components > component > ideas, Support material, and the project's own lists
//     Agendas > person > topics      Reference > folder > title (its text is the note)
//     Horizons of focus > Purpose and principles, Vision, Goals, Areas of focus
//     Done                                                          checked, with the day it was done
//
// Nothing here touches the page. A bullet is { text, note, done, kids }.

export class OpmlError extends Error {}

/** The longest text or note Yggdrasil takes. */
const YGGDRASIL_CHARS = 100_000;

const LISTS = [
  ["inbox", "Inbox"],
  ["next", "Next actions"],
  ["waiting", "Waiting for"],
  ["scheduled", "Scheduled"],
  ["someday", "Someday/Maybe"],
];
const ALL_LISTS = [...LISTS, ["done", "Done"]];
const FIELDS = [
  ["outcome", "Outcome"],
  ["purpose", "Purpose"],
  ["principles", "Principles"],
  ["area", "Area of focus"],
];
const HORIZONS = [
  ["vision", "Vision"],
  ["goals", "Goals"],
  ["areas", "Areas of focus"],
];
const PURPOSE = [["purpose", "Purpose and principles"]];

const listOf = (v) => (Array.isArray(v) ? v : []);
/** A heading as it is compared: "Someday / maybe:" is "somedaymaybe". */
const heading = (s) => s.toLowerCase().replace(/[^\p{L}]/gu, "");
const headings = (pairs) => new Map(pairs.map(([k, label]) => [heading(label), k]));
const LIST_OF = headings(ALL_LISTS);
const HORIZON_OF = headings(HORIZONS);
const PROJECT_PART = headings([
  ["ideas", "Ideas"],
  ["components", "Components"],
  ["support", "Support material"],
]);
/** Only a workspace has these; the lists are in projects too. */
const WORKSPACE_PART = headings([
  ["projects", "Projects"],
  ["agendas", "Agendas"],
  ["refs", "Reference"],
  ["hz", "Horizons of focus"],
]);

// ---- Text ------------------------------------------------------------------------------------

/** Without the characters XML can't hold (mail may bring them), and with plain line breaks. */
const clean = (s) =>
  String(s ?? "")
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/\r\n?/g, "\n");
const line = (s) => clean(s).replace(/\s+/g, " ").trim();
/** A title, which a bullet can't do without. */
const label = (s) => line(s) || "(No text)";
/** A note: as it is, or nothing if it is only blank. */
const block = (s) => {
  const t = clean(s).trimEnd();
  return t.trim() ? t : "";
};

/** A context always starts with @, as on the page. */
const context = (s) => {
  const c = line(s);
  return !c || c[0] === "@" ? c : "@" + c;
};
// What Yggdrasil reads as one @mention (yggdrasil/web/text/inline.ts).
const MENTION = /^@[\p{L}\p{N}_](?:[\p{L}\p{N}_\-/.]*[\p{L}\p{N}_])?$/u;
const DATE = /!\((\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?\)/;
const DATE_AT_END = new RegExp(`${DATE.source}$`);

const isDay = (d) => {
  const t = new Date(d + "T00:00:00Z");
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

// Lines at the top of an action's note that aren't its note.
const NOTE_LINE = /^(Waiting for|Context): (.*\S)\s*$/;

const noteOf = (who, ctx, note) => {
  const top = [who && "Waiting for: " + who, ctx && "Context: " + ctx].filter(Boolean).join("\n");
  if (!note) return top;
  // A blank line keeps a note that looks like one of those lines a note.
  return top || NOTE_LINE.test(note.split("\n", 1)[0]) || /^\s*\n/.test(note) ? `${top}${top && "\n"}\n${note}` : note;
};

const readNote = (text) => {
  const lines = block(text).split("\n");
  const found = {};
  let m;
  while (lines.length && (m = NOTE_LINE.exec(lines[0])) && !(m[1] in found)) {
    found[m[1]] = m[2];
    lines.shift();
  }
  if (lines.length && !lines[0].trim()) lines.shift();
  return { who: found["Waiting for"] || "", ctx: context(found.Context), note: block(lines.join("\n")) };
};

/** The day an action shows: since when, for when, or done when. */
const dayOf = (i) => (i.list === "done" ? i.done : i.list === "waiting" || i.list === "scheduled" ? i.date : "") || "";

/** An action as a bullet: what is written, and what two actions are compared by. */
const actionParts = (i) => {
  const ctx = context(i.ctx);
  const inText = MENTION.test(ctx);
  return {
    text: [label(i.title), inText && ctx].filter(Boolean).join(" "),
    note: noteOf(line(i.who), inText ? "" : ctx, block(i.note)),
    day: isDay(dayOf(i)) ? dayOf(i) : "",
  };
};

// ---- Out -------------------------------------------------------------------------------------

const bullet = (text, kids = [], note = "", done = false) => ({ text, note, done, kids });

const field = (label, value) => {
  const v = block(value);
  if (!v) return [];
  return [v.includes("\n") ? bullet(label, [], v) : bullet(`${label}: ${v.trim()}`)];
};

const actionBullet = (i) => {
  const { text, note, day } = actionParts(i);
  return bullet([text, day && `!(${day})`].filter(Boolean).join(" "), [], note, i.list === "done");
};

const byDay = (a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : 0);
const actionBullets = (items, list) => {
  const mine = items.filter((i) => i.list === list);
  if (list === "waiting" || list === "scheduled") mine.sort(byDay);
  if (list === "done") mine.sort((a, b) => byDay(b, a));
  return mine.map(actionBullet);
};

/** The project an action is shown in: one of its own workspace that isn't in the trash. */
const homes = (S) => {
  const live = new Map(S.projects.filter((p) => p.status !== "trashed").map((p) => [p.id, p.ws]));
  return (i) => (i.proj && live.get(i.proj) === i.ws ? i.proj : "");
};

const projectBullet = (p, items, withDone) => {
  const groups = listOf(p.groups);
  const ideas = (g) =>
    listOf(p.bs)
      .filter((b) => (groups.includes(b.g) ? b.g : "") === g)
      .map((b) => bullet(line(b.t)));
  const part = (label, kids) => (kids.length ? [bullet(label, kids)] : []);
  return bullet(
    label(p.title) + (p.status === "someday" ? " #someday" : ""),
    [
      ...FIELDS.flatMap(([k, label]) => field(label, p[k])),
      ...part("Ideas", ideas("")),
      ...part(
        "Components",
        groups.map((g) => bullet(line(g), ideas(g))),
      ),
      ...part(
        "Support material",
        listOf(p.support).map((s) => bullet(label(s.title), [], block(s.body))),
      ),
      ...ALL_LISTS.filter(([k]) => k !== "done" || withDone).flatMap(([k, label]) =>
        part(label, actionBullets(items, k)),
      ),
    ],
    "",
    p.status === "done",
  );
};

const folderOf = (r) => line(r.folder) || "General";

const workspaceBullet = (S, w, withDone) => {
  const home = homes(S);
  const mine = (a) => listOf(a).filter((x) => x.ws === w.id);
  const items = mine(S.items).filter((i) => i.list !== "trash");
  const inProject = new Map();
  const loose = [];
  for (const i of items) {
    const p = home(i);
    if (!p) loose.push(i);
    else if (inProject.has(p)) inProject.get(p).push(i);
    else inProject.set(p, [i]);
  }
  const projects = mine(S.projects).filter(
    (p) =>
      p.status !== "trashed" &&
      // A completed project with open actions stays, or they would be nowhere.
      (p.status !== "done" || withDone || (inProject.get(p.id) || []).some((i) => i.list !== "done")),
  );
  const refs = mine(S.refs).filter((r) => !r.trashed);
  const folders = [...new Set(refs.map((r) => folderOf(r)))].sort((a, b) => a.localeCompare(b, "en"));
  const hz = (S.hz || {})[w.id] || {};
  return bullet(line(w.name), [
    ...LISTS.map(([k, label]) => bullet(label, actionBullets(loose, k))),
    bullet(
      "Projects",
      projects.map((p) => projectBullet(p, inProject.get(p.id) || [], withDone)),
    ),
    bullet(
      "Agendas",
      mine(S.agendas).map((g) =>
        bullet(
          label(g.name),
          listOf(g.items).map((t) => bullet(line(t))),
        ),
      ),
    ),
    bullet(
      "Reference",
      folders.map((f) =>
        bullet(
          f,
          refs.filter((r) => folderOf(r) === f).map((r) => bullet(label(r.title), [], block(r.body))),
        ),
      ),
    ),
    bullet("Horizons of focus", [
      ...field(PURPOSE[0][1], hz.purpose),
      ...HORIZONS.map(([k, label]) =>
        bullet(
          label,
          listOf(hz[k]).map((t) => bullet(line(t))),
        ),
      ),
    ]),
    ...(withDone ? [bullet("Done", actionBullets(loose, "done"))] : []),
  ]);
};

const attr = (s) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\n/g, "&#10;")
    .replace(/\t/g, "&#9;");

/**
 * The workspaces whose ids are in `ws` as an OPML document, with what is completed if `done`.
 * `long` names the bullets too long for Yggdrasil.
 */
export function toOpml(S, { ws, done }) {
  const long = [];
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    "    <title>Atman</title>",
    // The text is plain, or markdown at most. Unless told so, Yggdrasil takes a "<b>" in it for HTML.
    "    <flavor>dynalist</flavor>",
    "  </head>",
    "  <body>",
  ];
  const write = (b, depth) => {
    if (b.text.length > YGGDRASIL_CHARS || b.note.length > YGGDRASIL_CHARS) long.push(b.text.slice(0, 80));
    const pad = "  ".repeat(depth);
    const tag = `${pad}<outline text="${attr(b.text)}"${b.note ? ` _note="${attr(b.note)}"` : ""}${b.done ? ' complete="true"' : ""}`;
    if (!b.kids.length) return out.push(tag + "/>");
    out.push(tag + ">");
    for (const k of b.kids) write(k, depth + 1);
    out.push(pad + "</outline>");
  };
  for (const w of S.ws) if (ws.includes(w.id)) write(workspaceBullet(S, w, done), 2);
  out.push("  </body>", "</opml>", "");
  return { xml: out.join("\n"), long };
}

// ---- In --------------------------------------------------------------------------------------

/** The bullets of an OPML document. Throws an OpmlError if it isn't one. */
export function parseOpml(xml) {
  const doc = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, "").trim(), "text/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new OpmlError("That file isn’t valid XML.");
  const root = doc.documentElement;
  if (root?.tagName.toLowerCase() !== "opml") throw new OpmlError("That file isn’t OPML.");
  const children = (el, tag) => [...el.children].filter((c) => c.tagName.toLowerCase() === tag);
  const body = children(root, "body")[0];
  const yes = (v) => /^(true|1|yes)$/i.test((v || "").trim());
  const read = (el) => ({
    text: line(el.getAttribute("text") ?? el.getAttribute("title")),
    note: block(el.getAttribute("_note")),
    done: yes(el.getAttribute("complete")) || yes(el.getAttribute("_complete")),
    kids: children(el, "outline").map(read),
  });
  const bullets = body ? children(body, "outline").map(read) : [];
  if (!bullets.length) throw new OpmlError("That OPML file has no outline.");
  return bullets;
}

const countBullets = (bullets) => bullets.reduce((n, b) => n + 1 + countBullets(b.kids), 0);
const isEmpty = (b) => !b.text && !b.note && !b.kids.length;

/** Bullets as an indented list, for a note. */
const asList = (bullets, depth = 0) =>
  bullets
    .filter((b) => !isEmpty(b))
    .flatMap((b) => {
      const pad = "  ".repeat(depth);
      return [
        `${pad}- ${b.done ? "[x] " : ""}${b.text}`.trimEnd(),
        ...(b.note ? b.note.split("\n").map((l) => `${pad}  ${l}`.trimEnd()) : []),
        ...(b.kids.length ? [asList(b.kids, depth + 1)] : []),
      ];
    })
    .join("\n");
/** A bullet's note with the bullets inside it. */
const wholeNote = (b) => [b.note, asList(b.kids)].filter(Boolean).join("\n\n");
/** A bullet where Atman keeps one line of text: its note goes in brackets, as on the page. */
const oneLine = (b) => [b.text, b.note && `(${line(b.note)})`].filter(Boolean).join(" ");
/** Such a bullet and those inside it, each a line of its own. */
const flat = (bullets) => bullets.flatMap((b) => [oneLine(b), ...flat(b.kids)]).filter(Boolean);

/** A bullet that is one of these fields, "Outcome: …" or "Outcome" with the text inside, or null. */
const readField = (b, fields) => {
  for (const [k, label] of fields) {
    if (!b.text.toLowerCase().startsWith(label.toLowerCase())) continue;
    const rest = b.text.slice(label.length).trim();
    if (rest && rest[0] !== ":") continue;
    return { k, value: [rest.slice(1).trim(), wholeNote(b)].filter(Boolean).join("\n") };
  }
  return null;
};

/** Reads an action's text: its context, and its day in the lists that have one. */
const readAction = (b, list, known) => {
  let title = b.text,
    ctx = "",
    day = "";
  const dated = list === "waiting" || list === "scheduled" || list === "done";
  const takeDate = (re) => {
    const m = re.exec(title);
    if (!m || !isDay(m[1])) return false;
    day = m[1];
    // Atman has no times of day: one stays in the title.
    title = line(`${title.slice(0, m.index)} ${m[2] || ""} ${title.slice(m.index + m[0].length)}`);
    return true;
  };
  const takeContext = () => {
    const m = /^(.*\S)\s+(@\S+)$/.exec(title);
    // In the Inbox nothing is decided yet, so there only a context the workspace has counts as one.
    if (!m || !MENTION.test(m[2]) || (list === "inbox" && !known.includes(m[2]))) return false;
    title = m[1];
    ctx = m[2];
    return true;
  };
  // At the end, in either order; a date also anywhere else.
  while ((dated && !day && takeDate(DATE_AT_END)) || (!ctx && takeContext()));
  if (dated && !day) takeDate(DATE);
  const top = readNote(b.note);
  const inside = asList(b.kids);
  return {
    title: title || top.note.split("\n").find((l) => l.trim()) || "(No text)",
    ctx: ctx || top.ctx,
    who: top.who,
    day,
    note: [top.note, inside].filter(Boolean).join("\n\n"),
  };
};

/** Things already there, to tell which bullets are new. Each can be matched once. */
class Pool {
  #map = new Map();
  add(key, day = "") {
    const days = this.#map.get(key);
    if (days) days.push(day);
    else this.#map.set(key, [day]);
  }
  /** Whether one was there. Without a day, any day will do. */
  take(key, day = "") {
    const days = this.#map.get(key) || [];
    const at = day ? days.indexOf(day) : days.length - 1;
    if (at < 0) return false;
    days.splice(at, 1);
    return true;
  }
}
const key = (...parts) => JSON.stringify(parts);

const isWorkspace = (b) => {
  const parts = new Set(b.kids.map((k) => heading(k.text)));
  const own = [...parts].filter((p) => WORKSPACE_PART.has(p)).length;
  return own > 0 && own + [...parts].filter((p) => LIST_OF.has(p)).length > 1;
};

const wsKey = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * A copy of the system with an outline's bullets added. Only adds: what is already there, word for
 * word, is skipped, and nothing is changed or deleted.
 *   active         the workspace an outline without Atman's layout goes to (its Inbox)
 *   today, week    today, and a week from now, for actions that need a date and have none
 *   skipped        how many things were already there
 *   stillOpen      how many are checked in the file and open in Atman
 *   kept           how many of Atman's own planning texts differ from the file's
 *   outside        how many bullets stand outside the workspaces, and were left out
 */
export function addOutline(state, bullets, { active, today, week, newId }) {
  const S = structuredClone(state);
  for (const k of ["agendas", "refs"]) if (!Array.isArray(S[k])) S[k] = [];
  if (!S.hz || typeof S.hz !== "object") S.hz = {};
  const told = { skipped: 0, stillOpen: 0, kept: 0, outside: 0 };

  // Everything there before the import.
  const pool = new Pool();
  const home = homes(S);
  const actionKey = (i, list, proj) => {
    const { text, note } = actionParts(i);
    return key("item", i.ws, list, proj, text, note);
  };
  for (const i of S.items) if (i.list !== "trash") pool.add(actionKey(i, i.list, home(i)), actionParts(i).day);
  for (const p of S.projects) {
    const groups = listOf(p.groups).map(line);
    for (const b of listOf(p.bs)) {
      const g = line(b.g);
      pool.add(key("idea", p.id, groups.includes(g) ? g : "", line(b.t)));
    }
    for (const s of listOf(p.support)) pool.add(key("support", p.id, label(s.title), block(s.body)));
  }
  for (const g of S.agendas) for (const t of listOf(g.items)) pool.add(key("topic", g.id, line(t)));
  for (const r of S.refs) if (!r.trashed) pool.add(key("ref", r.ws, folderOf(r), label(r.title), block(r.body)));

  /** Adds a thing unless it is there. */
  const addNew = (k, add) => {
    if (pool.take(k)) told.skipped++;
    else add();
  };
  /** The thing of that name: each once, so two of the same name stay two. */
  const claimed = new Set();
  const claim = (list, ...tests) => {
    for (const test of tests) {
      const all = list.filter(test);
      const one = all.find((x) => !claimed.has(x)) || all[0];
      if (one) {
        claimed.add(one);
        return one;
      }
    }
    return null;
  };
  /** Fills a field in if it is empty. */
  const fill = (o, k, value) => {
    if (!value) return;
    if (!block(o[k])) o[k] = value;
    else if (line(o[k]) !== line(value)) told.kept++;
  };

  const pushAction = (w, list, proj, a, checked) => {
    const item = { id: newId(), ws: w.id, list, title: a.title, note: a.note, ctx: a.ctx, proj, who: a.who };
    item.date = list === "done" ? "" : a.day;
    item.done = list === "done" ? a.day : "";
    if (pool.take(actionKey(item, list, proj), a.day)) {
      told.skipped++;
      if (checked && list !== "done") told.stillOpen++;
      return;
    }
    if (checked && list !== "done") {
      // Imported again, it is in Done since the day it first came in.
      if (pool.take(actionKey(item, "done", proj))) {
        told.skipped++;
        return;
      }
      Object.assign(item, { list: "done", prev: list });
    }
    if (item.list === "done") item.done ||= today;
    if (item.list === "waiting") item.date ||= today;
    if (item.list === "scheduled") item.date ||= week;
    S.items.push(item);
    if (item.ctx && !w.ctx.includes(item.ctx)) w.ctx.push(item.ctx);
  };
  const addActions = (w, list, proj, kids) => {
    for (const b of kids) if (!isEmpty(b)) pushAction(w, list, proj, readAction(b, list, w.ctx), b.done);
  };

  const addProject = (w, b) => {
    const someday = /\s#someday$/i.test(b.text);
    const title = label(someday ? b.text.replace(/\s#someday$/i, "") : b.text);
    let p = claim(S.projects, (x) => x.ws === w.id && x.status !== "trashed" && label(x.title) === title);
    if (!p) {
      const status = b.done ? "done" : someday ? "someday" : "active";
      p = { id: newId(), ws: w.id, title, status, outcome: "", purpose: "", principles: "", area: "" };
      S.projects.push(p);
      claimed.add(p);
    } else {
      told.skipped++;
      if (b.done && p.status !== "done") told.stillOpen++;
    }
    for (const k of ["bs", "groups", "support"]) if (!Array.isArray(p[k])) p[k] = [];
    const addIdeas = (g, kids) => {
      for (const t of flat(kids)) addNew(key("idea", p.id, line(g), t), () => p.bs.push({ id: newId(), t, g }));
    };
    const addSupport = (name, body) =>
      addNew(key("support", p.id, name, body), () => p.support.push({ id: newId(), title: name, body }));
    if (b.note) addSupport("Note", b.note);
    for (const k of b.kids) {
      const name = heading(k.text);
      const f = readField(k, FIELDS);
      if (f) fill(p, f.k, f.k === "area" ? line(f.value) : f.value);
      else if (LIST_OF.has(name)) addActions(w, LIST_OF.get(name), p.id, k.kids);
      else if (PROJECT_PART.get(name) === "ideas") addIdeas("", k.kids);
      else if (PROJECT_PART.get(name) === "components") {
        for (const c of k.kids) {
          if (!c.text) continue;
          let g = p.groups.find((x) => line(x) === c.text);
          if (g === undefined) p.groups.push((g = c.text));
          addIdeas(g, c.kids);
        }
      } else if (PROJECT_PART.get(name) === "support") {
        for (const s of k.kids) if (!isEmpty(s)) addSupport(s.text || "Note", wholeNote(s));
      } else addIdeas("", [k]);
    }
  };

  const addAgenda = (w, b) => {
    const name = label(b.text);
    let g = claim(S.agendas, (x) => x.ws === w.id && label(x.name) === name);
    if (!g) {
      g = { id: newId(), ws: w.id, name, items: [] };
      S.agendas.push(g);
      claimed.add(g);
    }
    if (!Array.isArray(g.items)) g.items = [];
    // A checked topic has been discussed, which is where topics leave an agenda.
    const open = b.kids.filter((t) => !t.done);
    for (const t of [...(b.note ? [line(b.note)] : []), ...flat(open)]) {
      addNew(key("topic", g.id, t), () => g.items.push(t));
    }
  };

  const addFolder = (w, b) => {
    const file = (folder, title, body) =>
      addNew(key("ref", w.id, folder, title, body), () => S.refs.push({ id: newId(), ws: w.id, folder, title, body }));
    if (!b.kids.length) return file("General", label(b.text), b.note);
    const folder = b.text || "General";
    if (b.note) file(folder, folder, b.note);
    for (const r of b.kids) if (!isEmpty(r)) file(folder, label(r.text), wholeNote(r));
  };

  const addHorizon = (w, b) => {
    const hz = (S.hz[w.id] ||= {});
    const f = readField(b, PURPOSE);
    if (f) return fill(hz, "purpose", f.value);
    const k = HORIZON_OF.get(heading(b.text));
    if (!k) return addActions(w, "inbox", "", [b]);
    if (!Array.isArray(hz[k])) hz[k] = [];
    const have = new Set(hz[k].map(line));
    for (const t of flat(b.kids)) {
      if (have.has(t)) told.skipped++;
      else {
        have.add(t);
        hz[k].push(t);
      }
    }
  };

  const addWorkspace = (b, isActive) => {
    let w = isActive
      ? S.ws.find((x) => x.id === active)
      : claim(
          S.ws,
          (x) => line(x.name) === b.text,
          (x) => wsKey(b.text) && wsKey(line(x.name)) === wsKey(b.text),
        );
    const fresh = !w;
    if (!w) {
      const colors = ["#0b8a6f", "#7a3fd1", "#b8860b", "#c2185b"];
      const name = b.text || "Workspace " + (S.ws.length + 1);
      w = { id: newId(), name, color: colors[S.ws.length % 4], view: "inbox", ctx: [], scroll: {} };
      S.ws.push(w);
      claimed.add(w);
    }
    if (!Array.isArray(w.ctx)) w.ctx = [];
    S.hz[w.id] ||= {};
    for (const k of ["areas", "goals", "vision"]) if (!Array.isArray(S.hz[w.id][k])) S.hz[w.id][k] = [];
    S.hz[w.id].purpose ??= "";
    for (const k of b.kids) {
      const name = heading(k.text);
      const part = WORKSPACE_PART.get(name);
      const add = { projects: addProject, agendas: addAgenda, refs: addFolder, hz: addHorizon }[part];
      if (add) k.kids.filter((x) => !isEmpty(x)).forEach((x) => add(w, x));
      else if (LIST_OF.has(name)) addActions(w, LIST_OF.get(name), "", k.kids);
      else addActions(w, "inbox", "", [k]);
    }
    if (fresh && !w.ctx.length) w.ctx = ["@computer", "@calls", "@errands"];
  };

  // The workspaces, wherever they stand: Yggdrasil puts an import under a bullet of its own.
  let found = 0;
  const look = (b, top) => {
    if (isWorkspace(b)) {
      addWorkspace(b, top);
      found++;
      return true;
    }
    const inside = b.kids.map((k) => look(k, false));
    if (!inside.includes(true)) return false;
    b.kids.forEach((k, n) => {
      if (!inside[n]) told.outside += countBullets([k]);
    });
    return true;
  };
  look({ text: "", note: "", done: false, kids: bullets }, true);

  if (!found) {
    // Some other outline: each top bullet is something to clarify, word for word.
    const w = S.ws.find((x) => x.id === active);
    for (const b of bullets) {
      if (isEmpty(b)) continue;
      const note = wholeNote(b);
      const title = b.text || line(note.split("\n", 1)[0]);
      pushAction(w, "inbox", "", { title, note, ctx: "", who: "", day: "" }, b.done);
    }
  }
  return { state: S, layout: found > 0, ...told };
}
