import { ANGELS, ENEMIES, MOVES, TIERS, TUNE } from "../data.js";
import { applyItem, itemCount } from "./camp.js";
import {
  addLog,
  attackPower,
  canAct,
  enemyDef,
  enemyName,
  findHabit,
  fleeLvOf,
  gainXp,
  hasStatus,
  heroInfo,
  isKO,
  isWiped,
  lvOf,
  masteryOf,
  maxHpOf,
  maxMpOf,
  partyUnits,
  randInt,
  recordDay,
  spawnEnemy,
  standing,
} from "./core.js";

// A battle: damage and falls, the Angel, the foe's turn, the party's actions, victory and fleeing.
// Its parts call each other in a loop (a blow can win the battle, which brings the next foe and
// closes the turn; a counter can fell the party), so they stay together.

/* ---------- knockouts and falls ---------- */

// A fall costs each companion a slice of the current level's XP, growing with repeats, never below the
// level's start. A knockout alone costs nothing: only the whole party falling does.
export function koPenalty(u) {
  u.koCount = (u.koCount || 0) + 1;
  const k = TUNE.ko,
    share = Math.min(k.cap, k.first + k.step * (u.koCount - 1));
  const info = lvOf(u);
  const loss = Math.min(info.into, Math.round(share * info.need));
  u.xp -= loss;
  return loss;
}
export function applyDamage(s, u, dmg) {
  if (isKO(u)) return { ko: false };
  u.hp = Math.max(0, u.hp - dmg);
  if (u.hp > 0) return { ko: false };
  u.statuses = [];
  addLog(s, `${u.name} is knocked out.`);
  if (s.session) s.session.kos.push(u.name);
  return { ko: true };
}
// The whole party fell. Each companion in it loses some XP now (koPenalty); returns who lost what.
// The foe keeps its wounds and the credit earned against it, because the deeds that dealt them were
// real. The Angel stays, with the turns she has left. The party stays down until the battle closes,
// and then wakes at camp (wakeAtCamp).
export function gameOver(s) {
  const e = s.enemy;
  e.insight = null;
  e.charmed = null;
  e.charged = false;
  Object.assign(s.angel, { deeds: 0, dealt: 0 });
  const lost = partyUnits(s).map((u) => ({ id: u.id, name: u.name, xp: koPenalty(u) }));
  const paid = lost.filter((l) => l.xp);
  addLog(s, `The party falls, and wakes at camp with 1 HP each. ${enemyName(e)} keeps its wounds.`);
  if (paid.length) addLog(s, `The fall costs XP: ${paid.map((l) => `${l.name} −${l.xp}`).join(", ")}.`);
  if (s.session) Object.assign(s.session, { gameOver: true, lost });
  else wakeAtCamp(s);
  return lost;
}
// After a fall: everyone in the party wakes at camp with 1 HP and no ailments.
export function wakeAtCamp(s) {
  for (const u of partyUnits(s)) {
    u.hp = Math.max(1, u.hp);
    u.statuses = [];
  }
}

/* ---------- engagement: the hidden measure that splits victory XP ---------- */
export function credit(s, id, pts) {
  if (!pts || !id) return;
  const e = s.enemy;
  e.eng[id] = (e.eng[id] || 0) + pts;
}

/* ---------- ailments over time ---------- */

// End of turn: poison bites party members, then every timed ailment counts down.
export function tickStatuses(s) {
  const ticks = [];
  for (const u of standing(s)) {
    if (hasStatus(u, "poison")) {
      const dmg = Math.max(1, Math.ceil(maxHpOf(u, s) * TUNE.status.poison));
      addLog(s, `${u.name} takes ${dmg} from poison.`);
      const r = applyDamage(s, u, dmg);
      ticks.push({ id: u.id, name: u.name, dmg, ko: r.ko });
    }
  }
  for (const u of s.habits) {
    u.statuses = u.statuses
      .map((x) => (x.left == null ? x : { ...x, left: x.left - 1 }))
      .filter((x) => x.left == null || x.left > 0);
  }
  return ticks;
}

