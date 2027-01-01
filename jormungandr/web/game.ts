// The game on the page: its views (Table, Summon, Collection, Team, Battle, Album, Shop), the
// card dialog, and what each button does. The rules themselves are in ../shared/play.ts; the
// cards are drawn by cards.ts; saving is net.ts's.
import {
  DIFF,
  RATES,
  evolution,
  evolve,
  feed,
  fodderPoints,
  newPlayer,
  project,
  reward,
  rivalHand,
  simulate,
  summon,
  type Battle,
  type Difficulty,
  type HandCard,
} from "../shared/play.ts";
import { MAX_EVOLUTION, MAX_STARS, RAR, RORD, WORDS, stats } from "../shared/rules.ts";
import { freshGame, type Game, type OwnedCard } from "../shared/save.ts";
import { ALBUM, DEF, LIVE, art, esc, flipH, frontH, isHigh, nameOf, setCards } from "./cards.ts";
import { aboutH, artPanelH, dataEvent, dataH, removeArt, uploadArt, type DataState } from "./dialogs.ts";
import { icon } from "./icons.ts";
import { cardsIfChanged, type Me, type SaveStatus } from "./net.ts";

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** Numbers grouped the same way whatever the browser's language: 12,345. */
const fmt = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = one + "s") => (n === 1 ? one : many);

type Modal =
  | { kind: "card"; u: number; panel: "feed" | "evo" | null; sel: Set<number>; evo: number | null }
  | { kind: "slot"; slot: number }
  | { kind: "unit"; side: number; i: number }
  | { kind: "alb"; id: string; e: number }
  | { kind: "about" }
  | { kind: "data"; data: DataState };

interface BattleState {
  diff: Difficulty;
  foe: HandCard[] | null;
  sim: Battle | null;
  idx: number;
  timer: ReturnType<typeof setInterval> | null;
  speed: number;
}

let S: Game;
let me: Me;
let M: Modal | null = null;
let confirmReset = false;
let COL: { r: string; sort: string } = { r: "all", sort: "rar" };
let LAST: { u: number; isNew: boolean }[] = [];
let BT: BattleState = { diff: "easy", foe: null, sim: null, idx: 0, timer: null, speed: 900 };
let view = "home";
let saveText = "Saved on the server";
/** The evolution each album card is showing. */
const ALBS: Record<string, number> = {};

const byU = (u: number | null | undefined) => (u == null ? undefined : S.cards.find((c) => c.u === u));
const defOf = (c: { id: string }) => DEF.get(c.id)!;
const rand = Math.random;

/** The game being played, for saving. */
export const game = () => S;

function toast(t: string) {
  const el = $("#toast")!;
  el.textContent = t;
  el.hidden = false;
  clearTimeout((toast as { t?: ReturnType<typeof setTimeout> }).t);
  (toast as { t?: ReturnType<typeof setTimeout> }).t = setTimeout(() => (el.hidden = true), 2600);
}

function paintPurse() {
  $("#coins")!.textContent = fmt(S.coins);
  $("#gems")!.textContent = fmt(S.gems);
}

/** Shows how saving is going, on the Table. */
export function setSaveStatus(s: SaveStatus) {
  saveText = {
    saved: "Saved on the server",
    saving: "Saving…",
    failing: "Not saved: can't reach the server. Retrying",
  }[s];
  const el = $("#sync");
  if (el) el.textContent = saveText;
}

/** After any change to the game: the purse now, the server within a second. */
const changed = () => paintPurse();

const sortRar = (a: OwnedCard, b: OwnedCard) =>
  RAR[defOf(b).r].o - RAR[defOf(a).r].o || b.e - a.e || b.s - a.s || defOf(a).name.localeCompare(defOf(b).name);

function tags(c: OwnedCard) {
  const t = S.team.indexOf(c.u);
  const sh = S.show.includes(c.u);
  if (t < 0 && !sh) return "";
  return `<span class="tagc">${t >= 0 ? "Team " + (t + 1) : ""}${t >= 0 && sh ? " · " : ""}${sh ? icon("star") + "Shown" : ""}</span>`;
}

const cardBtn = (c: OwnedCard, extra = "") =>
  `<button class="cbtn slot" data-act="open" data-u="${c.u}" aria-label="Open ${esc(nameOf(c))}">${tags(c)}${extra}${frontH(c)}</button>`;

// ---- Views -----------------------------------------------------------------------------------

