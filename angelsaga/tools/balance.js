// Plays a party up the road with the real rules and prints how each tier went, so balance changes
// in web/data.js can be checked against numbers instead of guesses.
//
//   node tools/balance.js            the rules in web/
//   node tools/balance.js <dir>      the rules in another folder (e.g. an older copy of web/, to compare)
//
// The player in this simulation does each habit on about `DEED` of the turns, guards with whoever has
// nothing to show, drinks potions when someone is low, revives with feathers, rests when hurt and can
// pay, and buys feathers and potions when the purse allows. It never flees and never travels back.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const dir = resolve(process.argv[2] || new URL("../web", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const R = await import(pathToFileURL(resolve(dir, "rules.js")).href);
const D = await import(pathToFileURL(resolve(dir, "data.js")).href);
const { TUNE, ENEMIES } = D;
// ANGELSAGA_TUNE='{"dmg":{"scale":30}}' tries other numbers without editing web/data.js.
const merge = (to, from) => {
  for (const [k, v] of Object.entries(from))
    if (v && typeof v === "object" && !Array.isArray(v) && to[k]) merge(to[k], v);
    else to[k] = v;
};
if (process.env.ANGELSAGA_TUNE) merge(TUNE, JSON.parse(process.env.ANGELSAGA_TUNE));
// Foes' HP is worked out when data.js loads, so it is worked out again here in case enemyHp changed.
for (const e of ENEMIES) {
  const H = TUNE.enemyHp;
  e.hp = Math.round((H.base * Math.pow(H.growth, e.tier - 1) * (1 + H.perIndex * e.idx)) / 5) * 5;
}

const RUNS = 40;
const DEED = 0.6; // share of turns on which a companion's habit was done
const MAX_TURNS = 4000; // a run that can't get further than this is reported as stuck
const PARTY = [
  ["Pilates", "body"],
  ["AI art", "craft"],
  ["Study", "mind"],
  ["Sleep", "vitality"],
  ["Extra hour", "resolve"],
];

// A small seeded generator, so runs can be repeated.
function mulberry(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const tierOf = (s) => R.enemyDef(s.enemy).tier;
const lowest = (s) => R.standing(s).sort((a, b) => a.hp / R.maxHpOf(a, s) - b.hp / R.maxHpOf(b, s))[0];
const deedCasting = R.castSpell.length >= 5 || !!R.DEED; // the rules let a deed become a spell

function camp(s) {
  const P = TUNE.items;
  for (const u of R.partyUnits(s)) {
    if (!R.isKO(u)) continue;
    if (!s.bag.feather && s.hero.gold >= P.feather.price) R.buyItem(s, "feather");
    if (s.bag.feather) R.applyItem(s, "feather", u.id);
  }
  const hurt = R.partyUnits(s).some((u) => !R.isKO(u) && u.hp < R.maxHpOf(u, s) * 0.7);
  if (hurt && R.innNeeded(s) && s.hero.gold >= R.innCost(s)) R.restAtInn(s);
  while (s.bag.potion < 3 && s.hero.gold >= P.potion.price + P.feather.price) R.buyItem(s, "potion");
  if (s.bag.feather < 2 && s.hero.gold >= P.feather.price * 2) R.buyItem(s, "feather");
}

function playTurn(s, rng, t) {
  for (const u of R.partyUnits(s)) {
    if (!R.canAct(s, u)) continue;
    const did = rng() < DEED;
    const low = lowest(s);
    if (did) {
      t.deeds++;
      const hurt = R.standing(s).filter((m) => m.hp < R.maxHpOf(m, s) * 0.5).length >= 2;
      const res =
        deedCasting && u.attr === "vitality" && hurt && u.mp >= R.spellCost(u)
          ? R.castSpell(s, u.id, R.DEED, rng)
          : R.attack(s, u.id, rng);
      if (res && (res.kill || res.gameOver)) return res;
    } else if (low && low.hp < R.maxHpOf(low, s) * 0.35 && s.bag.potion) {
      const res = R.memberItem(s, u.id, "potion", low.id, rng);
      if (res && res.gameOver) return res;
    } else {
      const res = R.memberGuard(s, u.id, rng);
      if (res && res.gameOver) return res;
    }
  }
  return R.endTurn(s, rng);
}

function run(seed) {
  const rng = mulberry(seed);
  const s = R.seed({ name: "Sim" });
  if (R.chooseAngel) R.chooseAngel(s, "lunaria");
  for (const [name, attr] of PARTY) R.joinParty(s, R.addHabit(s, { name, attr }).id);
  const tiers = {};
  const at = (k) =>
    (tiers[k] ||= {
      turns: 0,
      deeds: 0,
      wins: 0,
      kos: 0,
      falls: 0,
      level: null,
    });
  let turns = 0;
  while (s.frontIndex < ENEMIES.length && turns < MAX_TURNS) {
    const k = tierOf(s),
      t = at(k);
    if (t.level == null) t.level = R.partyUnits(s).reduce((a, u) => a + R.lvOf(u).level, 0) / R.partyUnits(s).length;
    camp(s);
    if (R.wakeAtCamp && R.partyUnits(s).every(R.isKO)) R.wakeAtCamp(s);
    const kos0 = s.log.filter((l) => / is knocked out/.test(l.text)).length;
    R.startSession(s);
    s.anthem = null;
    s.ward = null;
    let out = null;
    while (!out && turns < MAX_TURNS) {
      const res = playTurn(s, rng, t);
      turns++;
      t.turns++;
      if (res && res.kill) out = "win";
      else if (res && res.gameOver) out = "fall";
    }
    R.finishSession(s);
    const kos1 = s.log.filter((l) => / is knocked out/.test(l.text)).length;
    t.kos += Math.max(0, kos1 - kos0);
    if (out === "win") t.wins++;
    if (out === "fall") t.falls++;
  }
  return { tiers, reached: s.frontIndex, turns };
}

const sum = {};
let stuck = 0;
for (let i = 0; i < RUNS; i++) {
  const r = run(1000 + i);
  if (r.reached < ENEMIES.length) stuck++;
  for (const [k, t] of Object.entries(r.tiers)) {
    const a = (sum[k] ||= { n: 0, turns: 0, deeds: 0, wins: 0, kos: 0, falls: 0, level: 0 });
    a.n++;
    for (const f of ["turns", "deeds", "wins", "kos", "falls", "level"]) a[f] += t[f];
  }
}
console.log(`Rules from ${dir}`);
console.log(`${RUNS} runs, a habit done on ${Math.round(DEED * 100)}% of turns; ${stuck} stuck before the end.`);
console.log("tier  runs  party LV  turns/win  deeds/win  KOs/win  falls/win");
for (const [k, a] of Object.entries(sum)) {
  const w = a.wins || 1;
  console.log(
    [
      String(k).padEnd(4),
      String(a.n).padStart(5),
      (a.level / a.n).toFixed(1).padStart(9),
      (a.turns / w).toFixed(1).padStart(10),
      (a.deeds / w).toFixed(1).padStart(10),
      (a.kos / w).toFixed(2).padStart(8),
      (a.falls / w).toFixed(2).padStart(10),
    ].join(" "),
  );
}
