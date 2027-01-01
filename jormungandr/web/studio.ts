// The card studio, for admins: every card's definition, the prompt of each of its three pictures,
// and the pictures CivitAI makes from them or the admin uploads. Making one of those the card's picture changes the game
// for everyone: open games take it in the next time they come back into view.
//
// The forms are read when they are saved, never drawn again while they are being edited: the takes
// being made are polled and redrawn on their own, so a prompt being typed is never lost.
import "@fontsource/cinzel/600.css";
import "@fontsource/cinzel/800.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/400-italic.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "./style.css";
import "./studio.css";
import { downloadFile, type ImportResult } from "@axis2/data-exchange/browser";
import {
  ART_STAGES,
  ATTACKS,
  CardError,
  LIMITS,
  RAR,
  RARITIES,
  RORD,
  ROLES,
  SKILL_KINDS,
  SKILL_STATS,
  TARGETS,
  WORDS,
  readCardDef,
  skillMeta,
  skillText,
  stats,
  type CardDef,
  type CardView,
  type Role,
  type Skill,
  type SkillKind,
} from "../shared/rules.ts";
import {
  PICTURE,
  PROMPT_LIMITS,
  SAMPLERS,
  readPrompt,
  wrongShape,
  type PromptDef,
  type StudioSettings,
  type Take,
} from "../shared/studio.ts";
import { DEF, esc, frontH, setCards } from "./cards.ts";
import { fillIcons, icon } from "./icons.ts";
import { api, loadCards, type Me } from "./net.ts";

interface StudioData {
  hasKey: boolean;
  settings: StudioSettings;
  prompts: Record<string, (PromptDef | null)[]>;
  takes: Take[];
}

type Panel = { kind: "card"; id: string } | { kind: "new" } | { kind: "settings" } | { kind: "set" } | { kind: "none" };

interface ImportState {
  name: string;
  text: string;
  result?: ImportResult;
  error?: string;
  busy?: boolean;
}

const STAGE_NAMES = ["Base", "+1", "+2"];
const ROLE_NAMES: Record<Role, string> = {
  bal: "Balanced",
  str: "Striker",
  tank: "Tank",
  sup: "Support",
  aoe: "Area attacker",
};
const KIND_NAMES: Record<SkillKind, string> = {
  buff: "Raises a stat",
  debuff: "Lowers a stat",
  heal: "Heals",
  chanceUp: "Raises skill chance",
  chanceDown: "Lowers skill chance",
  revive: "Revives",
};

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const fmt = (n: number) => n.toLocaleString("en-US");
const pad = (n: number) => String(n).padStart(2, "0");
/** An ISO time as the reader's local date and time: 2026-12-15 14:30. */
const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

let cards: CardView[] = [];
let data: StudioData;
let panel: Panel = { kind: "none" };
let filter = "";
let importing: ImportState | null = null;
/** What CivitAI said a picture of a card's stage costs, by "card:stage". */
const costs = new Map<string, string>();
let pollTimer: ReturnType<typeof setTimeout> | null = null;

// ---- Small things ----------------------------------------------------------------------------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(t: string) {
  const el = $("#toast")!;
  el.textContent = t;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3200);
}

const options = (list: readonly (readonly [string, string])[], current: string) =>
  list
    .map(([v, label]) => `<option value="${esc(v)}"${v === current ? " selected" : ""}>${esc(label)}</option>`)
    .join("");

/** True when a form on the page has changes that aren't saved. */
const unsaved = () => !!document.querySelector("form[data-dirty]");

function leaveOk(): boolean {
  return !unsaved() || confirm("This card has changes that aren't saved. Leave them?");
}

async function reloadCards() {
  const list = await loadCards();
  if (list) {
    cards = list.cards;
    setCards(cards);
  }
}

async function reloadStudio(): Promise<boolean> {
  const out = await api<StudioData>("GET", "/studio");
  if (out.status !== 200) {
    toast(out.data.error ?? "The studio couldn't be loaded");
    return false;
  }
  data = out.data;
  return true;
}

// ---- The card list ---------------------------------------------------------------------------