/* ---------- the Angel's place ---------- */
// The hero chooses who stands there right after the story. Later, from the hero's level
// TUNE.angel.switchLevel, the place can be given to another Angel, at camp, while no one stands in it.
// The bar keeps what the deeds have put in it. Returns false when the choice isn't allowed.
export function chooseAngel(s, who) {
  const a = s.angel;
  if (!ANGELS[who] || a.who === who) return false;
  if (a.who && !canSwitchAngel(s)) return false;
  const first = !a.who;
  a.who = who;
  if (first)
    addLog(
      s,
      who === "lunaria" ? "Lunaria takes what is hers by right." : "Alecta takes what was never hers, and smiles.",
    );
  else
    addLog(
      s,
      who === "lunaria"
        ? "Lunaria takes back her place. Alecta steps aside, and doesn't go far."
        : "Alecta takes the place from Lunaria, and makes herself comfortable.",
    );
  // The favour moves with the choice, so a companion's max HP may fall below what it has.
  for (const u of s.habits) u.hp = Math.min(u.hp, maxHpOf(u, s));
  return true;
}
// Why the place can't be given to another Angel now, or null when it can.
export function switchBlock(s) {
  if (s.session) return "battle";
  if (s.angel.left > 0) return "here";
  if (heroInfo(s).level < TUNE.angel.switchLevel) return "level";
  return null;
}
export const canSwitchAngel = (s) => !switchBlock(s);

// An Angel's level, from 1 to TUNE.angel.upgrade.max.
export const angelLevel = (s, who) => (s.angel.levels && s.angel.levels[who]) || 1;
// Her effects at a level (hers now by default): each upgrade adds `upgrade.effect` of her level-1 numbers.
export function angelFx(s, who, level = angelLevel(s, who)) {
  const k = 1 + TUNE.angel.upgrade.effect * (level - 1);
  return Object.fromEntries(Object.entries(TUNE.angel[who]).map(([key, v]) => [key, v * k]));
}
// How many turns she stays at a level.
export const angelStay = (s, who, level = angelLevel(s, who)) =>
  TUNE.angel.turns + TUNE.angel.upgrade.turns * (level - 1);
export const upgradeCost = (who) => TUNE.angel.upgrade.cost[ANGELS[who].tier];
// Why an Angel can't be upgraded now, or null when she can.
export function upgradeBlock(s, who) {
  if (!ANGELS[who]) return "unknown";
  if (angelLevel(s, who) >= TUNE.angel.upgrade.max) return "max";
  if ((s.angel.shards || 0) < upgradeCost(who)) return "shards";
  return null;
}
// Spends shards on an Angel, chosen or not. Her stronger effects hold from now on, and the longer
// stay from her next arrival. Returns false when she can't be upgraded.
export function upgradeAngel(s, who) {
  if (upgradeBlock(s, who)) return false;
  s.angel.shards -= upgradeCost(who);
  s.angel.levels[who] = angelLevel(s, who) + 1;
  addLog(s, `${ANGELS[who].name} rises to level ${s.angel.levels[who]}.`);
  return true;
}
export const angelHere = (s, who) => s.angel.left > 0 && (!who || s.angel.who === who);
// What the bar gains from a turn: nothing without a deed, or it could be filled without doing a habit.
export function angelFill(deeds, dealt) {
  const F = TUNE.angel.fill;
  return deeds ? F.turn + F.perDeed * deeds + F.damage * Math.min(1, dealt) : 0;
}
// End of turn. While she stays, Lunaria restores the party and the turns count down. Otherwise the bar
// fills, and a full bar brings her for the turns that follow. Returns what was restored, by member.
export function angelTurn(s) {
  const a = s.angel,
    A = TUNE.angel,
    gain = angelFill(a.deeds, a.dealt);
  a.deeds = 0;
  a.dealt = 0;
  if (!a.who) return [];
  if (a.left === 0) {
    a.bar = Math.min(A.bar, a.bar + gain);
    if (a.bar === A.bar) {
      a.bar = 0;
      a.left = angelStay(s, a.who);
      a.arriving = true;
      addLog(s, ANGELS[a.who].arrives);
    }
    return [];
  }
  const regen = [],
    share = a.who === "lunaria" ? angelFx(s, "lunaria").regen : 0;
  if (share)
    for (const u of standing(s)) {
      const hp = Math.min(maxHpOf(u, s) - u.hp, Math.ceil(maxHpOf(u, s) * share));
      const mp = Math.min(maxMpOf(u) - u.mp, Math.ceil(maxMpOf(u) * share));
      u.hp += hp;
      u.mp += mp;
      if (hp || mp) regen.push({ id: u.id, hp, mp });
    }
  if (regen.length)
    addLog(
      s,
      `${ANGELS[a.who].name} tends the party: ${regen
        .map(
          (r) =>
            `${findHabit(s, r.id).name} ${[r.hp && `+${r.hp} HP`, r.mp && `+${r.mp} MP`].filter(Boolean).join(" and ")}`,
        )
        .join(", ")}.`,
    );
  a.left--;
  if (a.left === 0) addLog(s, ANGELS[a.who].leaves);
  return regen;
}
// Beside Lunaria, whoever has just acted strikes once more. It is a blow and no more: the habit was
// not done again, so it records nothing and raises no mastery.
export function angelEcho(s, u, res, rng) {
  if (!angelHere(s, "lunaria") || res.kill || res.gameOver || isKO(u)) return res;
  let dmg = attackPower(u, s) * angelFx(s, "lunaria").echo * (0.9 + rng() * 0.2);
  if (hasStatus(u, "shock")) dmg /= 2;
  const target = enemyName(s.enemy);
  const hit = hitFoe(s, u, Math.round(dmg), rng, {
    counters: false,
    say: (d) => `${u.name} strikes ${target} again for ${d}.`,
  });
  res.echo = { dmg: hit.dmg, hpAfter: hit.hpAfter };
  res.kill = hit.kill;
  res.gameOver = hit.gameOver;
  return res;
}

