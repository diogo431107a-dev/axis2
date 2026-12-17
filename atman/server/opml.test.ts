// The outline (public/opml.js): what Atman exports, and what comes back, through Yggdrasil's own
// OPML reader and writer, so the two modules can't drift apart.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, test } from "node:test";
import { Window } from "happy-dom";
// @ts-expect-error -- the page's own JavaScript
import * as opml from "../public/opml.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
type Draft = { content: string; note?: string; completed?: boolean; children: Draft[] };
const { OpmlError, addOutline, parseOpml, toOpml } = opml as Any;

let ygg: Any;
before(async () => {
  const w = new Window() as Any;
  Object.assign(globalThis, { DOMParser: w.DOMParser, Node: w.Node, Element: w.Element });
  // By a variable, so the type checker doesn't follow it into the other module.
  const file = new URL("../../yggdrasil/web/io/opml.ts", import.meta.url).href;
  ygg = await import(file);
});

const TODAY = "2026-12-17";
const WEEK = "2026-12-24";

const item = (id: string, list: string, title: string, x: object = {}) => {
  const base = { id, ws: "w", list, title, note: "", ctx: "", proj: "", who: "", date: "", done: "" };
  return { ...base, ...x };
};

const system = (): Any => ({
  active: "w",
  ws: [
    { id: "w", name: "Work", color: "#2747d8", view: "data", ctx: ["@computer", "@calls", "@home office"], scroll: {} },
    { id: "p", name: "Side project", color: "#d9480f", view: "inbox", ctx: [], scroll: {}, lock: null },
  ],
  items: [
    item("i1", "inbox", "Receipt"),
    item("i2", "next", "Call Marta", { ctx: "@calls", note: 'Her number:\n  555 & <b>bold</b>\n\n“quotes” "too"' }),
    item("i3", "next", "Print the form", { ctx: "@home office", note: "Context: none of this is a context" }),
    item("i4", "waiting", "Legal review", { who: "Legal team", date: "2026-12-08", ctx: "@computer", note: "By mail" }),
    item("i5", "scheduled", "Renew licences", { ctx: "@computer", date: "2026-12-29" }),
    item("i6", "someday", "Use &amp; and <b>tags</b> in AT&T’s page"),
    item("i7", "done", "Old thing", { done: "2026-12-01", prev: "next" }),
    item("i8", "next", "Draft the outline", { proj: "pr1", ctx: "@computer" }),
    item("i9", "waiting", "Budget", { proj: "pr1", who: "Paulo", date: "2026-12-13" }),
    item("i10", "done", "Kick-off", { proj: "pr1", done: "2026-11-30" }),
    item("i11", "trash", "Thrown away", { trashed: "2026-12-01", prev: "next" }),
    item("i12", "next", "Twice"),
    item("i13", "next", "Twice"),
    item("i14", "next", "Left over", { proj: "pr3" }),
    item("i15", "next", "Action of a trashed project", { proj: "pr4" }),
    item("i16", "inbox", "\n Control\u0000 characters\u001b and \ud800 halves", {
      note: "\n\nBlank lines first\r\nand last\n",
    }),
    item("i17", "next", "Elsewhere", { ws: "p" }),
  ],
  projects: [
    {
      id: "pr1",
      ws: "w",
      title: "Onboarding revamp",
      status: "active",
      outcome: "Productive in week one",
      purpose: "Less time lost.\nNot in one person’s head.",
      principles: "",
      area: "Hiring",
      groups: ["Research", "Rollout"],
      bs: [
        { id: "b1", t: "Interview hires", g: "Research" },
        { id: "b2", t: "Welcome video?", g: "" },
      ],
      support: [{ id: "s1", title: "Links", body: "HR portal\nIT form" }],
    },
    { id: "pr2", ws: "w", title: "Learn guitar", status: "someday", outcome: "" },
    { id: "pr3", ws: "w", title: "Finished, nearly", status: "done", outcome: "" },
    { id: "pr4", ws: "w", title: "Trashed", status: "trashed", outcome: "" },
    { id: "pr5", ws: "w", title: "Finished", status: "done", outcome: "" },
  ],
  agendas: [{ id: "a1", ws: "w", name: "Paulo (manager)", items: ["Design hire", "Promotion"] }],
  refs: [
    { id: "r1", ws: "w", folder: "Benefits", title: "Health plan", body: "Line 1\n\nLine 3\twith a tab" },
    { id: "r2", ws: "w", folder: "Benefits", title: "Trashed ref", body: "", trashed: "2026-12-01" },
  ],
  hz: {
    w: { areas: ["Hiring"], goals: ["Grow to six"], vision: ["Calm products"], purpose: "Do good work.\nKindly." },
    p: { areas: [], goals: [], vision: [], purpose: "" },
  },
  filter: {},
  review: { w: { done: { inbox: true }, last: "2026-12-10" } },
});