function listH(): string {
  const f = filter.trim().toLowerCase();
  const shown = cards.filter((c) => !f || c.name.toLowerCase().includes(f) || c.id.includes(f));
  const groups = RORD.map((r) => {
    const list = shown.filter((c) => c.r === r);
    if (!list.length) return "";
    return `<h3 class="st-group"><span class="dot" style="background:${RAR[r].c}"></span>${r} · ${RAR[r].n}</h3>${list
      .map((c) => {
        const prompts = data.prompts[c.id] ?? [];
        const dots = [0, 1, 2]
          .map(
            (k) =>
              `<i class="${c.art[k] ? "on" : prompts[k] ? "half" : ""}" title="${STAGE_NAMES[k]}: ${
                c.art[k] ? "has a picture" : prompts[k] ? "has a prompt" : "nothing yet"
              }"></i>`,
          )
          .join("");
        const current = panel.kind === "card" && panel.id === c.id;
        return `<button class="st-item" data-act="pick" data-id="${esc(c.id)}"${current ? ' aria-current="true"' : ""}>
            <span class="st-name">${esc(c.name)}${c.retired ? ' <span class="st-out">out of the game</span>' : ""}</span>
            <span class="st-dots" aria-hidden="true">${dots}</span></button>`;
      })
      .join("")}`;
  }).join("");
  return groups || '<p class="muted">No card matches.</p>';
}

// ---- A card's definition ---------------------------------------------------------------------

const EMPTY: CardDef = { id: "", name: "", r: "R", role: "bal", g: "w", k: "h", a: "left", tag: "", lore: "", sk: [] };
const NEW_SKILL: Skill = {
  n: "",
  w: "moderately",
  k: "buff",
  s: "atk",
  t: "self",
  when: "start",
  dur: 0,
  once: false,
};

function skillRowH(s: Skill, i: number): string {
  return `<fieldset class="st-skill" data-i="${i}"><legend>Skill ${i + 1}</legend>
  <label class="st-f wide"><span>Name</span><input name="sk.n" value="${esc(s.n)}" maxlength="${LIMITS.skillName}" required></label>
  <label class="st-f"><span>Does</span><select name="sk.k">${options(
    SKILL_KINDS.map((k) => [k, KIND_NAMES[k]] as const),
    s.k,
  )}</select></label>
  <label class="st-f"><span>How much</span><select name="sk.w">${options(
    Object.entries(WORDS).map(([w, p]) => [w, `${cap(w)} (${p}%)`] as const),
    s.w,
  )}</select></label>
  <label class="st-f"><span>Stat</span><select name="sk.s">${options(
    SKILL_STATS.map((x) => [x, x ? x.toUpperCase() : "None (chance, heal, revive)"] as const),
    s.s,
  )}</select></label>
  <label class="st-f wide"><span>On</span><select name="sk.t">${options(
    Object.entries(TARGETS).map(([t, label]) => [t, cap(label)] as const),
    s.t,
  )}</select></label>
  <label class="st-f"><span>When</span><select name="sk.when">${options(
    [
      ["start", "Start of battle"],
      ["every", "Every turn"],
    ],
    s.when,
  )}</select></label>
  <label class="st-f"><span>Turns (0: whole battle)</span><input name="sk.dur" type="number" min="0" max="${LIMITS.duration}" value="${s.dur}"></label>
  <label class="st-check"><input name="sk.once" type="checkbox"${s.once ? " checked" : ""}> Once per battle</label>
  <button type="button" class="btn sm" data-act="skillDel" data-i="${i}">${icon("trash")}Remove</button>
  </fieldset>`;
}

function cardFormH(d: CardDef, isNew: boolean): string {
  return `<form id="cardForm" class="st-form" autocomplete="off">
  <div class="st-grid">
    ${
      isNew
        ? `<label class="st-f"><span>Id: letters, digits and dashes; never changes</span><input name="id" value="${esc(d.id)}" maxlength="40" pattern="[a-z0-9][a-z0-9\\-]*" required></label>`
        : ""
    }
    <label class="st-f wide"><span>Name</span><input name="name" value="${esc(d.name)}" maxlength="${LIMITS.name}" required></label>
    <label class="st-f wide"><span>Line under the name</span><input name="tag" value="${esc(d.tag)}" maxlength="${LIMITS.tag}"></label>
    <label class="st-f"><span>Rarity</span><select name="r">${options(
      RARITIES.map((r) => [r, `${r} · ${RAR[r].n}`] as const),
      d.r,
    )}</select></label>
    <label class="st-f"><span>Role</span><select name="role">${options(
      ROLES.map((r) => [r, ROLE_NAMES[r]] as const),
      d.role,
    )}</select></label>
    <label class="st-f wide"><span>Attacks</span><select name="a">${options(Object.entries(ATTACKS), d.a)}</select></label>
    <label class="st-f"><span>Gender</span><select name="g">${options(
      [
        ["w", "Woman"],
        ["m", "Man"],
        ["", "Neither"],
      ],
      d.g,
    )}</select></label>
    <label class="st-f"><span>Kind</span><select name="k">${options(
      [
        ["h", "Human"],
        ["m", "Monster"],
      ],
      d.k,
    )}</select></label>
    <label class="st-f full"><span>Lore</span><textarea name="lore" rows="3" maxlength="${LIMITS.lore}">${esc(d.lore)}</textarea></label>
  </div>
  <div id="skills">${d.sk.map(skillRowH).join("")}</div>
  <div class="acts">
    ${d.sk.length < LIMITS.skills ? `<button type="button" class="btn sm" data-act="skillAdd">${icon("plus")}Add a skill</button>` : ""}
  </div>
  <div class="st-prev" id="cardPrev">${previewH(d)}</div>
  <div class="acts"><button class="btn pri" type="submit">${icon("device-floppy")}${isNew ? "Make the card" : "Save the card"}</button>
  ${isNew ? '<span class="muted">A new card stays out of the game until you put it in.</span>' : ""}</div>
  </form>`;
}

/** What the form says, as a card definition to check: everything as typed. */
function formCard(form: HTMLFormElement, id: string): Record<string, unknown> {
  const v = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "";
  const sk = [...form.querySelectorAll<HTMLFieldSetElement>(".st-skill")].map((f) => {
    const q = (name: string) => f.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    return {
      n: q("sk.n").value,
      w: q("sk.w").value,
      k: q("sk.k").value,
      s: q("sk.s").value,
      t: q("sk.t").value,
      when: q("sk.when").value,
      dur: Number(q("sk.dur").value),
      once: q("sk.once").checked,
    };
  });
  return {
    id: id || v("id"),
    name: v("name"),
    tag: v("tag"),
    r: v("r"),
    role: v("role"),
    a: v("a"),
    g: v("g"),
    k: v("k"),
    lore: v("lore"),
    sk,
  };
}

/** The card's numbers and skills as the game will show them, or what is wrong with it. */
function previewH(d: CardDef): string {
  const [a0, d0, h0] = stats(d, 0, 0);
  const [a9, d9, h9] = stats(d, 9, 4);
  const skills = d.sk.length
    ? `<ul>${d.sk.map((s) => `<li><b>${esc(s.n || "(no name)")}</b>: ${esc(skillText(s))} <span class="muted">${esc(skillMeta(s))}</span></li>`).join("")}</ul>`
    : '<p class="muted">No skills.</p>';
  return `<p><b>Base, 0★:</b> ATK ${fmt(a0)} · DEF ${fmt(d0)} · HP ${fmt(h0)} &nbsp; <b>+4, 9★:</b> ATK ${fmt(a9)} · DEF ${fmt(d9)} · HP ${fmt(h9)}${d.sk.length >= 3 ? ' <span class="muted">(5% less for three skills)</span>' : ""}</p>${skills}`;
}

function checkForm(form: HTMLFormElement, id: string): CardDef | string {
  try {
    return readCardDef(formCard(form, id), "card");
  } catch (err) {
    if (err instanceof CardError) return err.message;
    throw err;
  }
}

// ---- A card's pictures -----------------------------------------------------------------------

/** When a take was made, and from which seed or file. */
const madeH = (t: Take) =>
  `${when(t.createdAt)} · ${t.uploaded === null ? `seed ${t.seed}` : `uploaded${t.uploaded ? ` from ${esc(t.uploaded)}` : ""}`}`;

function takeH(t: Take): string {
  const meta = `<span class="muted st-made">${madeH(t)}</span>`;
  if (t.status === "working") {
    return `<div class="st-take working"><div class="st-thumb">${icon("loader-2", "animation:spin 1s linear infinite")}<span>Being made…</span></div>${meta}</div>`;
  }
  if (t.status === "failed") {
    return `<div class="st-take failed"><div class="st-thumb"><span class="err">${esc(t.error ?? "Failed")}</span></div>${meta}
      <div class="acts"><button class="btn sm" data-act="takeDel" data-take="${t.id}">${icon("trash")}Throw away</button></div></div>`;
  }
  return `<div class="st-take${t.usedAt ? " used" : ""}"><button class="st-thumb" data-act="takeView" data-take="${t.id}" aria-label="Look at it closely"><img src="${esc(t.url)}" alt="" loading="lazy"></button>${meta}
    ${t.usedAt ? `<span class="st-used">${icon("check")}Used ${when(t.usedAt)}</span>` : ""}
    <div class="acts"><button class="btn sm pri" data-act="takeUse" data-take="${t.id}">${icon("check")}Use</button><button class="btn sm" data-act="takeDel" data-take="${t.id}" aria-label="Throw away">${icon("trash")}</button></div></div>`;
}

function takesH(card: string, stage: number): string {
  const list = data.takes.filter((t) => t.card === card && t.stage === stage);
  return list.length ? list.map(takeH).join("") : '<p class="muted">No pictures yet.</p>';
}

/** The card as players see it at a stage, and which picture that is. */
function stagePrevH(c: CardView, k: number): string {
  const shows = c.art[k]
    ? "its own picture"
    : c.art.slice(0, k).some(Boolean)
      ? `the ${STAGE_NAMES[c.art.slice(0, k).findLastIndex(Boolean)]} picture`
      : "a drawing, until it gets a picture";
  return `${frontH({ id: c.id, s: 0, e: k })}<p class="note">Players see ${shows}.</p>`;
}

function stagePanelH(c: CardView, k: number): string {
  const p = data.prompts[c.id]?.[k] ?? null;
  const cost = costs.get(`${c.id}:${k}`);
  const canMake = data.hasKey && !!data.settings.model;
  return `<section class="panel st-stage" id="stage-${k}">
  <div class="ph"><h2>${STAGE_NAMES[k]} picture</h2><span class="muted">${k === 0 ? "Shown at base" : k === 1 ? "Shown at +1" : "Shown at +2, +3 and +4"}</span></div>
  <div class="st-row">
    <div class="st-cardprev" id="prev-${k}">${stagePrevH(c, k)}</div>
    <form class="st-form st-prompt" data-stage="${k}" autocomplete="off">
      <div class="st-grid">
        <label class="st-f wide"><span>Title</span><input name="title" value="${esc(p?.title ?? "")}" maxlength="${PROMPT_LIMITS.title}"></label>
        <label class="st-f full"><span>What it shows</span><input name="note" value="${esc(p?.note ?? "")}" maxlength="${PROMPT_LIMITS.note}"></label>
        <label class="st-f full"><span>Prompt</span><textarea name="prompt" rows="7" maxlength="${PROMPT_LIMITS.prompt}">${esc(p?.prompt ?? "")}</textarea></label>
        <label class="st-f full"><span>Negative prompt</span><textarea name="negative" rows="3" maxlength="${PROMPT_LIMITS.negative}">${esc(p?.negative ?? "")}</textarea></label>
      </div>
      <div class="acts">
        <button class="btn" type="submit">${icon("device-floppy")}Save the prompt</button>
        <button class="btn pri" type="button" data-act="generate" data-stage="${k}"${canMake ? "" : " disabled"}>${icon("wand")}Make a picture</button>
        ${canMake ? `<button class="btn sm" type="button" data-act="cost" data-stage="${k}">${cost ?? "What does it cost?"}</button>` : `<span class="muted">${data.hasKey ? "Choose the checkpoint in Settings first." : "No CivitAI key: see Settings."}</span>`}
      </div>
    </form>
  </div>
  <div class="acts">
    <label class="btn">${icon("upload")}Upload a picture…<input type="file" class="st-upload" data-stage="${k}" accept="image/jpeg,image/png,image/webp" hidden></label>
    <span class="muted">JPEG, PNG or WebP up to 20 MB, ${PICTURE.width} × ${PICTURE.height} or larger or smaller in the same proportions.</span>
  </div>
  <div class="st-takes" id="takes-${k}">${takesH(c.id, k)}</div>
  </section>`;
}

// ---- Panels ----------------------------------------------------------------------------------

function cardPanelH(id: string): string {
  const c = DEF.get(id);
  if (!c) return '<p class="muted">That card is gone.</p>';
  return `<section class="panel">
    <div class="ph"><h2>${esc(c.name)}</h2><div class="acts">
      <code>${esc(c.id)}</code>
      <button class="btn sm${c.retired ? " pri" : ""}" data-act="inGame">${c.retired ? `${icon("sparkles")}Put it in the game` : `${icon("eye-off")}Take it out of the game`}</button>
    </div></div>
    <p class="muted">${
      c.retired
        ? "Out of the game: never pulled or met in battle. Whoever already owns it keeps it."
        : "In the game: pulled in summons and met in battle."
    }</p>
    ${cardFormH(c, false)}
  </section>
  ${[0, 1, 2].map((k) => stagePanelH(c, k)).join("")}`;
}

function settingsH(): string {
  const s = data.settings;
  return `<section class="panel"><div class="ph"><h2>Settings</h2></div>
  <p>${
    data.hasKey
      ? `${icon("check")} There is a CivitAI key, so the studio makes pictures.`
      : '<span class="err">There is no CivitAI key, so the studio makes no pictures.</span> On the server, put the key in <code>/etc/axis2/jormungandr-civitai.key</code> and restart Jörmungandr (see its README); in development, <code>CIVITAI_API_KEY</code> in <code>data/secret.env</code>.'
  }</p>
  <h3>Checkpoint</h3>
  <p>${s.model ? `<b>${esc(s.modelName)}</b> <code>${esc(s.model)}</code>` : '<span class="muted">None chosen yet. Every picture is made on it.</span>'}</p>
  <form id="checkpointForm" class="st-form st-inline" autocomplete="off">
    <label class="st-f wide"><span>Its CivitAI link or AIR</span><input name="link" placeholder="https://civitai.com/models/…" required></label>
    <button class="btn" type="submit"${data.hasKey ? "" : " disabled"}>${icon("search")}Look it up and use it</button>
  </form>
  <h3>How pictures are made</h3>
  <form id="settingsForm" class="st-form" autocomplete="off"><div class="st-grid">
    <label class="st-f"><span>Sampler</span><select name="sampler">${options(
      SAMPLERS.map((x) => [x.id, x.label] as const),
      s.sampler,
    )}</select></label>
    <label class="st-f"><span>Steps</span><input name="steps" type="number" min="1" max="60" value="${s.steps}"></label>
    <label class="st-f"><span>CFG</span><input name="cfg" type="number" min="1" max="20" step="0.5" value="${s.cfg}"></label>
    <label class="st-f"><span>Clip skip</span><input name="clipSkip" type="number" min="1" max="3" value="${s.clipSkip}"></label>
    <label class="st-f"><span>Width</span><input name="width" type="number" min="512" max="2048" step="8" value="${s.width}"></label>
    <label class="st-f"><span>Height</span><input name="height" type="number" min="512" max="2048" step="8" value="${s.height}"></label>
  </div>
  <p class="note">The card's frame is portrait, about 5 by 7, and the name band covers its bottom third: 832 × 1216 suits it.</p>
  <div class="acts"><button class="btn pri" type="submit">${icon("device-floppy")}Save the settings</button></div></form>
  </section>`;
}

function setPanelH(): string {
  const imp = importing;
  let importH = `<label class="btn">${icon("file-import")}Choose a card set…<input type="file" id="setFile" accept="application/json,.json" hidden></label>`;
  if (imp) {
    const rows = imp.result
      ? Object.entries(imp.result.summary)
          .map(
            ([what, n]) =>
              `<tr><td>${cap(what)}</td><td class="n">${n.added}</td><td class="n">${n.changed}</td><td class="n">${n.unchanged}</td></tr>`,
          )
          .join("")
      : "";
    importH = `<p><b>${esc(imp.name)}</b></p>${imp.error ? `<p class="err">${esc(imp.error)}</p>` : ""}${
      imp.result
        ? `<table><thead><tr><th></th><th class="n">New</th><th class="n">Changed</th><th class="n">The same</th></tr></thead><tbody>${rows}</tbody></table>`
        : ""
    }<div class="acts">${
      imp.result && !imp.result.preview
        ? `<button class="btn" data-act="importDone">Done</button>`
        : `${imp.result ? `<button class="btn pri" data-act="importApply"${imp.busy ? " disabled" : ""}>${icon("file-import")}Import</button>` : ""}<button class="btn" data-act="importCancel"${imp.busy ? " disabled" : ""}>Cancel</button>`
    }</div>`;
  }
  return `<section class="panel"><div class="ph"><h2>Card set</h2></div>
  <p>Every card with its three prompts, and the settings, as one JSON file to keep, edit with any tool, and import again: here or on another Jörmungandr.</p>
  <div class="acts"><button class="btn" data-act="export">${icon("file-export")}Download the card set</button></div>
  <h3>Import</h3>
  <p>Cards and prompts are matched by the card's id: new ones are added, the rest changed to the file's. Nothing is ever deleted. A new card stays out of the game unless the file says <code>"inGame": true</code>. A prompt left <code>null</code> stays as it is.</p>
  ${importH}
  </section>`;
}

function mainH(): string {
  switch (panel.kind) {
    case "card":
      return cardPanelH(panel.id);
    case "new":
      return `<section class="panel"><div class="ph"><h2>A new card</h2></div>${cardFormH(EMPTY, true)}</section>`;
    case "settings":
      return settingsH();
    case "set":
      return setPanelH();
    case "none":
      return `<section class="panel"><h2>Pick a card</h2><p class="muted">Each card has three pictures: base, +1 and +2. Write each one's prompt and make pictures on CivitAI, or upload your own, and use the one you like: the game shows it to everyone at once.</p></section>`;
  }
}

