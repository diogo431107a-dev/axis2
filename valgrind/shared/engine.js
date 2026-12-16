/* ============================================================
   Valgrind — battle engine
   ------------------------------------------------------------
   Deterministic, headless, dependency-free. No DOM, no Three.js,
   no Math.random, no Date, no I/O. The same file runs in the
   browser and in Node, so a server can replay a submitted run
   and verify its score.

   A run is fully described by { seed, log } where log is the
   ordered list of player commands. Replaying it reproduces the
   run exactly, event for event.
   ============================================================ */

export const ENGINE_VERSION =
  "valgrind-1"; /* bump whenever balance changes: old runs must not silently replay differently */

/* ------------------------------------------------------------
   PRNG — mulberry32. Integer ops only (Math.imul is exact),
   so it gives identical output on every JS engine.
   ------------------------------------------------------------ */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rngOf(seed) {
  const f = mulberry32(seed);
  return {
    f,
    range: (a, b) => a + f() * (b - a),
    int: (a, b) => Math.floor(a + f() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(f() * arr.length)],
    chance: (p) => f() < p,
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/* total orderings only: every sort below tie-breaks on uid, because a
   tie resolved by sort stability is a determinism bug waiting to happen */
const byUidAsc = (a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);

/* ------------------------------------------------------------
   Content
   ------------------------------------------------------------ */
export const ELEMENTS = ["phys", "fire", "ice", "bolt", "holy", "dark", "poison"];

export const HEROES = [
  {
    id: "brand",
    name: "Brand",
    cls: "Knight",
    base: { hp: 132, mp: 24, atk: 21, def: 17, mag: 6, res: 12, spd: 9 },
    crit: 0.07,
    grow: { hp: 14, mp: 3, atk: 2.2, def: 2.0, mag: 0.4, res: 1.1, spd: 0.6 },
    blurb: "A wall with a sword. Soaks hits and breaks guards.",
    skills: [
      {
        id: "bash",
        name: "Shield Bash",
        mp: 6,
        kind: "phys",
        power: 1.25,
        el: "phys",
        target: "enemy",
        status: { k: "stun", turns: 1, chance: 0.55 },
        desc: "Heavy blow with a 55% chance to stun.",
      },
      {
        id: "bulwark",
        name: "Bulwark",
        mp: 9,
        kind: "buff",
        target: "allies",
        status: { k: "guard", turns: 3, chance: 1 },
        desc: "Raises the whole party’s defence for 3 turns.",
      },
      {
        id: "lion",
        name: "Lionheart",
        mp: 14,
        kind: "phys",
        power: 2.1,
        el: "phys",
        target: "enemy",
        desc: "All-out strike at double weapon power.",
      },
    ],
  },
  {
    id: "sera",
    name: "Sera",
    cls: "Sorceress",
    base: { hp: 78, mp: 70, atk: 7, def: 8, mag: 25, res: 18, spd: 11 },
    crit: 0.04,
    grow: { hp: 7, mp: 8, atk: 0.5, def: 0.9, mag: 2.8, res: 1.6, spd: 0.7 },
    blurb: "Three elements, no patience. Finds every weakness.",
    skills: [
      {
        id: "fire",
        name: "Fireball",
        mp: 8,
        kind: "mag",
        power: 1.65,
        el: "fire",
        target: "enemy",
        desc: "Bursting flame on one foe.",
      },
      {
        id: "nova",
        name: "Frost Nova",
        mp: 16,
        kind: "mag",
        power: 1.05,
        el: "ice",
        target: "enemies",
        desc: "Ice shards strike every enemy.",
      },
      {
        id: "bolt",
        name: "Thunderclap",
        mp: 11,
        kind: "mag",
        power: 1.85,
        el: "bolt",
        target: "enemy",
        status: { k: "stun", turns: 1, chance: 0.25 },
        desc: "Lightning with a 25% chance to stun.",
      },
    ],
  },
  {
    id: "lio",
    name: "Lio",
    cls: "Cleric",
    base: { hp: 96, mp: 58, atk: 11, def: 11, mag: 20, res: 19, spd: 10 },
    crit: 0.04,
    grow: { hp: 9, mp: 7, atk: 0.9, def: 1.2, mag: 2.3, res: 1.8, spd: 0.6 },
    blurb: "Keeps the run alive. Light burns the undying.",
    skills: [
      {
        id: "heal",
        name: "Heal",
        mp: 7,
        kind: "heal",
        power: 1.3,
        flat: 42,
        target: "ally",
        desc: "Restores health to one ally.",
      },
      {
        id: "bene",
        name: "Benediction",
        mp: 17,
        kind: "heal",
        power: 0.8,
        flat: 26,
        target: "allies",
        status: { k: "regen", turns: 3, chance: 1 },
        desc: "Heals the party and grants Regen.",
      },
      {
        id: "smite",
        name: "Smite",
        mp: 9,
        kind: "mag",
        power: 1.55,
        el: "holy",
        target: "enemy",
        desc: "A pillar of light on one foe.",
      },
    ],
  },
  {
    id: "kai",
    name: "Kai",
    cls: "Rogue",
    base: { hp: 92, mp: 30, atk: 19, def: 10, mag: 9, res: 9, spd: 17 },
    crit: 0.18,
    grow: { hp: 10, mp: 3.5, atk: 2.4, def: 1.1, mag: 0.7, res: 0.9, spd: 1.3 },
    blurb: "Acts first, acts twice, crits often.",
    skills: [
      {
        id: "twin",
        name: "Twin Fang",
        mp: 6,
        kind: "phys",
        power: 0.95,
        el: "phys",
        target: "enemy",
        hits: 2,
        desc: "Two quick strikes on one foe.",
      },
      {
        id: "venom",
        name: "Venom Edge",
        mp: 8,
        kind: "phys",
        power: 1.0,
        el: "phys",
        target: "enemy",
        status: { k: "poison", turns: 3, chance: 0.9 },
        desc: "Cuts deep and poisons for 3 turns.",
      },
      {
        id: "shadow",
        name: "Shadowstep",
        mp: 10,
        kind: "phys",
        power: 1.3,
        el: "dark",
        target: "enemy",
        selfStatus: { k: "fury", turns: 3 },
        desc: "Strike from the dark; raises own attack.",
      },
    ],
  },
];

export const MONSTERS = {
  slime: {
    short: "Slime",
    name: "Ember Slime",
    xp: 16,
    base: { hp: 58, mp: 10, atk: 12, def: 7, mag: 9, res: 6, spd: 7 },
    weak: ["ice"],
    resist: ["fire"],
    skills: [
      { id: "glob", name: "Glob", kind: "phys", power: 1, el: "phys", target: "enemy", w: 3 },
      { id: "scald", name: "Scald", kind: "mag", power: 1.15, el: "fire", target: "enemy", mp: 5, w: 2 },
    ],
  },
  goblin: {
    short: "Goblin",
    name: "Goblin Raider",
    xp: 20,
    base: { hp: 64, mp: 8, atk: 15, def: 8, mag: 5, res: 6, spd: 12 },
    weak: ["fire"],
    resist: [],
    skills: [
      { id: "swing", name: "Swing", kind: "phys", power: 1, el: "phys", target: "enemy", w: 3 },
      { id: "cleave", name: "Rusty Cleave", kind: "phys", power: 1.45, el: "phys", target: "enemy", mp: 4, w: 2 },
    ],
  },
  wolf: {
    short: "Wolf",
    name: "Dusk Wolf",
    xp: 24,
    base: { hp: 72, mp: 12, atk: 18, def: 9, mag: 6, res: 8, spd: 16 },
    weak: ["fire"],
    resist: ["dark"],
    skills: [
      { id: "bite", name: "Bite", kind: "phys", power: 1, el: "phys", target: "enemy", w: 3 },
      {
        id: "rend",
        name: "Rend",
        kind: "phys",
        power: 1.35,
        el: "phys",
        target: "enemy",
        mp: 5,
        status: { k: "poison", turns: 2, chance: 0.4 },
        w: 2,
      },
      {
        id: "howl",
        name: "Howl",
        kind: "buff",
        target: "allies",
        status: { k: "fury", turns: 3, chance: 1 },
        mp: 6,
        w: 1,
      },
    ],
  },
  shaman: {
    short: "Shaman",
    name: "Bone Shaman",
    xp: 30,
    base: { hp: 80, mp: 48, atk: 10, def: 9, mag: 19, res: 16, spd: 11 },
    weak: ["holy"],
    resist: ["dark"],
    skills: [
      { id: "hex", name: "Hex", kind: "mag", power: 1, el: "dark", target: "enemy", w: 2 },
      { id: "dbolt", name: "Dark Bolt", kind: "mag", power: 1.55, el: "dark", target: "enemy", mp: 9, w: 3 },
      { id: "mend", name: "Mend", kind: "heal", power: 0.9, flat: 34, target: "ally", mp: 10, w: 2, healer: true },
    ],
  },
  golem: {
    short: "Golem",
    name: "Stone Golem",
    xp: 42,
    base: { hp: 165, mp: 20, atk: 22, def: 20, mag: 8, res: 14, spd: 6 },
    weak: ["bolt"],
    resist: ["phys"],
    skills: [
      { id: "slam", name: "Slam", kind: "phys", power: 1.15, el: "phys", target: "enemy", w: 3 },
      { id: "quake", name: "Quake", kind: "phys", power: 0.92, el: "phys", target: "enemies", mp: 8, w: 2 },
      {
        id: "harden",
        name: "Harden",
        kind: "buff",
        target: "self",
        status: { k: "guard", turns: 3, chance: 1 },
        mp: 5,
        w: 1,
      },
    ],
  },
  dragon: {
    short: "Wyrm",
    name: "Ashen Wyrm",
    xp: 140,
    boss: true,
    base: { hp: 310, mp: 90, atk: 25, def: 17, mag: 23, res: 18, spd: 11 },
    weak: ["ice"],
    resist: ["fire"],
    skills: [
      { id: "claw", name: "Rending Claw", kind: "phys", power: 1.3, el: "phys", target: "enemy", w: 3 },
      { id: "breath", name: "Flame Breath", kind: "mag", power: 1.1, el: "fire", target: "enemies", mp: 14, w: 2 },
      {
        id: "sweep",
        name: "Tail Sweep",
        kind: "phys",
        power: 0.85,
        el: "phys",
        target: "enemies",
        mp: 10,
        status: { k: "stun", turns: 1, chance: 0.25 },
        w: 2,
      },
      { id: "roar", name: "Dread Roar", kind: "buff", target: "self", status: { k: "fury", turns: 4 }, mp: 8, w: 1 },
    ],
  },
};

export const WAVES = [
  { name: "The Outer Ring", foes: ["slime", "slime"], lvl: 1 },
  { name: "Raiding Party", foes: ["goblin", "goblin", "goblin"], lvl: 2 },
  { name: "Hunters of Dusk", foes: ["wolf", "shaman", "wolf"], lvl: 3 },
  { name: "The Gatekeeper", foes: ["golem", "slime", "slime"], lvl: 4 },
  { name: "Ashen Wyrm", foes: ["dragon"], lvl: 5 },
];

export const ITEMS = [
  { id: "potion", name: "Potion", desc: "Restores 70 health to one ally.", target: "ally", count: 3 },
  { id: "ether", name: "Ether", desc: "Restores 30 mana to one ally.", target: "ally", count: 2 },
  { id: "elixir", name: "Elixir", desc: "Fully restores one ally, revives the fallen.", target: "anyAlly", count: 1 },
];

const BASIC = { id: "atk", name: "Attack", kind: "phys", power: 1, el: "phys", target: "enemy" };

/* ------------------------------------------------------------
   The ring road — seeded world map
   Layout, coffer contents and ambushes all come out of the run's
   own PRNG, so a replay walks the same road and opens the same
   coffers as the original.
   ------------------------------------------------------------ */
export const MAP_W = 13,
  MAP_H = 9;
const CHESTS = 5;
const mkey = (x, y) => y * MAP_W + x;

function genMap(st) {
  const R = st.R;
  for (let attempt = 0; attempt < 60; attempt++) {
    const gy = Math.floor(MAP_H / 2),
      gx = MAP_W - 2,
      t = [];
    for (let y = 0; y < MAP_H; y++) {
      const row = [];
      for (let x = 0; x < MAP_W; x++)
        row.push(x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1 ? 1 : R.f() < 0.18 ? 1 : 0);
      t.push(row);
    }
    t[gy][1] = 0;
    t[gy][2] = 0;
    t[gy][gx] = 0;
    const seen = new Set([mkey(1, gy)]),
      q = [[1, gy]];
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H || t[ny][nx] === 1 || seen.has(mkey(nx, ny))) continue;
        seen.add(mkey(nx, ny));
        q.push([nx, ny]);
      }
    }
    if (!seen.has(mkey(gx, gy)) || seen.size < 46) continue;
    const open = [...seen]
      .map((k) => [k % MAP_W, Math.floor(k / MAP_W)])
      .filter(([x, y]) => x > 2 && !(x === gx && y === gy));
    const chests = [];
    for (let i = 0; i < CHESTS && open.length; i++) {
      const [x, y] = open.splice(Math.floor(R.f() * open.length), 1)[0];
      chests.push({ x, y, open: false });
    }
    return { t, px: 1, py: gy, gx, gy, chests };
  }
  /* 60 failures is vanishingly unlikely, but a run must always be able to
     start, and the fallback has to be deterministic too: an empty ring. */
  const gy = Math.floor(MAP_H / 2),
    gx = MAP_W - 2,
    t = [];
  for (let y = 0; y < MAP_H; y++) {
    const row = [];
    for (let x = 0; x < MAP_W; x++) row.push(x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1 ? 1 : 0);
    t.push(row);
  }
  const chests = [];
  for (let i = 0; i < CHESTS; i++) chests.push({ x: 3 + i * 2, y: gy - 1, open: false });
  return { t, px: 1, py: gy, gx, gy, chests };
}
export function canMove(st, dx, dy) {
  if (st.phase !== "map" || !st.map) return false;
  const nx = st.map.px + dx,
    ny = st.map.py + dy;
  if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) return false;
  return st.map.t[ny][nx] !== 1;
}
const DIRS = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
function addItem(st, id, n) {
  st.inventory.find((i) => i.id === id).count += n;
}
function invSnap(st) {
  return st.inventory.map((i) => ({ id: i.id, count: i.count }));
}

