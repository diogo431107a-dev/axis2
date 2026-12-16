import { ANGELS, ATTR, ITEMS, SCHOOLS, TIERS, TUNE } from "./data.js";
import { returnToFront, travelTo } from "./rules/camp.js";
import {
  actedThisTurn,
  addLog,
  canAct,
  enemyDef,
  enemyName,
  findHabit,
  hasStatus,
  isKO,
  lvOf,
  maxHpOf,
  schoolOf,
  spellLvOf,
} from "./rules/core.js";
import {
  attack,
  attemptFlee,
  blowAgainst,
  endTurn,
  itemsLeft,
  memberGuard,
  memberItem,
  nextToPlan,
  toPlan,
  turnDone,
} from "./rules/fight.js";
import { finishSession, startSession } from "./rules/progress.js";
import { DEED, castSpell } from "./rules/spells.js";
import { BT, ENEMY_FEET, addFloater, dur, ease, foeTop, lunge, retreat, slotPos, tween, wait } from "./scene.js";
import { play } from "./sound.js";
import { SH, SW, hydrate } from "./sprites.js";
import { state } from "./state.js";
import { go, render } from "./views.js";
import {
  angelPlace,
  bagCount,
  effectChips,
  esc,
  foeChips,
  hpBar,
  inBattle,
  mpBar,
  pct,
  statusChips,
} from "./views/parts.js";
import { closePicker, openPicker } from "./views/picker.js";

// The battle screen: its HTML, the command list and log, the turn's plan, and the turn played out.

export function battleView() {
  const e = state.enemy,
    def = enemyDef(e),
    tier = TIERS[def.tier - 1];
  return `<main class="battle">
    <section class="win plate" aria-live="polite">
      <div>
        <div class="tier-tag" id="pl-tier">${esc(tier.region)} · Tier ${tier.roman}</div>
        <div class="plate-name" id="pl-name">${esc(enemyName(e))}</div>
      </div>
      <div class="plate-hp" id="pl-hp">${e.hp} / ${e.maxHp} HP</div>
      <div class="bar hp"><i id="pl-fill" style="width:${pct(e.hp, e.maxHp)}"></i></div>
      <div class="sts pl-fx" id="pl-fx">${foeChips(state)}</div>
    </section>
    <div class="stage">
      <canvas id="stage" width="${SW}" height="${SH}" aria-label="Battle scene"></canvas>
      <div class="loot" id="loot" hidden></div>
    </div>
    <div class="cmd-wrap">
      <section class="win">
        <h2 class="sect">Party turn <span id="turn-label">Turn ${state.turn}</span></h2>
        <div id="angel-place"></div>
        <div class="cmd-list" id="cmd-list"></div>
        <p class="keys"><kbd>A</kbd> Attack <kbd>S</kbd> Spell <kbd>I</kbd> Item <kbd>G</kbd> Guard <kbd>Space</kbd> Skip · <kbd>P</kbd> <kbd>N</kbd> Previous, next · <kbd>Enter</kbd> End turn · <kbd>R</kbd> Run</p>
      </section>
      <section class="win blog-wrap">
        <h2 class="sect">Battle log</h2>
        <ol class="log" id="blog"></ol>
        <div class="cmd-actions">
          <button class="btn small vice" data-action="openVices" id="vice-btn">Pay the tithe</button>
          <button class="btn small" data-action="endTurn" id="endturn-btn">End turn <kbd>Enter</kbd></button>
        </div>
        <button class="btn" data-action="flee" id="flee-btn">Run <kbd>R</kbd></button>
      </section>
    </div>
  </main>`;
}