/* ---------- foes ---------- */

export function foeReward(e) {
  const def = enemyDef(e),
    R = TUNE.reward;
  return {
    xp: Math.round(R.xp * Math.pow(R.growth, def.tier - 1) * (1 + R.perIndex * def.idx) * (1 + R.perStar * e.star)),
    gold: R.gold * def.tier * (1 + e.star),
  };
}
export function enemyUnit(e) {
  const D = TUNE.enemyDmg;
  return D.base * Math.pow(D.growth, enemyDef(e).tier - 1) * (1 + D.perStar * e.star);
}
export function hitDamage(e, move, rng, power = 1) {
  return Math.max(1, Math.round(enemyUnit(e) * TUNE.size[move.size] * power * (0.8 + rng() * 0.4)));
}
// Whether this foe ever gathers strength.
export const canCharge = (e) => !!enemyDef(e).atk.charge;
// One foe move landing on one member. Insight, Ward and Guard each shave damage, and whoever
// provided the protection gets credit for what it prevented. `power` is gathered strength.
export function strike(s, u, move, rng, insight, power = 1) {
  const hits = randInt(move.hits, rng);
  let dmg = 0;
  for (let i = 0; i < hits; i++) dmg += hitDamage(s.enemy, move, rng, power);
  const shave = (mult, by) => {
    const after = Math.max(1, Math.round(dmg * mult));
    credit(s, by, dmg - after);
    dmg = after;
  };
  if (insight) shave(insight.mult, insight.by);
  if (s.ward && s.ward.turn === s.turn) shave(s.ward.share, s.ward.by);
  const guarded = u.guardTurn === s.turn;
  if (guarded) shave(TUNE.guardShare, u.id);
  if (angelHere(s, "lunaria")) shave(1 - angelFx(s, "lunaria").shelter);
  if (angelHere(s, "alecta")) shave(1 - angelFx(s, "alecta").unnerved);
  const r = applyDamage(s, u, dmg);
  if (s.session) s.session.dmgTaken += dmg;
  return { id: u.id, name: u.name, move: move.name, hits, dmg, ko: r.ko, guarded };
}
// The foe hits back right after taking a hit (only if it survived).
export function enemyCounter(s, actor, rng) {
  const move = MOVES[enemyDef(s.enemy).atk.counter];
  if (!move) return [];
  const targets = move.target === "all" ? standing(s) : isKO(actor) ? [] : [actor];
  const foe = enemyName(s.enemy);
  return targets.map((u) => {
    const ev = strike(s, u, move, rng);
    addLog(s, `${foe} hits back: ${u.name} takes ${ev.dmg}.`);
    return ev;
  });
}
// The foe's own turn, after the party's. A foe that gathers strength spends some turns on it, and
// its next turn lands harder. Charm takes the turn and the gathered strength with it.
export function foeTurn(s, rng) {
  const e = s.enemy;
  e.turns = (e.turns || 0) + 1;
  if (e.charmed) {
    const by = e.charmed,
      lost = !!e.charged;
    e.charmed = null;
    e.charged = false;
    credit(s, by, Math.round(enemyUnit(e) * (lost ? 1.5 * TUNE.charge.mult : 1.5) * Math.max(1, standing(s).length)));
    addLog(s, `${enemyName(e)} is charmed and loses its turn${lost ? ", and the strength it gathered" : ""}.`);
    return { events: [], charmed: true, lostCharge: lost };
  }
  if (canCharge(e) && !e.charged && e.turns % TUNE.charge.every === 0) {
    e.charged = true;
    addLog(s, `${enemyName(e)} gathers its strength.`);
    return { events: [], charmed: false, charging: true };
  }
  const power = e.charged ? TUNE.charge.mult : 1,
    unleashed = !!e.charged;
  e.charged = false;
  const insight = e.insight;
  e.insight = null;
  const atk = enemyDef(e).atk;
  const keys = atk.pick ? [atk.turn[Math.floor(rng() * atk.turn.length)]] : atk.turn;
  const events = [];
  for (const k of keys) {
    const move = MOVES[k];
    const alive = standing(s);
    if (!alive.length) break;
    const targets = move.target === "all" ? alive : [alive[Math.floor(rng() * alive.length)]];
    for (const u of targets) events.push(strike(s, u, move, rng, insight, power));
  }
  return { events, charmed: false, unleashed };
}
// True when no one left in the party can still act this turn.
export function turnDone(s) {
  return s.party.length > 0 && !partyUnits(s).some((u) => canAct(s, u));
}
// Closes the turn: ailments tick, a wipe means Game Over, and the turn number goes up.
export function closeTurn(s) {
  const ticks = tickStatuses(s);
  const over = isWiped(s);
  const regen = over ? [] : angelTurn(s);
  const lost = over ? gameOver(s) : [];
  s.turn++;
  if (s.session) s.session.turns++;
  return { ticks, over, regen, lost };
}
// The foe takes its turn, then the turn closes.
export function endTurn(s, rng = Math.random) {
  const foe = enemyName(s.enemy),
    turn = s.turn;
  const top = s.log[0];
  const { events, charmed, charging, unleashed, lostCharge } = foeTurn(s, rng);
  if (events.length) {
    const took = new Map();
    for (const e of events) took.set(e.name, (took.get(e.name) || 0) + e.dmg);
    addLog(
      s,
      `${foe} ${unleashed ? "unleashes" : "attacks with"} ${events
        .map((e) => e.move)
        .filter((m, i, a) => a.indexOf(m) === i)
        .join(", ")}: ${[...took].map(([name, dmg]) => `${name} takes ${dmg}`).join(", ")}.`,
    );
    // The attack goes in the log before the knockouts it caused, which were written as they happened.
    const at = top ? s.log.indexOf(top) : s.log.length;
    if (at > 1) s.log.splice(at - 1, 0, s.log.shift());
  }
  const { ticks, over, regen, lost } = closeTurn(s);
  s.lastTurn = {
    turn,
    foe,
    events,
    ticks,
    regen,
    charmed,
    charging: !!charging,
    unleashed: !!unleashed,
    lostCharge: !!lostCharge,
    gameOver: over,
    lost,
    dismissed: false,
  };
  return s.lastTurn;
}