function vHome() {
  const own = new Set(S.cards.map((c) => c.id));
  const by = (L: OwnedCard[]) =>
    RORD.slice()
      .reverse()
      .map((r) => [r, L.filter((c) => defOf(c).r === r).length] as const)
      .filter((x) => x[1])
      .map((x) => x[1] + " " + x[0])
      .join(" · ");
  const maxS = S.cards.filter((c) => c.s >= MAX_STARS);
  const maxBy = by(maxS);
  const full = S.cards.filter((c) => c.e >= MAX_EVOLUTION);
  const fullBy = by(full);
  const sh = [0, 1, 2, 3, 4]
    .map((i) => {
      const c = byU(S.show[i]);
      return c ? flipH(c) : `<div class="empty">Pick a card in your collection and press Showcase</div>`;
    })
    .join("");
  return `<section class="hero"><div class="hh"><div><h1>Your table</h1><p class="muted">Your showcase. Tap a card to flip it.</p></div><div class="brow"><button class="btn pri" data-go="summon">${icon("sparkles")}Summon</button><button class="btn" data-go="battle">${icon("swords")}Battle</button></div></div>
 <div class="show">${sh}</div><p class="note"><span id="sync">${esc(saveText)}</span>.</p></section>
 <div class="grid3">
 <div class="box"><h3>Your record</h3><div class="stats4"><div><b>${fmt(S.cards.length)}</b><small>cards owned</small></div><div><b>${own.size}/${ALBUM.length}</b><small>different cards</small></div><div><b>${maxS.length}</b><small>at 9★${maxBy ? "<br>" + maxBy : ""}</small></div><div><b>${full.length}</b><small>fully evolved (+4)${fullBy ? "<br>" + fullBy : ""}</small></div><div><b>${fmt(S.st.w)}</b><small>wins</small></div><div><b>${fmt(S.st.pulls)}</b><small>pulls</small></div></div></div>
 <div class="box"><h3>How a battle works</h3><ul>
 <li>Each player brings 5 cards. Both hands are open the whole battle.</li>
 <li>Skill phase: card 1 of the starting player, then card 1 of the rival, then card 2, and so on.</li>
 <li>Every skill flips a coin: 50%, unless a card changes it (never below 10% or above 90%). Rarity never changes the odds.</li>
 <li>Start-of-battle skills fire once. Every-turn skills fire at the start of each round.</li>
 <li>Attack phase, same order: damage is ATK − DEF, at least 10% of ATK. Each card says whom it attacks.</li>
 <li>Percentages use the current value: a heal on a card at half HP heals from what it has now.</li>
 <li>Effects last the whole battle unless the card says otherwise. Last side with a card standing wins.</li></ul></div>
 <div class="box"><h3>Skill words</h3><table><thead><tr><th>Word</th><th class="n">Amount</th></tr></thead><tbody>${Object.entries(
   WORDS,
 )
   .map(([w, p]) => `<tr><td>${cap(w)}</td><td class="n">${p}%</td></tr>`)
   .join("")}</tbody></table><p class="note">Ultimately is the top, forever.</p></div>
 <div class="box"><h3>Growing a card</h3><ul><li>Stars: feed it other cards as fodder. Each star adds about 9% to every stat, up to 9★.</li><li>Evolution: merge copies of the same card, +1 to +4. Each adds 5%. The +1 and +2 stages get a new picture; +3 and +4 add stats only.</li><li>Feeding a copy of the same card does nothing: copies are for evolution.</li><li>A maxed R lands near an SSR at 5★. A 9★ UR is meant to be almost out of reach.</li></ul></div>
 <div class="box"><h3>Rarities and pull rates</h3><table><thead><tr><th>Rarity</th><th class="n">Free</th><th class="n">Premium</th></tr></thead><tbody>${RORD.map(
   (r) =>
     `<tr><td><span class="dot" style="--rc:${RAR[r].c}"></span>${r} · ${RAR[r].n}</td><td class="n">${RATES.free[r]}%</td><td class="n">${RATES.paid[r]}%</td></tr>`,
 ).join(
   "",
 )}</tbody></table><p class="note">S is a side tier. UR shares R's blue on purpose: it's only a game. Cards carry up to 3 skills; only a few UR and S cards have three, and they pay for it with 5% lower stats.</p></div>
 <div class="box"><h3>Your account</h3><p>${esc(me.name)} <span class="muted">· ${esc(me.username)}${me.tierLabel ? " · " + esc(me.tierLabel) : ""}</span></p><p class="muted">Your game is saved on the server, so it is the same on every device you sign in on.</p><div class="brow"><button class="btn" data-act="data">${icon("database")}Your data…</button>${me.accountUrl ? `<a class="btn" href="${esc(me.accountUrl)}">${icon("user")}Account</a>` : ""}</div></div>
 <div class="box"><h3>Start over</h3><p class="muted">Erases your collection and purse.</p><div class="brow"><button class="btn" data-act="reset">${confirmReset ? "Press again to erase" : "Reset save"}</button></div></div>
 </div>`;
}

