import { SCHOOLS, STATUSES, sfrac } from "../data.js";
import {
  addLog,
  attackPower,
  canAct,
  cureStatus,
  enemyDef,
  enemyName,
  findHabit,
  hasStatus,
  isWiped,
  masteryOf,
  maxHpOf,
  recordDay,
  schoolOf,
  spellCost,
  spellLvOf,
  standing,
} from "./core.js";
import { angelEcho, angelFx, angelHere, credit, defenseOf, gameOver, hitFoe, spendAction } from "./fight.js";

// Spells: what each school does, casting one, and the Spellbook's tasks.

// What each school's spell does, from f = sfrac(spell level). castSpell and spellInfo both read these.
export const SPELL_FX = {
  force: (f) => 0.3 + 1.6 * f, // share of an attack
  finish: (f) => 0.2 + 1.2 * f, // share of an attack, before the foe's wounds raise it
  finishWounds: 2, // a foe at 0 HP would take 1 + 2 = 3 times as much
  mend: (f) => 0.4 * f, // share of max HP healed for each member standing
  purge: (f) => 0.2 * f, // the same, besides the cure
  insight: (f) => 0.7 * f, // share of damage the foe's next turn loses
  anthem: (f) => 0.8 * f, // share added to every blow this turn
  ward: (f) => Math.min(0.75, 0.9 * f), // share of damage turned aside this turn
  charm: (f) => 0.7 * f, // chance the foe loses its next turn
};
// The ailments Purge cures at a spell level; null means all of them.
export const purgeCures = (L) => (L >= 3 ? null : L === 2 ? ["poison", "burn", "shock", "blind"] : ["poison", "burn"]);

// Casting = "I just finished this task". The task leaves the spellbook and the companion's spell level grows.
// With taskId DEED it means "I just did this habit" instead: the deed is spent on the spell rather than
// on an attack. It counts as the habit done, like an attack, and as a cast.
export const DEED = "deed";
// A Force or Finish spell's share of an attack, against the foe as it stands (or as wounded as `lost` says).
function spellMult(s, sc, f, lost = 1 - s.enemy.hp / s.enemy.maxHp) {
  return sc === "force" ? SPELL_FX.force(f) : SPELL_FX.finish(f) * (1 + SPELL_FX.finishWounds * lost);
}
// Whether a school's lasting effect is already up: Ward or Anthem for this turn, Insight or Charm on the foe.
export function spellActive(s, sc) {
  if (sc === "ward") return !!s.ward && s.ward.turn === s.turn;
  if (sc === "anthem") return !!s.anthem && s.anthem.turn === s.turn;
  if (sc === "insight") return !!s.enemy.insight;
  if (sc === "charm") return !!s.enemy.charmed;
  return false;
}
// About what a share of an attack lands on the foe, the way hitFoe would land it, without the luck.
export function spellDamage(s, u, mult) {
  let dmg = attackPower(u, s) * mult;
  if (hasStatus(u, "shock")) dmg /= 2;
  dmg = Math.max(1, Math.round(dmg * (1 - defenseOf(enemyDef(s.enemy)))));
  if (angelHere(s, "alecta")) dmg = Math.round(dmg * (1 + angelFx(s, "alecta").exposed));
  if (spellActive(s, "anthem")) dmg += Math.round(dmg * s.anthem.bonus);
  return dmg;
}
const share = (x) => Math.round(x * 100 + 1e-9) + "%"; // the nudge keeps 1 - (1 - 0.105) at 11%
// Charm's odds stay hidden; the player gets a word for them.
const chanceWord = (p) =>
  p < 0.15 ? "A slim chance" : p < 0.3 ? "Some chance" : p < 0.45 ? "A fair chance" : "A good chance";