function render() {
  $("#view")!.innerHTML = `<div class="st-head"><h1>Card studio</h1><div class="acts">
    <button class="btn" data-act="new"${panel.kind === "new" ? ' aria-current="true"' : ""}>${icon("plus")}New card</button>
    <button class="btn" data-act="set"${panel.kind === "set" ? ' aria-current="true"' : ""}>${icon("file-export")}Card set</button>
    <button class="btn" data-act="settings"${panel.kind === "settings" ? ' aria-current="true"' : ""}>${icon("settings")}Settings</button>
  </div></div>
  ${data.hasKey && data.settings.model ? "" : `<p class="st-warn">${data.hasKey ? "Choose the checkpoint in Settings before making pictures." : "There is no CivitAI key: cards and prompts can be edited and pictures uploaded, but none made. See Settings."}</p>`}
  <div class="st-cols">
    <aside class="st-side"><input id="stFilter" class="st-filter" placeholder="Find a card" value="${esc(filter)}" aria-label="Find a card"><div id="stList">${listH()}</div></aside>
    <div class="st-main" id="stMain">${mainH()}</div>
  </div>`;
}

const redrawList = () => {
  $("#stList")!.innerHTML = listH();
};

/** Draws the takes again, and the stage pictures, without touching the forms. */
function redrawPictures() {
  if (panel.kind !== "card") return;
  const c = DEF.get(panel.id);
  if (!c) return;
  for (let k = 0; k < ART_STAGES; k++) {
    const takes = $(`#takes-${k}`);
    if (takes) takes.innerHTML = takesH(c.id, k);
    const prev = $(`#prev-${k}`);
    if (prev) prev.innerHTML = stagePrevH(c, k);
  }
}

