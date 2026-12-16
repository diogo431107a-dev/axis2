import { ATTR, ATTRS, SCHOOLS, TUNE } from "../data.js";
import {
  actedThisTurn,
  findHabit,
  fleeLvOf,
  isKO,
  lvOf,
  masteryOf,
  maxHpOf,
  maxMpOf,
  pointsOf,
  spellLvOf,
} from "../rules/core.js";
import { viceNow } from "../rules/vices.js";
import { artUrl } from "../sprites.js";
import { state } from "../state.js";
import { ago, bar, esc, formErr, historyBox, hpBar, mpBar, pct, statusChips, viceConfirm } from "./parts.js";

// The Roster: companion cards and their forms, and the vices.

export function swapBox(s, id) {
  if (s.ui.swapFor !== id) return "";
  return `<div class="swap">
    <p>The party is full. Who should step out?</p>
    <div class="swap-list">${s.party.map((pid) => `<button class="btn small" data-action="swap" data-out="${pid}">${esc(findHabit(s, pid).name)}</button>`).join("")}
    <button class="btn small" data-action="cancelSwap">Cancel</button></div>
  </div>`;
}
export function statusNote(s, u) {
  const inParty = s.party.includes(u.id);
  if (isKO(u)) return inParty ? "Knocked out in the party" : "Knocked out on the bench";
  if (!inParty) return "On the bench";
  return actedThisTurn(s, u) ? "In party · acted this turn" : "In party · ready";
}
export function compCard(h) {
  const s = state,
    a = ATTR[h.attr],
    l = lvOf(h),
    m = masteryOf(h),
    sp = spellLvOf(h),
    fl = fleeLvOf(h);
  const inParty = s.party.includes(h.id);
  return `<article class="win comp ${inParty ? "in-party" : ""} ${isKO(h) ? "is-ko" : ""}" style="--c:${a.color}">
    <div class="comp-top">
      <img class="comp-portrait" src="${artUrl(a.cls, "webp")}" alt="${a.cls}">
      <div class="comp-id">
        ${s.ui.renameFor === h.id ? renameForm(h) : `<h3 class="comp-name">${esc(h.name)}</h3>`}
        <div class="comp-meta"><span class="attr-chip">${a.icon} +${pointsOf(h)} ${a.name}</span><span>${a.cls}</span></div>
        <div class="lvline"><span>LV ${l.level}</span>${bar(pct(l.into, l.need), a.color, "thin")}<span>${l.into}/${l.need}</span></div>
        <div class="lvline"><span>HP</span>${hpBar(h)}<span>${h.hp}/${maxHpOf(h, state)}</span></div>
        <div class="lvline"><span>MP</span>${mpBar(h)}<span>${h.mp}/${maxMpOf(h)}</span></div>
        ${statusChips(h)}
      </div>
    </div>
    <p class="foot-note last">${h.lastAt ? `Last done ${ago(h.lastAt)}` : h.checkins ? "Not done since dates were kept" : "Not done yet"}</p>
    ${h.note && s.ui.noteFor !== h.id ? `<p class="comp-note">${esc(h.note)}</p>` : ""}
    ${s.ui.noteFor === h.id ? noteForm(h) : ""}
    ${
      s.ui.skillsOpen[h.id]
        ? `<div class="skills">
      <div class="skill"><span class="k">Mastery</span><span class="v">LV ${m.level}</span><span class="n">${h.checkins} check-ins</span></div>
      <div class="skill"><span class="k">${SCHOOLS[a.school].name}</span><span class="v">LV ${sp.level}</span><span class="n">${h.casts} casts</span></div>
      <div class="skill"><span class="k">Flee</span><span class="v">LV ${fl.level}</span><span class="n">${h.escapes} escape${h.escapes === 1 ? "" : "s"} led</span></div>
    </div>`
        : ""
    }
    ${s.ui.historyOpen[h.id] ? historyBox(h.days, h.checkins) : ""}
    <div class="comp-foot"><span class="foot-note">${statusNote(s, h)}</span><button class="btn small" data-action="editNote" data-id="${h.id}">Note</button><button class="btn small" data-action="rename" data-id="${h.id}">Rename</button><button class="btn small" data-action="toggleSkills" data-id="${h.id}" aria-expanded="${!!s.ui.skillsOpen[h.id]}">Skills</button><button class="btn small" data-action="toggleHistory" data-id="${h.id}" aria-expanded="${!!s.ui.historyOpen[h.id]}">History</button>${
      inParty
        ? `<button class="btn small" data-action="bench" data-id="${h.id}">Bench</button>`
        : `<button class="btn small primary" data-action="join" data-id="${h.id}">Join party</button>`
    }<button class="btn small danger" data-action="askDelete" data-kind="habit" data-id="${h.id}">Delete</button></div>
    ${swapBox(s, h.id)}
    ${confirmBox(
      s,
      "habit",
      h.id,
      `Delete ${esc(h.name)} for good? Its level, skills and XP are lost, and its +${pointsOf(h)} ${a.name} leaves the hero's sheet, so the hero's level may drop.`,
    )}
  </article>`;
}
export function noteForm(h) {
  return `<form id="note-form" class="note-form" data-id="${h.id}">
    <textarea class="text-in" name="note" rows="3" maxlength="${TUNE.noteMax}" aria-label="Note on ${esc(h.name)}" placeholder="Why this habit? What counts as doing it? What is the goal now?">${esc(h.note)}</textarea>
    <div class="swap-list"><button type="submit" class="btn small primary">Save</button>
    <button type="button" class="btn small" data-action="cancelNote">Cancel</button></div>
  </form>`;
}
// A new name for a companion, in place of its name on the card.
export function renameForm(h) {
  return `<form id="rename-form" class="rename-form" data-id="${h.id}" autocomplete="off">
    <input class="text-in" name="name" maxlength="${TUNE.nameMax}" value="${esc(h.name)}" aria-label="New name for ${esc(h.name)}">
    <div class="form-actions"><button type="submit" class="btn small primary">Save</button>
    <button type="button" class="btn small" data-action="cancelRename">Cancel</button></div>
  </form>`;
}
export function viceCard(v) {
  const a = ATTR[v.attr],
    now = viceNow(v);
  return `<article class="win comp vice-card" style="--c:${a.color}">
    <div class="comp-id">
      <h3 class="comp-name">${esc(v.name)}</h3>
      <div class="comp-meta"><span class="attr-chip">${a.icon} drains ${a.name}</span><span>paid ${v.count}×</span></div>
      <p class="foot-note">Next tithe: −${now.drain} ${a.name} and −${now.cost} gold.</p>
      <p class="foot-note last">${v.times.length ? `Last paid ${ago(v.times[v.times.length - 1])}` : v.count ? "Not paid since dates were kept" : "Never paid"}</p>
    </div>
    ${state.ui.historyOpen[v.id] ? historyBox(v.times, v.count) : ""}
    <div class="comp-foot"><span class="acts"><button class="btn small" data-action="toggleHistory" data-id="${v.id}" aria-expanded="${!!state.ui.historyOpen[v.id]}">History</button><button class="btn small danger" data-action="askDelete" data-kind="vice" data-id="${v.id}">Delete</button><button class="btn small vice" data-action="logVice" data-id="${v.id}">Pay the tithe</button></span></div>
    ${viceConfirm(state, v)}
    ${confirmBox(state, "vice", v.id, `Stop tracking ${esc(v.name)}? The points it already took stay taken.`)}
  </article>`;
}
// Asks before deleting a companion or a vice (state.ui.confirmDelete).
export function confirmBox(s, kind, id, text) {
  const c = s.ui.confirmDelete;
  if (!c || c.kind !== kind || c.id !== id) return "";
  return `<div class="swap confirm">
    <p>${text}</p>
    <div class="swap-list"><button class="btn small danger" data-action="confirmDelete">Delete</button>
    <button class="btn small" data-action="cancelConfirm">Keep</button></div>
  </div>`;
}