function vSummon() {
  const rates = (k: "free" | "paid") =>
    RORD.map((r) => `<span><span class="dot" style="--rc:${RAR[r].c}"></span>${r} ${RATES[k][r]}%</span>`).join("");
  const left = 30 - S.pity;
  return `<h1>Summon</h1><div class="banners">
 <div class="ban"><h2>${icon("coin")}Free summon</h2><p class="muted">Paid with coins you win in battle.</p><div class="rates">${rates("free")}</div><div class="brow"><button class="btn" data-act="pull" data-k="free" data-n="1">×1 · 100 coins</button><button class="btn pri" data-act="pull" data-k="free" data-n="10">×10 · 900 coins</button></div></div>
 <div class="ban paid"><h2>${icon("diamond")}Premium summon</h2><p class="muted">Paid with gems. Better odds, and an SSR, UR or S is guaranteed within ${left} more ${plural(left, "pull")}.</p><div class="rates">${rates("paid")}</div><div class="brow"><button class="btn" data-act="pull" data-k="paid" data-n="1">×1 · 60 gems</button><button class="btn pri" data-act="pull" data-k="paid" data-n="10">×10 · 540 gems</button></div></div></div>
 ${
   LAST.length
     ? `<div class="pulls">${LAST.map((x, i) => {
         const c = byU(x.u);
         if (!c) return "";
         return `<div class="pop ${isHigh(defOf(c)) ? "big" : ""}" style="animation-delay:${i * 90}ms">${cardBtn(c, x.isNew ? '<span class="newt">New</span>' : "")}</div>`;
       }).join("")}</div>`
     : '<p class="note" style="margin-top:20px">Your pulls will land here.</p>'
 }`;
}

function vCollection() {
  const L = S.cards.filter((c) => COL.r === "all" || defOf(c).r === COL.r);
  L.sort(
    COL.sort === "rar"
      ? sortRar
      : COL.sort === "stars"
        ? (a, b) => b.s - a.s || sortRar(a, b)
        : (a, b) => defOf(a).name.localeCompare(defOf(b).name) || b.e - a.e,
  );
  const opt = (v: string, t: string) => `<option value="${v}"${COL.sort === v ? " selected" : ""}>${t}</option>`;
  return `<h1>Collection</h1><div class="cbar">${["all", ...RORD]
    .map(
      (r) =>
        `<button class="chip" data-act="flt" data-r="${r}" aria-pressed="${COL.r === r}">${r === "all" ? "All" : r}</button>`,
    )
    .join("")}
 <label class="muted" for="sort">Sort</label><select id="sort">${opt("rar", "Rarity")}${opt("stars", "Stars")}${opt("name", "Name")}</select><span class="muted">${fmt(L.length)} ${plural(L.length, "card")}</span></div>
 ${L.length ? `<div class="cgrid">${L.map((c) => cardBtn(c)).join("")}</div>` : '<p class="muted">No cards of this rarity yet. Try a summon.</p>'}`;
}

function teamTotals() {
  let a = 0;
  let d = 0;
  let h = 0;
  for (const u of S.team) {
    const c = byU(u);
    if (!c) continue;
    const s = stats(defOf(c), c.s, c.e);
    a += s[0];
    d += s[1];
    h += s[2];
  }
  return [a, d, h] as const;
}

function vTeam() {
  const [a, d, h] = teamTotals();
  return `<h1>Team</h1><p class="muted">Order matters: card 1 acts first in each phase.</p><div class="team">${S.team
    .map((u, i) => {
      const c = byU(u);
      return `<div class="ts"><span class="tn">Card ${i + 1}</span>${
        c
          ? `<button class="cbtn" data-act="slot" data-i="${i}" aria-label="Change card ${i + 1}">${frontH(c)}</button><div class="tctl"><button class="ib" data-act="mv" data-i="${i}" data-d="-1" aria-label="Move left">${icon("arrow-left")}</button><button class="ib" data-act="rm" data-i="${i}" aria-label="Remove">${icon("x")}</button><button class="ib" data-act="mv" data-i="${i}" data-d="1" aria-label="Move right">${icon("arrow-right")}</button></div>`
          : `<button class="addb" data-act="slot" data-i="${i}">${icon("plus", "font-size:24px")}Pick a card</button>`
      }</div>`;
    })
    .join("")}</div>
 <div class="tsum"><span>Total ATK <b>${fmt(a)}</b></span><span>Total DEF <b>${fmt(d)}</b></span><span>Total HP <b>${fmt(h)}</b></span></div>`;
}

const newRival = () => rivalHand(LIVE, BT.diff, rand);

function vBattle() {
  if (BT.sim) return arenaH();
  const full = S.team.every((u) => byU(u));
  BT.foe ??= newRival();
  return `<h1>Battle</h1><div class="diffs">${(Object.entries(DIFF) as [Difficulty, (typeof DIFF)[Difficulty]][])
    .map(
      ([k, D]) =>
        `<button class="df" data-act="diff" data-k="${k}" aria-pressed="${BT.diff === k}"><b>${D.n}</b><span class="muted">Win: ${D.coins} coins${D.gems ? ` + ${D.gems} gems` : ""}</span></button>`,
    )
    .join("")}</div>
 <p class="lbl">Rival hand</p><div class="hand">${BT.foe.map((c) => flipH(c)).join("")}</div>
 <p class="lbl">Your hand</p>${full ? `<div class="hand">${S.team.map((u) => flipH(byU(u)!)).join("")}</div>` : `<p class="muted">Your team needs 5 cards. <button class="btn sm" data-go="team">Open team</button></p>`}
 <div class="brow" style="margin-top:20px"><button class="btn" data-act="reroll">${icon("refresh")}New rival</button><button class="btn pri" data-act="fight" ${full ? "" : "disabled"}>${icon("swords")}Fight</button></div>`;
}