function doMove(st, dir) {
  const d = DIRS[dir];
  if (!d) throw new Error("illegal direction: " + dir);
  if (!canMove(st, d[0], d[1])) throw new Error("illegal move: " + dir);
  const m = st.map;
  m.px += d[0];
  m.py += d[1];
  emit(st, { t: "move", x: m.px, y: m.py, dir });

  const ci = m.chests.findIndex((c) => c.x === m.px && c.y === m.py && !c.open);
  if (ci >= 0) {
    m.chests[ci].open = true;
    const r = st.R.f();
    let kind;
    if (r < 0.42) {
      addItem(st, "potion", 2);
      kind = "potion";
    } else if (r < 0.72) {
      addItem(st, "ether", 1);
      kind = "ether";
    } else if (r < 0.85) {
      addItem(st, "elixir", 1);
      kind = "elixir";
    } else {
      kind = "spring";
      for (const h of st.heroes)
        if (h.alive) {
          h.hp = h.maxHp;
          h.mp = h.maxMp;
        }
    }
    emit(st, { t: "chest", i: ci, kind, inventory: invSnap(st) });
    return;
  }
  const last = WAVES.length - 1;
  if (m.px === m.gx && m.py === m.gy) {
    if (st.pendingWave >= last) {
      emit(st, { t: "gate", open: true });
      startWave(st, last);
      advance(st);
    } else emit(st, { t: "gate", open: false, left: last - st.pendingWave });
    return;
  }
  if (st.pendingWave < last) {
    st.stepsSince++;
    if (st.R.f() < 0.1 + st.stepsSince * 0.05) {
      emit(st, { t: "encounter", wave: st.pendingWave });
      st.stepsSince = 0;
      startWave(st, st.pendingWave);
      advance(st);
      return;
    }
    emit(st, { t: "quiet", steps: st.stepsSince, cleared: false });
  } else emit(st, { t: "quiet", steps: 0, cleared: true });
}