// Starts on the attribute the Roster is filtered to, or the first one.
export function attrPicker(prefix, withClass) {
  const pick = ATTR[state.ui.filter] ? state.ui.filter : ATTRS[0].id;
  return `<div class="attr-pick">${ATTRS.map((a) => `<label style="--c:${a.color}"><input type="radio" name="attr" id="${prefix}-attr-${a.id}" value="${a.id}" ${a.id === pick ? "checked" : ""}><span>${a.icon} ${a.name}${withClass ? " · " + a.cls : ""}</span></label>`).join("")}</div>`;
}

export function addForm() {
  return `<section class="win">
    <h2 class="sect">New companion</h2>
    <form id="add-form" class="add-form" autocomplete="off">
      <div class="field full">
        <label for="f-name">Habit</label>
        <input class="text-in" id="f-name" name="name" maxlength="${TUNE.nameMax}"placeholder="e.g. Stretch before bed">
      </div>
      <fieldset class="field full" style="border:0;padding:0;margin:0">
        <span>What it trains <button type="button" class="linkish" data-action="help">What do these mean?</button></span>
        ${attrPicker("f", true)}
      </fieldset>
      <div class="form-actions full">
        ${formErr()}
        <button type="button" class="btn small" data-action="toggleAdd">Cancel</button>
        <button type="submit" class="btn primary">Call them</button>
      </div>
    </form>
  </section>`;
}
export function addViceForm() {
  const D = TUNE.vice;
  return `<section class="win">
    <h2 class="sect">Name a vice</h2>
    <form id="vice-form" class="add-form" autocomplete="off">
      <div class="field">
        <label for="vf-name">Bad habit</label>
        <input class="text-in" id="vf-name" name="name" maxlength="${TUNE.nameMax}" placeholder="e.g. Late-night snacking">
      </div>
      <div class="field">
        <span>Each time it is paid</span>
        <div class="slider"><label for="vf-drain">Points taken <output id="vf-drain-v">${D.drain}</output></label>
          <input type="range" id="vf-drain" name="drain" min="1" max="10" step="1" value="${D.drain}" data-out="vf-drain-v"></div>
        <div class="slider"><label for="vf-cost">Gold it costs <output id="vf-cost-v">${D.cost}</output></label>
          <input type="range" id="vf-cost" name="cost" min="0" max="50" step="1" value="${D.cost}" data-out="vf-cost-v"></div>
      </div>
      <fieldset class="field full" style="border:0;padding:0;margin:0">
        <span>Attribute it drains</span>
        ${attrPicker("vf", false)}
      </fieldset>
      <div class="form-actions full">
        ${formErr()}
        <button type="button" class="btn small" data-action="toggleAddVice">Cancel</button>
        <button type="submit" class="btn primary">Name it</button>
      </div>
    </form>
  </section>`;
}