function go(next: Panel) {
  if (!leaveOk()) return;
  panel = next;
  importing = null;
  render();
  window.scrollTo(0, 0);
}

// ---- Takes being made ------------------------------------------------------------------------

function poll() {
  if (pollTimer) return;
  if (!data.takes.some((t) => t.status === "working")) return;
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    const before = new Map(data.takes.map((t) => [t.id, t.status]));
    const out = await api<{ takes: Take[] }>("GET", "/studio/takes");
    if (out.status === 200) {
      data.takes = out.data.takes;
      const done = data.takes.filter((t) => before.get(t.id) === "working" && t.status !== "working");
      if (done.length) {
        const failed = done.filter((t) => t.status === "failed").length;
        toast(
          failed ? `A picture failed: ${done.find((t) => t.status === "failed")!.error}` : "A new picture is ready",
        );
        redrawPictures();
      }
    }
    poll();
  }, 3000);
}

// ---- Actions ---------------------------------------------------------------------------------

async function saveCard(form: HTMLFormElement) {
  const isNew = panel.kind === "new";
  const id = panel.kind === "card" ? panel.id : "";
  const def = checkForm(form, id);
  if (typeof def === "string") return toast(def.replace(/^card\./, ""));
  const out = isNew
    ? await api("POST", "/studio/cards", { card: def })
    : await api("PUT", `/studio/cards/${encodeURIComponent(id)}`, { card: def });
  if (out.status !== 200) return toast(out.data.error ?? "The card couldn't be saved");
  delete form.dataset.dirty;
  await reloadCards();
  toast(isNew ? `${def.name} is made: out of the game until you put it in` : `${def.name} is saved`);
  if (isNew) {
    panel = { kind: "card", id: def.id };
    render();
  } else {
    redrawList();
    const head = $("#stMain .ph h2");
    if (head) head.textContent = def.name;
    redrawPictures();
  }
}