/* ------------------------------------------------------------
   Units
   ------------------------------------------------------------ */
function statsFor(base, grow, lvl) {
  const o = {};
  for (const k in base) o[k] = Math.round(base[k] + (grow ? grow[k] || 0 : base[k] * 0.18) * (lvl - 1));
  return o;
}
/* no Math.pow: its result is not required to be correctly rounded, so it is
   not guaranteed identical across engines. Repeated multiply + round is. */
export function xpNeeded(lvl) {
  let n = 70;
  for (let i = 1; i < lvl; i++) n = Math.round(n * 1.45);
  return n;
}
function makeHero(def) {
  const s = statsFor(def.base, def.grow, 1);
  return {
    uid: def.id,
    key: def.id,
    name: def.name,
    short: def.name,
    cls: def.cls,
    side: "hero",
    lvl: 1,
    xp: 0,
    maxHp: s.hp,
    hp: s.hp,
    maxMp: s.mp,
    mp: s.mp,
    atk: s.atk,
    dfn: s.def,
    mag: s.mag,
    res: s.res,
    spd: s.spd,
    crit: def.crit,
    skills: def.skills,
    weak: [],
    resist: [],
    st: [],
    ct: 0,
    alive: true,
    defending: false,
    revealed: true,
  };
}
function makeFoe(key, lvl, wave, slot) {
  const d = MONSTERS[key],
    s = statsFor(d.base, null, lvl);
  return {
    uid: "w" + wave + "f" + slot,
    key,
    name: d.name,
    short: d.short || d.name,
    cls: "",
    side: "foe",
    lvl,
    maxHp: s.hp,
    hp: s.hp,
    maxMp: s.mp,
    mp: s.mp,
    atk: s.atk,
    dfn: s.def,
    mag: s.mag,
    res: s.res,
    spd: s.spd,
    crit: 0.05,
    skills: d.skills,
    weak: d.weak.slice(),
    resist: d.resist.slice(),
    st: [],
    ct: 0,
    alive: true,
    defending: false,
    boss: !!d.boss,
    revealed: false,
    xp: Math.round(d.xp * (1 + (lvl - 1) * 0.25)),
    slot,
  };
}

