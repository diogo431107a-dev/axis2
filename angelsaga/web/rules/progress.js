import { ENEMIES, TIERS, TITLE_LADDER } from "../data.js";
import { findHabit, fleeLvOf, heroInfo, isKO, lvOf, masteryOf, spellLvOf } from "./core.js";
import { wakeAtCamp } from "./fight.js";

// Fame and titles, the numbers the ranking is made of, and the report of a battle.

/* ---------- fame and ranks ---------- */
export function fameTitle({ fame, dragonKills, dragonKinds, loops, name }) {
  if (loops > 0) return "Hero of a Thousand Mornings";
  if (dragonKinds >= 6) return `${name} the Unbroken, Dragonslayer of the Ember Peaks`;
  if (dragonKills >= 3) return "Dragonslayer of the Ember Peaks";
  if (dragonKills >= 1) return "Dragonslayer";
  let title = TITLE_LADDER[0][1];
  for (const [f, t] of TITLE_LADDER) if (fame >= f) title = t;
  return title;
}
// Who is saying it: the mockery of the first weeks gives way to the songs.
export const titleVoice = (s) => (s.fame < 25 ? "The villagers call you" : "The songs call you");
export function titleOf(s) {
  const dragonKinds = ENEMIES.filter((e) => e.tier === 8 && s.defeated[e.key]).length;
  return fameTitle({ fame: s.fame, dragonKills: s.dragonKills, dragonKinds, loops: s.loops, name: s.hero.name });
}
export const regionReached = (frontIndex) =>
  TIERS[Math.floor((frontIndex % ENEMIES.length) / 6)].region +
  (frontIndex >= ENEMIES.length ? " ★" + Math.floor(frontIndex / ENEMIES.length) : "");
// The numbers the public ranking is made of. Sent to the server with every save.
export function summaryOf(s) {
  return {
    level: heroInfo(s).level,
    fame: s.fame,
    front: s.frontIndex,
    dragonKills: s.dragonKills,
    dragonKinds: ENEMIES.filter((e) => e.tier === 8 && s.defeated[e.key]).length,
    loops: s.loops,
    habits: s.habits.length,
  };
}

/* ---------- battle sessions ---------- */
export function startSession(s) {
  s.session = {
    title0: titleOf(s),
    hero0: heroInfo(s).level,
    gold0: s.hero.gold,
    snap: Object.fromEntries(
      s.habits.map((h) => [
        h.id,
        { lv: lvOf(h).level, m: masteryOf(h).level, sp: spellLvOf(h).level, fl: fleeLvOf(h).level },
      ]),
    ),
    acted: [],
    casts: [],
    kills: [],
    payout: null,
    dmg: 0,
    dmgTaken: 0,
    kos: [],
    lost: [],
    turns: 0,
    vices: [],
    dropped: 0,
    gameOver: false,
    fled: false,
  };
}
export function finishSession(s) {
  const ss = s.session;
  s.session = null;
  if (ss && ss.gameOver) wakeAtCamp(s);
  if (
    !ss ||
    (!ss.acted.length &&
      !ss.casts.length &&
      !ss.kos.length &&
      !ss.turns &&
      !ss.vices.length &&
      !ss.fled &&
      !ss.gameOver)
  )
    return null;
  const pay = ss.payout;
  const members = s.party
    .map((id) => findHabit(s, id))
    .filter(Boolean)
    .map((h) => {
      const a = ss.snap[h.id] || { lv: 1, m: 1, sp: 1, fl: 1 };
      const g = pay && pay.gains.find((x) => x.id === h.id);
      const l = (ss.lost || []).find((x) => x.id === h.id);
      return {
        id: h.id,
        name: h.name,
        attr: h.attr,
        xp: g ? g.xp : 0,
        lv0: a.lv,
        lv1: lvOf(h).level,
        m0: a.m,
        m1: masteryOf(h).level,
        sp0: a.sp,
        sp1: spellLvOf(h).level,
        fl0: a.fl,
        fl1: fleeLvOf(h).level,
        ko: isKO(h),
        lost: l ? l.xp : 0,
      };
    });
  return {
    turn: s.turn,
    turns: ss.turns,
    payout: pay,
    kills: ss.kills,
    dmg: ss.dmg,
    dmgTaken: ss.dmgTaken,
    kos: ss.kos,
    vices: ss.vices,
    casts: ss.casts,
    dropped: ss.dropped,
    gameOver: ss.gameOver,
    fled: ss.fled,
    title0: ss.title0,
    title1: titleOf(s),
    hero0: ss.hero0,
    hero1: heroInfo(s).level,
    members,
    enemy: { ...s.enemy },
  };
}