/* ---------- planning a turn ---------- */
// A turn is planned first: each member who can act gets a decision ({ kind, task, item, target }),
// and the decisions play out in party order when the turn ends. Nothing happens while planning.
export const toPlan = (s) => partyUnits(s).filter((u) => canAct(s, u));
// The next member after `fromId` (in party order, wrapping) who has no decision yet; null when all have one.
export function nextToPlan(s, plans, fromId) {
  const ids = toPlan(s).map((u) => u.id);
  if (!ids.length) return null;
  const start = ids.indexOf(fromId);
  for (let k = 1; k <= ids.length; k++) {
    const id = ids[(start + k + ids.length) % ids.length];
    if (!plans[id]) return id;
  }
  return null;
}
// How many of an item are left once the decisions already made (other than `exceptId`'s) are counted.
export const itemsLeft = (s, plans, key, exceptId) =>
  (s.bag[key] || 0) -
  Object.entries(plans).filter(([id, p]) => id !== exceptId && p.kind === "item" && p.item === key).length;

/* ---------- acting ---------- */
// Every action spends the member's turn; Burn hurts whoever acts while burning.
export function spendAction(s, u) {
  u.lastActedTurn = s.turn;
  if (!hasStatus(u, "burn")) return 0;
  const burn = Math.max(1, Math.ceil(maxHpOf(u, s) * TUNE.status.burn));
  addLog(s, `${u.name} burns for ${burn}.`);
  applyDamage(s, u, burn);
  return burn;
}