export const hasSt = (u, k) => u.st.some((s) => s.k === k);
function addSt(u, k, turns) {
  const e = u.st.find((s) => s.k === k);
  if (e) e.turns = Math.max(e.turns, turns);
  else u.st.push({ k, turns });
}
function byUid(st, uid) {
  return st.units.find((u) => u.uid === uid);
}

/* ------------------------------------------------------------
   Damage
   ------------------------------------------------------------ */
export function elMult(target, el) {
  if (!el || el === "phys") return target.resist.includes("phys") ? 0.5 : 1;
  if (target.weak.includes(el)) return 1.5;
  if (target.resist.includes(el)) return 0.5;
  return 1;
}
function calcDamage(R, src, tgt, sk) {
  const magic = sk.kind === "mag",
    pow = sk.power || 1;
  let base = (magic ? src.mag : src.atk) * pow * 2.0;
  if (hasSt(src, "fury")) base *= 1.3;
  const mit = magic ? tgt.res * 0.9 : tgt.dfn * 1.15;
  let dmg = (base - mit) * R.range(0.92, 1.08); /* always drawn, hit or miss on crit */
  const em = elMult(tgt, sk.el);
  dmg *= em;
  let crit = false;
  if (!magic && R.chance(src.crit || 0.05)) {
    crit = true;
    dmg *= 1.75;
  }
  if (tgt.defending) dmg *= 0.5;
  if (hasSt(tgt, "guard")) dmg *= 0.72;
  return { dmg: Math.max(1, Math.round(dmg)), crit, em };
}