const blank = (): Any => ({
  active: "w",
  ws: [{ id: "w", name: "Work", color: "#2747d8", view: "inbox", ctx: [], scroll: {} }],
  items: [],
  projects: [],
  agendas: [],
  refs: [],
  hz: {},
  filter: {},
  review: {},
});

const all = { ws: ["w", "p"], done: true };
let ids = 0;
const add = (state: Any, xml: string, active = "w") =>
  addOutline(state, parseOpml(xml), { active, today: TODAY, week: WEEK, newId: () => `new${ids++}` });

/** The bullets as Yggdrasil holds them, and its own export of them. */
const drafts = (xml: string): Draft[] => ygg.parseOpml(xml).drafts;
function fromYggdrasil(list: Draft[]): string {
  const nodes = new Map<string, { content: string; note: string; completedAt: string | null; kids: string[] }>();
  const keep = (d: Draft): string => {
    const id = `n${nodes.size}`;
    const node = {
      content: d.content,
      note: d.note ?? "",
      completedAt: d.completed ? "x" : null,
      kids: [] as string[],
    };
    nodes.set(id, node);
    node.kids = d.children.map(keep);
    return id;
  };
  const top = list.map(keep);
  return ygg.toOpml({ get: (id: string) => nodes.get(id), children: (id: string) => nodes.get(id)!.kids }, top, "Home");
}
const through = (xml: string) => fromYggdrasil(drafts(xml));

const find = (list: Draft[], ...path: string[]): Draft => {
  let at: Draft = { content: "", children: list };
  for (const p of path) {
    const next = at.children.find((c) => c.content === p || c.content.startsWith(`${p} `));
    assert.ok(next, `no “${p}” in ${at.children.map((c) => c.content).join(" | ")}`);
    at = next;
  }
  return at;
};

/** A system without ids and empty fields, to compare what it says. */
function gist(S: Any): Any {
  const name = (list: Any[], id: string, f: string) => list.find((x) => x.id === id)?.[f] ?? "";
  const tidy = (s: unknown) =>
    String(s ?? "")
      .replace(/\r\n/g, "\n")
      .trim();
  const sorted = (a: Any[]) => a.map((x) => JSON.stringify(x)).sort();
  const live = (p: string) => (S.projects.find((x: Any) => x.id === p)?.status === "trashed" ? "" : p);
  return {
    ws: S.ws.map((w: Any) => w.name),
    items: sorted(
      S.items
        .filter((i: Any) => i.list !== "trash")
        .map((i: Any) => [
          name(S.ws, i.ws, "name"),
          i.list,
          name(S.projects, live(i.proj), "title"),
          tidy(i.title),
          tidy(i.note),
          i.ctx,
          i.who,
          i.date,
          i.done,
        ]),
    ),
    projects: sorted(
      S.projects
        .filter((p: Any) => p.status !== "trashed")
        .map((p: Any) => [
          p.title,
          p.status,
          ...["outcome", "purpose", "principles", "area"].map((k) => tidy(p[k])),
          p.groups ?? [],
          sorted((p.bs ?? []).map((b: Any) => [b.t, b.g])),
          (p.support ?? []).map((s: Any) => [s.title, s.body]),
        ]),
    ),
    agendas: S.agendas.map((g: Any) => [g.name, g.items]),
    refs: S.refs.filter((r: Any) => !r.trashed).map((r: Any) => [r.folder, r.title, r.body]),
    hz: S.ws.map((w: Any) => {
      const h = S.hz[w.id] ?? {};
      return [h.areas ?? [], h.goals ?? [], h.vision ?? [], h.purpose ?? ""];
    }),
  };
}