// The share of each blow a foe turns aside.
export function defenseOf(def) {
  const F = TUNE.defense;
  return Math.min(F.cap, (F.family[def.base] || 0) + (def.idx === 5 ? F.boss : 0));
}
// About how hard a companion hits the foe in front of it, after its defense.
export const blowAgainst = (s, u) => attackPower(u, s) * (1 - defenseOf(enemyDef(s.enemy)));
// Damage landing on the foe: its defense, Alecta's attention, Anthem bonus, first/last-hit credit, then victory or a counter.
// `say` turns the damage dealt into the log line, written as it lands, before any victory or counter.
export function hitFoe(s, u, dmg, rng, { counters = true, say } = {}) {
  const e = s.enemy,
    hpBefore = e.hp;
  dmg = Math.max(1, Math.round(dmg * (1 - defenseOf(enemyDef(e)))));
  if (angelHere(s, "alecta")) dmg = Math.round(dmg * (1 + angelFx(s, "alecta").exposed));
  if (s.anthem && s.anthem.turn === s.turn) {
    const extra = Math.round(dmg * s.anthem.bonus);
    dmg += extra;
    if (s.anthem.by !== u.id) credit(s, s.anthem.by, extra);
  }
  e.hp = Math.max(0, e.hp - dmg);
  const dealt = hpBefore - e.hp;
  if (say) addLog(s, say(dealt));
  credit(s, u.id, dealt);
  s.angel.dealt += dealt / e.maxHp;
  if (dealt > 0 && !e.firstHit) {
    e.firstHit = u.id;
    credit(s, u.id, Math.round(e.maxHp * TUNE.share.firstHit));
  }
  if (s.session) s.session.dmg += dealt;
  let kill = null,
    counter = [],
    over = false;
  if (e.hp === 0) {
    credit(s, u.id, Math.round(e.maxHp * TUNE.share.lastHit));
    kill = defeatEnemy(s, rng);
    over = closeTurn(s).over; // victory ends the battle and the turn
  } else {
    if (counters) counter = enemyCounter(s, u, rng);
    over = isWiped(s);
    if (over) gameOver(s);
  }
  return { dmg: dealt, hpBefore, hpAfter: hpBefore - dealt, kill, counter, gameOver: over };
}
// Attack = "I just did this habit once". It pays nothing now, but sharpens the companion's mastery,
// and the day is kept in the companion's history.
export function attack(s, id, rng = Math.random, now = Date.now()) {
  const u = findHabit(s, id);
  if (!u || !s.party.includes(id) || !canAct(s, u)) return null;
  const m0 = masteryOf(u).level;
  let dmg = attackPower(u, s) * (0.9 + rng() * 0.2);
  const crit = rng() < (angelHere(s, "alecta") ? angelFx(s, "alecta").crit : TUNE.crit);
  if (crit) dmg *= 1.5;
  if (hasStatus(u, "shock")) dmg /= 2;
  const miss = hasStatus(u, "blind") && rng() < TUNE.status.blindMiss;
  const target = enemyName(s.enemy);
  u.checkins++;
  recordDay(u, now);
  s.angel.deeds++;
  const masteryUp = masteryOf(u).level > m0;
  const burn = spendAction(s, u);
  if (s.session) s.session.acted.push(id);
  let hit = { dmg: 0, hpBefore: s.enemy.hp, hpAfter: s.enemy.hp, kill: null, counter: [], gameOver: false };
  if (miss) {
    addLog(s, `${u.name} misses ${target} (blinded), but the habit counts.`);
    hit.gameOver = isWiped(s);
    if (hit.gameOver) gameOver(s);
  } else {
    hit = hitFoe(s, u, Math.round(dmg), rng, {
      say: (d) => `${u.name} hits ${target} for ${d}${crit ? " (critical!)" : ""}.`,
    });
  }
  return angelEcho(s, u, { u, crit, miss, burn, masteryUp, ...hit }, rng);
}