async function toggleInGame() {
  if (panel.kind !== "card") return;
  const c = DEF.get(panel.id);
  if (!c) return;
  const { retired: _r, art: _a, ...def } = c;
  const out = await api("PUT", `/studio/cards/${encodeURIComponent(c.id)}`, { card: def, inGame: c.retired });
  if (out.status !== 200) return toast(out.data.error ?? "The card couldn't be changed");
  await reloadCards();
  toast(c.retired ? `${c.name} is in the game` : `${c.name} is out of the game`);
  const forms = [...document.querySelectorAll<HTMLFormElement>("form[data-dirty]")];
  if (forms.length) {
    // Keep what is being typed: only the list and the heading change.
    redrawList();
    return;
  }
  render();
}

function promptOf(form: HTMLFormElement): PromptDef | string {
  const v = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
  try {
    return readPrompt({ title: v("title"), note: v("note"), prompt: v("prompt"), negative: v("negative") });
  } catch (err) {
    if (err instanceof CardError) return err.message.replace(/^prompt\./, "");
    throw err;
  }
}

async function savePrompt(form: HTMLFormElement): Promise<boolean> {
  if (panel.kind !== "card") return false;
  const stage = Number(form.dataset.stage);
  const p = promptOf(form);
  if (typeof p === "string") {
    toast(p);
    return false;
  }
  const out = await api<{ prompt: PromptDef }>("PUT", `/studio/prompts/${encodeURIComponent(panel.id)}/${stage}`, {
    prompt: p,
  });
  if (out.status !== 200) {
    toast(out.data.error ?? "The prompt couldn't be saved");
    return false;
  }
  (data.prompts[panel.id] ??= [null, null, null])[stage] = out.data.prompt;
  delete form.dataset.dirty;
  costs.delete(`${panel.id}:${stage}`);
  redrawList();
  return true;
}