export function setPlate(e, hp) {
  const def = enemyDef(e),
    tier = TIERS[def.tier - 1];
  const q = (id) => document.getElementById(id);
  if (!q("pl-name")) return;
  q("pl-tier").textContent = `${tier.region} · Tier ${tier.roman}`;
  q("pl-name").textContent = enemyName(e);
  q("pl-hp").textContent = `${hp} / ${e.maxHp} HP`;
  q("pl-fill").style.width = pct(hp, e.maxHp);
}
export function updateHud() {
  const gold = document.getElementById("hud-gold");
  if (gold) gold.textContent = state.hero.gold;
  const turn = document.getElementById("hud-turn");
  if (turn) turn.textContent = state.turn;
  const label = document.getElementById("turn-label");
  if (label) label.textContent = `Turn ${state.turn}`;
}
export function rowStatus(s, u) {
  if (isKO(u)) return "knocked out";
  if (hasStatus(u, "freeze")) return "frozen this turn";
  if (actedThisTurn(s, u)) return u.guardTurn === s.turn ? "guarding" : "acted this turn";
  return `about ${Math.round(blowAgainst(s, u))} damage`;
}
// A decision, in a word or two, for the chip on a companion's row.
export function planWords(s, act) {
  if (act.kind === "attack") return "ATTACK";
  if (act.kind === "guard") return "GUARD";
  if (act.kind === "skip") return "SKIP";
  if (act.kind === "spell") {
    const t = act.task !== DEED && s.tasks.find((x) => x.id === act.task);
    return t ? `SPELL · ${t.name}` : "SPELL · just done";
  }
  const to = findHabit(s, act.target);
  return `${ITEMS[act.item].name.toUpperCase()} → ${to ? to.name : "?"}`;
}
export function updateCmd() {
  const list = document.getElementById("cmd-list");
  if (!list) return;
  const s = state,
    p = currentPlan();
  list.innerHTML =
    s.party
      .map((id) => {
        const u = findHabit(s, id),
          a = ATTR[u.attr],
          ko = isKO(u),
          act = p.acts[id];
        const off = !canAct(s, u) || BT.busy;
        const sc = schoolOf(u);
        const asked = !BT.busy && p.at === id,
          acting = BT.busy && p.acting === id;
        const items = Object.keys(ITEMS).some((k) => itemsLeft(s, p.acts, k, id) > 0);
        const chip = act ? `<span class="plan-chip">${esc(planWords(s, act))}</span>` : "";
        return `<div class="cmd-row ${ko ? "is-ko" : ""} ${!canAct(s, u) ? "is-off" : ""} ${asked ? "is-asked" : ""} ${acting ? "is-acting" : ""}" style="--c:${a.color}" data-action="ask" data-id="${id}">
      <canvas class="px" data-sprite="comp:${u.id}" data-s="2"></canvas>
      <span><span class="cmd-name">${esc(u.name)}</span><span class="cmd-meta">${a.icon} ${a.cls} · LV ${lvOf(u).level} · ${rowStatus(s, u)}</span>
        <span class="cmd-bars">${hpBar(u)}<span>${u.hp}/${maxHpOf(u, state)}</span>${mpBar(u)}<span>${u.mp} MP</span></span>${chip}${statusChips(u, effectChips(s, u))}</span>
      <span class="row-cmds">
        <button class="btn small primary" data-action="plan" data-kind="attack" data-id="${id}" title="A deed done (A)" ${off ? "disabled" : ""}>Attack</button>
        <button class="btn small magic" data-action="openSpells" data-user="${id}" title="${SCHOOLS[sc].name} LV ${spellLvOf(u).level} (S)" ${off ? "disabled" : ""}>Spell</button>
        <button class="btn small" data-action="openItems" data-user="${id}" title="Item (I)" ${off || !bagCount(s) || !items ? "disabled" : ""}>Item</button>
        <button class="btn small" data-action="plan" data-kind="guard" data-id="${id}" title="Guard (G)" ${off ? "disabled" : ""}>Guard</button>
        <button class="btn small" data-action="plan" data-kind="skip" data-id="${id}" title="Do nothing this turn (Space)" ${off ? "disabled" : ""}>Skip</button>
      </span>
    </div>`;
      })
      .join("") || '<p class="hint">No one is in the party. Add companions from the Roster.</p>';
  hydrate(list);
  const fx = document.getElementById("pl-fx");
  if (fx) fx.innerHTML = foeChips(s);
  const place = document.getElementById("angel-place");
  if (place) {
    place.innerHTML = angelPlace(s);
    hydrate(place);
  }
  ["flee-btn", "endturn-btn", "vice-btn"].forEach((id) => {
    const b = document.getElementById(id);
    if (b) b.disabled = BT.busy;
  });
  updateHud();
}
export function updateBattleLog() {
  const el = document.getElementById("blog");
  if (el)
    el.innerHTML = state.log
      .slice(0, 5)
      .map((l) => `<li><span class="d">T${l.turn}</span><span>${esc(l.text)}</span></li>`)
      .join("");
}
export async function showBanner(html, ms) {
  const loot = document.getElementById("loot");
  if (!loot) return;
  loot.innerHTML = html;
  loot.hidden = false;
  await wait(dur(ms));
  loot.hidden = true;
}
export async function playFoeTurn(rep) {
  if (rep.charmed) {
    await showBanner(
      `<b>Turn ${rep.turn}: ${esc(rep.foe)} is charmed</b>It loses its turn${rep.lostCharge ? ", and the strength it gathered" : ""}.`,
      1200,
    );
  } else if (rep.charging) {
    play("charge");
    await tween(dur(700), (t) => {
      BT.ex = -6 * Math.sin(Math.PI * t);
      BT.shake = 0.5 * Math.sin(Math.PI * t);
    });
    updateCmd();
    await showBanner(
      `<b>Turn ${rep.turn}: ${esc(rep.foe)} gathers its strength</b>Its next attack lands ${TUNE.charge.mult}× as hard.`,
      1500,
    );
  } else {
    await tween(dur(rep.unleashed ? 320 : 200), (t) => {
      BT.ex = (rep.unleashed ? 44 : 30) * ease(t);
    });
    if (rep.events.length) play(rep.unleashed ? "crit" : "hurt");
    rep.events.forEach((ev) => {
      BT.hits[ev.id] = 1;
      const p = slotPos(ev.id);
      addFloater("-" + ev.dmg, p[0], p[1] - 40, "#ff6b6b", rep.unleashed);
    });
    updateCmd();
    await tween(dur(240), (t) => {
      BT.ex = (rep.unleashed ? 44 : 30) * (1 - ease(t));
    });
  }
  if (rep.ticks.length) {
    await wait(dur(350));
    play("hurt");
    rep.ticks.forEach((k) => {
      const p = slotPos(k.id);
      addFloater("-" + k.dmg, p[0], p[1] - 40, "#7ccf5a", false);
    });
  }
  if (rep.regen.length) {
    await wait(dur(300));
    play("heal");
    rep.regen.forEach((r) => {
      const p = slotPos(r.id);
      addFloater(r.hp ? "+" + r.hp : "+MP", p[0], p[1] - 40, "#7cf0a0", false);
    });
    updateCmd();
  }
  if (rep.charmed || rep.charging) return;
  const moves =
    rep.events
      .map((e) => e.move)
      .filter((m, i, a) => a.indexOf(m) === i)
      .join(" + ") || "nothing";
  const total = rep.events.reduce((a, e) => a + e.dmg, 0) + rep.ticks.reduce((a, k) => a + k.dmg, 0);
  const kos = rep.events.filter((e) => e.ko).length + rep.ticks.filter((k) => k.ko).length;
  await showBanner(
    `<b>Turn ${rep.turn}: ${esc(rep.foe)} ${rep.unleashed ? "unleashes" : "uses"} ${esc(moves)}</b>${total} damage${kos ? ` · ${kos} knocked out` : ""}`,
    1300,
  );
}
export async function finishGameOver() {
  BT.allDown = true;
  play("gameOver");
  await showBanner("<b>The party falls</b>…and wakes at camp. The foe keeps its wounds.", 2200);
  BT.allDown = false;
  state.lastRewards = finishSession(state);
  go(state.lastRewards ? "rewards" : "camp");
}
export async function finishVictory(kill) {
  play("foeDown");
  await tween(dur(900), (t) => {
    BT.dissolve = t;
  });
  play("victory");
  await showBanner(
    `<b>Victory!</b>${esc(enemyName(kill.killed))} defeated · +${kill.pay.xp} XP · +${kill.pay.gold} gold`,
    1600,
  );
  const r = (state.lastRewards = finishSession(state));
  go("rewards");
  if (r && grewUp(r)) play("levelUp", 150);
}
// Whether the battle report shows anything going up: a companion's level or skills, the hero, a title.
const grewUp = (r) =>
  r.hero1 > r.hero0 ||
  r.title1 !== r.title0 ||
  r.members.some((c) => c.lv1 > c.lv0 || c.m1 > c.m0 || c.sp1 > c.sp0 || c.fl1 > c.fl0);