// Any member can spend its action on an item for a party member, or on guarding.
export function memberItem(s, userId, key, targetId, rng = Math.random) {
  const user = findHabit(s, userId);
  if (!user || !s.party.includes(userId) || !canAct(s, user) || !s.party.includes(targetId)) return null;
  const r = applyItem(s, key, targetId);
  if (!r) return null;
  credit(s, userId, r.value);
  r.burn = spendAction(s, user);
  r.gameOver = isWiped(s);
  if (r.gameOver) gameOver(s);
  return angelEcho(s, user, r, rng);
}
export function memberGuard(s, id, rng = Math.random) {
  const u = findHabit(s, id);
  if (!u || !s.party.includes(id) || !canAct(s, u)) return null;
  u.guardTurn = s.turn;
  const burn = spendAction(s, u);
  addLog(s, `${u.name} guards.`);
  const over = isWiped(s);
  if (over) gameOver(s);
  return angelEcho(s, u, { burn, gameOver: over }, rng);
}

/* ---------- victory ---------- */
// The foe's XP is split among the standing members: a small even floor, the rest by engagement.
export function payout(s, e) {
  const { xp, gold } = foeReward(e);
  const earners = standing(s).filter((u) => !hasStatus(u, "curse"));
  const total = earners.reduce((t, u) => t + (e.eng[u.id] || 0), 0);
  const F = TUNE.share.floor;
  const gains = earners.map((u) => {
    const share = F / earners.length + (1 - F) * (total ? (e.eng[u.id] || 0) / total : 1 / earners.length);
    const amt = Math.round(xp * share);
    const lv0 = lvOf(u).level;
    gainXp(u, amt, s);
    return { id: u.id, name: u.name, xp: amt, lv0, lv1: lvOf(u).level };
  });
  s.hero.gold += gold;
  return { xp, gold, gains };
}