async function generate(stage: number) {
  if (panel.kind !== "card") return;
  const form = $<HTMLFormElement>(`form.st-prompt[data-stage="${stage}"]`)!;
  // A changed prompt is saved first: the picture is made from what the server has.
  if (form.dataset.dirty && !(await savePrompt(form))) return;
  const out = await api<Take>("POST", "/studio/takes", { card: panel.id, stage });
  if (out.status !== 200) return toast(out.data.error ?? "CivitAI couldn't be asked");
  data.takes.unshift(out.data);
  $(`#takes-${stage}`)!.innerHTML = takesH(panel.id, stage);
  toast("Asked CivitAI: it usually takes under a minute");
  poll();
}

/** A file as a data: address, the only kind besides the site's own that the page may show pictures from. */
function dataUrl(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(r.error ?? new Error("The file couldn't be read"));
    r.readAsDataURL(file);
  });
}

/** Adds a picture from the admin's computer to a stage's, as it is, if it shows and has the right shape. */
async function upload(stage: number, file: File) {
  if (panel.kind !== "card") return;
  const card = panel.id;
  if (file.size > 20 * 1024 * 1024) return toast("The picture is larger than 20 MB");
  const img = new Image();
  let url: string;
  try {
    url = await dataUrl(file);
    img.src = url;
    await img.decode();
  } catch {
    return toast("That file can't be shown as a picture");
  }
  const wrong = wrongShape(img.naturalWidth, img.naturalHeight);
  if (wrong) return toast(wrong);
  toast("Uploading…");
  const image = url.slice(url.indexOf(",") + 1);
  const out = await api<Take>("POST", "/studio/uploads", { card, stage, name: file.name, image });
  if (out.status !== 200) return toast(out.data.error ?? "The picture couldn't be uploaded");
  // The server may have dropped the stage's oldest take to make room, so its list is the one to show.
  const list = await api<{ takes: Take[] }>("GET", "/studio/takes");
  if (list.status === 200) data.takes = list.data.takes;
  else data.takes.unshift(out.data);
  redrawPictures();
  toast("The picture is uploaded: Use makes it the card's");
}