// The Angel's arrival: her painting fills the screen, until a click or a short wait. The flag lives in
// the saved game, so a reload or a victory on that turn only puts it off to the next chance.
export async function angelArrives() {
  const a = state.angel;
  if (!a.arriving) return;
  a.arriving = false;
  const def = ANGELS[a.who];
  updateBattleLog();
  if (document.hidden) return;
  play("angel");
  const el = document.createElement("div");
  el.className = "angel-arrival";
  el.style.setProperty("--c", def.color);
  el.innerHTML = `<img src="${def.painting}" alt="${def.name}"><p>${esc(def.arrives)}</p>`;
  document.body.append(el);
  await new Promise((done) => {
    el.addEventListener("click", done, { once: true });
    setTimeout(done, dur(3400));
  });
  el.remove();
}
// Runs the foe's turn (animated) and handles Game Over. Returns true if the battle ended.
export async function runFoeTurn() {
  BT.busy = true;
  updateCmd();
  await wait(dur(250));
  const rep = endTurn(state);
  await playFoeTurn(rep);
  if (rep.gameOver) {
    await finishGameOver();
    return true;
  }
  await angelArrives();
  BT.busy = false;
  updateCmd();
  updateBattleLog();
  return false;
}
// Keeps the battle rolling: whenever no one can act (all acted, frozen or down), the foe takes its turn,
// again and again if needed, until someone can act or the party falls. Then the next turn is planned,
// and the battle log shows what the turn did.
export async function afterAction() {
  let guard = 0;
  while (inBattle() && turnDone(state) && guard++ < 20) {
    if (await runFoeTurn()) return;
  }
  BT.busy = false;
  updateCmd();
  updateBattleLog();
}
// Shared ending for any action: burn, counters, Lunaria's extra blow. Returns true when the battle is
// over (victory or the party's fall), which this also plays out.
export async function resolveOutcome(id, res) {
  if (res.burn) {
    const p = slotPos(id);
    BT.hits[id] = 1;
    play("hurt");
    addFloater("-" + res.burn, p[0], p[1] - 40, "#f08a3a", false);
    await wait(dur(300));
  }
  if (res.counter && res.counter.length) {
    await tween(dur(160), (t) => {
      BT.ex = 24 * ease(t);
    });
    play("hurt");
    res.counter.forEach((ev) => {
      BT.hits[ev.id] = 1;
      const p = slotPos(ev.id);
      addFloater("-" + ev.dmg, p[0], p[1] - 40, "#ff6b6b", false);
    });
    updateCmd();
    await tween(dur(220), (t) => {
      BT.ex = 24 * (1 - ease(t));
    });
    await wait(dur(380));
  }
  if (res.echo) {
    await lunge(id);
    play("hit");
    BT.flash = 1;
    addFloater(String(res.echo.dmg), ENEMY_FEET[0], foeTop(), ANGELS.lunaria.color, false);
    setPlate(BT.shown, res.echo.hpAfter);
    await wait(dur(120));
    await retreat(id);
  }
  if (res.gameOver) {
    await finishGameOver();
    return true;
  }
  if (res.kill) {
    await finishVictory(res.kill);
    return true;
  }
  return false;
}