/* ------------------------------------------------------------
   Events
   ------------------------------------------------------------ */
function emit(st, e) {
  st._ev.push(e);
}
export function drain(st) {
  const e = st._ev;
  st._ev = [];
  return e;
}

/* ------------------------------------------------------------
   Turn order
   ------------------------------------------------------------ */
export function predict(st, n = 7) {
  const sim = st.units.filter((u) => u.alive).map((u) => ({ uid: u.uid, ct: u.ct, spd: Math.max(1, u.spd) }));
  const out = [];
  let guard = 0;
  while (out.length < n && guard++ < 5000 && sim.length) {
    const ready = sim.filter((s) => s.ct >= 100);
    if (!ready.length) {
      sim.forEach((s) => (s.ct += s.spd));
      continue;
    }
    ready.sort((a, b) => b.ct - a.ct || b.spd - a.spd || byUidAsc(a, b));
    ready[0].ct -= 100;
    out.push(byUid(st, ready[0].uid));
  }
  return out;
}
function nextActor(st) {
  let guard = 0;
  while (guard++ < 20000) {
    const live = st.units.filter((u) => u.alive);
    if (!live.length) return null;
    const ready = live.filter((u) => u.ct >= 100);
    if (ready.length) {
      ready.sort((a, b) => b.ct - a.ct || b.spd - a.spd || byUidAsc(a, b));
      const u = ready[0];
      u.ct -= 100;
      return u;
    }
    live.forEach((u) => (u.ct += Math.max(1, u.spd)));
  }
  return null;
}

/* ------------------------------------------------------------
   Targeting
   ------------------------------------------------------------ */
export function targetPool(st, actor, kind) {
  const own = actor.side === "hero" ? st.heroes : st.foes;
  const opp = actor.side === "hero" ? st.foes : st.heroes;
  if (kind === "enemy" || kind === "enemies") return opp.filter((u) => u.alive);
  if (kind === "self") return [actor];
  if (kind === "anyAlly") return own.slice();
  return own.filter((u) => u.alive);
}
function resolveTargets(st, actor, sk, tuid) {
  const kind = sk.target;
  const pool = targetPool(st, actor, kind);
  if (kind === "enemies" || kind === "allies") return pool;
  if (kind === "self") return [actor];
  const t = pool.find((u) => u.uid === tuid);
  if (!t) throw new Error("illegal target: " + tuid);
  return [t];
}

/* ------------------------------------------------------------
   Resolution
   ------------------------------------------------------------ */