async function cost(stage: number, button: HTMLButtonElement) {
  if (panel.kind !== "card") return;
  const form = $<HTMLFormElement>(`form.st-prompt[data-stage="${stage}"]`)!;
  if (form.dataset.dirty && !(await savePrompt(form))) return;
  button.disabled = true;
  button.textContent = "Asking CivitAI…";
  const out = await api<{ buzz: number | null }>("GET", `/studio/estimate/${encodeURIComponent(panel.id)}/${stage}`);
  const text =
    out.status === 200
      ? out.data.buzz === null
        ? "CivitAI doesn't say what it costs"
        : `About ${fmt(out.data.buzz)} Buzz a picture`
      : (out.data.error ?? "CivitAI couldn't be asked");
  if (out.status === 200) costs.set(`${panel.id}:${stage}`, text);
  button.textContent = text;
  button.disabled = false;
}

async function useTake(id: number) {
  const out = await api<{ url: string }>("POST", `/studio/takes/${id}/use`, {});
  if (out.status !== 200) return toast(out.data.error ?? "The picture couldn't be used");
  closeOverlay();
  const t = data.takes.find((x) => x.id === id);
  if (t) t.usedAt = new Date().toISOString();
  await reloadCards();
  redrawList();
  redrawPictures();
  toast("The card has its new picture: everyone sees it");
}

async function removeTake(id: number) {
  const out = await api("DELETE", `/studio/takes/${id}`);
  if (out.status !== 204) return toast(out.data.error ?? "It couldn't be thrown away");
  closeOverlay();
  data.takes = data.takes.filter((t) => t.id !== id);
  redrawPictures();
}

function viewTake(id: number) {
  const t = data.takes.find((x) => x.id === id);
  if (!t?.url) return;
  const c = DEF.get(t.card);
  $("#mbox")!.innerHTML =
    `<div class="mhead"><h2>${esc(c?.name ?? t.card)} · ${STAGE_NAMES[t.stage]}</h2><button class="x" data-act="close" aria-label="Close">×</button></div>
    <img class="st-big" src="${esc(t.url)}" alt="">
    <p class="muted">${madeH(t)}${t.usedAt ? ` · used ${when(t.usedAt)}` : ""}</p>
    <div class="acts"><button class="btn pri" data-act="takeUse" data-take="${t.id}">${icon("check")}Use it</button><button class="btn" data-act="takeDel" data-take="${t.id}">${icon("trash")}Throw it away</button></div>`;
  $("#ov")!.hidden = false;
}

function closeOverlay() {
  $("#ov")!.hidden = true;
  $("#mbox")!.innerHTML = "";
}

async function chooseCheckpoint(form: HTMLFormElement) {
  const link = (form.elements.namedItem("link") as HTMLInputElement).value;
  const button = form.querySelector("button")!;
  button.disabled = true;
  const out = await api<StudioSettings>("POST", "/studio/checkpoint", { link });
  button.disabled = false;
  if (out.status !== 200) return toast(out.data.error ?? "CivitAI couldn't be asked");
  data.settings = out.data;
  costs.clear();
  toast(`Pictures are made on ${out.data.modelName}`);
  render();
}

async function saveSettings(form: HTMLFormElement) {
  const n = (name: string) => Number((form.elements.namedItem(name) as HTMLInputElement).value);
  const out = await api<StudioSettings>("PUT", "/studio/settings", {
    sampler: (form.elements.namedItem("sampler") as HTMLSelectElement).value,
    steps: n("steps"),
    cfg: n("cfg"),
    clipSkip: n("clipSkip"),
    width: n("width"),
    height: n("height"),
  });
  if (out.status !== 200) return toast((out.data.error ?? "The settings couldn't be saved").replace(/^settings\./, ""));
  data.settings = out.data;
  delete form.dataset.dirty;
  costs.clear();
  toast("Settings saved");
}

async function importStep(apply: boolean) {
  if (!importing) return;
  const imp = importing;
  let body: unknown;
  try {
    body = JSON.parse(imp.text);
  } catch {
    imp.error = "That file isn't JSON";
    render();
    return;
  }
  imp.busy = true;
  render();
  const out = await api<ImportResult>("PUT", `/studio/set${apply ? "" : "?preview=1"}`, body);
  imp.busy = false;
  if (out.status !== 200) {
    imp.error = out.data.error ?? "The file couldn't be imported";
    imp.result = undefined;
  } else {
    imp.error = undefined;
    imp.result = out.data;
    if (apply) {
      await reloadCards();
      await reloadStudio();
      toast("Imported");
    }
  }
  render();
}

