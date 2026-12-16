import { ATTR, ATTRS, ENEMIES, ENEMY_BY_KEY, STATUSES, TUNE } from "../data.js";

// A companion's numbers, the lookups every other part of the rules uses, the log and the dated
// history. Like everything under rules/, plain functions over the game (`s`), with no DOM.

export const need = (L, base) => Math.max(1, Math.round(base * Math.pow(L, TUNE.curveExp)));
export function levelInfo(total, base) {
  let level = 1,
    rest = total,
    n = need(1, base);
  while (rest >= n) {
    rest -= n;
    level++;
    n = need(level, base);
  }
  return { level, into: rest, need: n, pct: rest / n };
}
export const lvOf = (u) => levelInfo(u.xp, TUNE.curve.comp);
export const masteryOf = (u) => levelInfo(u.checkins, TUNE.curve.mastery);
export const spellLvOf = (u) => levelInfo(u.casts, TUNE.curve.spell);
export const fleeLvOf = (u) => levelInfo(u.escapes, TUNE.curve.flee);
export const pointsOf = (u) => TUNE.pointsPerLevel * lvOf(u).level;
export const schoolOf = (u) => ATTR[u.attr].school;
// The favour of the Angels the hero didn't choose: each of their upgrades lifts every companion's attack
// power and max HP. Pass the game (`s`) wherever it is at hand: without it, a number leaves the favour out.
export function angelFavour(s) {
  const a = s && s.angel;
  if (!a || !a.who || !a.levels) return 1;
  const ups = Object.entries(a.levels).reduce((t, [who, lv]) => t + (who === a.who ? 0 : lv - 1), 0);
  return 1 + TUNE.angel.upgrade.party * ups;
}
export const maxHpOf = (u, s) => {
  const H = TUNE.hp,
    L = lvOf(u).level;
  return Math.round((H.base + H.perLevel * L) * (1 + (L * L) / H.scale) * angelFavour(s));
};
export const maxMpOf = (u) => TUNE.mp[0] + TUNE.mp[1] * lvOf(u).level;
export const spellCost = (u) => TUNE.spell.mpBase + spellLvOf(u).level;

export function attackPower(u, s) {
  const D = TUNE.dmg,
    L = lvOf(u).level;
  return (
    (D.base + D.perLevel * L) *
    (1 + (L * L) / D.scale) *
    Math.pow(1 + D.mastery, masteryOf(u).level - 1) *
    angelFavour(s)
  );
}

export const findHabit = (s, id) => s.habits.find((h) => h.id === id);
export const findVice = (s, id) => s.vices.find((v) => v.id === id);
export const partyUnits = (s) => s.party.map((id) => findHabit(s, id)).filter(Boolean);
export const standing = (s) => partyUnits(s).filter((u) => !isKO(u));
export const isKO = (u) => u.hp <= 0;
export const hasStatus = (u, id) => u.statuses.some((x) => x.id === id);
export const actedThisTurn = (s, u) => u.lastActedTurn === s.turn;
export const canAct = (s, u) => !isKO(u) && !hasStatus(u, "freeze") && !actedThisTurn(s, u);
export const isWiped = (s) => s.party.length > 0 && partyUnits(s).every(isKO);
export const enemyDef = (e) => ENEMY_BY_KEY[e.key];
export const enemyName = (e) => enemyDef(e).name + (e.star ? " ★" + e.star : "");
export const atFront = (s) => s.enemy.index === s.frontIndex;
export const randInt = ([a, b], rng) => a + Math.floor(rng() * (b - a + 1));
export const openTasks = (s, school) => s.tasks.filter((t) => !t.done && (!school || t.school === school));

export function addLog(s, text, now = Date.now()) {
  s.log.unshift({ turn: s.turn, at: now, text });
  if (s.log.length > TUNE.history.log) s.log.length = TUNE.history.log;
}

/* ---------- dated history ---------- */
export const DAY = 86400000;
// The local calendar day of a moment, as YYYY-MM-DD.
export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const oldest = (now) => dayKey(now - TUNE.history.days * DAY);
// A companion's check-in: counted under today's date. Days older than the history keeps are dropped.
export function recordDay(u, now) {
  const k = dayKey(now),
    cut = oldest(now);
  u.days[k] = (u.days[k] || 0) + 1;
  u.lastAt = now;
  for (const d of Object.keys(u.days)) if (d < cut) delete u.days[d];
}
// Days with something in them, newest first: [{ day: "2026-11-14", n: 2 }]. Takes a companion's
// day counts or a vice's list of moments.
export function historyDays(src) {
  const days = {};
  if (Array.isArray(src)) for (const t of src) days[dayKey(t)] = (days[dayKey(t)] || 0) + 1;
  else Object.assign(days, src);
  return Object.entries(days)
    .map(([day, n]) => ({ day, n }))
    .sort((a, b) => (a.day < b.day ? 1 : -1));
}
// How many times in the last `days` calendar days, today included.
export function countSince(src, days, now) {
  const cut = dayKey(now - (days - 1) * DAY);
  return historyDays(src).reduce((t, d) => t + (d.day >= cut ? d.n : 0), 0);
}

/* ---------- the hero: a summary sheet of the companions ---------- */
// Each attribute is the total of every companion's points in it, minus what vices have taken.
export function sheetAttr(s, a) {
  const raw = s.habits.filter((h) => h.attr === a).reduce((t, h) => t + pointsOf(h), 0);
  return Math.max(0, raw - (s.vicePenalty[a] || 0));
}
export function heroInfo(s) {
  const total = ATTRS.reduce((t, a) => t + sheetAttr(s, a.id), 0);
  return { ...levelInfo(total, TUNE.curve.hero), total };
}

/* ---------- XP ---------- */

// Adds XP. A level-up clears the knockout streak and, as in classic RPGs, fully restores HP and MP.
export function gainXp(u, amount, s) {
  const lv0 = lvOf(u).level;
  u.xp += amount;
  const ups = lvOf(u).level - lv0;
  if (ups > 0) {
    u.koCount = 0;
    if (!isKO(u)) {
      u.hp = maxHpOf(u, s);
      u.mp = maxMpOf(u);
    }
  }
  return ups;
}

/* ---------- statuses ---------- */
export function applyStatus(u, id) {
  const turns = STATUSES[id].turns;
  const cur = u.statuses.find((x) => x.id === id);
  if (cur) cur.left = turns;
  else u.statuses.push({ id, left: turns });
}
export function cureStatus(u, ids) {
  const before = u.statuses.length;
  u.statuses = ids ? u.statuses.filter((x) => !ids.includes(x.id)) : [];
  return before - u.statuses.length;
}

/* ---------- a foe on the road ---------- */

export function spawnEnemy(index) {
  const def = ENEMIES[index % ENEMIES.length];
  const star = Math.floor(index / ENEMIES.length);
  const maxHp = Math.round(def.hp * (1 + TUNE.enemyHp.perStar * star));
  return {
    index,
    key: def.key,
    star,
    maxHp,
    hp: maxHp,
    eng: {},
    firstHit: null,
    insight: null,
    charmed: null,
    turns: 0, // its own turns taken, for the rhythm of gathering strength
    charged: false, // gathered strength: its next turn lands harder
  };
}

/* ---------- names ---------- */

export const cleanName = (name) => String(name).trim().slice(0, TUNE.nameMax).trim();