/* ---------- the turn's plan ---------- */
// The turn being planned: whose decision is asked for (`at`), the decisions made (`acts`), and during
// the execution, who is acting. It lives in the page only, so a reload simply starts the plan again.
export function currentPlan() {
  let p = state.ui.plan;
  if (!p || p.turn !== state.turn) {
    p = state.ui.plan = { turn: state.turn, at: null, acts: {}, acting: null };
    p.at = nextToPlan(state, p.acts, null);
  }
  if (BT.busy) return p;
  // Someone frozen or knocked out since (a tithe's ailment) has no say any more.
  const can = toPlan(state).map((u) => u.id);
  for (const id of Object.keys(p.acts)) if (!can.includes(id)) delete p.acts[id];
  if (!can.includes(p.at)) p.at = nextToPlan(state, p.acts, null) ?? can[0] ?? null;
  return p;
}
const canPlan = (id) => !BT.busy && inBattle() && toPlan(state).some((u) => u.id === id);
// Records a decision and asks the next member who has none. When everyone has one, the turn plays out.
export function decide(id, act) {
  if (!canPlan(id)) return;
  const p = currentPlan();
  p.acts[id] = act;
  play("pick");
  const next = nextToPlan(state, p.acts, id);
  if (next === null) {
    runTurn();
    return;
  }
  p.at = next;
  updateCmd();
}
// Moves the box to a member, to make or change its decision.
export function askMember(id) {
  if (!canPlan(id)) return;
  currentPlan().at = id;
  updateCmd();
}
// P and N: the previous or next member who can act, without wrapping.
export function stepAsk(dir) {
  if (BT.busy || !inBattle()) return;
  const ids = toPlan(state).map((u) => u.id),
    p = currentPlan();
  const i = ids.indexOf(p.at);
  const j = Math.max(0, Math.min(ids.length - 1, (i < 0 ? 0 : i) + dir));
  if (ids[j]) askMember(ids[j]);
}
// A key pressed for the member being asked: A, G and Space decide at once; S and I open their lists.
export function planFor(kind) {
  const id = currentPlan().at;
  if (!id || !canPlan(id)) return;
  if (kind === "spell") openPicker({ type: "spells", user: id });
  else if (kind === "item") {
    if (Object.keys(ITEMS).some((k) => itemsLeft(state, currentPlan().acts, k, id) > 0))
      openPicker({ type: "items", user: id });
  } else decide(id, { kind });
}
// After a tithe: an ailment may have frozen someone. If no one can act the foe rolls on; if everyone
// left has a decision, the turn plays out.
export function planChanged() {
  if (BT.busy || !inBattle()) return;
  if (turnDone(state)) {
    BT.busy = true;
    updateCmd();
    wait(dur(400)).then(afterAction);
    return;
  }
  const p = currentPlan();
  if (Object.keys(p.acts).length && nextToPlan(state, p.acts, null) === null) runTurn();
  else updateCmd();
}
// Enter, End turn, or the last decision made: the decisions play out in party order, then the foe's
// turn. Whoever has no decision does nothing. Someone knocked out by a counter on the way loses theirs.
export async function runTurn() {
  if (BT.busy || !inBattle() || !state.party.length) return;
  const p = currentPlan();
  BT.busy = true;
  updateCmd();
  for (const id of [...state.party]) {
    const act = p.acts[id],
      u = findHabit(state, id);
    if (!act || act.kind === "skip" || !u || !canAct(state, u)) continue;
    p.acting = id;
    updateCmd();
    if (await perform(u, act)) return;
  }
  p.acting = null;
  if (!(await runFoeTurn())) await afterAction();
}
async function perform(u, act) {
  if (act.kind === "attack") return playAttack(u.id);
  if (act.kind === "guard") return playGuard(u.id);
  if (act.kind === "spell") return playCast(u, act.task);
  return playItem(u, act.item, act.target);
}