function kill(st, u) {
  u.alive = false;
  u.st = [];
  u.ct = 0;
}
function applyHit(st, R, src, tgt, sk, ev) {
  const r = calcDamage(R, src, tgt, sk);
  tgt.hp = clamp(tgt.hp - r.dmg, 0, tgt.maxHp);
  if (r.em > 1) tgt.revealed = true;
  const hit = { tgt: tgt.uid, amount: r.dmg, crit: r.crit, mult: r.em, hp: tgt.hp, dead: false, status: null };
  if (tgt.hp <= 0) {
    kill(st, tgt);
    hit.dead = true;
  } else if (sk.status && R.chance(sk.status.chance)) {
    addSt(tgt, sk.status.k, sk.status.turns);
    hit.status = { k: sk.status.k, turns: sk.status.turns };
  }
  ev.hits.push(hit);
}
function applyHeal(st, src, tgt, sk, ev) {
  const amount = Math.round((sk.flat || 0) + (src.mag || 0) * (sk.power || 1));
  const before = tgt.hp;
  tgt.hp = clamp(tgt.hp + amount, 0, tgt.maxHp);
  ev.heals.push({ tgt: tgt.uid, amount: tgt.hp - before, hp: tgt.hp });
}
function skillOf(u, id) {
  const sk = u.skills.find((s) => s.id === id);
  if (!sk) throw new Error("unknown skill: " + id);
  return sk;
}
function perform(st, u, cmd) {
  const R = st.R;
  if (cmd.a === "def") {
    u.defending = true;
    const gain = Math.round(u.maxMp * 0.12);
    u.mp = clamp(u.mp + gain, 0, u.maxMp);
    emit(st, {
      t: "action",
      u: u.uid,
      kind: "defend",
      skill: "def",
      name: "Defend",
      el: "phys",
      hits: [],
      heals: [],
      statuses: [],
      mpGain: gain,
    });
    return;
  }
  if (cmd.a === "item") {
    const it = st.inventory.find((i) => i.id === cmd.i);
    if (!it || it.count <= 0) throw new Error("no such item: " + cmd.i);
    const spec = ITEMS.find((i) => i.id === cmd.i);
    const pool = targetPool(st, u, spec.target);
    const tgt = pool.find((x) => x.uid === cmd.t);
    if (!tgt) throw new Error("illegal item target: " + cmd.t);
    it.count--;
    const ev = {
      t: "action",
      u: u.uid,
      kind: "item",
      skill: it.id,
      name: spec.name,
      el: "holy",
      hits: [],
      heals: [],
      statuses: [],
      item: it.id,
      revived: false,
    };
    if (it.id === "potion") {
      const b = tgt.hp;
      tgt.hp = clamp(tgt.hp + 70, 0, tgt.maxHp);
      ev.heals.push({ tgt: tgt.uid, amount: tgt.hp - b, hp: tgt.hp });
    }
    if (it.id === "ether") {
      const b = tgt.mp;
      tgt.mp = clamp(tgt.mp + 30, 0, tgt.maxMp);
      ev.mp = { tgt: tgt.uid, amount: tgt.mp - b, mp: tgt.mp };
    }
    if (it.id === "elixir") {
      if (!tgt.alive) {
        tgt.alive = true;
        ev.revived = true;
      }
      const b = tgt.hp;
      tgt.hp = tgt.maxHp;
      tgt.mp = tgt.maxMp;
      ev.heals.push({ tgt: tgt.uid, amount: tgt.hp - b, hp: tgt.hp });
    }
    emit(st, ev);
    return;
  }
  const sk = cmd.a === "atk" ? BASIC : skillOf(u, cmd.s);
  if ((sk.mp || 0) > u.mp) throw new Error("not enough mana: " + sk.id);
  if (sk.mp) u.mp = clamp(u.mp - sk.mp, 0, u.maxMp);
  const targets = resolveTargets(st, u, sk, cmd.t);
  const ev = {
    t: "action",
    u: u.uid,
    kind: sk.kind,
    skill: sk.id,
    name: sk.name,
    el: sk.el || "phys",
    mp: sk.mp || 0,
    hits: [],
    heals: [],
    statuses: [],
    aoe: sk.target === "enemies" || sk.target === "allies",
  };

  if (sk.kind === "buff") {
    for (const t of targets) {
      if (!t.alive) continue;
      addSt(t, sk.status.k, sk.status.turns);
      ev.statuses.push({ tgt: t.uid, k: sk.status.k, turns: sk.status.turns });
    }
  } else if (sk.kind === "heal") {
    for (const t of targets) {
      if (!t.alive) continue;
      applyHeal(st, u, t, sk, ev);
      if (sk.status) {
        addSt(t, sk.status.k, sk.status.turns);
        ev.statuses.push({ tgt: t.uid, k: sk.status.k, turns: sk.status.turns });
      }
    }
  } else {
    const hits = sk.hits || 1;
    for (const t of targets) {
      for (let i = 0; i < hits; i++) {
        if (!t.alive) break;
        applyHit(st, R, u, t, sk, ev);
      }
    }
    if (sk.selfStatus) {
      addSt(u, sk.selfStatus.k, sk.selfStatus.turns);
      ev.statuses.push({ tgt: u.uid, k: sk.selfStatus.k, turns: sk.selfStatus.turns });
    }
  }
  emit(st, ev);
}

/* ------------------------------------------------------------
   Enemy AI — deterministic given the same state and rng position
   ------------------------------------------------------------ */
function enemyAI(st, u) {
  const R = st.R;
  const allies = st.foes.filter((f) => f.alive);
  const hurt = allies
    .filter((f) => f.hp < f.maxHp * 0.6)
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || byUidAsc(a, b));
  const pool = [];
  for (const s of u.skills) {
    if ((s.mp || 0) > u.mp) continue;
    if (s.healer && !hurt.length) continue;
    if (s.target === "self" && s.status && hasSt(u, s.status.k)) continue;
    if (s.target === "allies" && s.status && allies.every((f) => hasSt(f, s.status.k))) continue;
    for (let i = 0; i < (s.w || 1); i++) pool.push(s);
  }
  const sk = pool.length ? R.pick(pool) : BASIC;
  const live = st.heroes.filter((h) => h.alive);
  let tuid = null;
  if (sk.target === "enemy") {
    const weakest = live.slice().sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || byUidAsc(a, b))[0];
    tuid = R.chance(0.4) ? weakest.uid : R.pick(live).uid;
  } else if (sk.target === "ally") {
    tuid = (hurt[0] || u).uid;
  }
  return sk === BASIC ? { a: "atk", t: tuid } : { a: "skill", s: sk.id, t: tuid };
}

/* ------------------------------------------------------------
   Turn start — status ticks
   ------------------------------------------------------------ */