function unitH(side: 0 | 1, i: number) {
  const sim = BT.sim!;
  const fr = sim.F[BT.idx]!;
  const u = sim.T[side][i];
  if (!u) return "<div></div>";
  const [hp, al, a, df, ch] = fr.st[side]![i]!;
  const act = fr.act && fr.act[0] === side && fr.act[1] === i;
  const tg = fr.tg.some((t) => t[0] === side && t[1] === i);
  const pc = Math.round((hp / u.max) * 100);
  const col = pc > 50 ? "#3a9a55" : pc > 25 ? "#d4a017" : "#c8372d";
  const cls = (v: number, b: number) => (v > b ? "up" : v < b ? "dn" : "");
  return `<button data-r="${u.d.r}" class="un ${al ? "" : "dead"} ${act ? "act" : ""} ${tg && fr.kind === "atk" ? "hit" : ""}" style="--rc:${RAR[u.d.r].c}" data-act="unit" data-s="${side}" data-i="${i}" aria-label="${esc(u.name)}, ${hp} HP"><span class="ua">${art(DEF.get(u.d.id)!, u.e)}</span><span class="unn">${esc(u.name)}</span><span class="hp"><i style="width:${pc}%;background:${col}"></i></span><span class="uv"><b>${hp}</b><span class="ux">/${u.max}</span><br>A <span class="${cls(a, u.ba)}">${a}</span> · D <span class="${cls(df, u.bd)}">${df}</span><span class="ux"> · ${icon("coin")}${ch}%</span></span></button>`;
}

function arenaH() {
  const sim = BT.sim!;
  const fr = sim.F[BT.idx]!;
  const done = BT.idx >= sim.F.length - 1;
  const lines = sim.F.slice(0, BT.idx + 1)
    .map((f) => `<li class="${f.kind}">${esc(f.text)}</li>`)
    .join("");
  const row = (side: 0 | 1) => [0, 1, 2, 3, 4].map((i) => unitH(side, i)).join("");
  return `<h1>Battle · ${DIFF[BT.diff].n}</h1><div class="arena" style="margin-top:14px"><span class="sidel">Rival</span><div class="rowu foe">${row(1)}</div>
 <div class="mid"><span class="sidel">Round ${fr.r || 1}</span><p class="cur ${fr.kind === "win" || fr.kind === "lose" ? fr.kind : ""}" id="cur">${esc(fr.text)}</p>
 ${
   done
     ? `<div class="result"><button class="btn pri" data-act="again">${icon("refresh")}Rematch</button><button class="btn" data-act="newrival">New rival</button><button class="btn" data-act="leave">Back</button></div>`
     : `<div class="result"><button class="btn pri" data-act="play">${BT.timer ? icon("player-pause") + "Pause" : icon("player-play") + "Play"}</button><button class="btn" data-act="step">Step</button><button class="btn" data-act="speed">${BT.speed < 900 ? "Speed 2×" : "Speed 1×"}</button><button class="btn" data-act="skip">Skip to end</button></div>`
 }</div>
 <div class="rowu you">${row(0)}</div><span class="sidel">You</span></div>
 <div class="logb"><h3>Battle log</h3><ol id="log">${lines}</ol></div>`;
}

function stopTimer() {
  if (BT.timer) clearInterval(BT.timer);
  BT.timer = null;
}

function stepBattle() {
  if (!BT.sim) return stopTimer();
  if (BT.idx < BT.sim.F.length - 1) BT.idx++;
  if (BT.idx >= BT.sim.F.length - 1) stopTimer();
  render();
  const lg = $("#log");
  if (lg) lg.scrollTop = lg.scrollHeight;
}

function playBattle() {
  stopTimer();
  BT.timer = setInterval(stepBattle, BT.speed);
  render();
}

function fight() {
  const A = S.team.map(byU);
  if (A.some((c) => !c) || !BT.foe) return;
  stopTimer();
  BT.sim = simulate(DEF, A as OwnedCard[], BT.foe, BT.diff, rand);
  BT.idx = 0;
  reward(S, BT.sim, BT.diff);
  changed();
  playBattle();
}

function vShop() {
  return `<h1>Shop</h1><p class="muted">In the real game these packs cost money. Here they're free, so you can test the economy.</p>
 <div class="packs">${(
   [
     [300, "Pouch"],
     [1000, "Chest"],
     [3200, "Vault"],
   ] as const
 )
   .map(
     ([n, t]) =>
       `<div class="pack"><span class="muted">${t}</span><b>${fmt(n)}</b><span>gems · ${Math.floor(n / 60)} premium pulls</span><button class="btn pri" data-act="buy" data-n="${n}">Get for free</button></div>`,
   )
   .join("")}</div>
 <p class="note" style="margin-top:14px">Gems taken so far: ${fmt(S.st.bought)}.</p>`;
}

