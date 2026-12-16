import { ATTR, ATTRS, TIERS, TUNE } from "../data.js";
import { account } from "../net.js";
import { frontPreview } from "../rules/camp.js";
import {
  actedThisTurn,
  atFront,
  canAct,
  enemyDef,
  enemyName,
  findHabit,
  hasStatus,
  heroInfo,
  isKO,
  lvOf,
  maxHpOf,
  openTasks,
  partyUnits,
  sheetAttr,
} from "../rules/core.js";
import { titleOf, titleVoice } from "../rules/progress.js";
import { state } from "../state.js";
import { angelPlace, bagCount, bar, esc, hpBar, mpBar, pct, shortDate, statusChips } from "./parts.js";

// Camp: the hero's sheet, the current foe, the party and the Chronicle.

export function memberSlot(s, id) {
  const u = findHabit(s, id),
    ko = isKO(u),
    a = ATTR[u.attr];
  const st = ko
    ? ["ko", "KNOCKED OUT"]
    : hasStatus(u, "freeze")
      ? ["done", "FROZEN"]
      : actedThisTurn(s, u)
        ? ["done", "ACTED"]
        : ["ready", "READY"];
  return `<div class="slot ${ko ? "is-ko" : ""}" style="--c:${a.color}">
    <canvas class="px" data-sprite="comp:${u.id}" data-s="3"></canvas>
    <div class="s-name">${esc(u.name)}</div>
    <div class="s-meta">${a.icon} LV ${lvOf(u).level}</div>
    ${hpBar(u)}
    ${mpBar(u)}
    <div class="s-hp">${u.hp}/${maxHpOf(u, state)} HP · ${u.mp} MP</div>
    ${statusChips(u)}
    <span class="state ${st[0]}">${st[1]}</span>
  </div>`;
}

export function turnCard(s) {
  const t = s.lastTurn;
  if (!t || t.dismissed) return "";
  const rows = t.events.map(
    (e) =>
      `<li><b>${esc(e.name)}</b> took ${e.dmg} from ${esc(e.move)}${e.hits > 1 ? ` ×${e.hits}` : ""}${e.guarded ? " (guarded)" : ""}${e.ko ? ` and was <b class="ko-t">knocked out</b>` : ""}.</li>`,
  );
  t.ticks.forEach((k) =>
    rows.push(
      `<li><b>${esc(k.name)}</b> lost ${k.dmg} HP to poison${k.ko ? ' and was <b class="ko-t">knocked out</b>' : ""}.</li>`,
    ),
  );
  if (t.charmed) rows.unshift("<li>The foe was charmed and lost its turn.</li>");
  if (!rows.length) rows.push("<li>No one in the party could be reached.</li>");
  if (t.gameOver) {
    const paid = (t.lost || []).filter((l) => l.xp);
    rows.push(
      `<li><b>The party fell.</b> It woke at camp with 1 HP each, and the foe keeps its wounds.${paid.length ? ` The fall cost XP: ${paid.map((l) => `${esc(l.name)} −${l.xp}`).join(", ")}.` : ""}</li>`,
    );
  }
  return `<section class="win report" aria-label="Last turn">
    <h2 class="sect">Last turn <span>Turn ${t.turn}</span></h2>
    <p>${esc(t.foe)} answered the party's turn.</p>
    <ul class="report-list">${rows.join("")}</ul>
    <button class="btn small" data-action="dismissTurn">Got it</button>
  </section>`;
}

