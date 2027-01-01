// Atman: the Atman GTD artifact, with its data kept on the server (one document per user, see
// server/app.ts) instead of in localStorage, and signed in through Heimdall.
import { apiFetch, fetchMe, SignedOutError, goToSignIn, signInUrl, watchForSignIn } from "/lib/heimdall-client.js";
import { addOutline, parseOpml, toOpml } from "/opml.js";
{
  const $ = (s) => document.querySelector(s);
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  let seq = Date.now();
  const nid = () => (seq++).toString(36);
  const today = () => {
    const d = new Date();
    return (
      d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")
    );
  };
  const addDays = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return (
      d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")
    );
  };
  // A typed date, the suite's way: "2026-10-13" (also "20261013", "2026-1-3") → "2026-10-13"; null if
  // it isn't a real day. The fields are plain text, since the browser's date field follows its language.
  const isoDay = (text) => {
    const m = /^(\d{4})-?(\d{1,2})-?(\d{1,2})$/.exec(String(text).trim());
    if (!m) return null;
    const day = m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
    const d = new Date(day + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === day ? day : null;
  };
  const dateField = (attrs) =>
    `<input ${attrs} value="${addDays(7)}" placeholder="YYYY-MM-DD" inputmode="numeric" autocomplete="off" class="date-in" aria-label="Date (YYYY-MM-DD)">`;
  const badDate = () => toast("Write the date as YYYY-MM-DD, for example " + addDays(7) + ".", false);
  const LISTS = [
    ["inbox", "Inbox"],
    ["next", "Next actions"],
    ["waiting", "Waiting for"],
    ["scheduled", "Scheduled"],
    ["someday", "Someday/Maybe"],
  ];
  const VIEWS = [
    ...LISTS,
    ["projects", "Projects"],
    ["agendas", "Agendas"],
    ["reference", "Reference"],
    ["horizons", "Horizons of focus"],
    ["review", "Weekly review"],
    ["done", "Done"],
    ["stats", "Statistics"],
    ["trash", "Trash"],
    ["data", "Your data"],
  ];
  const LEAD = {
    trash: "Deleted things wait here until you empty the trash. Restore anything you still need.",
    data: "Everything you keep in Atman as a file: to back up, to edit with any tool and import again, or to move to and from an outliner.",
    review: "Once a week, get clear, get current and get creative, so you can trust the system again.",
    inbox: "Everything captured lands here. Process it to empty: decide what each thing is and where it goes.",
    next: "The very next physical, visible actions, sorted by the context you need to do them.",
    waiting: "Things you delegated or are expecting from someone else, with who and since when.",
    scheduled: "Your tickler: actions that cannot or should not happen before a certain date.",
    someday: "Ideas you are not committed to yet. Review them weekly.",
    projects: "Any outcome that takes more than one action step. Every active project needs at least one next action.",
    agendas: "Things to bring up with a specific person or meeting.",
    reference: "Information with no action attached, filed A to Z so you can find it again.",
    horizons: "The higher altitudes that your projects and actions serve.",
    done: "Completed actions and projects.",
    stats:
      "Cultivation points measure how you work the method: capture, clarify, organize, reflect and engage. They drain slowly, like an hourglass, so they show how engaged you have been lately.",
  };
  const seed = () => {
    const ws = [
      {
        id: "w",
        name: "Work",
        color: "#2747d8",
        view: "next",
        ctx: ["@computer", "@office", "@calls", "@errands"],
        scroll: {},
      },
      {
        id: "p",
        name: "Personal",
        color: "#d9480f",
        view: "inbox",
        ctx: ["@home", "@computer", "@calls", "@errands", "@anywhere"],
        scroll: {},
      },
    ];
    const P = (w, title, outcome, status = "active") => ({ id: nid(), ws: w, title, outcome, status });
    const pr = [
      P("w", "Q1 onboarding revamp", "New hires productive in their first week, with a written checklist"),
      P("w", "Hire a second designer", "Designer signed and starting by March"),
      P("w", "Migrate team wiki", "All docs moved and old wiki read-only"),
      P("p", "Plan Lisbon trip", "Flights, stay and three restaurant bookings sorted"),
      P("p", "Garage cleared out", "Car fits in the garage again"),
      P("p", "Learn to play guitar", "Can play five songs start to finish", "someday"),
    ];
    Object.assign(pr[0], {
      purpose: "Cut the time new hires spend lost, and stop onboarding living in one person\u2019s head.",
      principles: "Short, kind, written down. Every step has an owner. Nothing needs admin rights to read.",
      area: "Team leadership",
      groups: ["Research", "Checklist", "Rollout"],
      bs: [
        { id: nid(), t: "Interview the last three hires", g: "Research" },
        { id: nid(), t: "What did people Google in week one?", g: "Research" },
        { id: nid(), t: "Day 1 / week 1 / month 1 structure", g: "Checklist" },
        { id: nid(), t: "Buddy system?", g: "Checklist" },
        { id: nid(), t: "Pilot with the February starter", g: "Rollout" },
        { id: nid(), t: "Welcome video from the CEO", g: "" },
        { id: nid(), t: "Laptop arrives before day one", g: "" },
      ],
      support: [
        {
          id: nid(),
          title: "Notes from Marta\u2019s onboarding (2025)",
          body: "Took 4 days to get repo access. Didn\u2019t know who to ask about expenses.",
        },
        { id: nid(), title: "Checklist links", body: "HR portal, IT ticket form, design system docs." },
      ],
    });
    Object.assign(pr[1], { area: "Hiring" });
    Object.assign(pr[2], { area: "Product quality" });
    Object.assign(pr[3], { area: "Fun and learning", purpose: "Ana\u2019s birthday, and a real break." });
    Object.assign(pr[4], { area: "Home" });
    const I = (w, list, title, x = {}) => ({
      id: nid(),
      ws: w,
      list,
      title,
      ctx: x.ctx || "",
      proj: x.proj || "",
      who: x.who || "",
      date: x.date || "",
      done: "",
    });
    const it = [
      I("w", "inbox", "Plan what to say in the next meeting"),
      I("w", "inbox", "Idea: shared calendar for on-call swaps"),
      I("w", "inbox", "Receipt from client lunch"),
      I("w", "next", "Draft onboarding checklist outline", { ctx: "@computer", proj: pr[0].id }),
      I("w", "next", "Call Marta about portfolio shortlist", { ctx: "@calls", proj: pr[1].id }),
      I("w", "next", "Export wiki page list to a spreadsheet", { ctx: "@computer", proj: pr[2].id }),
      I("w", "next", "Book meeting room for retro", { ctx: "@office" }),
      I("w", "waiting", "Budget approval for design hire", { who: "Paulo", date: addDays(-4), proj: pr[1].id }),
      I("w", "waiting", "Legal review of contractor terms", { who: "Legal", date: addDays(-9) }),
      I("w", "scheduled", "Renew software licences", { date: addDays(12), ctx: "@computer" }),
      I("w", "someday", "Start a team book club"),
      I("p", "inbox", "Practise the balloon trick for date night"),
      I("p", "inbox", "Dentist called back?"),
      I("p", "next", "Compare flight prices to Lisbon", { ctx: "@computer", proj: pr[3].id }),
      I("p", "next", "Buy heavy-duty bin bags", { ctx: "@errands", proj: pr[4].id }),
      I("p", "next", "Call mum about Sunday lunch", { ctx: "@calls" }),
      I("p", "waiting", "Refund for returned headphones", { who: "Store", date: addDays(-6) }),
      I("p", "scheduled", "Renew passport", { date: addDays(30), ctx: "@errands" }),
      I("p", "someday", "Learn to make fresh pasta"),
      I("p", "someday", "Visit Patagonia"),
    ];
    const ag = [
      { id: nid(), ws: "w", name: "Paulo (manager)", items: ["Design hire budget", "Promotion timeline"] },
      { id: nid(), ws: "w", name: "Weekly team meeting", items: ["Retro format change"] },
      { id: nid(), ws: "p", name: "Ana", items: ["Lisbon dates", "Who hosts New Year"] },
    ];
    const rf = [
      {
        id: nid(),
        ws: "w",
        folder: "Benefits",
        title: "Health plan summary",
        body: "Plan number and claims portal steps.",
      },
      {
        id: nid(),
        ws: "w",
        folder: "Onboarding",
        title: "Old checklist from 2025",
        body: "Starting point for the revamp.",
      },
      { id: nid(), ws: "p", folder: "Car", title: "Insurance policy", body: "Renews every August." },
      {
        id: nid(),
        ws: "p",
        folder: "Recipes",
        title: "Grandma’s lasagne",
        body: "Layers: ragu, bechamel, pasta, repeat four times.",
      },
    ];
    const hz = {
      w: {
        areas: ["Team leadership", "Product quality", "Hiring", "Professional growth"],
        goals: ["Ship onboarding revamp by Q1", "Grow the team to six"],
        vision: ["Lead a design org known for clear, calm products"],
        purpose: "Help people do their best work with less friction.",
      },
      p: {
        areas: ["Health", "Family", "Home", "Finances", "Fun and learning"],
        goals: ["Run a 10k by June", "Travel somewhere new each year"],
        vision: ["A home that is easy to live in, with time for the people I love"],
        purpose: "Live with curiosity and be present for family.",
      },
    };
    return {
      active: "w",
      ws,
      items: it,
      projects: pr,
      agendas: ag,
      refs: rf,
      hz,
      filter: {},
      review: { w: { done: {}, last: addDays(-8) }, p: { done: {}, last: "" } },
      sample: true,
    };
  };
  // A clean start: the two workspaces of the sample, empty.
  const blank = () => ({
    active: "w",
    ws: [
      {
        id: "w",
        name: "Work",
        color: "#2747d8",
        view: "inbox",
        ctx: ["@computer", "@office", "@calls", "@errands"],
        scroll: {},
      },
      {
        id: "p",
        name: "Personal",
        color: "#d9480f",
        view: "inbox",
        ctx: ["@home", "@computer", "@calls", "@errands", "@anywhere"],
        scroll: {},
      },
    ],
    items: [],
    projects: [],
    agendas: [],
    refs: [],
    hz: { w: { areas: [], goals: [], vision: [], purpose: "" }, p: { areas: [], goals: [], vision: [], purpose: "" } },
    filter: {},
    review: {},
  });
  let S;
  // A context always starts with @: "calls" becomes "@calls".
  const normCtx = (v) => {
    v = String(v || "")
      .trim()
      .replace(/\s+/g, " ");
    return v ? (v[0] === "@" ? v : "@" + v) : "";
  };
  const fixP = (p) => {
    for (const [k, v] of [
      ["purpose", ""],
      ["principles", ""],
      ["outcome", ""],
      ["area", ""],
    ])
      if (p[k] == null) p[k] = v;
    for (const k of ["bs", "groups", "support"]) if (!Array.isArray(p[k])) p[k] = [];
    return p;
  };
  // Fills in anything an older or imported system lacks.
  const load = (r) => {
    for (const k of ["items", "projects", "agendas", "refs"]) if (!Array.isArray(r[k])) r[k] = [];
    for (const k of ["hz", "filter", "review"]) if (!r[k] || typeof r[k] !== "object") r[k] = {};
    r.ws.forEach((w) => {
      w.ctx = Array.isArray(w.ctx) ? w.ctx : [];
      // An item whose context isn't in the list (from an import, say) would never show in
      // Next actions, so its context joins the list.
      for (const i of r.items) if (i.ws === w.id && i.ctx && !w.ctx.includes(i.ctx)) w.ctx.push(i.ctx);
      w.view = w.view || "inbox";
      w.scroll = w.scroll || {};
      r.hz[w.id] = r.hz[w.id] || { areas: [], goals: [], vision: [], purpose: "" };
    });
    if (!r.ws.some((w) => w.id === r.active)) r.active = r.ws[0].id;
    r.projects.forEach(fixP);
    return r;
  };
  const isState = (d) =>
    !!d &&
    typeof d === "object" &&
    Array.isArray(d.ws) &&
    d.ws.length > 0 &&
    Array.isArray(d.items) &&
    Array.isArray(d.projects);

  // ---- Saving to the server ----------------------------------------------------------------
  // Every change saves the whole system, 400 ms after the last one, with the revision this tab last
  // saw. If another tab or device saved in between, the server refuses (409) and sends its copy,
  // which this tab then shows. Coming back to the tab fetches the latest copy too.
  let rev = 0,
    dirty = false,
    inflight = false,
    timer = null,
    retry = 0,
    me = null,
    signedOut = false;
  const banner = (html) => {
    const b = $("#banner");
    b.innerHTML = html || "";
    b.classList.toggle("on", !!html);
  };
  const save = () => {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  };
  // What belongs to this tab rather than to the system: where each workspace is looking.
  const keepView = (from, to) => {
    if (!from) return to;
    if (to.ws.some((w) => w.id === from.active)) to.active = from.active;
    for (const w of to.ws) {
      const o = from.ws.find((x) => x.id === w.id);
      if (o) {
        w.view = o.view;
        w.proj = o.proj;
        w.scroll = o.scroll;
      }
    }
    to.filter = from.filter;
    return to;
  };
  const adopt = (cur, msg) => {
    rev = cur.rev;
    if (!isState(cur.data)) return;
    S = keepView(S, load(cur.data));
    hist = [];
    C = null;
    editingTab = null;
    render();
    if (msg) toast(msg, false);
  };
  const flush = async () => {
    clearTimeout(timer);
    if (inflight || !dirty || signedOut) return;
    inflight = true;
    dirty = false;
    let again = false;
    try {
      const r = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // The day is this tab's own, for the server's points (server/points.ts).
        body: JSON.stringify({ rev, data: S, day: today() }),
      });
      if (r.status === 401) {
        const j = await r.json().catch(() => ({}));
        dirty = true;
        signOut(new SignedOutError(j.loginUrl || ""));
        return;
      }
      if (r.status === 409) {
        const cur = await r.json();
        dirty = false;
        adopt(
          cur,
          "Atman was changed in another tab or device, so this tab now shows that. Your last change here wasn’t saved.",
        );
        return;
      }
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        dirty = true;
        banner(
          `Couldn’t save: ${esc(j.error || r.statusText)}. Your changes are kept in this tab. <a href="" data-act="retry">Try again</a>`,
        );
        return;
      }
      rev = (await r.json()).rev;
      retry = 0;
      banner("");
      again = dirty;
    } catch {
      dirty = true;
      retry++;
      banner("Not saved yet: Atman can’t reach the server. Retrying…");
      timer = setTimeout(flush, Math.min(30000, 1000 * 2 ** retry));
    } finally {
      inflight = false;
      if (again) save();
    }
  };
  const refresh = async () => {
    if (!S || dirty || inflight || signedOut) return;
    try {
      const cur = await apiFetch("/api/state");
      if (cur && cur.rev !== rev && !dirty && !inflight) adopt(cur, "Updated with changes from another tab or device.");
    } catch (e) {
      if (e instanceof SignedOutError) signOut(e);
      return;
    }
    pullMail();
  };
  // ---- Capture by email ----------------------------------------------------------------------
  // Mail sent to gtd@ waits on the server (GET /api/mail) until this page puts it in an Inbox and
  // saves: a save holding an item's id ends that mail's wait. A #tag in the subject that names a
  // workspace ("#work", "#side-project" for Side project) sends it there and leaves the title;
  // otherwise it goes to the first workspace. The same mail never becomes two items: its id is fixed.
  const wsKey = (s) =>
    String(s)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  const mailItem = (m) => {
    let ws = S.ws[0].id;
    let title = m.title;
    for (const t of m.title.matchAll(/(^|\s)#([\p{L}\p{N}_-]+)(?=\s|$)/gu)) {
      const w = S.ws.find((x) => wsKey(x.name) === wsKey(t[2]));
      if (!w) continue;
      ws = w.id;
      title = (m.title.slice(0, t.index) + t[1] + m.title.slice(t.index + t[0].length)).replace(/\s+/g, " ").trim();
      break;
    }
    return {
      id: m.id,
      ws,
      list: "inbox",
      // A subject that was only the tag: the body's first line instead.
      title: title || (m.note || "").split("\n").find((l) => l.trim()) || "(No subject)",
      note: m.note || "",
      ctx: "",
      proj: "",
      who: "",
      date: "",
      done: "",
    };
  };
  let mailBusy = false;
  const pullMail = async () => {
    if (!S || signedOut || mailBusy) return;
    mailBusy = true;
    try {
      const { mail } = await apiFetch("/api/mail");
      if (!S || !Array.isArray(mail)) return;
      const have = new Set(S.items.map((i) => i.id));
      const fresh = mail.filter((m) => m && typeof m.id === "string" && !have.has(m.id)).map(mailItem);
      if (!fresh.length) return;
      S.items.push(...fresh);
      // Undo must not take them out again: the server already counts them as delivered.
      hist = hist.map((h) => {
        const o = JSON.parse(h);
        const known = new Set(o.items.map((i) => i.id));
        o.items.push(...fresh.filter((i) => !known.has(i.id)).map((i) => ({ ...i })));
        return JSON.stringify(o);
      });
      save();
      render();
      const where = [...new Set(fresh.map((i) => S.ws.find((w) => w.id === i.ws)?.name))].join(" and ");
      toast(`${fresh.length === 1 ? "1 item" : fresh.length + " items"} arrived by email in ${where} Inbox`, false);
    } catch (e) {
      if (e instanceof SignedOutError) signOut(e);
    } finally {
      mailBusy = false;
    }
  };
  setInterval(() => {
    if (document.visibilityState === "visible") pullMail();
  }, 60000);

  const signOut = (e) => {
    signedOut = true;
    if (!dirty || !me) return goToSignIn(e);
    banner(
      `You were signed out, so your latest changes aren’t saved yet. They are kept in this tab. <a href="${esc(signInUrl(e.loginUrl))}" target="_blank" rel="opener">Sign in again</a> (it opens a new tab), then come back here.`,
    );
    watchForSignIn(me.id, () => {
      signedOut = false;
      banner("");
      flush();
    });
  };
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
  window.addEventListener("beforeunload", (e) => {
    if (dirty || inflight) {
      flush();
      e.preventDefault();
    }
  });

  let hist = [];
  let tt;
  const toast = (msg, undo = true) => {
    $("#toastMsg").textContent = msg;
    $("#undo").hidden = !undo;
    $("#toast").classList.add("on");
    clearTimeout(tt);
    tt = setTimeout(() => $("#toast").classList.remove("on"), undo ? 5000 : 8000);
  };
  const change = (msg, fn) => {
    hist.push(JSON.stringify(S));
    if (hist.length > 30) hist.shift();
    fn();
    save();
    render();
    if (msg) toast(msg);
  };

  // ---- Your data (the Your data page) ------------------------------------------------------
  // Everything as one JSON file, the same as GET /api/data writes, and such a file imported back:
  // the server first counts what would change (PUT /api/data?preview=1), then, once confirmed,
  // puts the file's system in place of this one. Files from the old Export and from the Atman GTD
  // artifact ({ data: {...} }) still import.
  let imMsg = "",
    imCheck = null; // { name, text, summary } once a file has been checked
  // The outline (OPML) beside it, to and from Yggdrasil: opml.js turns the system into one, and adds
  // one to a copy of the system. That copy goes through the same PUT /api/data, so an import counts
  // what it adds before it does, and earns no points. opCheck also has the outline's bullets and
  // what there is to say about them.
  let opMsg = "",
    opCheck = null,
    opWs = "", // the workspace to export; "" for all
    opDone = true;
  const KIND_NAMES = {
    workspaces: "Workspaces",
    items: "Items",
    projects: "Projects",
    agendas: "Agendas",
    reference: "Reference",
    other: "Horizons, contexts, review",
  };
  const exportJson = () =>
    JSON.stringify({ format: "atman", version: 2, exportedAt: new Date().toISOString(), system: S }, null, 2) + "\n";
  const exName = () => "atman-" + today() + ".json";
  const exMsg = (m, id = "exMsg") => {
    const e = document.getElementById(id);
    if (e) e.textContent = m;
  };
  const download = (text, type, name) => {
    const l = document.createElement("a");
    l.href = URL.createObjectURL(new Blob([text], { type }));
    l.download = name;
    document.body.append(l);
    l.click();
    l.remove();
    setTimeout(() => URL.revokeObjectURL(l.href), 10000);
  };
  /** PUT /api/data with the file's text; resolves to the answer, or throws an Error to show. */
  const putData = async (text, preview) => {
    const r = await fetch("/api/data" + (preview ? "?preview=1" : ""), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: text,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new SignedOutError(j.loginUrl || "");
    if (!r.ok) throw new Error(j.error || "The server couldn’t read that file.");
    return j;
  };
  const dataAct = async (a) => {
    if (S.ws.some(isLocked) && (a === "exdl" || a === "excopy")) return render();
    if (a === "excopy") {
      try {
        await navigator.clipboard.writeText(exportJson());
        exMsg("Copied. Paste it into a .json file to keep it.");
      } catch {
        exMsg("Copy was blocked here. Use Download instead.");
      }
      return;
    }
    if (a === "exdl") {
      download(exportJson(), "application/json", exName());
      exMsg("Download started: " + exName() + ".");
      return;
    }
    const fail = (e) => {
      if (e instanceof SignedOutError) return signOut(e);
      imMsg = e.message;
      imCheck = null;
      render();
    };
    if (a === "imcancel") {
      imCheck = null;
      imMsg = "";
      return render();
    }
    if (a === "import") {
      let text = pv("imText").trim(),
        name = "Pasted JSON";
      const f = $("#imFile")?.files?.[0];
      if (!text && f) {
        text = await f.text();
        name = f.name;
      }
      if (!text) return fail(new Error("Choose a file or paste JSON first."));
      try {
        JSON.parse(text);
      } catch {
        return fail(new Error("That isn’t valid JSON."));
      }
      try {
        // Anything still waiting to be saved goes first, so the counts compare with it.
        await flush();
        imCheck = { name, text, summary: (await putData(text, true)).summary };
        imMsg = "";
        render();
      } catch (e) {
        fail(e);
      }
      return;
    }
    if (a === "imapply" && imCheck) {
      try {
        await flush();
        await putData(imCheck.text, false);
        imCheck = null;
        imMsg = "";
        unlocked.clear();
        adopt(await apiFetch("/api/state"), "Imported: Atman now holds what the file says.");
      } catch (e) {
        fail(e);
      }
    }
  };
  /** The latest saved copy, with everything from this tab in it. */
  const savedState = async () => {
    for (let n = 0; (dirty || inflight) && n < 100; n++) {
      await flush();
      if (inflight) await new Promise((done) => setTimeout(done, 100));
      else if (dirty) break;
    }
    if (dirty || inflight) throw new Error("Your latest changes aren’t saved yet. Try again once they are.");
    const cur = await apiFetch("/api/state");
    if (!isState(cur.data)) throw new Error("Atman couldn’t read your saved system. Reload the page and try again.");
    return load(cur.data);
  };
  /** The saved system with the outline's bullets added, as a Your data file, and what to say about it. */
  const withOutline = async (bullets, active) => {
    const cur = await savedState();
    const r = addOutline(cur, bullets, { active, today: today(), week: addDays(7), newId: nid });
    return { text: JSON.stringify({ format: "atman", version: 2, system: r.state }), told: r };
  };
  const opmlNotes = (r) => {
    const n = (k, one, many) => (k ? [k === 1 ? "1 " + one : k + " " + many] : []);
    return [
      ...(r.layout ? [] : [`This outline isn’t laid out like Atman’s, so it goes to the ${W().name} Inbox.`]),
      ...n(r.skipped, "thing is already in Atman and is skipped.", "things are already in Atman and are skipped."),
      ...n(
        r.stillOpen,
        "of those is checked off in the file but still open in Atman, and stays open.",
        "of those are checked off in the file but still open in Atman, and stay open.",
      ),
      ...n(
        r.kept,
        "planning text differs from the file; Atman’s stays.",
        "planning texts differ from the file; Atman’s stay.",
      ),
      ...n(r.outside, "bullet outside the workspaces is left out.", "bullets outside the workspaces are left out."),
    ];
  };
  const opmlAct = async (a) => {
    const fail = (e) => {
      if (e instanceof SignedOutError) return signOut(e);
      opMsg = e.message;
      opCheck = null;
      render();
    };
    if (a === "opdl" || a === "opcopy") {
      const open = S.ws.filter((w) => !isLocked(w));
      const w = open.find((x) => x.id === opWs);
      if (!w && open.length < S.ws.length) return render();
      const { xml, long } = toOpml(S, { ws: w ? [w.id] : S.ws.map((x) => x.id), done: opDone });
      const note = long.length
        ? ` Yggdrasil takes at most 100,000 characters in a note, so it will refuse: ${long.join(", ")}.`
        : "";
      if (a === "opdl") {
        const slug = w
          ? w.name
              .toLowerCase()
              .replace(/[^\p{L}\p{N}]+/gu, "-")
              .replace(/^-|-$/g, "")
          : "";
        const name = `atman-${slug ? slug + "-" : ""}${today()}.opml`;
        download(xml, "text/x-opml", name);
        return exMsg(`Download started: ${name}.${note}`, "opMsg");
      }
      try {
        await navigator.clipboard.writeText(xml);
        exMsg("Copied." + note, "opMsg");
      } catch {
        exMsg("Copy was blocked here. Use Download instead.", "opMsg");
      }
      return;
    }
    if (a === "opcancel") {
      opCheck = null;
      opMsg = "";
      return render();
    }
    if (a === "opimport") {
      const f = $("#opFile")?.files?.[0];
      if (!f) return fail(new Error("Choose an OPML file first."));
      // "Clear it" would take what was imported along with the sample.
      if (S.sample) return fail(new Error("Clear the sample data first (below), then import."));
      try {
        const active = S.active;
        const bullets = parseOpml(await f.text());
        const { text, told } = await withOutline(bullets, active);
        opCheck = {
          name: f.name,
          bullets,
          active,
          notes: opmlNotes(told),
          summary: (await putData(text, true)).summary,
        };
        opMsg = "";
        render();
      } catch (e) {
        fail(e);
      }
      return;
    }
    if (a === "opapply" && opCheck) {
      try {
        // Added to the copy saved by now, which another tab may have changed since the preview.
        await putData((await withOutline(opCheck.bullets, opCheck.active)).text, false);
        opCheck = null;
        opMsg = "";
        adopt(await apiFetch("/api/state"), "Imported: what was new in the file is now in Atman.");
      } catch (e) {
        fail(e);
      }
    }
  };
  const importChecked = (check, cancel, apply, applyLabel) => {
    const rows = Object.entries(check.summary)
      .map(
        ([k, c]) =>
          `<tr><th scope="row">${esc(KIND_NAMES[k] || k)}</th><td>${c.added}</td><td>${c.changed}</td><td${c.deleted ? ' class="danger"' : ""}>${c.deleted}</td><td class="hint2">${c.unchanged}</td></tr>`,
      )
      .join("");
    const changes = Object.values(check.summary).some((c) => c.added + c.changed + c.deleted > 0);
    return `<p class="hint2">${esc(check.name)}</p>${(check.notes || []).map((t) => `<p class="hint2">${esc(t)}</p>`).join("")}<table class="counts"><thead><tr><th></th><th>Added</th><th>Changed</th><th>Deleted</th><th>Unchanged</th></tr></thead><tbody>${rows}</tbody></table>${
      changes
        ? `<div class="clbtns"><button class="btn ghost" data-act="${cancel}">Cancel</button><button class="btn" data-act="${apply}">${applyLabel}</button></div>`
        : `<p class="hint2">The file matches your data: nothing would change.</p><div class="clbtns"><button class="btn ghost" data-act="${cancel}">Close</button></div>`
    }`;
  };

  const opmlSection = (locked) => {
    const open = S.ws.filter((w) => !isLocked(w));
    // "All workspaces" only while none is locked.
    if (!open.some((w) => w.id === opWs)) opWs = locked.length ? S.active : "";
    const choices = [...(locked.length ? [] : [["", "All workspaces"]]), ...open.map((w) => [w.id, w.name])];
    return `<section class="np"><h2>As an outline, for Yggdrasil (OPML)</h2><p class="hint2">Your workspaces as an outline that Yggdrasil, Dynalist and other outliners open: lists, projects with their plans and actions, agendas, reference and horizons. Trash, PINs and review history aren’t in it, so keep the JSON file as your backup.</p><div class="oprow"><select data-act="opws" aria-label="Workspace to export">${opts(choices, opWs)}</select><label><input type="checkbox" data-act="opdone"${opDone ? " checked" : ""}> Include completed</label></div><div class="clbtns"><button class="btn" data-act="opdl">Download</button><button class="btn ghost" data-act="opcopy">Copy</button></div><p class="hint2" id="opMsg" role="status"></p>${
      opCheck
        ? importChecked(opCheck, "opcancel", "opapply", "Add to my data")
        : `<p class="hint2">Importing only adds: what you already have is skipped, and nothing is changed or deleted. An outline exported here goes back to its lists, with what you added in Yggdrasil; any other outline goes to the ${esc(W().name)} Inbox, one item for each top bullet with the rest in its note. You see the counts before anything is added.</p><div class="oprow"><input type="file" id="opFile" accept=".opml,.xml,text/x-opml,application/xml,text/xml" aria-label="OPML file"></div><div class="clbtns"><button class="btn ghost" data-act="opimport">Import OPML…</button></div>`
    }<p class="err" role="alert">${esc(opMsg)}</p></section>`;
  };

  // ---- Trash ---------------------------------------------------------------------------------
  // Deleting moves things here; only Empty trash or × in Trash deletes for good. A project goes
  // with its open actions (marked byProj), and comes back with them.
  let trArmed = false;
  const toTrash = (i) => {
    if (i.list !== "trash") {
      i.prev = i.list;
      i.list = "trash";
      i.trashed = today();
    }
  };
  const trashProject = (p) => {
    p.prevStatus = p.status;
    p.status = "trashed";
    p.trashed = today();
    S.items.forEach((i) => {
      if (i.proj === p.id && i.list !== "done" && i.list !== "trash") {
        toTrash(i);
        i.byProj = p.id;
      }
    });
  };
  const trAct = (a, b) => {
    if (a === "trempty") {
      if (!trArmed) {
        trArmed = true;
        return render();
      }
      trArmed = false;
      const ws = S.active;
      const gone = new Set(S.projects.filter((p) => p.ws === ws && p.status === "trashed").map((p) => p.id));
      return change("Trash emptied", () => {
        S.items = S.items.filter((i) => !(i.ws === ws && i.list === "trash"));
        S.projects = S.projects.filter((p) => !gone.has(p.id));
        S.refs = S.refs.filter((r) => !(r.ws === ws && r.trashed));
      });
    }
    const r = b.closest("[data-tk]"),
      k = r.dataset.tk,
      id = r.dataset.tid;
    trArmed = false;
    if (a === "trkill")
      return change("Deleted forever", () => {
        if (k === "i") S.items = S.items.filter((x) => x.id !== id);
        else if (k === "r") S.refs = S.refs.filter((x) => x.id !== id);
        else {
          S.items = S.items.filter((x) => x.byProj !== id);
          S.projects = S.projects.filter((x) => x.id !== id);
        }
      });
    if (a === "trrestore")
      return change("Restored", () => {
        if (k === "i") {
          const i = S.items.find((x) => x.id === id);
          i.list = i.prev && i.prev !== "trash" ? i.prev : "inbox";
          delete i.trashed;
          delete i.byProj;
          const p = proj(i.proj);
          if (p && p.status === "trashed") i.proj = "";
        } else if (k === "r") {
          delete S.refs.find((x) => x.id === id).trashed;
        } else {
          const p = proj(id);
          p.status = p.prevStatus && p.prevStatus !== "trashed" ? p.prevStatus : "active";
          delete p.trashed;
          S.items.forEach((i) => {
            if (i.byProj === id) {
              i.list = i.prev && i.prev !== "trash" ? i.prev : "next";
              delete i.trashed;
              delete i.byProj;
            }
          });
        }
      });
  };

  // ---- Statistics: cultivation points -------------------------------------------------------
  // The server scores each save (server/points.ts); GET /api/points gives each day's events by kind.
  // The drain is worked out here: each day the balance keeps 0.5^(1/30) of the day before, so half a
  // point is gone in 30 days. The page covers the whole account, not one workspace.
  const STAGES = [
    ["capture", "Capture"],
    ["clarify", "Clarify"],
    ["organize", "Organize"],
    ["reflect", "Reflect"],
    ["engage", "Engage"],
  ];
  const RANGES = [
    ["days", "4 weeks", "day"],
    ["weeks", "6 months", "week"],
    ["months", "Everything", "month"],
  ];
  const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  let PT = null,
    ptRange = "days",
    ptBusy = false,
    ptAt = 0,
    ptBins = [];
  const fmt = (n) => Math.round(n).toLocaleString("en-US");
  // Days as whole numbers, in UTC, so time zones and summer time never shift them.
  const dayNum = (d) => Math.round(Date.parse(d + "T00:00:00Z") / 864e5);
  const numDay = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  const isoWk = (d) => {
    const x = new Date(d + "T00:00:00Z");
    const dow = (x.getUTCDay() + 6) % 7;
    x.setUTCDate(x.getUTCDate() - dow + 3);
    const y = x.getUTCFullYear();
    return { y, w: Math.ceil(((x - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7), dow: dow + 1 };
  };
  const pad2 = (n) => String(n).padStart(2, "0");
  const weekName = (d) => {
    const k = isoWk(d);
    return k.y + "-W" + pad2(k.w);
  };
  // "2026-12-15 W51-2 Tue", with the week's year when it isn't the date's.
  const dayLong = (d) => {
    const k = isoWk(d);
    return `${d} ${k.y !== +d.slice(0, 4) ? k.y + "-" : ""}W${pad2(k.w)}-${k.dow} ${DOW[k.dow - 1]}`;
  };
  const loadPoints = async () => {
    if (ptBusy || signedOut) return;
    ptBusy = true;
    try {
      PT = await apiFetch("/api/points?day=" + today());
    } catch {
      PT = PT || { error: true };
    } finally {
      ptBusy = false;
      ptAt = Date.now();
    }
    if (S && W().view === "stats" && !isLocked(W())) render();
  };
  // Each day's points per stage, its counts per kind, and the hourglass balance at each day's end.
  const ptDays = () => {
    const T = dayNum(PT.today || today());
    const by = new Map();
    let first = T;
    for (const r of PT.days || []) {
      const d = dayNum(r.day);
      if (d > T) continue;
      first = Math.min(first, d);
      const o = by.get(d) || { pts: 0, st: {}, n: {} };
      o.pts += r.pts;
      o.st[r.stage] = (o.st[r.stage] || 0) + r.pts;
      o.n[r.kind] = (o.n[r.kind] || 0) + r.n;
      by.set(d, o);
    }
    const keep = Math.pow(0.5, 1 / (PT.halfLifeDays || 30));
    const bal = new Map();
    let b = 0;
    for (let d = first; d <= T; d++) {
      b = b * keep + ((by.get(d) || {}).pts || 0);
      bal.set(d, b);
    }
    return { T, first, by, bal: (d) => (d < first ? 0 : (bal.get(Math.min(d, T)) ?? 0)) };
  };
  // The chart's columns for the chosen range: each a span of days with its points per stage.
  const ptBinsFor = (P) => {
    const { T } = P;
    const spans = [];
    if (ptRange === "days") for (let d = T - 27; d <= T; d++) spans.push([d, d, numDay(d), dayLong(numDay(d))]);
    else if (ptRange === "weeks") {
      const mon = T - (isoWk(numDay(T)).dow - 1);
      for (let k = 25; k >= 0; k--) {
        const a = mon - 7 * k;
        spans.push([a, a + 6, weekName(numDay(a)), `${weekName(numDay(a))}, from ${numDay(a)}`]);
      }
    } else {
      // Months, from the first point's month, and at least six of them.
      const idx = (d) => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1;
      const last = idx(numDay(T));
      for (let k = Math.min(idx(numDay(P.first)), last - 5); k <= last; k++) {
        const name = `${Math.floor(k / 12)}-${pad2((k % 12) + 1)}`;
        const next = `${Math.floor((k + 1) / 12)}-${pad2(((k + 1) % 12) + 1)}`;
        spans.push([dayNum(name + "-01"), dayNum(next + "-01") - 1, name, name]);
      }
    }
    return spans.map(([a, z, label, tip]) => {
      const st = {};
      let pts = 0;
      for (let d = a; d <= Math.min(z, T); d++) {
        const o = P.by.get(d);
        if (!o) continue;
        pts += o.pts;
        for (const [k, v] of Object.entries(o.st)) st[k] = (st[k] || 0) + v;
      }
      return { a, z, label, tip, st, pts, bal: P.bal(Math.min(z, T)), future: a > T };
    });
  };
  // Four or five round steps from zero up past `high`.
  const ticks = (high) => {
    const rough = Math.max(high, 4) / 4;
    const p = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= rough);
    const out = [];
    for (let v = 0; v < high + step; v += step) out.push(v);
    return out;
  };
  // A column segment; only the top one of a stack has its far end rounded.
  const segPath = (x, yTop, yBottom, w, round) => {
    const h = yBottom - yTop;
    const r = round ? Math.min(4, h, w / 2) : 0;
    if (r <= 0) return `M${x},${yBottom}V${yTop}H${x + w}V${yBottom}Z`;
    return `M${x},${yBottom}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${yBottom}Z`;
  };
  // Two panels on one time axis: the hourglass above, the points earned per period below. Each has
  // its own scale, so there is never a second axis on one panel.
  const drawPoints = () => {
    const box = $("#ptChart");
    if (!box || !PT || PT.error) return;
    const P = ptDays();
    const bins = (ptBins = ptBinsFor(P));
    const W0 = Math.max(300, box.clientWidth);
    const L = 44,
      R = 12,
      top1 = 26,
      h1 = 120,
      top2 = top1 + h1 + 44,
      h2 = 150,
      H = top2 + h2 + 26;
    const pw = W0 - L - R,
      band = pw / bins.length,
      bw = Math.max(2, Math.min(36, band - 2)),
      cx = (i) => L + band * i + band / 2;
    const t1 = ticks(Math.max(...bins.map((b) => b.bal), 1)),
      max1 = t1[t1.length - 1],
      y1 = (v) => top1 + h1 - (v / max1) * h1;
    const t2 = ticks(Math.max(...bins.map((b) => b.pts), 1)),
      max2 = t2[t2.length - 1],
      y2 = (v) => top2 + h2 - (v / max2) * h2;
    const grid = (t, y) =>
      t
        .map(
          (v) =>
            `<line class="pt-grid" x1="${L}" x2="${W0 - R}" y1="${y(v)}" y2="${y(v)}"/><text class="pt-ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`,
        )
        .join("");
    const unit = RANGES.find((r) => r[0] === ptRange)[2];
    let s = `<text class="pt-title" x="${L}" y="${top1 - 12}">Cultivation points</text>`;
    s += `<text class="pt-title" x="${L}" y="${top2 - 12}">Points earned per ${unit}</text>`;
    s += grid(t1, y1) + grid(t2, y2);
    // Columns: the stages stacked from the baseline, a 2px gap between segments.
    bins.forEach((b, i) => {
      let base = y2(0);
      const parts = STAGES.filter(([k]) => b.st[k] > 0);
      parts.forEach(([k], j) => {
        const h = (b.st[k] / max2) * h2;
        const topY = base - h;
        const last = j === parts.length - 1;
        const bottom = j === 0 ? base : base - 1;
        const tY = last ? topY : topY + 1;
        if (bottom - tY > 0.5) s += `<path class="pt-${k}" d="${segPath(cx(i) - bw / 2, tY, bottom, bw, last)}"/>`;
        base = topY;
      });
    });
    // The hourglass: a 2px line, the latest value marked with a ringed dot.
    const live = bins.map((b, i) => [b, i]).filter(([b]) => !b.future);
    s += `<path class="pt-line" d="${live.map(([b, i], k) => (k ? "L" : "M") + cx(i).toFixed(1) + "," + y1(b.bal).toFixed(1)).join("")}"/>`;
    const [lb, li] = live[live.length - 1];
    s += `<circle class="pt-dot" cx="${cx(li)}" cy="${y1(lb.bal)}" r="4.5"/>`;
    // x labels, spaced so they never touch.
    const every = Math.max(1, Math.ceil(78 / band));
    bins.forEach((b, i) => {
      if ((bins.length - 1 - i) % every === 0)
        s += `<text class="pt-ax" x="${cx(i)}" y="${H - 6}" text-anchor="middle">${b.label}</text>`;
    });
    // Hover and focus: one target per period across both panels, bigger than its column.
    s += `<line class="pt-cross" id="ptCross" x1="0" x2="0" y1="${top1}" y2="${top2 + h2}"/>`;
    bins.forEach((b, i) => {
      s += `<rect class="pt-hit" data-bin="${i}" tabindex="0" x="${L + band * i}" y="${top1}" width="${band}" height="${top2 + h2 - top1}" aria-label="${b.tip}: ${fmt(b.pts)} points earned, ${fmt(b.bal)} cultivation"/>`;
    });
    box.innerHTML = `<svg viewBox="0 0 ${W0} ${H}" width="${W0}" height="${H}" role="img" aria-label="Cultivation points over time, and points earned per ${unit} by stage">${s}</svg><div class="pt-tip" id="ptTip" hidden></div>`;
  };
  const ptShow = (i) => {
    const b = ptBins[i],
      tip = $("#ptTip"),
      hit = document.querySelector(`.pt-hit[data-bin="${i}"]`),
      cross = $("#ptCross");
    if (!b || !tip || !hit) return;
    const x = +hit.getAttribute("x") + +hit.getAttribute("width") / 2;
    cross.setAttribute("x1", x);
    cross.setAttribute("x2", x);
    cross.classList.add("on");
    tip.innerHTML =
      `<div class="pt-tip-h">${esc(b.tip)}</div><div class="pt-tip-r"><b>${fmt(b.bal)}</b> cultivation</div><div class="pt-tip-r"><b>${fmt(b.pts)}</b> earned</div>` +
      STAGES.filter(([k]) => b.st[k] > 0)
        .reverse()
        .map(([k, l]) => `<div class="pt-tip-r"><i class="pt-key pt-${k}"></i><b>${fmt(b.st[k])}</b> ${l}</div>`)
        .join("");
    tip.hidden = false;
    const boxW = $("#ptChart").clientWidth;
    tip.style.left = Math.min(Math.max(0, x + 12), boxW - tip.offsetWidth) + "px";
    if (x + 12 + tip.offsetWidth > boxW) tip.style.left = Math.max(0, x - 12 - tip.offsetWidth) + "px";
  };
  const ptHide = () => {
    const tip = $("#ptTip");
    if (tip) tip.hidden = true;
    $("#ptCross")?.classList.remove("on");
  };
  document.addEventListener("pointerover", (e) => {
    const h = e.target.closest?.(".pt-hit");
    if (h) ptShow(+h.dataset.bin);
  });
  document.addEventListener("pointerout", (e) => {
    if (e.target.closest?.(".pt-hit") && !e.relatedTarget?.closest?.(".pt-hit")) ptHide();
  });
  document.addEventListener("focusin", (e) => {
    const h = e.target.closest?.(".pt-hit");
    if (h) ptShow(+h.dataset.bin);
  });
  document.addEventListener("focusout", (e) => {
    if (e.target.closest?.(".pt-hit")) ptHide();
  });
  let ptResize;
  window.addEventListener("resize", () => {
    clearTimeout(ptResize);
    ptResize = setTimeout(() => {
      if (S && W().view === "stats") drawPoints();
    }, 150);
  });
  const statsView = () => {
    if (!PT || Date.now() - ptAt > 30_000) loadPoints();
    if (!PT) return '<div class="empty">Counting…</div>';
    if (PT.error) return '<div class="empty">Couldn’t load your points. Try again in a moment.</div>';
    const P = ptDays();
    const sum = (from, to, f) => {
      let n = 0;
      for (let d = from; d <= to; d++) {
        const o = P.by.get(d);
        if (o) n += f(o);
      }
      return n;
    };
    const kind = (k) => (o) => o.n[k] || 0;
    const doneIn = (from, to) =>
      S.items.filter((i) => i.list === "done" && i.done && dayNum(i.done) >= from && dayNum(i.done) <= to).length;
    const T = P.T;
    const tiles = [
      ["Actions completed", (a, z) => doneIn(a, z)],
      ["Items captured", (a, z) => sum(a, z, kind("capture"))],
      ["Items clarified", (a, z) => sum(a, z, kind("clarify"))],
      ["Organizing steps", (a, z) => sum(a, z, kind("organize"))],
      ["Weekly reviews", (a, z) => sum(a, z, kind("review"))],
      ["Projects completed", (a, z) => sum(a, z, kind("project"))],
      ["Points earned", (a, z) => sum(a, z, (o) => o.pts)],
    ]
      .map(([l, f]) => {
        const now = f(T - 29, T),
          before = f(T - 59, T - 30),
          d = now - before;
        const delta = d > 0 ? `↑ ${fmt(d)} more than` : d < 0 ? `↓ ${fmt(-d)} fewer than` : "The same as";
        return `<div class="pt-tile"><span class="pt-tl">${l}</span><b>${fmt(now)}</b><span class="pt-td">${delta} the 30 days before (${fmt(before)})</span></div>`;
      })
      .join("");
    const week = sum(T - 6, T, (o) => o.pts);
    const started = (PT.days || []).length ? PT.days[0].day : "";
    const rows = () =>
      ptBins
        .filter((b) => !b.future)
        .map(
          (b) =>
            `<tr><th scope="row">${esc(b.tip)}</th><td>${fmt(b.bal)}</td>${STAGES.map(([k]) => `<td>${fmt(b.st[k] || 0)}</td>`).join("")}<td>${fmt(b.pts)}</td></tr>`,
        )
        .join("");
    ptBins = ptBinsFor(P);
    return `<div class="pt-hero"><b>${fmt(P.bal(T))}</b><span>cultivation points<br><span class="hint2">${week ? `+${fmt(week)} earned in the last 7 days` : "Nothing earned in the last 7 days: points drain slowly, and come back as you work the system"}</span></span></div>
      <div class="filters" role="group" aria-label="Time range">${RANGES.map(([k, l]) => `<button data-act="ptrange" data-v="${k}" class="${ptRange === k ? "on" : ""}" aria-pressed="${ptRange === k}">${l}</button>`).join("")}</div>
      <div class="pt-legend">${STAGES.map(([k, l]) => `<span><i class="pt-key box pt-${k}"></i>${l}</span>`).join("")}<span><i class="pt-key line"></i>Cultivation (half drains away in ${PT.halfLifeDays} days)</span></div>
      <div class="pt-chart" id="ptChart"></div>
      <details class="pt-table"><summary>Show the chart as a table</summary><table class="counts"><thead><tr><th></th><th>Cultivation</th>${STAGES.map(([, l]) => `<th>${l}</th>`).join("")}<th>Earned</th></tr></thead><tbody>${rows()}</tbody></table></details>
      <section class="np"><h2>The last 30 days</h2><p class="hint2">Against the 30 days before. Actions completed counts from the Done dates, so it goes back further than points.</p><div class="pt-tiles">${tiles}</div></section>
      <section class="np"><h2>How points are earned</h2><p class="hint2">${started ? `Counting since ${dayLong(started)}.` : "Points start counting with your next change."} They reward working the method, not being busy: nothing is taken away for a quiet day, and there are no streaks to break.</p>
      <ul class="pt-rules">
        <li><b>Capture</b> 1 point for each item added to an Inbox, up to 10 a day.</li>
        <li><b>Clarify</b> 2 for each item that leaves the Inbox, whatever you decide, up to 40 a day.</li>
        <li><b>Organize</b> 1 for giving an action a context or project, moving it between lists, planning a project, filing reference, adding agenda topics or horizons, up to 20 a day.</li>
        <li><b>Reflect</b> 60 for finishing a weekly review (each workspace once a week), 25 for reaching Inbox zero (each workspace once a day), 1 for each review step checked.</li>
        <li><b>Engage</b> 5 for each of the day’s first 5 completed actions, then 1 for the next 10. A completed project earns 10 plus 5 for each of its completed actions, up to 50.</li>
      </ul></section>`;
  };

  // ---- Workspace lock ------------------------------------------------------------------------
  // A PIN hides a workspace on screen. It is a privacy lock, not encryption: the system is still
  // one document on the server. Which workspaces are unlocked belongs to this tab; reloading
  // locks them again, and so do 10 minutes without a click or a key.
  const unlocked = new Set();
  let lockPanel = false,
    lockMsg = "",
    lastAct = Date.now();
  const LOCKSVG =
    '<svg class="lk" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  // The same hash as the artifact's, so a PIN set there still opens an imported workspace.
  const pinHash = async (salt, pin) => {
    try {
      const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pin));
      return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
    } catch {
      let h = 2166136261;
      for (const c of salt + ":" + pin) {
        h ^= c.charCodeAt(0);
        h = Math.imul(h, 16777619);
      }
      return "f" + (h >>> 0).toString(16);
    }
  };
  const newSalt = () =>
    [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const isLocked = (w) => !!(w && w.lock && !unlocked.has(w.id));
  const pv = (id) => (document.getElementById(id) || {}).value || "";
  const lockScreen = (w) =>
    `<div class="lockbox">${LOCKSVG}<h1>${esc(w.name)} is locked</h1><p class="lead">Enter the PIN to open this workspace. Capturing to its Inbox still works while it’s locked.</p><div class="pinrow"><input type="password" id="pinIn" inputmode="numeric" autocomplete="off" placeholder="PIN" aria-label="PIN"><button class="btn" data-act="unlock">Unlock</button></div><p class="err" role="alert">${esc(lockMsg)}</p></div>`;
  const lockPanelHtml = (w) =>
    `<section class="lockp"><div class="rh"><h2 class="m0">${LOCKSVG} Lock for ${esc(w.name)}</h2><button class="x" data-act="lockpanel" aria-label="Close">×</button></div>${
      w.lock
        ? `<p class="hint2">This workspace has a PIN. It locks when you click Lock now, reload the page, or after 10 minutes without activity.</p><div class="clbtns"><button class="btn" data-act="locknow">Lock now</button></div><div class="pinrow"><input type="password" id="pinCur" inputmode="numeric" autocomplete="off" placeholder="Current PIN" aria-label="Current PIN"><input type="password" id="pinNew" inputmode="numeric" autocomplete="off" placeholder="New PIN (optional)" aria-label="New PIN"><button class="btn ghost" data-act="pinchange">Change PIN</button><button class="btn ghost" data-act="pinremove">Remove PIN</button></div>`
        : `<p class="hint2">Set a PIN or code of at least 4 characters. This hides the workspace on screen; it is a privacy lock, not encryption.</p><div class="pinrow"><input type="password" id="pinNew" inputmode="numeric" autocomplete="off" placeholder="New PIN" aria-label="New PIN"><input type="password" id="pinNew2" inputmode="numeric" autocomplete="off" placeholder="Repeat PIN" aria-label="Repeat PIN"><button class="btn" data-act="pinset">Set PIN</button></div>`
    }<p class="err" role="alert">${esc(lockMsg)}</p></section>`;
  const lockAct = async (a) => {
    const w = W();
    const fail = (m) => {
      lockMsg = m;
      render();
      document.querySelector("#pinIn,#pinCur,#pinNew")?.focus();
    };
    if (a === "lockpanel") {
      lockPanel = !lockPanel;
      lockMsg = "";
      return render();
    }
    if (a === "locknow") {
      unlocked.delete(w.id);
      lockPanel = false;
      lockMsg = "";
      C = null;
      return render(1);
    }
    if (a === "unlock") {
      const ok = w.lock && (await pinHash(w.lock.salt, pv("pinIn"))) === w.lock.hash;
      if (!ok) return fail("Wrong PIN. Try again.");
      unlocked.add(w.id);
      lockMsg = "";
      return render(1);
    }
    if (a === "pinset") {
      const n = pv("pinNew");
      if (n.length < 4) return fail("Use at least 4 characters.");
      if (n !== pv("pinNew2")) return fail("The two PINs don’t match.");
      const salt = newSalt(),
        hash = await pinHash(salt, n);
      unlocked.add(w.id);
      lockPanel = false;
      lockMsg = "";
      return change("PIN set for " + w.name, () => {
        w.lock = { salt, hash };
      });
    }
    if (a === "pinchange" || a === "pinremove") {
      if (!w.lock || (await pinHash(w.lock.salt, pv("pinCur"))) !== w.lock.hash) return fail("Current PIN is wrong.");
      if (a === "pinremove") {
        lockPanel = false;
        lockMsg = "";
        return change("PIN removed from " + w.name, () => {
          w.lock = null;
        });
      }
      const n = pv("pinNew");
      if (n.length < 4) return fail("New PIN needs at least 4 characters.");
      const salt = newSalt(),
        hash = await pinHash(salt, n);
      lockPanel = false;
      lockMsg = "";
      return change("PIN changed", () => {
        w.lock = { salt, hash };
      });
    }
  };
  ["click", "keydown"].forEach((ev) =>
    document.addEventListener(
      ev,
      () => {
        lastAct = Date.now();
      },
      true,
    ),
  );
  setInterval(() => {
    if (!S || Date.now() - lastAct < 600000 || !unlocked.size) return;
    let hit = false;
    S.ws.forEach((w) => {
      if (w.lock && unlocked.delete(w.id)) hit = true;
    });
    if (hit && W().lock) {
      C = null;
      render(1);
    }
  }, 30000);

  const W = () => S.ws.find((w) => w.id === S.active);
  const mine = (a) => a.filter((x) => x.ws === S.active);
  const proj = (id) => S.projects.find((p) => p.id === id);
  const opts = (arr, sel, blank) =>
    (blank != null ? `<option value="">${esc(blank)}</option>` : "") +
    arr.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(l)}</option>`).join("");
  const projOpts = (sel) =>
    opts(
      mine(S.projects)
        .filter((p) => p.status === "active" || p.status === "someday")
        .map((p) => [p.id, p.title]),
      sel,
      "No project",
    );
  const ctxOpts = (sel) =>
    opts(
      W().ctx.map((c) => [c, c]),
      sel,
      "No context",
    );
  const moveOpts = (cur) =>
    `<option value="">Move to…</option>` +
    LISTS.filter((l) => l[0] !== cur)
      .map(([v, l]) => `<option value="${v}">${l}</option>`)
      .join("");
  const row = (i, extra = "") => {
    const p = proj(i.proj);
    const today_ = today();
    const meta = [
      W().view === "project" && i.list !== "next"
        ? `<span class="chip">${esc((LISTS.find((l) => l[0] === i.list) || [undefined, i.list])[1])}</span>`
        : "",
      i.ctx && W().view !== "next" ? `<span class="chip">${esc(i.ctx)}</span>` : "",
      p ? `<span class="chip ws">${esc(p.title)}</span>` : "",
      i.who ? `<span class="chip">${esc(i.who)} · since ${esc(i.date)}</span>` : "",
      i.list === "scheduled" && i.date
        ? `<span class="chip${i.date <= today_ ? " warn" : ""}">${i.date <= today_ ? "Due: " : ""}${esc(i.date)}</span>`
        : "",
    ].join("");
    return `<div class="row" data-id="${i.id}"><input type="checkbox" data-act="done" aria-label="Complete"><input class="t" data-act="title" value="${esc(i.title)}" aria-label="Title"><div class="meta">${meta}</div><button class="chip nb${i.note ? " has" : ""}" data-act="note" aria-expanded="${openNote === i.id}" title="${esc(i.note || "Add a note")}">${i.note ? "Note" : "+ Note"}</button>${extra}<select data-act="move" aria-label="Move">${moveOpts(i.list)}</select><button class="x" data-act="del" aria-label="Delete">×</button>${openNote === i.id ? `<textarea class="rnote" data-act="notetxt" rows="6" placeholder="Support material for this item. Keep the title as the reminder." aria-label="Note">${esc(i.note || "")}</textarea>` : ""}</div>`;
  };
  const list = (arr, extra) =>
    arr.length ? arr.map((i) => row(i, extra ? extra(i) : "")).join("") : '<div class="empty">Nothing here.</div>';
  const addForm = (list, fields = "") =>
    `<form class="add" data-add="${list}"><input name="t" placeholder="Add to ${esc(VIEWS.find((v) => v[0] === list)[1])}" autocomplete="off" aria-label="New item">${fields}<button class="btn">Add</button></form>`;
  const projAct = (a, b) => {
    const p = fixP(proj(W().proj));
    if (!p) return;
    if (a === "grpdel")
      return change("Component removed", () => {
        p.groups = p.groups.filter((g) => g !== b.dataset.v);
        p.bs.forEach((x) => {
          if (x.g === b.dataset.v) x.g = "";
        });
      });
    if (a === "supref" || a === "supdel") {
      const sp = p.support.find((x) => x.id === b.closest("[data-s]").dataset.s);
      return change(a === "supref" ? "Filed in Reference under " + p.title : "Deleted", () => {
        if (a === "supref") S.refs.push({ id: nid(), ws: p.ws, folder: p.title, title: sp.title, body: sp.body });
        p.support = p.support.filter((x) => x !== sp);
      });
    }
    const k = p.bs.findIndex((x) => x.id === b.closest("[data-b]").dataset.b);
    if (k < 0) return;
    const bb = p.bs[k];
    if (a === "bsdel") return change("Idea deleted", () => p.bs.splice(k, 1));
    if (a === "bsact")
      return change("Added to Next actions", () => {
        p.bs.splice(k, 1);
        S.items.push({
          id: nid(),
          ws: p.ws,
          list: "next",
          title: bb.t,
          ctx: "",
          proj: p.id,
          who: "",
          date: "",
          done: "",
        });
      });
    if (a === "bsmv") {
      const d = +b.dataset.v;
      let j = k + d;
      while (j >= 0 && j < p.bs.length && (p.bs[j].g || "") !== (bb.g || "")) j += d;
      if (j < 0 || j >= p.bs.length) return;
      change("", () => {
        [p.bs[k], p.bs[j]] = [p.bs[j], p.bs[k]];
      });
    }
  };
  let C = null;
  // Belong to this tab, not to the system: the item whose note is open, and the contexts panel.
  let openNote = null,
    ctxOpen = false;
  const inboxItems = () => mine(S.items).filter((i) => i.list === "inbox");
  // With more than one workspace, clarifying starts by asking whether the item belongs here.
  const firstStep = () => (S.ws.length > 1 ? "ws" : "act");
  const startClar = (id) => {
    const i = id ? S.items.find((x) => x.id === id) : inboxItems()[0];
    C = i ? { id: i.id, step: firstStep(), title: i.title, proj: "" } : null;
    render();
    focusClar();
  };
  const focusClar = () => {
    const f = document.querySelector("#clNa,#clProjName");
    if (f) {
      f.focus();
      f.select?.();
    } else document.querySelector(".clar .btn")?.focus();
  };
  const finish = (msg, fn) => {
    const cur = C.id;
    C = null;
    change(msg, () => {
      fn();
      const nx = inboxItems().find((x) => x.id !== cur);
      C = nx ? { id: nx.id, step: firstStep(), title: nx.title, proj: "" } : { step: "zero" };
    });
    focusClar();
  };
  const KB = (v, l, k, cls = "") =>
    `<button class="btn ${cls}" data-act="cl" data-v="${v}">${l}${k ? `<kbd>${k}</kbd>` : ""}</button>`;
  const clarPanel = () => {
    if (!C) return "";
    if (C.step === "zero")
      return `<div class="clar"><h2>Inbox zero</h2><p>Everything here has been clarified and organized.</p>${KB("close", "Close", "Esc", "ghost")}</div>`;
    const i = S.items.find((x) => x.id === C.id);
    if (!i || i.ws !== S.active || i.list !== "inbox") return "";
    const n = inboxItems().length;
    const head = `<div class="clhead"><span>Clarifying · ${n} left in Inbox</span><button class="x" data-act="cl" data-v="close" aria-label="Stop clarifying">×</button></div><div class="clitem">${esc(i.title)}</div><textarea id="clNote" class="clnote" rows="4" placeholder="Note (optional support material). The next action title below is still required." aria-label="Note">${esc(i.note || "")}</textarea>`;
    const back = C.step !== firstStep() ? `<button class="link" data-act="cl" data-v="back">← Back</button>` : "";
    const Q = (q, btns, more = "") =>
      `<div class="clar">${head}<h2>${q}</h2>${btns ? `<div class="clbtns">${btns}</div>` : ""}${more}${back}</div>`;
    if (C.step === "ws") {
      const others = S.ws.filter((w) => w.id !== S.active);
      return Q(
        `Does it belong in ${esc(W().name)}?`,
        KB("keepws", "Yes, keep it here", "Y") +
          others
            .map(
              (w) =>
                `<button class="btn ghost wsmv" data-act="cl" data-v="ws:${w.id}" data-c="${esc(w.color)}">No, move to ${esc(w.name)}${others.length === 1 ? "<kbd>N</kbd>" : ""}</button>`,
            )
            .join(""),
        "<p>It will wait in that workspace’s Inbox to be clarified there.</p>",
      );
    }
    if (C.step === "act") return Q("Is it actionable?", KB("yes", "Yes", "Y") + KB("no", "No", "N", "ghost"));
    if (C.step === "no") {
      const fs = [
        ...new Set(
          mine(S.refs)
            .filter((r) => !r.trashed)
            .map((r) => r.folder),
        ),
      ].sort();
      return Q(
        "Not actionable: trash it, incubate it, or file it.",
        KB("trash", "Trash", "T", "ghost") + KB("someday", "Someday/Maybe", "S", "ghost"),
        `<form class="add" data-add="cl-ref"><input name="folder" list="clFolders" placeholder="Reference folder" aria-label="Reference folder" class="f0-12"><textarea name="body" class="refb" rows="4" placeholder="Note (optional, multiple lines)" aria-label="Note"></textarea><button class="btn ghost">File as reference</button></form><datalist id="clFolders">${fs.map((f) => `<option value="${esc(f)}">`).join("")}</datalist>`,
      );
    }
    if (C.step === "multi")
      return Q(
        "Does it take more than one action to complete?",
        KB("proj", "Yes, it’s a project", "Y") + KB("single", "No, a single action", "N", "ghost"),
      );
    if (C.step === "proj") {
      const ps = mine(S.projects).filter((p) => p.status === "active");
      return Q(
        "Name the outcome, or add it to an existing project.",
        "",
        `<form class="add" data-add="cl-proj"><input id="clProjName" name="t" value="${esc(i.title)}" placeholder="Outcome, e.g. New website launched" aria-label="Project outcome" class="f1-18"><button class="btn">Create project</button></form>${ps.length ? `<form class="add" data-add="cl-exist"><select name="p" aria-label="Existing project" class="f1-14">${ps.map((p) => `<option value="${p.id}">${esc(p.title)}</option>`).join("")}</select><button class="btn ghost">Use existing project</button></form>` : ""}`,
      );
    }
    const pj = proj(C.proj);
    return Q(
      "What’s the very next physical action?",
      "",
      `<div class="clfield"><input id="clNa" value="${esc(C.proj ? "" : i.title)}" placeholder="Verb first, e.g. Call Ana about dates" aria-label="Next action"><select id="clProj" aria-label="Project">${projOpts(C.proj)}</select></div>${pj ? `<p class="meta">Project created: ${esc(pj.title)}. Planning it out comes in the project view.</p>` : ""}
  <div class="clgrid">
   <div class="clopt"><h3>Takes less than two minutes</h3><p>Do it now, then mark it done.</p>${KB("now", "Done it", "D")}</div>
   <div class="clopt"><h3>Someone else should do it</h3><input id="clWho" placeholder="Delegate to" aria-label="Delegate to">${KB("deleg", "Track in Waiting for", "", "ghost")}</div>
   <div class="clopt"><h3>I’ll do it, as soon as I can</h3><input type="hidden" id="clCtx" value="${esc(S.filter[S.active] || "")}"><div class="cxs" role="group" aria-label="Context">${["", ...W().ctx].map((c) => `<button type="button" class="cxc${c === (S.filter[S.active] || "") ? " on" : ""}" data-act="clcx" data-v="${esc(c)}" aria-pressed="${c === (S.filter[S.active] || "")}">${c ? esc(c) : "None"}</button>`).join("")}</div><input id="clCtxNew" placeholder="Or type a new context" aria-label="New context" autocomplete="off">${KB("next", "Add to Next actions", "Enter")}</div>
   <div class="clopt"><h3>Not before a certain day</h3>${dateField('id="clDate"')}${KB("sched", "Schedule it", "", "ghost")}</div>
   ${
     mine(S.agendas).length
       ? `<div class="clopt"><h3>Bring it up with someone</h3><select id="clAg" aria-label="Agenda">${mine(S.agendas)
           .map((g) => `<option value="${g.id}">${esc(g.name)}</option>`)
           .join("")}</select>${KB("agenda", "Add to agenda", "", "ghost")}</div>`
       : ""
   }
  </div>`,
    );
  };
  // Keeps what was typed in the Clarify note on the item before the panel moves on.
  const keepClNote = () => {
    const ci = S.items.find((x) => x.id === C?.id),
      cn = document.getElementById("clNote");
    if (ci && cn && (ci.note || "") !== cn.value.trim()) {
      ci.note = cn.value.trim();
      save();
    }
  };
  const clAct = (v) => {
    const val = (id) => (document.getElementById(id) || {}).value || "";
    keepClNote();
    if (v === "close") {
      C = null;
      return render();
    }
    if (v === "back") {
      C.step =
        { act: firstStep(), no: "act", multi: "act", proj: "multi", na: C.proj ? "proj" : "multi" }[C.step] ||
        firstStep();
      render();
      return focusClar();
    }
    const i = S.items.find((x) => x.id === C?.id);
    if (!i) return;
    const step = (s) => {
      C.step = s;
      render();
      focusClar();
    };
    if (v === "keepws") return step("act");
    if (v.startsWith("ws:")) {
      const to = S.ws.find((w) => w.id === v.slice(3));
      if (to)
        return finish("Moved to " + to.name + " Inbox", () => {
          i.ws = to.id;
          i.ctx = "";
          i.proj = "";
        });
      return;
    }
    if (v === "yes") return step("multi");
    if (v === "no") return step("no");
    if (v === "single") {
      C.proj = "";
      return step("na");
    }
    if (v === "proj") return step("proj");
    if (v === "trash") return finish("Moved to Trash", () => toTrash(i));
    if (v === "someday")
      return finish("Moved to Someday/Maybe", () => {
        i.list = "someday";
      });
    const t = val("clNa").trim();
    if (!t) {
      document.getElementById("clNa")?.focus();
      return;
    }
    const p = val("clProj"),
      // A context typed in "Or type a new context" wins over the chosen button, and joins the list.
      cx = normCtx(val("clCtxNew") || val("clCtx")),
      addCx = () => {
        if (cx && !W().ctx.includes(cx)) W().ctx.push(cx);
      };
    if (v === "now")
      return finish("Done. Two-minute rule applied", () =>
        Object.assign(i, { title: t, proj: p, list: "done", prev: "next", done: today() }),
      );
    if (v === "deleg") {
      const who = val("clWho").trim();
      if (!who) return document.getElementById("clWho").focus();
      return finish("Waiting for " + who, () =>
        Object.assign(i, { title: t, proj: p, list: "waiting", who, date: today() }),
      );
    }
    if (v === "next")
      return finish("Added to Next actions", () => {
        addCx();
        Object.assign(i, { title: t, proj: p, list: "next", ctx: cx });
      });
    if (v === "sched") {
      const typed = val("clDate").trim();
      const day = typed ? isoDay(typed) : addDays(1);
      if (!day) return badDate();
      return finish("Scheduled for " + day, () => {
        addCx();
        Object.assign(i, {
          title: t,
          proj: p,
          list: "scheduled",
          ctx: cx,
          date: day,
        });
      });
    }
    if (v === "agenda") {
      const g = S.agendas.find((x) => x.id === val("clAg"));
      if (g)
        return finish("Added to " + g.name, () => {
          g.items.push(t + (i.note ? " (" + i.note + ")" : ""));
          S.items = S.items.filter((x) => x !== i);
        });
    }
  };
  const CLK = {
    get ws() {
      const o = S.ws.filter((w) => w.id !== S.active);
      return o.length === 1 ? { y: "keepws", n: "ws:" + o[0].id } : { y: "keepws" };
    },
    act: { y: "yes", n: "no" },
    multi: { y: "proj", n: "single" },
    no: { t: "trash", s: "someday" },
    zero: {},
  };
  const V = {
    inbox: () => {
      const a = mine(S.items).filter((i) => i.list === "inbox");
      return (
        (C
          ? clarPanel()
          : a.length
            ? `<div class="clbtns mb12">${KB("start", "Clarify inbox, one item at a time", "P")}</div>`
            : "") +
        list(a, () => '<button class="btn ghost" data-act="clarify">Clarify</button>') +
        (a.length ? "" : '<div class="empty">Inbox zero. Nicely done.</div>') +
        addForm("inbox")
      );
    },
    next: () => {
      const a = mine(S.items).filter((i) => i.list === "next");
      const f = S.filter[S.active] || "";
      const cs = W().ctx;
      const chips = `<div class="filters">${["", ...cs].map((c) => `<button data-act="filter" data-v="${esc(c)}" class="${c === f ? "on" : ""}">${c ? esc(c) : "All contexts"} <span class="n">${c ? a.filter((i) => i.ctx === c).length : a.length}</span></button>`).join("")}</div>`;
      const groups = [...cs, ""]
        .filter((c) => !f || c === f)
        .map((c) => {
          const g = a.filter((i) => (i.ctx || "") === c);
          return g.length ? `<h2>${c ? esc(c) : "No context"} <small>${g.length}</small></h2>${list(g)}` : "";
        })
        .join("");
      const manage = `<details class="ctxm"${ctxOpen ? " open" : ""}><summary data-act="ctxtoggle">Manage contexts</summary><div class="ctxl">${cs
        .map(
          (c, k) =>
            `<div class="ctxr"><input value="${esc(c)}" data-act="ctxren" data-i="${k}" aria-label="Rename context"><span class="n">${a.filter((i) => i.ctx === c).length} actions</span><button class="x" data-act="ctxdel" data-i="${k}" aria-label="Delete context">×</button></div>`,
        )
        .join(
          "",
        )}</div><form class="add" data-add="ctx"><input name="t" placeholder="New context, e.g. @calls or @Ana" aria-label="New context" autocomplete="off"><button class="btn ghost">Add context</button></form><p class="hint2">Renaming updates every action in it. Deleting moves its actions to No context.</p></details>`;
      return (
        chips +
        manage +
        (groups || '<div class="empty">No next actions in this context.</div>') +
        addForm(
          "next",
          `<select name="ctx" aria-label="Context">${ctxOpts(f)}</select><select name="proj" aria-label="Project">${projOpts("")}</select>`,
        )
      );
    },
    waiting: () =>
      list(
        mine(S.items)
          .filter((i) => i.list === "waiting")
          .sort((a, b) => (a.date < b.date ? -1 : 1)),
      ) + addForm("waiting", '<input name="who" placeholder="Waiting on whom" aria-label="Who">'),
    scheduled: () =>
      list(
        mine(S.items)
          .filter((i) => i.list === "scheduled")
          .sort((a, b) => (a.date < b.date ? -1 : 1)),
        (i) => (i.date <= today() ? '<button class="btn ghost" data-act="activate">Move to Next</button>' : ""),
      ) + addForm("scheduled", dateField('name="date"')),
    someday: () => list(mine(S.items).filter((i) => i.list === "someday")) + addForm("someday"),
    projects: () => {
      const ps = mine(S.projects);
      const card = (p) => {
        const n = S.items.filter((i) => i.proj === p.id && i.list === "next").length;
        return `<div class="card"><h3><button class="link" data-act="openproj" data-v="${p.id}">${esc(p.title)}</button></h3><div class="meta">${p.status === "active" ? (n ? `<span class="chip">${n} next action${n > 1 ? "s" : ""}</span>` : '<span class="chip warn">No next action</span>') : ""}${p.area ? `<span class="chip ws">${esc(p.area)}</span>` : ""}${p.outcome ? `<span>${esc(p.outcome)}</span>` : ""}</div></div>`;
      };
      const sec = (st, t) => {
        const g = ps.filter((p) => p.status === st);
        return g.length
          ? `<h2>${t} <small>${g.length}</small></h2><div class="grid">${g.map(card).join("")}</div>`
          : "";
      };
      return (
        sec("active", "Active") +
        sec("someday", "Someday/Maybe") +
        sec("done", "Completed") +
        `<form class="add" data-add="project"><input name="t" placeholder="New project: name the outcome" aria-label="New project"><button class="btn">Add project</button></form>`
      );
    },
    project: () => {
      const p = proj(W().proj);
      if (!p) return V.projects();
      fixP(p);
      const a = S.items.filter((i) => i.proj === p.id && i.list !== "done" && i.list !== "trash");
      const na = a.filter((i) => i.list === "next").length;
      const areas = S.hz[S.active].areas;
      const T = (f, label, ph, rows = 3) =>
        `<label class="fl">${label}<textarea rows="${rows}" data-act="pf" data-f="${f}" placeholder="${esc(ph)}">${esc(p[f])}</textarea></label>`;
      const bsRow = (b) =>
        `<div class="row bs" data-b="${b.id}"><span class="t">${esc(b.t)}</span><select data-act="bsg" aria-label="Component">${opts(
          p.groups.map((g) => [g, g]),
          b.g,
          "Unsorted",
        )}</select><button class="x" data-act="bsmv" data-v="-1" aria-label="Move up">↑</button><button class="x" data-act="bsmv" data-v="1" aria-label="Move down">↓</button><button class="btn ghost sm" data-act="bsact">Make action</button><button class="x" data-act="bsdel" aria-label="Delete idea">×</button></div>`;
      const loose = p.bs.filter((b) => !b.g || !p.groups.includes(b.g));
      const planned = [p.purpose, p.outcome, p.bs.length, p.groups.length, na].filter(Boolean).length;
      return `<p><button class="link" data-act="go" data-v="projects">← All projects</button></p>
    <div class="pbar"><button class="btn ghost sm danger" data-act="ptrash" data-v="${p.id}">Delete project</button><select data-act="pf" data-f="status" aria-label="Status">${opts(
      [
        ["active", "Active"],
        ["someday", "Someday/Maybe"],
        ["done", "Completed"],
      ],
      p.status,
    )}</select><select data-act="pf" data-f="area" aria-label="Area of focus">${opts(
      areas.map((x) => [x, x]),
      p.area,
      "No area of focus",
    )}</select>${na ? `<span class="chip">${na} next action${na > 1 ? "s" : ""}</span>` : p.status === "active" ? '<span class="chip warn">No next action: this project is stalled</span>' : ""}<span class="chip ws">Natural planning ${planned} of 5</span></div>
    <div class="pgrid"><div>
      <section class="np"><h2>Purpose and principles</h2><p class="hint2">Why are you doing this? What standards or boundaries must it respect?</p>${T("purpose", "Purpose", "Why this matters", 2)}${T("principles", "Principles", "I would give others totally free rein on this as long as they…", 2)}</section>
      <section class="np"><h2>Outcome vision</h2><p class="hint2">See it done. What would wild success look, sound and feel like? This is the project’s name for its finish line.</p>${T("outcome", "Successful outcome", "What is true when this is complete?", 3)}</section>
      <section class="np"><h2>Brainstorming</h2><p class="hint2">Get every idea out. No judging, no order yet. Quantity, not quality.</p><form class="add" data-add="bs"><input name="t" placeholder="An idea, a question, a step, a worry" aria-label="New idea" autocomplete="off"><button class="btn">Add</button></form>${loose.length ? loose.map(bsRow).join("") : '<div class="empty">No unsorted ideas.</div>'}</section>
      <section class="np"><h2>Organizing</h2><p class="hint2">Group ideas into components, put them in sequence, decide what matters most. Use the selector on each idea to sort it.</p>${p.groups
        .map((g) => {
          const its = p.bs.filter((b) => b.g === g);
          return `<div class="grp"><h3>${esc(g)} <small>${its.length}</small><button class="x" data-act="grpdel" data-v="${esc(g)}" aria-label="Remove component">×</button></h3>${its.map(bsRow).join("") || '<div class="empty">Nothing in this component yet.</div>'}</div>`;
        })
        .join(
          "",
        )}<form class="add" data-add="grp"><input name="t" placeholder="Component or phase, e.g. Research" aria-label="New component"><button class="btn ghost">Add component</button></form></section>
    </div><aside>
      <section class="np"><h2>Next actions <small>${a.length}</small></h2><p class="hint2">What’s the next physical action? Make an idea an action, or add one here.</p>${list(a)}${addForm("next", `<select name="ctx" aria-label="Context">${ctxOpts("")}</select><input type="hidden" name="proj" value="${p.id}">`)}</section>
      <section class="np"><h2>Project support material <small>${p.support.length}</small></h2><p class="hint2">Notes and material that belong to this project only. When it’s done, file what’s worth keeping in Reference.</p>${p.support.map((s) => `<div class="card" data-s="${s.id}"><h3>${esc(s.title)}</h3><textarea rows="6" class="refb" data-act="supb" aria-label="Notes">${esc(s.body)}</textarea><div class="clbtns"><button class="btn ghost sm" data-act="supref">File in Reference</button><button class="btn ghost sm" data-act="supdel">Delete</button></div></div>`).join("")}<form class="add" data-add="sup"><input name="t" placeholder="Note, link, meeting minutes" aria-label="New support material"><button class="btn ghost">Add</button></form></section>
    </aside></div>`;
    },
    agendas: () =>
      `<div class="grid">${mine(S.agendas)
        .map(
          (g) =>
            `<div class="card" data-ag="${g.id}"><h3>${esc(g.name)}</h3>${g.items.map((t, k) => `<div class="row"><input type="checkbox" data-act="agdone" data-k="${k}" aria-label="Discussed"><span class="t">${esc(t)}</span></div>`).join("") || '<div class="empty">Nothing to discuss.</div>'}<form class="add" data-add="agitem"><input name="t" placeholder="Add topic" aria-label="New topic"><button class="btn">Add</button></form></div>`,
        )
        .join(
          "",
        )}</div><form class="add" data-add="agenda"><input name="t" placeholder="New person or meeting" aria-label="New agenda"><button class="btn">Add agenda</button></form>`,
    reference: () => {
      const r = mine(S.refs)
        .filter((r) => !r.trashed)
        .sort((a, b) => a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title));
      const fs = [...new Set(r.map((x) => x.folder))];
      return (
        fs
          .map(
            (f) =>
              `<h2>${esc(f)}</h2>${r
                .filter((x) => x.folder === f)
                .map(
                  (x) =>
                    `<div class="card" data-r="${x.id}"><h3 class="rh"><span>${esc(x.title)}</span><button class="x" data-act="refdel" aria-label="Delete reference">×</button></h3><textarea class="refb" data-act="refb" rows="8" aria-label="Reference note" placeholder="Write as much as you need. New lines are kept.">${esc(x.body)}</textarea></div>`,
                )
                .join("")}`,
          )
          .join("") +
        `<h2>File new reference</h2><form class="add" data-add="ref"><input name="folder" list="refFolders" placeholder="Folder" aria-label="Folder" class="f0-12"><input name="t" placeholder="Title" aria-label="Title" class="f1-16"><textarea name="body" class="refb" rows="8" placeholder="Note: multiple lines welcome" aria-label="Note"></textarea><button class="btn">File it</button></form><datalist id="refFolders">${fs.map((f) => `<option value="${esc(f)}">`).join("")}</datalist>`
      );
    },
    horizons: () => {
      const h = S.hz[S.active];
      const ps = mine(S.projects).filter((p) => p.status === "active");
      const na = mine(S.items).filter((i) => i.list === "next").length;
      const pl = (p) => `<button class="chip ws plink" data-act="openproj" data-v="${p.id}">${esc(p.title)}</button>`;
      const li = (key, t, k) =>
        `<li><span>${esc(t)}</span>${
          key === "areas"
            ? `<span class="meta">${
                ps
                  .filter((p) => p.area === t)
                  .map(pl)
                  .join("") || '<span class="chip">No active projects</span>'
              }</span>`
            : ""
        }<button class="x" data-act="hzdel" data-k="${key}" data-i="${k}" aria-label="Remove">×</button></li>`;
      const L = (alt, name, desc, key, body = "") =>
        `<div class="hz"><b>${alt}</b><div><h3>${name}</h3><p>${desc}</p>${key ? `<ul class="hzl">${h[key].map((t, k) => li(key, t, k)).join("")}</ul><form class="add" data-add="hz" data-k="${key}"><input name="t" placeholder="Add to ${name.toLowerCase()}" aria-label="Add to ${name}"><button class="btn ghost">Add</button></form>` : ""}${body}</div></div>`;
      const loose = ps.filter((p) => !h.areas.includes(p.area));
      return (
        `<div class="hz"><b>50,000</b><div><h3>Purpose and principles</h3><p>Why this workspace exists, and the values that guide it.</p><textarea data-act="purpose">${esc(h.purpose)}</textarea></div></div>` +
        L("40,000", "Vision", "Three to five years out: what does success look like?", "vision") +
        L("30,000", "Goals", "One to two years: objectives you want to reach.", "goals") +
        L(
          "20,000",
          "Areas of focus",
          "Roles and standards you maintain. Each should be served by projects when it needs attention.",
          "areas",
        ) +
        L(
          "10,000",
          "Projects",
          `${ps.length} active projects. Link each one to an area from its project page.`,
          "",
          loose.length ? `<p>Not linked to an area:</p><div class="meta">${loose.map(pl).join("")}</div>` : "",
        ) +
        L(
          "Runway",
          "Next actions",
          `${na} next actions across your contexts.`,
          "",
          `<button class="link" data-act="go" data-v="next">Open Next actions</button>`,
        )
      );
    },
    review: () => {
      const R = S.review[S.active] || (S.review[S.active] = { done: {}, last: "" });
      const it = mine(S.items);
      const ps = mine(S.projects);
      const ago = (d) => Math.round((new Date(today()) - new Date(d)) / 864e5);
      const inbox = it.filter((i) => i.list === "inbox").length;
      const stalled = ps.filter((p) => p.status === "active" && !it.some((i) => i.proj === p.id && i.list === "next"));
      const wait = it.filter((i) => i.list === "waiting").sort((a, b) => (a.date < b.date ? -1 : 1));
      const soon = it
        .filter((i) => i.list === "scheduled" && i.date <= addDays(14))
        .sort((a, b) => (a.date < b.date ? -1 : 1));
      const noted = it.filter((i) => i.note && i.list !== "done" && i.list !== "trash");
      const h = S.hz[S.active];
      const emptyAreas = h.areas.filter((a) => !ps.some((p) => p.status === "active" && p.area === a));
      const G = (v) =>
        `<button class="link" data-act="go" data-v="${v}">Open ${esc(VIEWS.find((x) => x[0] === v)[1])}</button>`;
      const pl = (p) => `<button class="chip ws plink" data-act="openproj" data-v="${p.id}">${esc(p.title)}</button>`;
      const RV = [
        [
          "Get clear",
          [
            [
              "collect",
              "Collect loose papers and materials",
              "Receipts, notes, business cards, anything in pockets and bags: into the Inbox.",
            ],
            [
              "inbox",
              "Get the Inbox to zero",
              inbox ? `${inbox} item${inbox > 1 ? "s" : ""} still to clarify. ${G("inbox")}` : "Inbox is empty.",
            ],
            [
              "head",
              "Empty your head",
              "Anything still on your mind? Press C and capture it: projects, actions, waiting-fors, someday ideas.",
            ],
          ],
        ],
        [
          "Get current",
          [
            [
              "next",
              "Review Next actions",
              `Mark off what’s done and note any further steps. ${it.filter((i) => i.list === "next").length} open. ${G("next")}`,
            ],
            [
              "calprev",
              "Review the past two weeks",
              "Look back at your calendar for leftover actions, follow-ups and reference.",
            ],
            [
              "calnext",
              "Review what’s coming up",
              soon.length
                ? `Due within two weeks: ${soon.map((i) => `<span class="chip">${esc(i.title)} · ${esc(i.date)}</span>`).join(" ")} ${G("scheduled")}`
                : `Nothing scheduled in the next two weeks. ${G("scheduled")}`,
            ],
            [
              "waiting",
              "Review Waiting for",
              wait.length
                ? wait
                    .map(
                      (i) =>
                        `<span class="chip${ago(i.date) >= 7 ? " warn" : ""}">${esc(i.who)}: ${esc(i.title)} · ${ago(i.date)} days</span>`,
                    )
                    .join(" ") + ` Chase anything overdue. ${G("waiting")}`
                : "Nothing outstanding.",
            ],
            [
              "projects",
              "Review Projects",
              stalled.length
                ? `Stalled, needs a next action: ${stalled.map(pl).join(" ")}`
                : "Every active project has a next action.",
            ],
            [
              "support",
              "Review project support material",
              "Skim each project’s notes for new actions, waiting-fors or ideas.",
            ],
            [
              "notes",
              "Review notes on open items",
              noted.length
                ? `Notes can hide commitments. Check each item still has the right title and list: ${noted.map((i) => `<span class="chip" title="${esc(i.note)}">${esc(i.title)}</span>`).join(" ")}`
                : "No open items carry notes.",
            ],
            ["agendas", "Review Agendas", `${mine(S.agendas).length} people and meetings. ${G("agendas")}`],
          ],
        ],
        [
          "Get creative",
          [
            [
              "someday",
              "Review Someday/Maybe",
              `Activate what now deserves attention, delete what no longer interests you. ${it.filter((i) => i.list === "someday").length} items, ${ps.filter((p) => p.status === "someday").length} projects. ${G("someday")}`,
            ],
            [
              "horizons",
              "Look up at your horizons",
              emptyAreas.length
                ? `Areas with no active project: ${emptyAreas.map((a) => `<span class="chip">${esc(a)}</span>`).join(" ")}. Is that fine for now? ${G("horizons")}`
                : `Every area of focus has an active project. ${G("horizons")}`,
            ],
            ["ideas", "Be creative and courageous", "Any new, wonderful, hare-brained ideas? Capture them now."],
          ],
        ],
      ];
      const all = RV.flatMap((g) => g[1]);
      const dn = all.filter((s) => R.done[s[0]]).length;
      return (
        `<div class="rvbar"><div class="meter"><i data-w="${Math.round((dn / all.length) * 100)}"></i></div><span><b>${dn} of ${all.length}</b> steps · ${R.last ? `last finished ${ago(R.last) === 0 ? "today" : ago(R.last) + " days ago"}` : "never finished in this workspace"}</span></div>` +
        RV.map(
          ([g, steps]) =>
            `<h2>${g}</h2>` +
            steps
              .map(
                ([k, t, d]) =>
                  `<label class="rv${R.done[k] ? " ok" : ""}"><input type="checkbox" data-act="rvstep" data-k="${k}"${R.done[k] ? " checked" : ""}><span><b>${t}</b><span class="rvd">${d}</span></span></label>`,
              )
              .join(""),
        ).join("") +
        `<div class="clbtns mt20"><button class="btn" data-act="rvfinish"${dn < all.length ? " disabled" : ""}>Finish weekly review</button><button class="btn ghost" data-act="rvclear">Clear checks</button></div>`
      );
    },
    done: () => {
      const a = mine(S.items)
        .filter((i) => i.list === "done")
        .sort((a, b) => (a.done < b.done ? 1 : -1));
      return a.length
        ? a
            .map(
              (i) =>
                `<div class="row" data-id="${i.id}"><span class="t strike">${esc(i.title)}</span><span class="meta">${esc(i.done)}</span><button class="btn ghost" data-act="restore">Restore</button></div>`,
            )
            .join("")
        : '<div class="empty">Nothing completed yet.</div>';
    },
    stats: () => statsView(),
    trash: () => {
      const it = mine(S.items).filter((i) => i.list === "trash" && !i.byProj),
        ps = mine(S.projects).filter((p) => p.status === "trashed"),
        rf = mine(S.refs).filter((r) => r.trashed);
      const n = it.length + ps.length + rf.length;
      const Row = (kind, id, title, meta) =>
        `<div class="row" data-tk="${kind}" data-tid="${id}"><span class="t">${esc(title)}</span><span class="meta">${meta}</span><button class="btn ghost sm" data-act="trrestore">Restore</button><button class="x" data-act="trkill" aria-label="Delete forever">×</button></div>`;
      return (
        (n
          ? `<div class="clbtns"><button class="btn ghost" data-act="trempty">${trArmed ? "Click again to delete " + n + " forever" : "Empty trash"}</button></div>`
          : '<div class="empty">Trash is empty.</div>') +
        (ps.length
          ? `<h2>Projects <small>${ps.length}</small></h2>` +
            ps
              .map((p) => {
                const k = S.items.filter((i) => i.byProj === p.id).length;
                return Row(
                  "p",
                  p.id,
                  p.title,
                  `<span class="chip">${k} action${k === 1 ? "" : "s"}, ${p.support.length} support note${p.support.length === 1 ? "" : "s"}</span><span class="chip">${esc(p.trashed || "")}</span>`,
                );
              })
              .join("")
          : "") +
        (it.length
          ? `<h2>Items <small>${it.length}</small></h2>` +
            it
              .map((i) =>
                Row(
                  "i",
                  i.id,
                  i.title,
                  `<span class="chip">from ${esc((VIEWS.find((v) => v[0] === i.prev) || [undefined, "Inbox"])[1])}</span><span class="chip">${esc(i.trashed || "")}</span>`,
                ),
              )
              .join("")
          : "") +
        (rf.length
          ? `<h2>Reference <small>${rf.length}</small></h2>` +
            rf.map((r) => Row("r", r.id, r.title, `<span class="chip">${esc(r.folder)}</span>`)).join("")
          : "")
      );
    },
    data: () => {
      const locked = S.ws.filter(isLocked);
      return `<section class="np"><h2>Everything, as JSON</h2><p class="hint2">Everything you keep in Atman as one JSON file you can read, edit with any tool and import again: every workspace, with its lists, projects, plans, reference, horizons, contexts and review history. Importing replaces your Atman data with the file: items are matched by their id, items without an id are added, and anything not in the file is deleted.</p>${
        locked.length
          ? `<p class="err">Unlock ${locked.map((w) => esc(w.name)).join(", ")} first. Locked workspaces can’t be exported.</p>`
          : `<div class="clbtns"><button class="btn" data-act="exdl">Download</button><button class="btn ghost" data-act="excopy">Copy</button></div><p class="hint2" id="exMsg" role="status"></p>`
      }${
        imCheck
          ? importChecked(imCheck, "imcancel", "imapply", "Replace my data")
          : `<p class="hint2">To import, choose a file saved here (or by the Atman GTD artifact), or paste its contents. You see what would change before anything does.</p><div class="pinrow start"><input type="file" id="imFile" accept=".json,application/json" aria-label="JSON file"></div><textarea id="imText" class="refb" rows="6" placeholder="Or paste exported JSON here" aria-label="JSON to import"></textarea><div class="clbtns"><button class="btn ghost" data-act="import">Import…</button></div>`
      }<p class="err" role="alert">${esc(imMsg)}</p></section>${opmlSection(locked)}`;
    },
  };
  const count = (v) => {
    if (v === "review") {
      const l = (S.review[S.active] || {}).last;
      return l ? Math.round((new Date(today()) - new Date(l)) / 864e5) + "d" : "new";
    }
    const it = mine(S.items);
    if (v === "trash")
      return (
        it.filter((i) => i.list === "trash" && !i.byProj).length +
          mine(S.projects).filter((p) => p.status === "trashed").length +
          mine(S.refs).filter((r) => r.trashed).length || ""
      );
    if (LISTS.some((l) => l[0] === v) || v === "done") return it.filter((i) => i.list === v).length;
    if (v === "projects") return mine(S.projects).filter((p) => p.status === "active").length;
    if (v === "agendas") return mine(S.agendas).reduce((n, g) => n + g.items.length, 0);
    if (v === "reference") return mine(S.refs).filter((r) => !r.trashed).length;
    return "";
  };
  let editingTab = null;
  const render = (restore) => {
    const w = W();
    const keep = $("#main").scrollTop;
    document.documentElement.style.setProperty("--ws", w.color);
    $("#tabs").innerHTML =
      S.ws
        .map(
          (x, k) =>
            `<button class="tab${x.id === S.active ? " on" : ""}" data-ws="${x.id}" title="Double-click to rename">${editingTab === x.id ? `<input id="tabEdit" value="${esc(x.name)}" aria-label="Workspace name">` : esc(x.name)}${x.lock ? LOCKSVG : ""}<kbd>${k + 1}</kbd></button>`,
        )
        .join("") +
      `<button class="tab" data-act="addws" aria-label="Add workspace">+</button><button class="tab lockt" data-act="lockpanel" aria-label="Workspace lock settings">${LOCKSVG}${w.lock ? "Lock" : "Set PIN"}</button>`;
    if (isLocked(w)) {
      C = null;
      lockPanel = false;
      $("#nav").innerHTML = "";
      $("#main").innerHTML = lockScreen(w);
      $("#main").scrollTop = 0;
      $("#pinIn")?.focus();
      return;
    }
    const v = w.view;
    $("#nav").innerHTML = VIEWS.map(
      ([id, l], k) =>
        (k === 5 || k === 8 ? "<hr>" : "") +
        `<button data-act="go" data-v="${id}" class="${v === id || (v === "project" && id === "projects") ? "on" : ""}"><span>${l}</span><span class="n">${count(id)}</span></button>`,
    ).join("");
    const title = v === "project" ? (proj(w.proj) || {}).title : VIEWS.find((x) => x[0] === v)[1];
    $("#main").innerHTML =
      (lockPanel ? lockPanelHtml(w) : "") +
      `<h1>${esc(title)}</h1><p class="lead">${v === "project" ? "Plan it the way your mind already does: why, what done looks like, ideas, structure, then the next action." : LEAD[v]}</p>${V[v]()}${S.sample ? '<p class="sample">This is sample data, to try the workflow. <button class="link" data-act="clearsample">Clear it</button> to start your own system.</p>' : ""}`;
    // The CSP allows no style attributes, so widths and colours are set from here.
    $("#main")
      .querySelectorAll("[data-w]")
      .forEach((i) => {
        i.style.width = i.dataset.w + "%";
      });
    $("#main")
      .querySelectorAll("[data-c]")
      .forEach((i) => {
        i.style.setProperty("--c", i.dataset.c);
      });
    if (v === "stats") drawPoints();
    $("#main").scrollTop = restore ? (w.scroll || {})[v] || 0 : keep;
    const te = $("#tabEdit");
    if (te) {
      te.focus();
      te.select();
    }
  };
  const go = (v) => {
    const w = W();
    w.scroll = w.scroll || {};
    w.scroll[w.view] = $("#main").scrollTop;
    w.view = v;
    save();
    render(1);
  };
  const switchWs = (id) => {
    if (!S.ws.some((w) => w.id === id) || id === S.active) return;
    const w = W();
    w.scroll = w.scroll || {};
    w.scroll[w.view] = $("#main").scrollTop;
    S.active = id;
    save();
    render(1);
  };
  const item = (el) => S.items.find((i) => i.id === el.closest("[data-id]")?.dataset.id);
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act],[data-ws]");
    if (!b) return;
    if (b.dataset.act === "retry") {
      e.preventDefault();
      banner("");
      return flush();
    }
    if (b.dataset.act === "reload") return location.reload();
    if (!S) return;
    if (b.dataset.ws && b.tagName === "BUTTON" && !e.target.closest("input")) return switchWs(b.dataset.ws);
    const a = b.dataset.act,
      i = item(b);
    if (a === "go") go(b.dataset.v);
    else if (a === "ptrange") {
      ptRange = b.dataset.v;
      render();
    } else if (a === "openproj") {
      W().proj = b.dataset.v;
      go("project");
    } else if (a === "filter") {
      S.filter[S.active] = b.dataset.v;
      save();
      render();
    } else if (a === "done" && i)
      change("Completed", () => {
        i.prev = i.list;
        i.list = "done";
        i.done = today();
      });
    else if (a === "del" && i) change("Moved to Trash", () => toTrash(i));
    else if (a === "restore" && i)
      change("", () => {
        i.list = i.prev || "next";
        i.done = "";
      });
    else if (a === "activate" && i)
      change("Moved to Next actions", () => {
        i.list = "next";
      });
    else if (a === "agdone") {
      const g = S.agendas.find((x) => x.id === b.closest("[data-ag]").dataset.ag);
      change("Discussed", () => g.items.splice(+b.dataset.k, 1));
    } else if (a === "ptrash") {
      const p = proj(b.dataset.v);
      if (p) {
        change("Project moved to Trash, with its actions", () => trashProject(p));
        go("projects");
      }
    } else if (["trrestore", "trkill", "trempty"].includes(a)) trAct(a, b);
    else if (["exdl", "excopy", "import", "imapply", "imcancel"].includes(a)) dataAct(a);
    else if (["opdl", "opcopy", "opimport", "opapply", "opcancel"].includes(a)) opmlAct(a);
    else if (["lockpanel", "locknow", "unlock", "pinset", "pinchange", "pinremove"].includes(a)) lockAct(a);
    else if (a === "cl" && b.dataset.v === "start") startClar();
    else if (a === "clcx") {
      // Picks the context for the action; the panel isn't redrawn, so what's typed stays.
      $("#clCtx").value = b.dataset.v;
      $("#clCtxNew").value = "";
      document.querySelectorAll(".cxc").forEach((x) => {
        const on = x === b;
        x.classList.toggle("on", on);
        x.setAttribute("aria-pressed", on);
      });
    } else if (a === "cl") clAct(b.dataset.v);
    else if (a === "clarify" && i) {
      if (W().view !== "inbox") go("inbox");
      startClar(i.id);
    } else if ((a && a.startsWith("bs") && a !== "bsg") || a === "grpdel" || a === "supref" || a === "supdel")
      projAct(a, b);
    else if (a === "note" && i) {
      openNote = openNote === i.id ? null : i.id;
      render();
      if (openNote) document.querySelector(".rnote")?.focus();
    } else if (a === "refdel") {
      const id = b.closest("[data-r]").dataset.r;
      change("Reference moved to Trash", () => {
        const r = S.refs.find((x) => x.id === id);
        if (r) r.trashed = today();
      });
    } else if (a === "ctxdel") {
      const w = W(),
        c = w.ctx[+b.dataset.i];
      change("Context " + c + " deleted", () => {
        w.ctx.splice(+b.dataset.i, 1);
        S.items.forEach((i) => {
          if (i.ws === w.id && i.ctx === c) i.ctx = "";
        });
        if (S.filter[w.id] === c) S.filter[w.id] = "";
      });
    } else if (a === "ctxtoggle") {
      e.preventDefault();
      ctxOpen = !ctxOpen;
      render();
    } else if (a === "hzdel") change("Removed", () => S.hz[S.active][b.dataset.k].splice(+b.dataset.i, 1));
    else if (a === "rvfinish")
      change("Weekly review done", () => {
        S.review[S.active] = { done: {}, last: today() };
      });
    else if (a === "rvclear")
      change("", () => {
        S.review[S.active].done = {};
      });
    else if (a === "clearsample") {
      if (
        confirm("Clear the sample data?\n\nAtman keeps the Work and Personal workspaces, empty, for your own system.")
      )
        change("Sample data cleared", () => {
          S = blank();
          C = null;
        });
    } else if (a === "addws")
      change("", () => {
        const id = nid();
        const cols = ["#0b8a6f", "#7a3fd1", "#b8860b", "#c2185b"];
        S.ws.push({
          id,
          name: "Workspace " + (S.ws.length + 1),
          color: cols[S.ws.length % 4],
          view: "inbox",
          ctx: ["@computer", "@calls", "@errands"],
          scroll: {},
        });
        S.hz[id] = { areas: [], goals: [], vision: [], purpose: "" };
        S.active = id;
        editingTab = id;
      });
  });
  document.addEventListener("dblclick", (e) => {
    if (!S) return;
    const b = e.target.closest("[data-ws]");
    if (b) {
      editingTab = b.dataset.ws;
      render();
    }
  });
  document.addEventListener("change", (e) => {
    if (!S) return;
    const t = e.target,
      a = t.dataset.act,
      i = item(t);
    if (t.id === "tabEdit") {
      const w = S.ws.find((x) => x.id === editingTab);
      editingTab = null;
      if (w && t.value.trim())
        change("", () => {
          w.name = t.value.trim();
        });
      else render();
      return;
    }
    // What to export belongs to this tab; the page isn't redrawn, so a chosen file stays.
    if (a === "opws") opWs = t.value;
    else if (a === "opdone") opDone = t.checked;
    else if (a === "title" && i)
      change("", () => {
        i.title = t.value;
      });
    else if (a === "move" && i && t.value)
      change("Moved to " + LISTS.find((l) => l[0] === t.value)[1], () => {
        i.list = t.value;
        if (t.value === "scheduled" && !i.date) i.date = addDays(7);
        if (t.value === "waiting") i.date = today();
      });
    else if (a === "refb" && t.closest("[data-r]")) {
      const r = S.refs.find((x) => x.id === t.closest("[data-r]").dataset.r);
      if (r)
        change("", () => {
          r.body = t.value;
        });
    } else if (a === "notetxt" && i)
      change("", () => {
        i.note = t.value.trim();
      });
    else if (a === "ctxren") {
      const w = W(),
        k = +t.dataset.i,
        old = w.ctx[k],
        nv = normCtx(t.value);
      if (!nv || nv === old || w.ctx.includes(nv)) return render();
      change("Renamed to " + nv, () => {
        w.ctx[k] = nv;
        S.items.forEach((i) => {
          if (i.ws === w.id && i.ctx === old) i.ctx = nv;
        });
        if (S.filter[w.id] === old) S.filter[w.id] = nv;
      });
    } else if (a === "rvstep")
      change("", () => {
        const R = S.review[S.active];
        R.done[t.dataset.k] = t.checked;
      });
    else if (a === "pf") {
      const p = fixP(proj(W().proj));
      change("", () => {
        p[t.dataset.f] = t.value;
      });
    } else if (a === "bsg") {
      const p = proj(W().proj),
        bb = p.bs.find((x) => x.id === t.closest("[data-b]").dataset.b);
      change("", () => {
        bb.g = t.value;
      });
    } else if (a === "supb") {
      const p = proj(W().proj),
        sp = p.support.find((x) => x.id === t.closest("[data-s]").dataset.s);
      change("", () => {
        sp.body = t.value;
      });
    } else if (a === "outcome")
      change("", () => {
        proj(t.dataset.id).outcome = t.value;
      });
    else if (a === "pstatus")
      change("", () => {
        proj(t.dataset.id).status = t.value;
      });
    else if (a === "purpose")
      change("", () => {
        S.hz[S.active].purpose = t.value;
      });
  });
  document.addEventListener("keydown", (e) => {
    if (!S) return;
    if (e.target.id === "tabEdit") {
      if (e.key === "Enter") e.target.blur();
      if (e.key === "Escape") {
        editingTab = null;
        render();
      }
      return;
    }
    if (e.target.id === "capNote" && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      $("#cap").requestSubmit();
      return;
    }
    if (e.key === "Enter" && /^pin/.test(e.target.id)) {
      e.preventDefault();
      lockAct(e.target.id === "pinIn" ? "unlock" : W().lock ? "pinchange" : "pinset");
      return;
    }
    // A locked workspace takes no shortcuts; typing in the capture box still works.
    if (isLocked(W()) && !/INPUT|TEXTAREA/.test(e.target.tagName) && !(e.ctrlKey || e.altKey || e.metaKey)) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if (C && W().view === "inbox" && document.querySelector(".clar")) {
      if (e.key === "Escape") {
        keepClNote();
        C = null;
        render();
        return;
      }
      if (e.key === "Enter" && ["clNa", "clCtxNew", "clProj"].includes(e.target.id)) {
        e.preventDefault();
        clAct("next");
        return;
      }
      if (e.key === "Enter" && e.target.id === "clWho") {
        e.preventDefault();
        clAct("deleg");
        return;
      }
      if (e.key === "Enter" && e.target.id === "clDate") {
        e.preventDefault();
        clAct("sched");
        return;
      }
      const k = !typing && !e.ctrlKey && !e.metaKey && !e.altKey && (CLK[C.step] || {})[e.key.toLowerCase()];
      if (k) {
        e.preventDefault();
        clAct(k);
        return;
      }
      if (!typing && e.key.toLowerCase() === "d" && C.step === "na") {
        e.preventDefault();
        clAct("now");
        return;
      }
    }
    if (!typing && !C && e.key.toLowerCase() === "p" && W().view === "inbox" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      startClar();
      return;
    }
    const m = /^Digit([1-9])$/.exec(e.code);
    if (m && (e.ctrlKey || e.altKey || e.metaKey)) {
      const w = S.ws[+m[1] - 1];
      if (w) {
        e.preventDefault();
        switchWs(w.id);
      }
      return;
    }
    if (e.key === "c" && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
      e.preventDefault();
      $("#capIn").focus();
    }
  });
  document.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!S) return;
    const f = e.target,
      d = Object.fromEntries(new FormData(f)),
      t = (d.t || "").trim();
    if (!t && f.dataset.add !== "cl-ref" && f.dataset.add !== "cl-exist") return;
    if (typeof d.date === "string" && d.date.trim()) {
      const day = isoDay(d.date);
      if (!day) return badDate();
      d.date = day;
    }
    if (f.id === "cap") {
      const note = (d.note || "").trim();
      $("#capIn").value = "";
      $("#capNote").value = "";
      $("#capNote").hidden = true;
      $("#capNoteBtn").setAttribute("aria-expanded", "false");
      change("Captured to " + W().name + " Inbox", () =>
        S.items.push({
          id: nid(),
          ws: S.active,
          list: "inbox",
          title: t,
          note,
          ctx: "",
          proj: "",
          who: "",
          date: "",
          done: "",
        }),
      );
    } else {
      const k = f.dataset.add;
      if (LISTS.some((l) => l[0] === k))
        change("", () =>
          S.items.push({
            id: nid(),
            ws: S.active,
            list: k,
            title: t,
            ctx: d.ctx || "",
            proj: d.proj || "",
            who: d.who || "",
            date: d.date || (k === "waiting" ? today() : ""),
            done: "",
          }),
        );
      else if (k === "project")
        change("", () => S.projects.push({ id: nid(), ws: S.active, title: t, outcome: "", status: "active" }));
      else if (k === "agenda") change("", () => S.agendas.push({ id: nid(), ws: S.active, name: t, items: [] }));
      else if (k === "agitem") {
        const g = S.agendas.find((x) => x.id === f.closest("[data-ag]").dataset.ag);
        change("", () => g.items.push(t));
      } else if (k === "ref")
        change("Filed", () =>
          S.refs.push({
            id: nid(),
            ws: S.active,
            folder: (d.folder || "").trim() || "General",
            title: t,
            body: d.body || "",
          }),
        );
      else if (k === "ctx") {
        const w = W(),
          nv = normCtx(t);
        if (!w.ctx.includes(nv)) change("Context " + nv + " added", () => w.ctx.push(nv));
      } else if (k === "bs" || k === "grp" || k === "sup") {
        const p = fixP(proj(W().proj));
        change("", () => {
          if (k === "bs") p.bs.push({ id: nid(), t, g: "" });
          else if (k === "grp") {
            if (!p.groups.includes(t)) p.groups.push(t);
          } else p.support.push({ id: nid(), title: t, body: "" });
        });
      } else if (k === "cl-exist") {
        keepClNote();
        C.proj = d.p;
        C.step = "na";
        render();
        focusClar();
        return;
      } else if (k === "cl-proj") {
        const i = S.items.find((x) => x.id === C.id);
        const id = nid();
        keepClNote();
        change("Project created", () => {
          // A note captured with the item becomes the new project's first support material.
          S.projects.push({
            id,
            ws: S.active,
            title: t,
            outcome: i ? i.title : "",
            status: "active",
            support: i && i.note ? [{ id: nid(), title: "Captured note: " + i.title, body: i.note }] : [],
          });
          if (i) i.note = "";
          C.proj = id;
          C.step = "na";
        });
        focusClar();
        return;
      } else if (k === "cl-ref") {
        const i = S.items.find((x) => x.id === C.id);
        if (i)
          finish("Filed under " + ((d.folder || "").trim() || "General"), () => {
            S.refs.push({
              id: nid(),
              ws: S.active,
              folder: (d.folder || "").trim() || "General",
              title: i.title,
              body: [document.getElementById("clNote")?.value.trim(), d.body].filter(Boolean).join("\n\n"),
            });
            S.items = S.items.filter((x) => x !== i);
          });
        return;
      } else if (k === "hz") change("", () => S.hz[S.active][f.dataset.k].push(t));
    }
    const ni = document.querySelector(f.id === "cap" ? "#capIn" : `form[data-add="${f.dataset.add}"] input[name=t]`);
    if (ni && f.id !== "cap") ni.focus();
  });
  $("#capNoteBtn").onclick = () => {
    const n = $("#capNote");
    n.hidden = !n.hidden;
    $("#capNoteBtn").setAttribute("aria-expanded", String(!n.hidden));
    (n.hidden ? $("#capIn") : n).focus();
  };
  $("#undo").onclick = () => {
    C = null;
    if (!hist.length) return;
    S = JSON.parse(hist.pop());
    save();
    render();
    $("#toast").classList.remove("on");
  };
  // ---- Start -------------------------------------------------------------------------------
  // A first visit gets the sample system, saved at once, with a footer link to clear it.
  const start = async () => {
    try {
      me = await fetchMe();
      const who = $("#who");
      $("#whoName").textContent = me.name;
      // The plan Heimdall has the user on, for showing only (an older Heimdall doesn't say).
      if (me.tierLabel) {
        $("#whoTier").textContent = me.tierLabel;
        $("#whoTier").hidden = false;
      }
      who.href = me.accountUrl;
      who.hidden = false;
      const cur = await apiFetch("/api/state");
      rev = cur.rev;
      if (isState(cur.data)) S = load(cur.data);
      else {
        S = load(seed());
        save();
      }
      $("header").hidden = false;
      render(1);
      pullMail();
    } catch (e) {
      if (e instanceof SignedOutError) return goToSignIn(e);
      $("#main").innerHTML =
        `<p class="loading">Atman couldn’t load your system: ${esc(e.message)}. <button class="link" data-act="reload">Try again</button></p>`;
    }
  };
  start();
  // The About box, opened by the app name as in every Axis module: Atman's version and Axis 2's.
  fetch("/versions.json")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((v) => {
      $("#verModule").textContent = v.module;
      $("#verSuite").textContent = v.suite;
      $("#verDev").hidden = !v.dev;
    })
    .catch(() => {
      $("#verModule").textContent = $("#verSuite").textContent = "unknown";
    });
}