function vAlbum() {
  const got = ALBUM.filter((d) => S.seen[d.id]).length;
  const evo = ALBUM.reduce((n, d) => n + (S.seen[d.id] ? S.seen[d.id]![1] + S.seen[d.id]![2] : 0), 0);
  return `<div class="hh"><div><h1>Album</h1><p class="muted">Every card you have ever owned, even ones you fed or merged away. Tap an evolved card to see its next evolution.${me.admin ? " As an admin you see every card, and can give each its pictures from the zoom." : ""}</p></div>
 <div class="stats4" style="min-width:min(100%,320px)"><div><b>${got}/${ALBUM.length}</b><small>cards discovered</small></div><div><b>${evo}</b><small>evolutions discovered</small></div></div></div>
 <div class="alb">${ALBUM.map((d, i) => {
   const sn = S.seen[d.id] ?? (me.admin ? [1, 1, 1] : undefined);
   const no = "No. " + String(i + 1).padStart(2, "0");
   if (!sn)
     return `<div class="ae"><div class="unk" aria-label="Undiscovered card ${no}"><span>?</span></div><span class="ano">${no}</span></div>`;
   const st = [0, 1, 2].filter((k) => sn[k] || k === 0);
   let cur = ALBS[d.id] ?? 0;
   if (!st.includes(cur)) cur = 0;
   return `<div class="ae"><button class="cbtn" data-act="albNext" data-id="${d.id}" aria-label="${esc(d.name)}${st.length > 1 ? ", show next evolution" : ""}">${frontH({ id: d.id, s: 0, e: cur })}</button>
  <div class="arow"><span class="ano">${no}${d.retired ? " · retired" : ""}</span>${st.length > 1 ? `<span class="dots" aria-label="Evolution ${cur} shown">${st.map((k) => `<i class="${k === cur ? "on" : ""}" title="${k ? "+" + k : "Base"}"></i>`).join("")}</span>` : ""}<button class="ib zb" data-act="albZoom" data-id="${d.id}" data-e="${cur}" aria-label="Zoom on the art">${icon("zoom-in")}</button></div></div>`;
 }).join("")}</div>`;
}

// ---- The card dialog and the others ----------------------------------------------------------

const pkH = (x: OwnedCard, on: boolean, act: string) =>
  `<button class="pk ${on ? "on" : ""}" data-act="${act}" data-u="${x.u}" style="--rc:${RAR[defOf(x).r].c}" aria-pressed="${on}"><span class="rb2">${defOf(x).r}</span><span class="pn">${esc(nameOf(x))}</span><span class="pm">${x.s}★${act === "fs" ? ` · ${fodderPoints(DEF, x)} pt` : ""}</span></button>`;

const free = (x: OwnedCard) => !S.team.includes(x.u) && !S.show.includes(x.u);

function feedH(m: Extract<Modal, { kind: "card" }>, c: OwnedCard) {
  const el = S.cards.filter((x) => x.id !== c.id && free(x)).sort(sortRar);
  if (!el.length) {
    return '<div class="panel"><p>No fodder yet. Copies of this card, and cards in your team or showcase, can\'t be fed. Summon more cards first.</p></div>';
  }
  const pts = [...m.sel].reduce((p, u) => {
    const x = byU(u);
    return p + (x ? fodderPoints(DEF, x) : 0);
  }, 0);
  const pr = project(DEF, c, pts);
  const cost = RAR[defOf(c).r].cost;
  return `<div class="panel"><div class="ph"><h3>Feed fodder</h3><div class="quick"><button class="btn sm" data-act="fq" data-r="E">All plain E</button><button class="btn sm" data-act="fq" data-r="R">All plain R</button><button class="btn sm" data-act="fc">Clear</button></div></div>
 <p class="sum">${m.sel.size} selected · ${pts} points → <b>${pr.s}★</b>${pr.s < MAX_STARS ? ` (${pr.p}/${cost[pr.s]} toward ${pr.s + 1}★)` : ""}${pr.waste ? ` · ${pr.waste} points wasted past 9★` : ""}</p>
 <div class="pick">${el.map((x) => pkH(x, m.sel.has(x.u), "fs")).join("")}</div><div><button class="btn pri" data-act="fg" ${m.sel.size ? "" : "disabled"}>Feed ${m.sel.size} ${plural(m.sel.size, "card")}</button></div></div>`;
}