describe("export", () => {
  test("Yggdrasil reads it, with its own markup and nothing changed", () => {
    const list = drafts(toOpml(system(), all).xml);
    assert.deepEqual(
      list.map((d) => d.content),
      ["Work", "Side project"],
    );
    const call = find(list, "Work", "Next actions", "Call Marta");
    assert.equal(call.content, "Call Marta @calls");
    assert.equal(call.note, 'Her number:\n  555 & <b>bold</b>\n\n“quotes” "too"');
    assert.equal(find(list, "Work", "Scheduled", "Renew").content, "Renew licences @computer !(2026-12-29)");
    const legal = find(list, "Work", "Waiting for", "Legal review");
    assert.equal(legal.content, "Legal review @computer !(2026-12-08)");
    assert.equal(legal.note, "Waiting for: Legal team\n\nBy mail");
    // Yggdrasil would take these for HTML without the flavor in the head.
    assert.equal(find(list, "Work", "Someday/Maybe").children[0]!.content, "Use &amp; and <b>tags</b> in AT&T’s page");
    const done = find(list, "Work", "Done", "Old thing");
    assert.equal(done.content, "Old thing !(2026-12-01)");
    assert.equal(done.completed, true);
  });

  test("a project holds its plan and its actions, each action once", () => {
    const { xml } = toOpml(system(), all);
    const p = find(drafts(xml), "Work", "Projects", "Onboarding revamp");
    assert.deepEqual(
      p.children.map((c) => c.content),
      [
        "Outcome: Productive in week one",
        "Purpose",
        "Area of focus: Hiring",
        "Ideas",
        "Components",
        "Support material",
        "Next actions",
        "Waiting for",
        "Done",
      ],
    );
    assert.equal(xml.split("Draft the outline").length, 2);
    assert.equal(find(drafts(xml), "Work", "Projects", "Learn guitar").content, "Learn guitar #someday");
  });

  test("what is in the trash stays out, but not the open actions around it", () => {
    const { xml } = toOpml(system(), all);
    assert.doesNotMatch(xml, /Thrown away|Trashed/);
    find(drafts(xml), "Work", "Next actions", "Action of a trashed project");
  });

  test("one workspace, without what is completed", () => {
    const { xml } = toOpml(system(), { ws: ["w"], done: false });
    const list = drafts(xml);
    assert.equal(list.length, 1);
    assert.doesNotMatch(xml, /Old thing|Kick-off|"Finished"|"Done"/);
    // Completed, but it still has an open action.
    assert.equal(find(list, "Work", "Projects", "Finished, nearly").children[0]!.children[0]!.content, "Left over");
  });

  test("names the notes too long for Yggdrasil", () => {
    const S = system();
    assert.deepEqual(toOpml(S, all).long, []);
    S.refs[0].body = "x".repeat(100_001);
    assert.deepEqual(toOpml(S, all).long, ["Health plan"]);
  });
});