function startTurn(st, u) {
  u.defending = false;
  const stunned = hasSt(u, "stun");
  for (const s of u.st.slice()) {
    if (s.k === "poison") {
      const d = Math.max(2, Math.round(u.maxHp * 0.07));
      u.hp = clamp(u.hp - d, 0, u.maxHp);
      const dead = u.hp <= 0;
      if (dead) kill(st, u);
      emit(st, { t: "tick", u: u.uid, k: "poison", amount: d, hp: u.hp, dead });
      if (dead) return false;
    }
    if (s.k === "regen") {
      const h = Math.max(2, Math.round(u.maxHp * 0.08));
      const b = u.hp;
      u.hp = clamp(u.hp + h, 0, u.maxHp);
      emit(st, { t: "tick", u: u.uid, k: "regen", amount: u.hp - b, hp: u.hp, dead: false });
    }
  }
  u.st.forEach((s) => s.turns--);
  u.st = u.st.filter((s) => s.turns > 0);
  if (stunned) {
    emit(st, { t: "stunned", u: u.uid });
    return false;
  }
  return true;
}

/* ------------------------------------------------------------
   Waves & progression
   ------------------------------------------------------------ */
function levelUp(h) {
  const def = HEROES.find((d) => d.id === h.key);
  const s = statsFor(def.base, def.grow, h.lvl);
  const dh = s.hp - h.maxHp,
    dm = s.mp - h.maxMp;
  h.maxHp = s.hp;
  h.maxMp = s.mp;
  h.atk = s.atk;
  h.dfn = s.def;
  h.mag = s.mag;
  h.res = s.res;
  h.spd = s.spd;
  h.hp = clamp(h.hp + dh, 0, h.maxHp);
  h.mp = clamp(h.mp + dm, 0, h.maxMp);
}
function awardXp(st) {
  const total = st.foes.reduce((s, f) => s + f.xp, 0);
  const each = Math.round(total * 2.3);
  return st.heroes.map((h) => {
    const gain = h.alive ? each : Math.round(each * 0.5);
    h.xp += gain;
    let ups = 0;
    while (h.xp >= xpNeeded(h.lvl) && h.lvl < 30) {
      h.xp -= xpNeeded(h.lvl);
      h.lvl++;
      levelUp(h);
      ups++;
    }
    return { uid: h.uid, gain, ups, lvl: h.lvl, xp: h.xp, next: xpNeeded(h.lvl) };
  });
}
function rest(st) {
  const revived = [];
  for (const h of st.heroes) {
    if (!h.alive) {
      h.alive = true;
      h.hp = Math.max(1, Math.round(h.maxHp * 0.35));
      revived.push(h.uid);
    } else {
      h.hp = clamp(h.hp + Math.round(h.maxHp * 0.25), 0, h.maxHp);
      h.mp = clamp(h.mp + Math.round(h.maxMp * 0.3), 0, h.maxMp);
    }
    h.st = [];
  }
  addItem(st, "potion", 1);
  if (st.waveIdx >= 2) addItem(st, "ether", 1);
  return revived;
}
function startWave(st, i) {
  st.waveIdx = i;
  st.phase = "battle";
  const W = WAVES[i];
  st.foes = W.foes.map((k, j) => makeFoe(k, W.lvl, i, j));
  const seen = {};
  W.foes.forEach((k) => (seen[k] = (seen[k] || 0) + 1));
  const used = {};
  st.foes.forEach((f, j) => {
    const k = W.foes[j];
    if (seen[k] > 1) {
      used[k] = used[k] || 0;
      const L = "ABCD"[used[k]++];
      f.name += " " + L;
      f.short += " " + L;
    }
  });
  st.units = st.heroes.concat(st.foes);
  for (const u of st.units) {
    u.ct = st.R.int(0, 45);
    u.st = [];
    u.defending = false;
  }
  emit(st, {
    t: "wave_start",
    idx: i,
    name: W.name,
    foes: st.foes.map((f) => ({
      uid: f.uid,
      key: f.key,
      name: f.name,
      short: f.short,
      lvl: f.lvl,
      maxHp: f.maxHp,
      boss: !!f.boss,
      slot: f.slot,
    })),
  });
}
export function scoreOf(st) {
  const cleared = st.won ? WAVES.length : st.pendingWave;
  const surv = st.heroes.filter((h) => h.alive).length;
  const hpPct = st.heroes.reduce((s, h) => s + (h.alive ? Math.round((h.hp / h.maxHp) * 100) : 0), 0);
  return Math.max(0, cleared * 1000 + surv * 250 + hpPct * 2 - st.turns * 3);
}
function finish(st, won) {
  st.over = true;
  st.won = won;
  st.phase = "over";
  st.score = scoreOf(st);
  emit(st, {
    t: "run_end",
    won,
    score: st.score,
    wave: st.waveIdx,
    turns: st.turns,
    party: st.heroes.map((h) => ({ uid: h.uid, lvl: h.lvl, alive: h.alive })),
  });
}
function endOfWave(st) {
  if (!st.heroes.some((h) => h.alive)) {
    finish(st, false);
    return;
  }
  const xp = awardXp(st);
  st.pendingWave = Math.max(st.pendingWave, st.waveIdx + 1);
  if (st.waveIdx + 1 >= WAVES.length) {
    st.won = true;
    finish(st, true);
    return;
  }
  const revived = rest(st);
  st.phase = "wave_clear";
  emit(st, {
    t: "wave_clear",
    idx: st.waveIdx,
    name: WAVES[st.waveIdx].name,
    xp,
    revived,
    pending: st.pendingWave,
    inventory: invSnap(st),
  });
}
const battleOver = (st) => !st.heroes.some((h) => h.alive) || !st.foes.some((f) => f.alive);

