import { ANGELS, ATTR, ATTRS, ITEMS, SCHOOLS, STATUSES, TIERS, TUNE } from "../data.js";
import { canUse, frontPreview, travelOptions } from "../rules/camp.js";
import {
  atFront,
  enemyDef,
  enemyName,
  findHabit,
  isKO,
  maxHpOf,
  maxMpOf,
  openTasks,
  partyUnits,
  schoolOf,
  spawnEnemy,
  spellCost,
  spellLvOf,
} from "../rules/core.js";
import { itemsLeft } from "../rules/fight.js";
import { DEED, tasksPlanned } from "../rules/spells.js";
import { viceNow } from "../rules/vices.js";
import { hydrate } from "../sprites.js";
import { state } from "../state.js";
import { modal } from "../views.js";
import { esc, inBattle, spellInfoHtml, viceConfirm } from "./parts.js";

// The picker dialog: items and their targets, spells, vices, travel, the Angel, About, help and
// the opening.

// The decisions made so far this turn, for the lists that must not promise the same item or task twice.
const plannedActs = (s) => (inBattle() && s.ui.plan && s.ui.plan.turn === s.turn ? s.ui.plan.acts : {});

/* ---------- picker dialog: items, item targets, spells, vices, travel, About ---------- */
export function pickerHtml() {
  const s = state,
    p = s.ui.picker;
  if (!p) return "";
  let title,
    sub = "",
    body;
  if (p.type === "about") {
    title = "About Angel Saga";
    body = aboutHtml();
  } else if (p.type === "help") {
    title = "How to play";
    body = helpHtml();
  } else if (p.type === "opening") {
    title = "The Saga of the Turning";
    body = openingHtml();
  } else if (p.type === "angel") {
    title = "The Angel's place";
    sub = `The law gives you the choosing. From hero level ${TUNE.angel.switchLevel}, the Angels page can give the place to the other.`;
    body = `<div class="angel-choice">${Object.entries(ANGELS)
      .map(
        ([id, a]) => `<button class="pick angel-pick" style="--c:${a.color}" data-action="pickAngel" data-who="${id}">
        <img src="${a.painting}" alt="${a.name}">
        <span class="angel-name">${a.name}</span>
        <span>${esc(a.claim)}</span>
        <span class="angel-gift">${esc(a.gift)}</span>
      </button>`,
      )
      .join("")}</div>`;
  } else if (p.type === "items") {
    const user = p.user && findHabit(s, p.user);
    title = inBattle() && user ? `${user.name}: use an item` : "Use an item";
    const left = (k) => (inBattle() && user ? itemsLeft(s, plannedActs(s), k, user.id) : s.bag[k]);
    const keys = Object.keys(ITEMS).filter((k) => left(k) > 0);
    body =
      keys
        .map(
          (k) => `<button class="pick" data-action="pickItem" data-item="${k}">
        <canvas class="px" data-sprite="item:${k}" data-s="3"></canvas>
        <span><span class="pk-name">${ITEMS[k].name}</span><span class="pk-meta">${ITEMS[k].desc}</span></span>
        <span class="cmd-key">×${left(k)}</span></button>`,
        )
        .join("") ||
      `<p class="modal-sub">${s.bag && Object.values(s.bag).some(Boolean) && inBattle() ? "Everything in the bag is already spoken for this turn." : "The bag is empty."}${inBattle() ? "" : " The Shop sells potions, ethers, feathers and cures."}</p>`;
  } else if (p.type === "target") {
    const key = p.item;
    title = ITEMS[key].name;
    sub = `${ITEMS[key].desc} You have ${s.bag[key]}.`;
    const units = inBattle()
      ? partyUnits(s)
      : [...s.habits].sort((a, b) => s.party.includes(b.id) - s.party.includes(a.id));
    const eligible = units.filter((u) => canUse(key, u, s));
    body =
      eligible
        .map(
          (u) => `<button class="pick" style="--c:${ATTR[u.attr].color}" data-action="useOn" data-id="${u.id}">
        <canvas class="px ${isKO(u) ? "is-ko" : ""}" data-sprite="comp:${u.id}" data-s="2"></canvas>
        <span><span class="pk-name">${esc(u.name)}</span><span class="pk-meta">${isKO(u) ? "Knocked out" : `${u.hp}/${maxHpOf(u, state)} HP · ${u.mp}/${maxMpOf(u)} MP`}${u.statuses.length ? " · " + u.statuses.map((x) => STATUSES[x.id].name).join(", ") : ""} · ${s.party.includes(u.id) ? "in the party" : "on the bench"}</span></span>
        <span class="cmd-key">USE</span></button>`,
        )
        .join("") || `<p class="modal-sub">No one needs this right now.</p>`;
  } else if (p.type === "spells") {
    const u = findHabit(s, p.user),
      sc = schoolOf(u),
      L = spellLvOf(u).level,
      cost = spellCost(u);
    title = `${u.name}: ${SCHOOLS[sc].name} LV ${L}`;
    sub = `Costs ${cost} MP (${u.mp} left).`;
    const taken = tasksPlanned(plannedActs(s), u.id);
    const tasks = openTasks(s, sc).filter((t) => !taken.includes(t.id));
    const deed = `<button class="pick" style="--c:${ATTR[u.attr].color}" data-action="cast" data-task="${DEED}" ${u.mp < cost ? "disabled" : ""}>
        <span class="ico" aria-hidden="true">${ATTR[u.attr].icon}</span>
        <span><span class="pk-name">${esc(u.name)}, just done</span><span class="pk-meta">${u.mp < cost ? "Not enough MP." : `The deed becomes ${SCHOOLS[sc].name} instead of a blow · ${cost} MP`}</span></span>
        <span class="cmd-key">CAST</span></button>`;
    body =
      spellInfoHtml(s, u) +
      deed +
      tasks
        .map(
          (
            t,
          ) => `<button class="pick" style="--c:${ATTR[u.attr].color}" data-action="cast" data-task="${t.id}" ${u.mp < cost ? "disabled" : ""}>
        <span class="ico" aria-hidden="true">${ATTR[u.attr].icon}</span>
        <span><span class="pk-name">${esc(t.name)}</span><span class="pk-meta">${u.mp < cost ? "Not enough MP." : `Cast ${SCHOOLS[sc].name} · ${cost} MP`}</span></span>
        <span class="cmd-key">CAST</span></button>`,
        )
        .join("");
  } else if (p.type === "vices") {
    title = "Pay the tithe";
    body =
      (p.result ? `<p class="modal-result">${esc(p.result)}</p>` : "") +
      (s.vices
        .map((v) => {
          const a = ATTR[v.attr],
            now = viceNow(v);
          return `<button class="pick" style="--c:var(--vice)" data-action="logVice" data-id="${v.id}">
        <span class="ico" aria-hidden="true">${a.icon}</span>
        <span><span class="pk-name">${esc(v.name)}</span><span class="pk-meta">−${now.drain} ${a.name} · −${now.cost} gold · paid ${v.count}×</span></span>
        <span class="cmd-key">PAY</span></button>${viceConfirm(s, v)}`;
        })
        .join("") || '<p class="modal-sub">No vice has been named yet.</p>') +
      (inBattle()
        ? '<p class="modal-sub">Vices are named at camp, on the Roster.</p>'
        : '<button class="btn small vice" data-action="newVice" style="align-self:flex-start">Name a new vice</button>');
  } else {
    title = "Travel";
    sub = "The road runs both ways.";
    const parts = [];
    if (!atFront(s)) {
      const f = frontPreview(s),
        d = enemyDef(f);
      parts.push(`<button class="pick" style="--c:var(--accent)" data-action="travel" data-to="front">
        <canvas class="px" data-sprite="enemy:${d.key}" data-s="1"></canvas>
        <span><span class="pk-name">Back to the front: ${esc(enemyName(f))}</span><span class="pk-meta">${esc(TIERS[d.tier - 1].region)} · ${f.hp} / ${f.maxHp} HP left</span></span>
        <span class="cmd-key">GO</span></button>`);
    }
    let lastTier = 0;
    for (const i of travelOptions(s)) {
      const e = spawnEnemy(i),
        d = enemyDef(e);
      if (d.tier !== lastTier) {
        parts.push(`<div class="pick-group">${esc(TIERS[d.tier - 1].region)} · Tier ${TIERS[d.tier - 1].roman}</div>`);
        lastTier = d.tier;
      }
      parts.push(`<button class="pick" data-action="travel" data-to="${i}">
        <canvas class="px" data-sprite="enemy:${d.key}" data-s="${d.base === "dragon" ? 1 : 2}"></canvas>
        <span><span class="pk-name">${esc(enemyName(e))}</span><span class="pk-meta">${e.maxHp} HP</span></span>
        <span class="cmd-key">GO</span></button>`);
    }
    body =
      parts.join("") ||
      '<p class="modal-sub">You have not passed any foe yet, so there is nowhere to travel back to.</p>';
  }
  return `<div class="modal-back" data-action="closePicker"></div>
    <section class="win modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-head"><h2 id="modal-title">${esc(title)}</h2><button class="btn small" data-action="closePicker">Close</button></div>
      ${sub ? `<p class="modal-sub">${esc(sub)}</p>` : ""}
      <div class="pick-list">${body}</div>
    </section>`;
}
// The About box, opened from the logo. Vite writes Angel Saga's version and Axis 2's into the page
// when it builds it, from their package.json files.
function aboutHtml() {
  const v = __AXIS_VERSIONS__;
  return `<p class="modal-sub">A habit tracker played as a fantasy game.</p>
    <dl class="about">
      <dt>Version</dt><dd>${esc(v.module)}</dd>
      <dt>Axis 2</dt><dd>${esc(v.suite)}</dd>
    </dl>
    ${import.meta.env.DEV ? '<p class="modal-sub">Development: these are the numbers of the last release.</p>' : ""}`;
}
// Just enough to get the game rolling. The rest is for the player to find, or in the manual.
function helpHtml() {
  return `<div class="help">
    <p><b>Your habits are your companions.</b> Call one from the Roster and choose what it trains.</p>
    <p><b>Do it, then strike.</b> When you've done a habit in real life, go to battle and attack with its companion. Every blow is a real repetition, and only you know if it was honest.</p>
    <p><b>Decide what one blow is.</b> Write it in each companion's Note, before you need it. <a href="https://github.com/diogo431107a-dev/axis2/blob/main/angelsaga/docs/honor.md" target="_blank" rel="noopener">Counting a deed</a> has advice.</p>
    <p><b>Tasks are spells.</b> Write one-off tasks in the Spellbook. When you finish one, a companion of its school casts it in battle. A habit just done can be cast as a spell too, instead of a blow.</p>
    <p><b>Pay your tithes.</b> Name your vices on the Roster. When one gets the better of you, pay the tithe. It will cost you.</p>
    <p><b>Five walk with you.</b> Choose the five you're working on now. The rest wait on the bench.</p>
    <p><b>Rest at the inn. Visit the shop.</b> Victories pay gold, so spend it.</p>
    <h3>What a habit can train</h3>
    <ul class="help-attrs">${ATTRS.map((a) => `<li><b style="color:${a.color}">${a.icon} ${a.name}</b> ${esc(a.blurb)}</li>`).join("")}</ul>
    <p>The rest is for you to find out.</p>
    <p class="help-links"><a href="https://github.com/diogo431107a-dev/axis2/blob/main/angelsaga/docs/manual.md" target="_blank" rel="noopener">Read the manual</a><button type="button" class="linkish" data-action="opening">Hear the tale again</button></p>
  </div>`;
}
// The story's opening: shown once to each hero, and again from the help.
function openingHtml() {
  return `<div class="help">
    <p>Heaven and Hell have never agreed on anything but this: a soul must move to be worth having.</p>
    <p>Then the Elder Dragon woke beneath the Ember Peaks. Where its breath settles, people go on doing today what they did yesterday, and they call this peace. The souls stopped moving.</p>
    <p>So Lunaria and Alecta, an angel and a devil, met on a bare hill under a full moon and made a wager. They would find one soul, so low and so unpromising that even the Dragon's children had stopped bothering with it. If that soul could turn, anyone could.</p>
    <p>They looked for a long time. In the end they found you.</p>
    <p>You wake in a cellar in the meadows. The villagers have a name for you, and it isn't kind. Something small rustles in the grass.</p>
    <button class="btn primary" data-action="afterOpening" style="align-self:flex-start">Get up</button>
  </div>`;
}
export function renderModal() {
  modal.innerHTML = pickerHtml();
  modal.hidden = !state.ui.picker;
  if (state.ui.picker) {
    hydrate(modal);
    // The first choice, so Enter picks it; Close only when there is none (Close comes first on the page).
    const first = modal.querySelector(".pick:not(:disabled)") || modal.querySelector(".modal-head .btn");
    if (first) first.focus();
  }
}
export function openPicker(p) {
  state.ui.picker = p;
  state.ui.confirmVice = null;
  renderModal();
}
export function closePicker() {
  state.ui.picker = null;
  state.ui.confirmVice = null;
  renderModal();
}