const listWords = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
// What a companion's spell does at level L (its own level unless told), in words and fight numbers.
// `blow` is about what an attack does instead, for the spells that strike.
export function spellInfo(s, u, L = spellLvOf(u).level) {
  const sc = schoolOf(u),
    f = sfrac(L),
    fx = SPELL_FX[sc];
  let now,
    blow = null;
  if (sc === "force" || sc === "finish") {
    blow = spellDamage(s, u, 1);
    now = `About ${spellDamage(s, u, spellMult(s, sc, f))} damage${sc === "finish" ? " now" : ""}.`;
    if (sc === "finish") now += ` Up to about ${spellDamage(s, u, spellMult(s, sc, f, 1))} on a foe near its end.`;
  } else if (sc === "mend") now = `Heals ${share(fx(f))} of max HP for each member standing.`;
  else if (sc === "purge") {
    const cures = purgeCures(L);
    now = `Cures ${cures ? listWords(cures.map((id) => STATUSES[id].name)) : "every ailment"}, and heals ${share(fx(f))} of max HP.`;
  } else if (sc === "insight") now = `The foe's next turn does ${share(fx(f))} less damage.`;
  else if (sc === "anthem") now = `Every blow this turn lands ${share(fx(f))} harder.`;
  else if (sc === "ward") now = `The party takes ${share(fx(f))} less damage this turn.`;
  else now = `${chanceWord(fx(f))} the foe loses its next turn.`;
  const { does, when } = SCHOOLS[sc];
  return { school: sc, level: L, does, when, now, blow, active: spellActive(s, sc) };
}
export function castSpell(s, id, taskId, rng = Math.random, now = Date.now()) {
  const u = findHabit(s, id),
    deed = taskId === DEED,
    t = deed ? null : s.tasks.find((x) => x.id === taskId && !x.done);
  if (!u || (!deed && !t) || !s.party.includes(id) || !canAct(s, u)) return null;
  if (t && t.school !== schoolOf(u)) return null;
  const cost = spellCost(u);
  if (u.mp < cost) return null;
  const L = spellLvOf(u).level,
    f = sfrac(L),
    sc = schoolOf(u),
    m0 = masteryOf(u).level;
  u.mp -= cost;
  u.casts++;
  s.angel.deeds++;
  const levelUp = spellLvOf(u).level > L;
  if (deed) {
    u.checkins++;
    recordDay(u, now);
    if (s.session) s.session.acted.push(id);
  } else {
    t.done = true;
    t.doneTurn = s.turn;
    t.by = u.name;
    if (s.session) s.session.casts.push(t.name);
  }
  const masteryUp = masteryOf(u).level > m0;
  const burn = spendAction(s, u);
  addLog(
    s,
    deed
      ? `${u.name} turns the deed into ${SCHOOLS[sc].name}.`
      : `${u.name} casts ${SCHOOLS[sc].name}: “${t.name}” is done.`,
  );
  const res = {
    u,
    task: t,
    school: sc,
    level: L,
    levelUp,
    masteryUp,
    cost,
    burn,
    effects: [],
    kill: null,
    counter: [],
    gameOver: false,
    dmg: 0,
  };
  const allies = standing(s);
  if (sc === "force" || sc === "finish") {
    const mult = spellMult(s, sc, f);
    let dmg = attackPower(u, s) * mult * (0.9 + rng() * 0.2);
    if (hasStatus(u, "shock")) dmg /= 2;
    const target = enemyName(s.enemy);
    Object.assign(
      res,
      hitFoe(s, u, Math.round(dmg), rng, { say: (d) => `${SCHOOLS[sc].name} hits ${target} for ${d}.` }),
    );
    return angelEcho(s, u, res, rng);
  }
  if (sc === "mend" || sc === "purge") {
    const cures = sc === "purge" ? purgeCures(L) : undefined;
    const healShare = SPELL_FX[sc](f);
    const healed = [];
    for (const m of allies) {
      const amt = Math.min(maxHpOf(m, s) - m.hp, Math.ceil(maxHpOf(m, s) * healShare));
      m.hp += amt;
      credit(s, u.id, amt);
      let text = amt ? "+" + amt : "";
      if (cures !== undefined) {
        const n = cureStatus(m, cures);
        credit(s, u.id, Math.round(maxHpOf(m, s) * 0.1 * n));
        if (n) text = "CURED";
      }
      if (text) res.effects.push({ id: m.id, text });
      if (amt || text === "CURED")
        healed.push(`${m.name}${amt ? ` +${amt} HP` : ""}${text === "CURED" ? `${amt ? " and" : ""} cured` : ""}`);
    }
    addLog(
      s,
      healed.length
        ? `${SCHOOLS[sc].name}: ${healed.join(", ")}.`
        : `${SCHOOLS[sc].name} finds ${sc === "mend" ? "no one hurt" : "nothing to heal or cure"}.`,
    );
  } else if (sc === "insight") {
    s.enemy.insight = { mult: 1 - SPELL_FX.insight(f), by: u.id };
    res.effects.push({ foe: true, text: "WEAKENED" });
  } else if (sc === "anthem") {
    s.anthem = { turn: s.turn, bonus: SPELL_FX.anthem(f), by: u.id };
    allies.forEach((m) => res.effects.push({ id: m.id, text: "ANTHEM" }));
  } else if (sc === "ward") {
    s.ward = { turn: s.turn, share: 1 - SPELL_FX.ward(f), by: u.id };
    allies.forEach((m) => res.effects.push({ id: m.id, text: "WARD" }));
  } else if (sc === "charm") {
    const ok = rng() < SPELL_FX.charm(f);
    if (ok) s.enemy.charmed = u.id;
    res.charmed = ok;
    res.effects.push({ foe: true, text: ok ? "CHARMED" : "RESISTED" });
  }
  res.gameOver = isWiped(s);
  if (res.gameOver) gameOver(s);
  return angelEcho(s, u, res, rng);
}

// The tasks other members already mean to cast this turn, so no task is cast twice.
export const tasksPlanned = (plans, exceptId) =>
  Object.entries(plans)
    .filter(([id, p]) => id !== exceptId && p.kind === "spell" && p.task !== DEED)
    .map(([, p]) => p.task);

/* ---------- tasks (spells) ---------- */
export function addTask(s, { name, school }) {
  const t = { id: "t" + s.nextTid++, name, school, done: false, doneTurn: 0, by: "" };
  s.tasks.push(t);
  return t;
}
export function removeTask(s, id) {
  s.tasks = s.tasks.filter((t) => t.id !== id || t.done);
}