export function heroSheet(s) {
  const hi = heroInfo(s);
  const vals = ATTRS.map((a) => sheetAttr(s, a.id));
  const top = Math.max(1, ...vals);
  return `<section class="win" aria-label="Hero">
    <div class="hero-head">
      <canvas class="px" data-sprite="hero" data-s="6"></canvas>
      <div class="hero-meta">
        <div class="eyebrow">The hero</div>
        <h1 class="hero-name">${esc(s.hero.name)}</h1>
        <div class="hero-title"><span class="voice">${titleVoice(s)}</span> ${esc(titleOf(s))}</div>
        <div class="hero-lv"><span>Level <b>${hi.level}</b></span><span class="num">${hi.into} / ${hi.need} pts</span></div>
        ${bar(pct(hi.into, hi.need), "var(--accent)")}
        <div class="hero-lv"><span>${hi.total} attribute points</span><span>Fame <b>${s.fame}</b></span></div>
        <div class="hero-lv"><span>Hall of Fame</span><button class="linkish" data-action="nav" data-view="fame">${account.rank ? `Rank #${account.rank} by fame` : "See the ranking"}</button></div>
      </div>
    </div>
    <h2 class="sect">Attributes</h2>
    <ul class="attrs">
      ${ATTRS.map(
        (a, i) => `<li class="attr">
        <span class="ico" aria-hidden="true">${a.icon}</span>
        <span class="nm" style="color:${a.color}">${a.name}</span>
        <span class="lv">${vals[i]}</span>
        ${bar(pct(vals[i], top), a.color, "thin")}
      </li>`,
      ).join("")}
    </ul>
  </section>`;
}

const CHRONICLE_SHORT = 6;
export function campView() {
  const s = state,
    e = s.enemy,
    def = enemyDef(e),
    tier = TIERS[def.tier - 1];
  const members = partyUnits(s);
  const ready = members.filter((u) => canAct(s, u)).length;
  const allDown = members.length && members.every(isKO);
  const slots = [];
  for (let i = 0; i < TUNE.partySize; i++) {
    const id = s.party[i];
    slots.push(id ? memberSlot(s, id) : `<div class="slot empty">Empty slot</div>`);
  }
  const readyText = !s.habits.length
    ? "No one has answered yet. Keep a habit, and someone will."
    : !members.length
      ? "The party is empty. Add companions from the Roster."
      : allDown
        ? "All have fallen. Only a Phoenix Feather raises them."
        : ready === members.length
          ? `All ${members.length} companions are ready.`
          : ready
            ? `${ready} of ${members.length} still to act this turn.`
            : "Everyone has acted. The foe answers when you return to battle.";
  const front = atFront(s)
    ? ""
    : (() => {
        const f = frontPreview(s);
        return `<p class="front-note">You travelled back. ${esc(enemyName(f))} waits at the front with ${f.hp} / ${f.maxHp} HP.</p>`;
      })();
  return `<main class="camp">
    <div class="camp-col">${heroSheet(s)}</div>
    <div class="camp-col">
      ${turnCard(s)}
      <section class="win" aria-label="Current foe">
        <h2 class="sect">Current foe <span>${esc(tier.region)} · Tier ${tier.roman}</span></h2>
        <div class="foe">
          <div class="foe-art"><canvas class="px" data-sprite="enemy:${def.key}" data-s="${def.tier <= 2 ? 5 : 4}"></canvas></div>
          <div class="foe-info">
            <div class="foe-name">${esc(enemyName(e))}</div>
            <p class="lore">${esc(def.lore)}</p>
            ${front}
            ${bar(pct(e.hp, e.maxHp), null, "hp")}
            <div class="hp-row"><span>${e.hp < e.maxHp ? "Wounded" : "Unhurt"}</span><span class="num" style="font-size:9px">${e.hp} / ${e.maxHp} HP</span></div>
            <div class="fight-row">
              ${
                s.habits.length
                  ? `<button class="btn primary" data-action="fight" ${members.length && !allDown ? "" : "disabled"}>Fight</button>`
                  : '<button class="btn primary" data-action="firstHabit">Call your first companion</button>'
              }
              <button class="btn small" data-action="openTravel">Travel</button>
              <button class="btn small" data-action="inn">Inn</button>
            </div>
            <span class="ready-note">${readyText}</span>
          </div>
        </div>
      </section>
      <section class="win" aria-label="Party">
        <h2 class="sect">Party <span class="num">${s.party.length} / ${TUNE.partySize}</span></h2>
        <div class="party-slots">${slots.join("")}</div>
        ${angelPlace(s)}
        <div class="party-foot">
          <span>Bag: ${bagCount(s)} item${bagCount(s) === 1 ? "" : "s"} · ${openTasks(s).length} open tasks</span>
          <span class="acts">
            <button class="btn small vice" data-action="openVices">Pay the tithe</button>
            <button class="btn small" data-action="openItems" ${bagCount(s) ? "" : "disabled"}>Use item</button>
            <button class="btn small" data-action="nav" data-view="roster">Roster</button>
          </span>
        </div>
      </section>
      <section class="win" aria-label="Chronicle">
        <h2 class="sect">Chronicle${
          s.log.length > CHRONICLE_SHORT
            ? `<button class="linkish" data-action="toggleChronicle" aria-expanded="${s.ui.chronicleAll}">${s.ui.chronicleAll ? "Show less" : `Show all ${s.log.length}`}</button>`
            : ""
        }</h2>
        <ol class="log ${s.ui.chronicleAll ? "all" : ""}">${(s.ui.chronicleAll
          ? s.log
          : s.log.slice(0, CHRONICLE_SHORT)
        )
          .map(
            (l) =>
              `<li><span class="d">${l.at ? `<span class="dt">${shortDate(l.at)}</span>` : ""}T${l.turn}</span><span>${esc(l.text)}</span></li>`,
          )
          .join("")}</ol>
      </section>
    </div>
  </main>`;
}