function evoH(m: Extract<Modal, { kind: "card" }>, c: OwnedCard) {
  if (c.e >= MAX_EVOLUTION) return '<div class="panel"><p>Fully evolved at +4.</p></div>';
  const el = S.cards.filter((x) => x.id === c.id && x.u !== c.u && free(x)).sort(sortRar);
  if (!el.length) {
    return `<div class="panel"><p>You need another copy of ${esc(defOf(c).name)} to evolve it. Copies in your team or showcase don't count.</p></div>`;
  }
  const other = byU(m.evo);
  let pv = "";
  if (other) {
    const r = evolution(c, other);
    pv = `<p class="sum">${esc(nameOf(c))} + ${esc(nameOf(other))} → <b>${esc(defOf(c).name)}+${r.ne}</b>${r.left ? ` · ${r.left} base ${plural(r.left, "copy", "copies")} come back` : ""} · keeps ${Math.max(c.s, other.s)}★</p>`;
  }
  return `<div class="panel"><h3>Evolve</h3><p class="muted">Each copy adds one evolution, up to +4. Copies past +4 come back as base cards.</p><div class="pick">${el.map((x) => pkH(x, m.evo === x.u, "es")).join("")}</div>${pv}<div><button class="btn pri" data-act="eg" ${other ? "" : "disabled"}>Evolve</button></div></div>`;
}

const closeBtn = '<button class="x" data-act="close" aria-label="Close">×</button>';

function detailH(m: Extract<Modal, { kind: "card" }>) {
  const c = byU(m.u);
  if (!c) return "";
  const d = defOf(c);
  const R = RAR[d.r];
  const [a, df, hp] = stats(d, c.s, c.e);
  const cost = R.cost;
  const inT = S.team.includes(c.u);
  const inS = S.show.includes(c.u);
  const cp = S.cards.filter((x) => x.id === c.id && x.u !== c.u).length;
  return `<div class="md"><div class="mcard">${flipH(c, "280px")}<p class="hint">Tap the card to flip it</p></div><div class="minfo"><div class="mhead"><h2>${esc(nameOf(c))}</h2>${closeBtn}</div>
 <p><span class="pill" style="--rc:${R.c}">${d.r} · ${R.n}</span> <span class="muted">${c.s}/9★ · evolution +${c.e}/4</span></p>
 <div class="kv"><div><small>ATK</small><b>${a}</b></div><div><small>DEF</small><b>${df}</b></div><div><small>HP</small><b>${hp}</b></div></div>
 ${c.s < MAX_STARS ? `<div class="bar"><i style="width:${Math.round((c.p / cost[c.s]!) * 100)}%"></i></div><p class="note">${c.p}/${cost[c.s]} fodder points to ${c.s + 1}★ · worth ${fodderPoints(DEF, c)} pt as fodder</p>` : '<p class="note">Maxed at 9★</p>'}
 <div class="acts"><button class="btn ${m.panel === "feed" ? "pri" : ""}" data-act="feedOpen" ${c.s >= MAX_STARS ? "disabled" : ""}>${icon("star")}Feed fodder</button><button class="btn ${m.panel === "evo" ? "pri" : ""}" data-act="evoOpen" ${c.e >= MAX_EVOLUTION ? "disabled" : ""}>${icon("arrow-big-up-lines")}Evolve · ${cp} ${plural(cp, "copy", "copies")}</button><button class="btn" data-act="teamT">${inT ? "Leave team" : "Add to team"}</button><button class="btn" data-act="showT">${inS ? "Remove from showcase" : "Showcase"}</button></div>
 ${m.panel === "feed" ? feedH(m, c) : m.panel === "evo" ? evoH(m, c) : ""}</div></div>`;
}

function pickerH(slot: number) {
  const L = S.cards.filter((c) => !S.team.includes(c.u)).sort(sortRar);
  return `<div class="mhead"><h2>Card ${slot + 1}</h2>${closeBtn}</div><p class="muted" style="margin:6px 0 12px">Choose a card for this slot.</p>${L.length ? `<div class="pick" style="max-height:60vh">${L.map((x) => pkH(x, false, "tp")).join("")}</div>` : "<p>Every card you own is already in the team.</p>"}`;
}

function unitModalH(side: number, i: number) {
  const u = BT.sim!.T[side as 0 | 1][i]!;
  const src = side === 0 ? byU(S.team[i]) : BT.foe?.[i];
  return `<div class="mhead"><h2>${esc(u.name)}</h2>${closeBtn}</div><div class="mcard" style="margin-top:10px">${flipH(src ?? { id: u.d.id, s: 0, e: 0 }, "280px")}<p class="hint">Tap the card to flip it</p></div>`;
}

function albModalH(id: string, e: number) {
  const d = DEF.get(id)!;
  return `<div class="mhead"><h2>${esc(d.name)}${e ? "+" + e : ""}</h2>${closeBtn}</div><div class="zoomv" style="--rc:${RAR[d.r].c}">${art(d, e)}</div>${me.admin ? artPanelH(d, e) : ""}`;
}

function renderModal() {
  const ov = $("#ov")!;
  if (!M) {
    ov.hidden = true;
    return;
  }
  const box = $("#mbox")!;
  box.innerHTML =
    M.kind === "slot"
      ? pickerH(M.slot)
      : M.kind === "unit"
        ? unitModalH(M.side, M.i)
        : M.kind === "alb"
          ? albModalH(M.id, M.e)
          : M.kind === "about"
            ? aboutH(closeBtn)
            : M.kind === "data"
              ? dataH(M.data, closeBtn)
              : detailH(M);
  ov.hidden = false;
}