// ---- Events ----------------------------------------------------------------------------------

function onClick(e: MouseEvent) {
  const t = e.target as HTMLElement;
  if (t.id === "ov") return closeOverlay();
  const el = t.closest<HTMLElement>("[data-act]");
  if (!el) return;
  const take = Number(el.dataset.take);
  switch (el.dataset.act) {
    case "pick":
      return go({ kind: "card", id: el.dataset.id! });
    case "new":
      return go({ kind: "new" });
    case "settings":
      return go({ kind: "settings" });
    case "set":
      return go({ kind: "set" });
    case "inGame":
      return void toggleInGame();
    case "skillAdd":
    case "skillDel": {
      const form = $<HTMLFormElement>("#cardForm")!;
      const raw = formCard(form, panel.kind === "card" ? panel.id : "") as unknown as CardDef;
      if (el.dataset.act === "skillAdd") raw.sk.push({ ...NEW_SKILL });
      else raw.sk.splice(Number(el.dataset.i), 1);
      const wrap = document.createElement("div");
      wrap.innerHTML = cardFormH(raw, panel.kind === "new");
      const fresh = wrap.firstElementChild as HTMLFormElement;
      fresh.dataset.dirty = "1";
      form.replaceWith(fresh);
      refreshPreview(fresh);
      return;
    }
    case "generate":
      return void generate(Number(el.dataset.stage));
    case "cost":
      return void cost(Number(el.dataset.stage), el as HTMLButtonElement);
    case "takeUse":
      return void useTake(take);
    case "takeDel":
      return void removeTake(take);
    case "takeView":
      return viewTake(take);
    case "close":
      return closeOverlay();
    case "export":
      return void downloadFile("/api/studio/set").catch(() => toast("The card set couldn't be downloaded"));
    case "importApply":
      return void importStep(true);
    case "importCancel":
    case "importDone":
      importing = null;
      return render();
  }
}

function refreshPreview(form: HTMLFormElement) {
  const prev = $("#cardPrev");
  if (!prev) return;
  const def = checkForm(form, panel.kind === "card" ? panel.id : "");
  prev.innerHTML = typeof def === "string" ? `<p class="err">${esc(def.replace(/^card\./, ""))}</p>` : previewH(def);
}

/** Whether this is that form. Not `form.id`: a field named "id", as a new card has, takes its place. */
const isForm = (form: HTMLFormElement, id: string) => form.getAttribute("id") === id;

function onInput(e: Event) {
  const t = e.target as HTMLElement;
  if (t.id === "stFilter") {
    filter = (t as HTMLInputElement).value;
    return redrawList();
  }
  const form = t.closest<HTMLFormElement>("form");
  if (!form || isForm(form, "checkpointForm")) return;
  form.dataset.dirty = "1";
  if (isForm(form, "cardForm")) refreshPreview(form);
  if (form.classList.contains("st-prompt") && panel.kind === "card") costs.delete(`${panel.id}:${form.dataset.stage}`);
}

function onChange(e: Event) {
  const t = e.target as HTMLInputElement;
  const uploads = t.classList.contains("st-upload");
  if (t.id !== "setFile" && !uploads) return;
  const file = t.files?.[0];
  t.value = "";
  if (!file) return;
  if (uploads) return void upload(Number(t.dataset.stage), file);
  void file.text().then((text) => {
    importing = { name: file.name, text };
    void importStep(false);
  });
}

function onSubmit(e: SubmitEvent) {
  const form = e.target as HTMLFormElement;
  e.preventDefault();
  if (isForm(form, "cardForm")) void saveCard(form);
  else if (form.classList.contains("st-prompt")) void savePrompt(form).then((ok) => ok && toast("Prompt saved"));
  else if (isForm(form, "checkpointForm")) void chooseCheckpoint(form);
  else if (isForm(form, "settingsForm")) void saveSettings(form);
}

// ---- Start -----------------------------------------------------------------------------------

async function boot() {
  fillIcons();
  const who = await api<Me>("GET", "/me");
  if (who.status === 401) return;
  if (who.status !== 200 || !who.data.admin) {
    $("#view")!.innerHTML = `<h1>Card studio</h1><p class="err">${esc(
      who.status === 200 ? "The card studio is for admins." : (who.data.error ?? "Jörmungandr can't be reached."),
    )}</p><p><a class="btn" href="/">Back to the game</a></p>`;
    return;
  }
  await reloadCards();
  if (!(await reloadStudio())) return;
  document.addEventListener("click", onClick);
  document.addEventListener("input", onInput);
  document.addEventListener("change", onChange);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeOverlay();
  });
  addEventListener("beforeunload", (e) => {
    if (unsaved()) e.preventDefault();
  });
  render();
  poll();
}

void boot();