// Sometimes a beaten foe leaves a chest of things from the shop, and a boss always does. A few
// different items, a few of each, the cheap ones far more often than feathers.
export function rollChest(s, def, rng = Math.random) {
  const C = TUNE.chest;
  if (rng() >= (def.idx === 5 ? C.boss : C.chance)) return null;
  const pool = Object.entries(C.weights);
  const kinds = Math.min(pool.length, randInt(C.kinds, rng));
  const chest = {};
  for (let i = 0; i < kinds; i++) {
    let r = rng() * pool.reduce((t, [, w]) => t + w, 0),
      j = 0;
    while (j < pool.length - 1 && (r -= pool[j][1]) >= 0) j++;
    const [key] = pool.splice(j, 1)[0];
    chest[key] = randInt(C.qty, rng);
    s.bag[key] = (s.bag[key] || 0) + chest[key];
  }
  const list = Object.entries(chest).map(([k, n]) => itemCount(k, n));
  addLog(s, `${def.name} leaves a chest: ${list.join(", ")}.`);
  return chest;
}
export function defeatEnemy(s, rng = Math.random) {
  const killed = { ...s.enemy, hp: 0 },
    def = enemyDef(killed);
  const pay = payout(s, killed);
  s.defeated[killed.key] = (s.defeated[killed.key] || 0) + 1;
  s.fame += def.tier * (1 + killed.star);
  if (def.tier === 8) s.dragonKills++;
  addLog(s, `${enemyName(killed)} is defeated. +${pay.xp} XP shared, +${pay.gold} gold.`);
  for (const g of pay.gains) if (g.lv1 > g.lv0) addLog(s, `${g.name} reaches LV ${g.lv1}, with full HP and MP.`);
  pay.chest = rollChest(s, def, rng);
  if (s.session) {
    s.session.kills.push(killed.key);
    s.session.payout = pay;
  }
  if (killed.index < s.frontIndex) {
    s.enemy = s.frontSaved || spawnEnemy(s.frontIndex);
    s.frontSaved = null;
    addLog(s, `Back to the front: ${enemyName(s.enemy)} is waiting.`);
  } else {
    // A boss on the road ahead leaves angel shards, as many as its tier. One faced again after
    // travelling back leaves none.
    if (def.idx === 5) {
      pay.shards = def.tier;
      s.angel.shards = (s.angel.shards || 0) + def.tier;
      addLog(s, `${def.name} leaves ${def.tier} angel shard${def.tier === 1 ? "" : "s"}.`);
    }
    if (killed.index % ENEMIES.length === ENEMIES.length - 1) s.loops++;
    s.frontIndex = killed.index + 1;
    s.enemy = spawnEnemy(s.frontIndex);
    s.seen[s.enemy.key] = true;
    addLog(s, `${enemyName(s.enemy)} blocks the path.`);
    if (enemyDef(s.enemy).idx === 0) addLog(s, TIERS[enemyDef(s.enemy).tier - 1].lore);
    if (killed.index % ENEMIES.length === ENEMIES.length - 1)
      addLog(s, "The road begins again in the meadows, and the rats are bigger.");
  }
  return { killed, pay };
}

/* ---------- fleeing (the odds are never shown) ---------- */
export const partyFleeLv = (s) => Math.max(1, ...standing(s).map((u) => fleeLvOf(u).level));
// The escape is led by the standing companion with the best flee skill (ties: most progress, then highest level).
export function fleeLeader(s) {
  return (
    standing(s).sort(
      (a, b) => fleeLvOf(b).level - fleeLvOf(a).level || b.escapes - a.escapes || lvOf(b).level - lvOf(a).level,
    )[0] || null
  );
}
export function fleeChance(s) {
  const F = TUNE.flee,
    def = enemyDef(s.enemy);
  const c =
    F.base -
    F.perTier * (def.tier - 1) -
    (def.idx === 5 ? F.boss : 0) -
    F.perStar * s.enemy.star +
    F.perSkill * (partyFleeLv(s) - 1);
  return Math.min(F.max, Math.max(F.min, c));
}
// Only a successful escape trains flee, and only for the companion who led it, one step at a time.
// Success never drops gold. Failure costs the party its turn and may scatter some coins.
export function attemptFlee(s, rng = Math.random) {
  const skill = partyFleeLv(s),
    chance = fleeChance(s),
    foe = enemyName(s.enemy),
    F = TUNE.flee;
  if (rng() < chance) {
    const leader = fleeLeader(s);
    if (leader) leader.escapes++;
    addLog(s, `${leader ? leader.name + " leads" : "The party makes"} the escape from ${foe}.`);
    if (s.session) s.session.fled = true;
    return { ok: true, leader: leader && leader.id, gameOver: closeTurn(s).over };
  }
  for (const u of partyUnits(s)) u.lastActedTurn = s.turn;
  let dropped = 0;
  if (s.hero.gold > 0 && rng() < Math.max(F.dropMin, F.drop - F.dropPerSkill * (skill - 1))) {
    const share = F.dropShare[0] + rng() * (F.dropShare[1] - F.dropShare[0]);
    dropped = Math.min(s.hero.gold, Math.max(1, Math.round(s.hero.gold * share)));
    s.hero.gold -= dropped;
  }
  addLog(s, `The party tries to flee from ${foe} but is cut off${dropped ? `, dropping ${dropped} gold` : ""}.`);
  if (s.session) s.session.dropped += dropped;
  return { ok: false, dropped };
}