// ---- Rendering and routing -------------------------------------------------------------------

const VIEWS: Record<string, () => string> = {
  home: vHome,
  summon: vSummon,
  collection: vCollection,
  team: vTeam,
  battle: vBattle,
  album: vAlbum,
  shop: vShop,
};

function route() {
  const h = location.hash.slice(1);
  view = VIEWS[h] ? h : "home";
  if (view !== "battle") stopTimer();
}

export function render() {
  paintPurse();
  $("#view")!.innerHTML = VIEWS[view]!();
  for (const b of document.querySelectorAll<HTMLElement>("nav button")) {
    if (b.dataset.go === view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  renderModal();
}

function closeModal() {
  M = null;
  renderModal();
  render();
}

/** Takes in changed cards (a new picture, say) and draws everything again. */
async function refreshCards() {
  const list = await cardsIfChanged();
  if (!list) return;
  setCards(list.cards);
  render();
}

function pull(kind: "free" | "paid", n: 1 | 10) {
  const out = summon(S, LIVE, kind, n, rand);
  if (!out) {
    toast(
      kind === "free"
        ? "Not enough coins. Win battles to earn more."
        : "Not enough gems. The shop has free packs in this demo.",
    );
    return;
  }
  LAST = out;
  changed();
  render();
}

function onClick(e: MouseEvent) {
  const target = e.target as HTMLElement;
  const fl = target.closest<HTMLElement>("[data-flip]");
  if (fl) {
    fl.classList.toggle("on");
    return;
  }
  if (target.id === "ov") return closeModal();
  const go = target.closest<HTMLElement>("[data-go]");
  if (go) {
    location.hash = go.dataset.go!;
    return;
  }
  const b = target.closest<HTMLElement>("[data-act]");
  if (!b) return;
  const a = b.dataset.act!;
  const u = Number(b.dataset.u);
  const i = Number(b.dataset.i);
  if (a !== "reset" && confirmReset) confirmReset = false;
  const card = M?.kind === "card" ? M : null;
  switch (a) {
    case "pull":
      pull(b.dataset.k as "free" | "paid", Number(b.dataset.n) as 1 | 10);
      break;
    case "open":
      M = { kind: "card", u, panel: null, sel: new Set(), evo: null };
      renderModal();
      break;
    case "close":
      closeModal();
      break;
    case "feedOpen":
      if (card) {
        card.panel = card.panel === "feed" ? null : "feed";
        card.sel = new Set();
      }
      renderModal();
      break;
    case "evoOpen":
      if (card) {
        card.panel = card.panel === "evo" ? null : "evo";
        card.evo = null;
      }
      renderModal();
      break;
    case "fs":
      if (card) {
        if (card.sel.has(u)) card.sel.delete(u);
        else card.sel.add(u);
      }
      renderModal();
      break;
    case "fc":
      card?.sel.clear();
      renderModal();
      break;
    case "fq": {
      const c = card && byU(card.u);
      if (!c) break;
      for (const x of S.cards) {
        if (defOf(x).r === b.dataset.r && x.s === 0 && x.e === 0 && x.id !== c.id && free(x)) card.sel.add(x.u);
      }
      renderModal();
      break;
    }
    case "fg": {
      const c = card && byU(card.u);
      if (!c) break;
      const was = c.s;
      const pts = feed(S, DEF, c, [...card.sel]);
      card.sel = new Set();
      if (c.s >= MAX_STARS) card.panel = null;
      changed();
      render();
      toast(c.s > was ? `${nameOf(c)} reached ${c.s}★` : `${pts} points added`);
      break;
    }
    case "es":
      if (card) card.evo = u;
      renderModal();
      break;
    case "eg": {
      const c = card && byU(card.u);
      const other = card && byU(card.evo);
      if (!card || !c || !other) break;
      const left = evolve(S, c, other);
      card.evo = null;
      if (c.e >= MAX_EVOLUTION) card.panel = null;
      changed();
      render();
      toast(`Evolved into ${nameOf(c)}` + (left ? ` · ${left} base ${plural(left, "copy", "copies")} returned` : ""));
      break;
    }
    case "teamT": {
      const c = card && byU(card.u);
      if (!c) break;
      const t = S.team.indexOf(c.u);
      if (t >= 0) S.team[t] = null;
      else {
        const f = S.team.indexOf(null);
        if (f < 0) {
          toast("Team is full. Remove a card in Team first.");
          break;
        }
        S.team[f] = c.u;
      }
      changed();
      render();
      break;
    }
    case "showT": {
      const c = card && byU(card.u);
      if (!c) break;
      const t = S.show.indexOf(c.u);
      if (t >= 0) S.show.splice(t, 1);
      else {
        if (S.show.length >= 5) {
          toast("Showcase holds 5 cards. Remove one first.");
          break;
        }
        S.show.push(c.u);
      }
      changed();
      render();
      break;
    }
    case "flt":
      COL.r = b.dataset.r!;
      render();
      break;
    case "slot":
      M = { kind: "slot", slot: i };
      renderModal();
      break;
    case "tp":
      if (M?.kind === "slot") S.team[M.slot] = u;
      M = null;
      changed();
      render();
      break;
    case "rm":
      S.team[i] = null;
      changed();
      render();
      break;
    case "mv": {
      const j = i + Number(b.dataset.d);
      if (j < 0 || j > 4) break;
      [S.team[i], S.team[j]] = [S.team[j]!, S.team[i]!];
      changed();
      render();
      break;
    }
    case "diff":
      BT.diff = b.dataset.k as Difficulty;
      BT.foe = newRival();
      render();
      break;
    case "reroll":
    case "newrival":
      stopTimer();
      BT.sim = null;
      BT.foe = newRival();
      render();
      break;
    case "fight":
    case "again":
      fight();
      break;
    case "leave":
      stopTimer();
      BT.sim = null;
      render();
      break;
    case "play":
      if (BT.timer) {
        stopTimer();
        render();
      } else playBattle();
      break;
    case "step":
      stopTimer();
      stepBattle();
      break;
    case "skip":
      stopTimer();
      if (BT.sim) BT.idx = BT.sim.F.length - 1;
      render();
      break;
    case "speed":
      BT.speed = BT.speed < 900 ? 900 : 450;
      if (BT.timer) playBattle();
      else render();
      break;
    case "albNext": {
      const id = b.dataset.id!;
      const sn = S.seen[id] ?? (me.admin ? [1, 1, 1] : [1, 0, 0]);
      const st = [0, 1, 2].filter((k) => sn[k] || k === 0);
      if (st.length > 1) {
        const c = ALBS[id] ?? 0;
        ALBS[id] = st[(st.indexOf(c) + 1) % st.length]!;
        render();
      }
      break;
    }
    case "albZoom":
      M = { kind: "alb", id: b.dataset.id!, e: Number(b.dataset.e) };
      renderModal();
      break;
    case "artStage":
      if (M?.kind === "alb") M.e = Number(b.dataset.e);
      renderModal();
      break;
    case "artRemove":
      if (M?.kind === "alb") {
        const { id, e: stage } = M;
        void removeArt(id, stage).then(async (err) => {
          if (err) return toast(err);
          await reloadCards();
          toast("Picture removed");
        });
      }
      break;
    case "unit":
      M = { kind: "unit", side: Number(b.dataset.s), i };
      renderModal();
      break;
    case "buy": {
      const n = Number(b.dataset.n);
      S.gems += n;
      S.st.bought += n;
      changed();
      render();
      toast(`+${fmt(n)} gems`);
      break;
    }
    case "reset":
      if (confirmReset) {
        S = newPlayer(freshGame);
        confirmReset = false;
        M = null;
        LAST = [];
        stopTimer();
        BT = { diff: "easy", foe: null, sim: null, idx: 0, timer: null, speed: 900 };
        changed();
        render();
        toast("Save erased. Fresh start.");
      } else {
        confirmReset = true;
        render();
      }
      break;
    case "about":
      M = { kind: "about" };
      renderModal();
      break;
    case "data":
      M = { kind: "data", data: { busy: false, error: "", chosen: null } };
      renderModal();
      break;
    default:
      if (M?.kind === "data" && dataEvent(a, M.data, renderModal)) break;
  }
}

/** Loads the cards afresh, now (after an admin changed a picture). */
let reloadCards: () => Promise<void> = async () => {};

function onChange(e: Event) {
  const t = e.target as HTMLInputElement;
  if (t.id === "sort") {
    COL.sort = t.value;
    render();
  } else if (t.id === "artFile" && M?.kind === "alb") {
    const file = t.files?.[0];
    const { id, e: stage } = M;
    t.value = "";
    if (!file) return;
    toast("Uploading…");
    void uploadArt(id, stage, file).then(async (err) => {
      if (err) return toast(err);
      await reloadCards();
      toast(`New picture for ${DEF.get(id)?.name ?? id}${stage ? "+" + stage : ""}`);
    });
  } else if (t.id === "dataFile" && M?.kind === "data") {
    dataEvent("file", M.data, renderModal, t);
  }
}

/** Starts the game: the player's saved one, or a new player's. */
export function start(player: Me, saved: Game | null, notice: string, reload: () => Promise<void>) {
  me = player;
  // Admins get a link to the card studio.
  const studio = document.querySelector<HTMLElement>("#studioLink");
  if (studio) studio.hidden = !me.admin;
  reloadCards = async () => {
    await reload();
    render();
  };
  S = saved ?? newPlayer(freshGame);
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && M && !(M.kind === "data" && M.data.busy)) closeModal();
  });
  addEventListener("hashchange", () => {
    route();
    render();
    window.scrollTo(0, 0);
    void refreshCards();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshCards();
  });
  route();
  render();
  if (notice) toast(notice);
}