/* ------------------------------------------------------------
   Driver
   ------------------------------------------------------------ */
function advance(st) {
  let guard = 0;
  while (guard++ < 100000) {
    if (st.over || st.phase === "wave_clear" || st.awaiting) return;
    const actor = nextActor(st);
    if (!actor) return;
    st.turns++;
    emit(st, { t: "turn", u: actor.uid });
    const ok = startTurn(st, actor);
    if (battleOver(st)) {
      endOfWave(st);
      continue;
    }
    if (!ok) continue;
    if (actor.side === "hero") {
      st.awaiting = { uid: actor.uid };
      return;
    }
    perform(st, actor, enemyAI(st, actor));
    if (battleOver(st)) {
      endOfWave(st);
      continue;
    }
  }
  throw new Error("engine: advance did not settle");
}

export function createRun(seed) {
  const s = seed >>> 0 || 1;
  const st = {
    v: ENGINE_VERSION,
    seed: s,
    R: rngOf(s),
    _ev: [],
    heroes: HEROES.map(makeHero),
    foes: [],
    units: [],
    inventory: ITEMS.map((i) => ({ id: i.id, count: i.count })),
    waveIdx: -1,
    phase: "map",
    turns: 0,
    log: [],
    awaiting: null,
    map: null,
    pendingWave: 0,
    stepsSince: 0,
    over: false,
    won: false,
    score: 0,
  };
  st.map = genMap(st);
  emit(st, {
    t: "map_init",
    map: {
      w: MAP_W,
      h: MAP_H,
      tiles: st.map.t,
      px: st.map.px,
      py: st.map.py,
      gx: st.map.gx,
      gy: st.map.gy,
      chests: st.map.chests.map((c) => ({ x: c.x, y: c.y, open: c.open })),
    },
    inventory: invSnap(st),
  });
  return st;
}

/** Apply one player command. Returns the events it produced.
 *  Throws on an illegal command — a forged log cannot be replayed. */
export function submit(st, cmd) {
  if (st.over) throw new Error("run is over");
  st.log.push(cmd);
  if (cmd.a === "next") {
    if (st.phase !== "wave_clear") throw new Error("illegal: next");
    st.phase = "map";
    emit(st, { t: "map_enter", px: st.map.px, py: st.map.py, pending: st.pendingWave, inventory: invSnap(st) });
    return drain(st);
  }
  if (cmd.a === "move") {
    if (st.phase !== "map") throw new Error("illegal: move outside the road");
    doMove(st, cmd.d);
    return drain(st);
  }
  if (!st.awaiting) throw new Error("illegal: nobody is waiting to act");
  const actor = byUid(st, st.awaiting.uid);
  if (!actor || !actor.alive) throw new Error("illegal: actor cannot act");
  st.awaiting = null;
  perform(st, actor, cmd);
  if (battleOver(st)) endOfWave(st);
  advance(st);
  return drain(st);
}

/** Everything a client needs to send to a server. */
export function exportRun(st) {
  return {
    v: st.v,
    seed: st.seed,
    log: st.log.slice(),
    claim: { score: st.score, won: st.won, wave: st.pendingWave, turns: st.turns },
  };
}

/** Replay a run server-side. Never trusts run.claim. */
export function verifyRun(run, opts = {}) {
  const maxLog =
    opts.maxLog || 20000; /* a generous ceiling: replay is sub-millisecond, this only stops a huge payload */
  if (!run || typeof run !== "object") return { ok: false, reason: "malformed" };
  if (run.v !== ENGINE_VERSION) return { ok: false, reason: "version mismatch: " + run.v };
  if (!Number.isInteger(run.seed) || run.seed < 0 || run.seed > 0xffffffff) return { ok: false, reason: "bad seed" };
  if (!Array.isArray(run.log) || run.log.length > maxLog) return { ok: false, reason: "bad log" };
  let st;
  try {
    st = createRun(run.seed);
    for (const cmd of run.log) {
      drain(st);
      submit(st, cmd);
    }
  } catch (e) {
    return { ok: false, reason: "illegal move: " + e.message };
  }
  if (!st.over) return { ok: false, reason: "run did not finish" };
  const truth = { score: st.score, won: st.won, wave: st.pendingWave, turns: st.turns };
  const claim = run.claim || {};
  const honest = ["score", "won", "wave", "turns"].every((k) => claim[k] === undefined || claim[k] === truth[k]);
  return { ok: true, honest, truth, claim };
}