/* ---------- the actions, as they play out ---------- */
async function playAttack(id) {
  const res = attack(state, id);
  if (!res) return false;
  await lunge(id);
  if (res.miss) {
    play("miss");
    addFloater("MISS", ENEMY_FEET[0], foeTop(), "#b8b2c8", false);
  } else {
    play(res.crit ? "crit" : "hit");
    BT.flash = 1;
    BT.shake = 1;
    addFloater(
      (res.crit ? "CRIT " : "") + res.dmg,
      ENEMY_FEET[0],
      foeTop(),
      res.crit ? "#ffd23f" : "#ffffff",
      res.crit,
    );
  }
  if (res.masteryUp) {
    play("levelUp", 120);
    const p = slotPos(id);
    addFloater("MASTERY UP", p[0], p[1] - 48, "#ffd23f", false);
  }
  setPlate(BT.shown, res.hpAfter);
  await wait(dur(170));
  await retreat(id);
  return resolveOutcome(id, res);
}
async function playCast(u, taskId) {
  const id = u.id;
  const res = castSpell(state, id, taskId);
  if (!res) {
    addLog(state, `${u.name} can't cast ${SCHOOLS[schoolOf(u)].name} now.`);
    return false;
  }
  updateCmd();
  const p = slotPos(id);
  play("spell");
  addFloater(SCHOOLS[res.school].name.toUpperCase(), p[0], p[1] - 48, "#8fb8ff", false);
  if (res.school === "force" || res.school === "finish") {
    await lunge(id, -30);
    play("hit");
    BT.flash = 1;
    BT.shake = 1;
    addFloater(String(res.dmg), ENEMY_FEET[0], foeTop(), "#c8dcff", true);
    setPlate(BT.shown, res.hpAfter);
    await wait(dur(170));
    await retreat(id, -30);
  } else {
    await wait(dur(300));
    res.effects.forEach((ef) => {
      if (ef.foe) addFloater(ef.text, ENEMY_FEET[0], foeTop(), ef.text === "RESISTED" ? "#b8b2c8" : "#c08ae8", false);
      else {
        const q = slotPos(ef.id);
        addFloater(ef.text, q[0], q[1] - 40, "#7cf0a0", false);
      }
    });
    await wait(dur(500));
  }
  if (res.levelUp) {
    play("levelUp");
    addFloater(`${SCHOOLS[res.school].name.toUpperCase()} LV ${res.level + 1}`, p[0], p[1] - 56, "#ffd23f", false);
  }
  if (res.masteryUp) {
    if (!res.levelUp) play("levelUp", 120);
    addFloater("MASTERY UP", p[0], p[1] - (res.levelUp ? 64 : 56), "#ffd23f", false);
  }
  updateCmd();
  return resolveOutcome(id, res);
}
async function playItem(user, key, id) {
  const r = memberItem(state, user.id, key, id);
  if (!r) {
    const to = findHabit(state, id);
    addLog(state, `${user.name} keeps the ${ITEMS[key].name}: ${to ? to.name : "no one"} doesn't need it now.`);
    return false;
  }
  updateCmd();
  const p = slotPos(id);
  play("heal");
  addFloater(
    key === "potion" ? "+HP" : key === "ether" ? "+MP" : key === "antidote" || key === "remedy" ? "CURED" : "RISE",
    p[0],
    p[1] - 40,
    "#7cf0a0",
    false,
  );
  await wait(dur(500));
  return resolveOutcome(user.id, r);
}
async function playGuard(id) {
  const r = memberGuard(state, id);
  if (!r) return false;
  play("guard");
  updateCmd();
  await wait(dur(300));
  return resolveOutcome(id, r);
}
// Travel happens from camp only; in battle the way out is fleeing.
export function doTravel(to) {
  closePicker();
  if (to === "front") returnToFront(state);
  else travelTo(state, +to);
  render();
}
// Running is for the whole party, at once: the turn's plan is dropped.
export async function doFlee() {
  if (BT.busy || state.ui.picker || !inBattle()) return;
  state.ui.plan = null;
  BT.busy = true;
  updateCmd();
  const r = attemptFlee(state);
  if (r.ok) {
    play("flee");
    await tween(dur(450), (t) => {
      for (const id of state.party) BT.offsets[id] = { x: 70 * ease(t), y: 0 };
    });
    if (r.gameOver) {
      await finishGameOver();
      return;
    }
    await showBanner("<b>Got away!</b>The foe keeps its wounds.", 1200);
    BT.offsets = {};
    state.lastRewards = finishSession(state);
    go(state.lastRewards ? "rewards" : "camp");
    return;
  }
  play("fleeFail");
  if (r.dropped) play("coins", 320);
  await tween(dur(200), (t) => {
    for (const id of state.party) BT.offsets[id] = { x: 14 * Math.sin(Math.PI * t), y: 0 };
  });
  BT.offsets = {};
  updateCmd();
  await showBanner(
    `<b>Couldn't escape!</b>The party loses its turn.${r.dropped ? `<br>${r.dropped} gold scattered.` : ""}`,
    1400,
  );
  await afterAction();
}
// Entering a battle where no one can act (everyone frozen, say) lets the foe roll straight on.
export function startBattle() {
  startSession(state);
  state.ui.plan = null;
  state.anthem = null;
  state.ward = null;
  go("battle");
  if (state.angel.arriving || turnDone(state)) {
    BT.busy = true;
    updateCmd();
    wait(dur(600)).then(angelArrives).then(afterAction);
  }
}