export function rosterView() {
  const s = state,
    f = s.ui.filter;
  // party first, then the bench; each by level (highest first), then most recently used
  const list = s.habits
    .filter((h) => f === "all" || h.attr === f)
    .sort(
      (a, b) =>
        s.party.includes(b.id) - s.party.includes(a.id) ||
        lvOf(b).level - lvOf(a).level ||
        b.lastActedTurn - a.lastActedTurn,
    );
  const vices = s.vices.filter((v) => f === "all" || v.attr === f);
  return `<main style="display:flex;flex-direction:column;gap:16px">
    <div class="page-head">
      <div>
        <h1 class="page-title">Roster</h1>
        <p class="page-sub">Those who answered.</p>
      </div>
      ${s.ui.adding ? "" : '<button class="btn primary" data-action="toggleAdd">Call a companion</button>'}
    </div>
    ${s.ui.adding ? addForm() : ""}
    <div class="filters" role="group" aria-label="Filter by attribute">
      <button class="fchip" data-action="filter" data-attr="all" aria-pressed="${f === "all"}">All · ${s.habits.length}</button>
      ${ATTRS.map((a) => `<button class="fchip" style="--c:${a.color}" data-action="filter" data-attr="${a.id}" aria-pressed="${f === a.id}">${a.name} · ${s.habits.filter((h) => h.attr === a.id).length}</button>`).join("")}
    </div>
    <div class="cards">${list.map(compCard).join("") || '<p class="page-sub">No companions train this attribute yet.</p>'}</div>
    <div class="page-head" style="margin-top:12px">
      <div>
        <h2 class="section-title">Vices</h2>
        <p class="page-sub">The Dragon keeps accounts.</p>
      </div>
      ${s.ui.addingVice ? "" : '<button class="btn vice" data-action="toggleAddVice">Name a vice</button>'}
    </div>
    ${s.ui.addingVice ? addViceForm() : ""}
    <div class="cards">${vices.map(viceCard).join("") || '<p class="page-sub">No vice has been named here.</p>'}</div>
  </main>`;
}