describe("import", () => {
  test("Atman’s export adds nothing to the same system, straight or through Yggdrasil", () => {
    for (const via of [(x: string) => x, through]) {
      const S = system();
      const { state, ...told } = add(S, via(toOpml(S, all).xml));
      assert.deepEqual(gist(state), gist(S));
      assert.equal(state.items.length, S.items.length);
      assert.equal(told.layout, true);
      assert.deepEqual([told.stillOpen, told.kept, told.outside], [0, 0, 0]);
      assert.deepEqual(S, system(), "the system given is left alone");
    }
  });

  test("into an empty Atman it rebuilds everything", () => {
    const { state } = add(blank(), through(toOpml(system(), all).xml));
    const want = gist(system());
    // Characters XML can't hold are gone, and a title is one line.
    want.items = want.items
      .map((s: string) =>
        s.replace("Control\\u0000 characters\\u001b and \\ud800 halves", "Control characters and halves"),
      )
      .sort();
    assert.deepEqual(gist(state), want);
    assert.deepEqual(state.ws[0].ctx.toSorted(), ["@calls", "@computer", "@home office"]);
    assert.equal(new Set(state.items.map((i: Any) => i.id)).size, state.items.length);
    // Whole, as the page keeps things: a second import finds nothing to change, not even a missing field.
    assert.deepEqual(add(state, toOpml(state, all).xml).state, state);
    for (const p of state.projects) assert.ok(["purpose", "principles", "area", "bs"].every((k) => p[k] !== undefined));
  });

  test("what was added in Yggdrasil arrives, under the bullet its import makes", () => {
    const S = system();
    const list = drafts(toOpml(S, all).xml);
    const kid = (content: string, x: Partial<Draft> = {}): Draft => ({ content, children: [], ...x });
    find(list, "Work", "Next actions").children.push(
      kid("Buy paper @errands", { note: "A4", children: [kid("500 sheets"), kid("Recycled", { completed: true })] }),
      kid("Twice"),
      kid("Finished in Yggdrasil", { completed: true }),
    );
    find(list, "Work", "Next actions", "Call Marta").completed = true;
    find(list, "Work", "Scheduled").children.push(kid("No day yet"), kid("!(2027-01-05 14:30) Dentist"));
    find(list, "Work", "Waiting for").children.push(kid("Parcel", { note: "Waiting for: Post" }));
    const project = find(list, "Work", "Projects", "Onboarding revamp");
    find([project], "Onboarding revamp", "Next actions").children.push(kid("Ask HR @calls"));
    find([project], "Onboarding revamp", "Components").children.push(kid("Review", { children: [kid("Survey")] }));
    project.children[0]!.content = "Outcome: Something else";
    project.children.push(kid("Principles: Short and kind"), kid("A stray thought"));
    find(list, "Work", "Projects").children.push(kid("New project #someday"));
    find(list, "Work", "Reference").children.push(
      kid("Manuals", { children: [kid("Printer", { note: "Hold reset" })] }),
    );
    find(list, "Work", "Agendas", "Paulo").children.push(kid("Holidays"), kid("Already said", { completed: true }));
    find(list, "Work", "Horizons of focus", "Goals").children.push(kid("Write a book"));
    find(list, "Work").children.push(kid("Just a thought"));
    const xml = fromYggdrasil([
      kid("Imported atman.opml 2026-12-17", { children: list }),
      kid("Groceries", { children: [kid("Milk")] }),
    ]);

    const r = add(S, xml);
    const fresh = r.state.items.slice(S.items.length);
    const of = (title: string) => {
      const found = fresh.filter((i: Any) => i.title === title);
      assert.equal(found.length, 1, title);
      return found[0];
    };
    assert.equal(fresh.length, 8);
    assert.equal(of("Buy paper").ctx, "@errands");
    assert.equal(of("Buy paper").note, "A4\n\n- 500 sheets\n- [x] Recycled");
    assert.ok(r.state.ws[0].ctx.includes("@errands"));
    assert.equal(of("Twice").list, "next");
    assert.deepEqual([of("Finished in Yggdrasil").list, of("Finished in Yggdrasil").done], ["done", TODAY]);
    assert.equal(of("No day yet").date, WEEK);
    assert.equal(of("14:30 Dentist").date, "2027-01-05");
    assert.deepEqual([of("Parcel").who, of("Parcel").date, of("Parcel").note], ["Post", TODAY, ""]);
    assert.equal(of("Ask HR").proj, "pr1");
    assert.equal(of("Just a thought").list, "inbox");
    const p = r.state.projects[0];
    assert.equal(p.outcome, "Productive in week one");
    assert.equal(p.principles, "Short and kind");
    assert.deepEqual(p.groups, ["Research", "Rollout", "Review"]);
    assert.deepEqual(
      p.bs.slice(2).map((b: Any) => [b.t, b.g]),
      [
        ["Survey", "Review"],
        ["A stray thought", ""],
      ],
    );
    assert.equal(r.state.projects.at(-1).title, "New project");
    assert.equal(r.state.projects.at(-1).status, "someday");
    assert.equal(r.state.refs.at(-1).folder, "Manuals");
    assert.deepEqual(r.state.agendas[0].items, ["Design hire", "Promotion", "Holidays"]);
    assert.deepEqual(r.state.hz.w.goals, ["Grow to six", "Write a book"]);
    assert.equal(r.state.items.find((i: Any) => i.id === "i2").list, "next");
    assert.deepEqual([r.stillOpen, r.kept, r.outside], [1, 1, 2]);

    // The same file once more, on a later day: nothing new.
    const again = addOutline(r.state, parseOpml(xml), {
      active: "w",
      today: "2026-12-20",
      week: "2026-12-27",
      newId: String,
    });
    assert.deepEqual(gist(again.state), gist(r.state));
  });

  test("workspaces are found by name, and an unknown one is made", () => {
    const S = system();
    const list = drafts(toOpml(S, all).xml);
    list[1]!.content = "side-project";
    list[0]!.content = "Garden";
    const { state } = add(S, fromYggdrasil(list));
    assert.deepEqual(
      state.ws.map((w: Any) => w.name),
      ["Work", "Side project", "Garden"],
    );
    const garden = state.ws[2];
    assert.equal(state.items.filter((i: Any) => i.ws === "p").length, 1);
    assert.ok(state.items.filter((i: Any) => i.ws === garden.id).length > 10);
    assert.equal(state.hz[garden.id].purpose, "Do good work.\nKindly.");
  });

  test("any other outline goes to the Inbox, word for word, once", () => {
    const xml = readFileSync(new URL("../../yggdrasil/web/io/fixtures/dynalist.opml", import.meta.url), "utf8");
    const r = add(system(), xml, "p");
    assert.equal(r.layout, false);
    const fresh = r.state.items.filter((i: Any) => i.ws === "p" && i.list === "inbox");
    assert.deepEqual(
      fresh.map((i: Any) => i.title),
      ["Books", "Links & notes"],
    );
    assert.equal(
      fresh[0].note,
      [
        "Read before winter.",
        "Ask Freya for her copies.",
        "",
        "- [x] **The Prose Edda** by Snorri",
        "- __Heimskringla__ #history !(2026-11-01)",
        "- Poetic Edda",
        "  - Völuspá",
        "  - Hávamál — read `stanza 77` aloud",
        "    Cattle die, kinsmen die",
      ].join("\n"),
    );
    assert.equal(add(r.state, xml, "p").state.items.length, r.state.items.length);
    const literal = '<opml version="2.0"><body><outline text="Ask @bob !(2026-12-20)"/></body></opml>';
    assert.equal(add(system(), literal).state.items.at(-1).title, "Ask @bob !(2026-12-20)");
  });

  test("one project on its own is not taken for a workspace", () => {
    const p = find(drafts(toOpml(system(), all).xml), "Work", "Projects", "Onboarding revamp");
    const r = add(system(), fromYggdrasil([p]));
    assert.equal(r.layout, false);
    assert.equal(r.state.ws.length, 2);
  });

  test("a file that isn’t an outline is refused", () => {
    for (const bad of [
      "nonsense",
      "<opml><body>",
      "<html><body/></html>",
      "<opml><head/></opml>",
      "<opml><body/></opml>",
    ]) {
      assert.throws(() => parseOpml(bad), OpmlError, bad);
    }
  });
});
