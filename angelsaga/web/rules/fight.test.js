import { describe, expect, it } from "vitest";
import { ENEMIES, TIERS, TUNE } from "../data.js";
import { itemCount, travelTo } from "./camp.js";
import { applyStatus, attackPower, heroInfo, isWiped, lvOf, maxHpOf, maxMpOf, spawnEnemy } from "./core.js";
import {
  angelFill,
  angelFx,
  angelHere,
  angelStay,
  applyDamage,
  attack,
  attemptFlee,
  blowAgainst,
  chooseAngel,
  closeTurn,
  defeatEnemy,
  defenseOf,
  endTurn,
  gameOver,
  itemsLeft,
  memberGuard,
  nextToPlan,
  strike,
  toPlan,
  upgradeAngel,
} from "./fight.js";
import { finishSession, startSession } from "./progress.js";
import { addHabit, joinParty } from "./roster.js";
import { seed } from "./save.js";
import { DEED, addTask, castSpell, tasksPlanned } from "./spells.js";

describe("the road", () => {
  it("tells of a region when the party first reaches it", () => {
    const s = seed();
    addHabit(s, { name: "Pilates", attr: "body" });
    for (let i = 0; i < 6; i++) defeatEnemy(s);
    expect(s.enemy.key).toBe(ENEMIES[6].key);
    expect(s.log.map((l) => l.text)).toContain(TIERS[1].lore);
  });

  it("begins again after the last foe", () => {
    const s = seed();
    addHabit(s, { name: "Pilates", attr: "body" });
    for (let i = 0; i < ENEMIES.length; i++) defeatEnemy(s);
    expect(s.loops).toBe(1);
    expect(s.enemy.star).toBe(1);
    expect(s.log[0].text).toContain("the rats are bigger");
  });
});

describe("a chest after victory", () => {
  it("always comes after a boss, and its items land in the bag", () => {
    const s = seed();
    s.enemy = spawnEnemy(5);
    const before = { ...s.bag };
    const chest = defeatEnemy(s, () => 0.99).pay.chest;
    expect(Object.keys(chest)).toHaveLength(3);
    for (const [k, n] of Object.entries(chest)) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(3);
      expect(s.bag[k]).toBe(before[k] + n);
    }
    expect(s.log.some((l) => l.text.includes("leaves a chest"))).toBe(true);
  });

  it("comes after an ordinary foe one time in four", () => {
    const s = seed();
    expect(defeatEnemy(s, () => TUNE.chest.chance).pay.chest).toBeNull();
    expect(defeatEnemy(s, () => TUNE.chest.chance - 0.01).pay.chest).not.toBeNull();
    expect(itemCount("remedy", 2)).toBe("2 Remedies");
    expect(itemCount("ether", 1)).toBe("1 Ether");
  });
});

describe("the Angel's place", () => {
  const party = (n = 1) => {
    const s = seed();
    const units = [];
    for (let i = 0; i < n; i++) {
      const h = addHabit(s, { name: "Habit " + i, attr: "body" });
      joinParty(s, h.id);
      units.push(h);
    }
    // A foe that won't fall during the test.
    s.enemy.maxHp = s.enemy.hp = 1e7;
    return { s, units };
  };
  const quiet = () => 0.5; // an average blow, and no critical hit
  const arrive = (s, who) => {
    chooseAngel(s, who);
    s.angel.left = TUNE.angel.turns;
  };
  const bite = { hits: [1, 1], size: "medium", name: "Bite", target: "one" };

  it("is chosen by name, and given to the other only from the hero's level 3, at camp, while no one stands there", () => {
    const { s, units } = party();
    expect(chooseAngel(s, "nobody")).toBe(false);
    expect(chooseAngel(s, "alecta")).toBe(true);
    expect(heroInfo(s).level).toBeLessThan(TUNE.angel.switchLevel);
    expect(chooseAngel(s, "lunaria")).toBe(false);
    units[0].xp = 1e5; // far enough for the hero's level 3
    expect(heroInfo(s).level).toBeGreaterThanOrEqual(TUNE.angel.switchLevel);
    expect(chooseAngel(s, "alecta")).toBe(false);
    s.angel.left = 2;
    expect(chooseAngel(s, "lunaria")).toBe(false);
    s.angel.left = 0;
    startSession(s);
    expect(chooseAngel(s, "lunaria")).toBe(false);
    s.session = null;
    s.angel.bar = 40;
    expect(chooseAngel(s, "lunaria")).toBe(true);
    expect(s.angel).toMatchObject({ who: "lunaria", bar: 40 });
  });

  it("does not fill until she is chosen, or on a turn with no deed", () => {
    const { s, units } = party();
    attack(s, units[0].id, quiet);
    endTurn(s, quiet);
    expect(s.angel.bar).toBe(0);
    chooseAngel(s, "lunaria");
    endTurn(s, quiet);
    endTurn(s, quiet);
    expect(s.angel.bar).toBe(0);
    units[0].hp = maxHpOf(units[0]);
    attack(s, units[0].id, quiet);
    endTurn(s, quiet);
    expect(s.angel.bar).toBeGreaterThan(0);
  });

  it("takes about 33 turns for a small party and about 22 for a full one", () => {
    expect(TUNE.angel.bar / angelFill(2, 0.05)).toBeCloseTo(33, -1);
    expect(TUNE.angel.bar / angelFill(5, 0.2)).toBeCloseTo(22, -1);
  });

  it("arrives on a full bar, stays 6 turns, then the bar starts again", () => {
    const { s, units } = party();
    chooseAngel(s, "lunaria");
    s.angel.bar = TUNE.angel.bar - 0.5;
    attack(s, units[0].id, quiet);
    endTurn(s, quiet);
    expect(s.angel).toMatchObject({ bar: 0, left: 6, arriving: true });
    for (let i = 6; i > 0; i--) {
      expect(angelHere(s)).toBe(true);
      attack(s, units[0].id, quiet);
      units[0].hp = maxHpOf(units[0]);
      endTurn(s, quiet);
      expect(s.angel.left).toBe(i - 1);
    }
    expect(angelHere(s)).toBe(false);
    expect(s.angel.bar).toBe(0);
  });

  it("stays when the party falls, with the turns she has left", () => {
    const { s, units } = party();
    arrive(s, "lunaria");
    s.angel.arriving = true;
    s.angel.bar = 0;
    units[0].hp = 0;
    expect(isWiped(s)).toBe(true);
    gameOver(s);
    expect(s.angel).toMatchObject({ who: "lunaria", left: TUNE.angel.turns, arriving: true });
  });

  it("gives Lunaria's extra attack damage only: one check-in and one deed", () => {
    const { s, units } = party();
    const u = units[0];
    const plain = attack(s, u.id, quiet).dmg;
    endTurn(s, quiet);
    arrive(s, "lunaria");
    const checkins = u.checkins;
    const hp = s.enemy.hp;
    const res = attack(s, u.id, quiet);
    expect(u.checkins).toBe(checkins + 1);
    expect(s.angel.deeds).toBe(1);
    expect(res.echo.dmg).toBe(Math.round(attackPower(u) * TUNE.angel.lunaria.echo));
    expect(hp - s.enemy.hp).toBe(plain + res.echo.dmg);
  });

  it("follows every action with the extra attack, and the foe does not counter it", () => {
    const { s, units } = party();
    const u = units[0];
    s.enemy.key = ENEMIES.find((e) => e.atk.counter).key;
    arrive(s, "lunaria");
    const r = memberGuard(s, u.id, quiet);
    expect(r.echo.dmg).toBeGreaterThan(0);
    expect(r.counter).toBeUndefined();
    endTurn(s, quiet);
    u.hp = maxHpOf(u);
    const t = addTask(s, { name: "Call the plumber", school: "force" });
    expect(castSpell(s, u.id, t.id, quiet).echo.dmg).toBeGreaterThan(0);
  });

  it("lets the extra attack win the battle, and doesn't strike a foe already beaten", () => {
    const { s, units } = party();
    const u = units[0];
    arrive(s, "lunaria");
    s.enemy.maxHp = 1000;
    s.enemy.hp = Math.round(attackPower(u)) + 1;
    const won = attack(s, u.id, quiet);
    expect(won.echo.dmg).toBeGreaterThan(0);
    expect(won.kill).toBeTruthy();
    expect(s.frontIndex).toBe(1);

    const next = party();
    arrive(next.s, "lunaria");
    next.s.enemy.hp = 1;
    const once = attack(next.s, next.units[0].id, quiet);
    expect(once.kill).toBeTruthy();
    expect(once.echo).toBeUndefined();
  });

  it("has Lunaria shelter the party and restore it each turn", () => {
    const { s, units } = party();
    const u = units[0];
    const bare = strike(s, u, bite, quiet).dmg;
    u.hp = maxHpOf(u);
    arrive(s, "lunaria");
    expect(strike(s, u, bite, quiet).dmg).toBe(Math.max(1, Math.round(bare * (1 - TUNE.angel.lunaria.shelter))));
    u.hp = 10;
    u.mp = 0;
    expect(closeTurn(s).regen).toEqual([
      { id: u.id, hp: Math.ceil(maxHpOf(u) * 0.1), mp: Math.ceil(maxMpOf(u) * 0.1) },
    ]);
  });

  it("has Alecta weaken the foe and sharpen the party's aim", () => {
    const { s, units } = party();
    const u = units[0];
    const bare = strike(s, u, bite, quiet).dmg;
    u.hp = maxHpOf(u);
    const plain = attack(s, u.id, quiet).dmg;
    endTurn(s, quiet);
    u.hp = maxHpOf(u);
    arrive(s, "alecta");
    expect(strike(s, u, bite, quiet).dmg).toBe(Math.max(1, Math.round(bare * (1 - TUNE.angel.alecta.unnerved))));
    u.hp = maxHpOf(u);
    const rolls = [0.5, 0.3]; // the spread, then the critical roll: no critical at 10%, a critical at 40%
    const res = attack(s, u.id, () => rolls.shift() ?? 0.5);
    expect(res.crit).toBe(true);
    expect(res.dmg).toBe(Math.round(Math.round(plain * 1.5) * (1 + TUNE.angel.alecta.exposed)));
    expect(res.echo).toBeUndefined();
    expect(closeTurn(s).regen).toEqual([]);
  });

  it("comes back about every 40 turns for two companions acting every turn", () => {
    const { s, units } = party(2);
    chooseAngel(s, "alecta");
    let visits = 0;
    for (let t = 0; t < 330; t++) {
      for (const u of units) {
        u.hp = maxHpOf(u);
        attack(s, u.id, quiet);
      }
      s.enemy.hp = s.enemy.maxHp;
      endTurn(s, quiet);
      if (s.angel.arriving) {
        visits++;
        s.angel.arriving = false;
      }
    }
    expect(visits).toBeGreaterThanOrEqual(7);
    expect(visits).toBeLessThanOrEqual(10);
  });
});

describe("XP lost to knockouts", () => {
  const party = () => {
    const s = seed();
    const a = addHabit(s, { name: "Pilates", attr: "body" });
    const b = addHabit(s, { name: "Sleep", attr: "vitality" });
    joinParty(s, a.id);
    joinParty(s, b.id);
    for (const u of [a, b]) u.xp = 15; // most of the way to LV 2
    startSession(s);
    return { s, a, b };
  };

  it("is nothing for a knockout alone", () => {
    const { s, a } = party();
    applyDamage(s, a, a.hp);
    expect(a.hp).toBe(0);
    expect(a.xp).toBe(15);
    expect(s.log[0].text).toBe("Pilates is knocked out.");
  });

  it("is taken from everyone when the whole party falls", () => {
    const { s, a, b } = party();
    applyDamage(s, a, a.hp);
    applyDamage(s, b, b.hp);
    const lost = gameOver(s);
    expect(a.xp).toBeLessThan(15);
    expect(b.xp).toBeLessThan(15);
    expect(lost.map((l) => l.xp)).toEqual([15 - a.xp, 15 - b.xp]);
    expect(s.log[0].text).toBe(`The fall costs XP: Pilates −${15 - a.xp}, Sleep −${15 - b.xp}.`);
    expect(finishSession(s).members.map((m) => m.lost)).toEqual([15 - a.xp, 15 - b.xp]);
  });

  it("is nothing when the rest of the party escapes", () => {
    const { s, a } = party();
    applyDamage(s, a, a.hp);
    expect(attemptFlee(s, () => 0).ok).toBe(true);
    finishSession(s);
    expect(a.xp).toBe(15);
  });
});

describe("the party falls", () => {
  const fallen = () => {
    const s = seed();
    const a = addHabit(s, { name: "Pilates", attr: "body" });
    const b = addHabit(s, { name: "Sleep", attr: "vitality" });
    joinParty(s, a.id);
    joinParty(s, b.id);
    startSession(s);
    s.enemy.hp = 50;
    s.enemy.eng = { [a.id]: 40 };
    s.enemy.firstHit = a.id;
    a.hp = 0;
    b.hp = 0;
    b.statuses = [{ id: "poison", left: null }];
    gameOver(s);
    return { s, a, b };
  };

  it("leaves the foe its wounds and the credit earned against it", () => {
    const { s, a } = fallen();
    expect(s.enemy.hp).toBe(50);
    expect(s.enemy.eng).toEqual({ [a.id]: 40 });
    expect(s.enemy.firstHit).toBe(a.id);
  });

  it("keeps the party down until the battle closes, then wakes it at camp with 1 HP", () => {
    const { s, a, b } = fallen();
    expect(isWiped(s)).toBe(true);
    const report = finishSession(s);
    expect(report.gameOver).toBe(true);
    expect([a.hp, b.hp]).toEqual([1, 1]);
    expect(b.statuses).toEqual([]);
  });

  it("wakes the party at once outside a battle", () => {
    const s = seed();
    const a = addHabit(s, { name: "Pilates", attr: "body" });
    joinParty(s, a.id);
    a.hp = 0;
    gameOver(s);
    expect(a.hp).toBe(1);
  });
});

describe("the battle log", () => {
  const quiet = () => 0.5;
  const ready = (attr, foe = "frost-giant") => {
    const s = seed();
    const u = addHabit(s, { name: "Habit", attr });
    joinParty(s, u.id);
    s.enemy = spawnEnemy(ENEMIES.findIndex((e) => e.key === foe));
    s.enemy.hp = s.enemy.maxHp = 1e6;
    return { s, u };
  };
  const at = (s, part) => s.log.findIndex((l) => l.text.includes(part)); // 0 is the newest

  it("has the damage a spell deals", () => {
    const { s, u } = ready("body");
    const res = castSpell(s, u.id, DEED, quiet);
    expect(s.log[0].text).toBe(`Force hits Frost Giant for ${res.dmg}.`);
  });

  it("has a blow before the counter it drew", () => {
    const { s, u } = ready("body", "cave-bear");
    attack(s, u.id, quiet);
    expect(at(s, "hits back")).toBeGreaterThanOrEqual(0);
    expect(at(s, "hits back")).toBeLessThan(at(s, "Habit hits"));
  });

  it("has poison's bite at the end of the turn", () => {
    const { s, u } = ready("body", "cellar-rat");
    applyStatus(u, "poison");
    endTurn(s, quiet);
    expect(at(s, "from poison")).toBeGreaterThanOrEqual(0);
  });

  it("names who took what from the foe's attack", () => {
    const { s, u } = ready("body", "cellar-rat");
    const hp = u.hp;
    endTurn(s, quiet);
    expect(at(s, `Habit takes ${hp - u.hp}`)).toBeGreaterThanOrEqual(0);
  });

  it("has what Mend heals", () => {
    const { s, u } = ready("vitality");
    u.hp = 10;
    castSpell(s, u.id, DEED, quiet);
    expect(s.log.some((l) => l.text === `Mend: Habit +${u.hp - 10} HP.`)).toBe(true);
  });

  it("has what Lunaria gives back at the end of a turn", () => {
    const { s, u } = ready("body", "cellar-rat");
    Object.assign(s.angel, { who: "lunaria", left: 3 });
    u.hp = maxHpOf(u) - 10;
    endTurn(s, quiet);
    expect(at(s, "Lunaria tends the party: Habit +")).toBeGreaterThanOrEqual(0);
  });

  it("has a level reached after a victory", () => {
    const { s, u } = ready("body", "cellar-rat");
    s.enemy.hp = 1;
    s.enemy.eng[u.id] = 1;
    u.xp = lvOf(u).need - 1; // one XP short of LV 2
    attack(s, u.id, quiet);
    expect(lvOf(u).level).toBe(2);
    expect(at(s, "Habit reaches LV 2, with full HP and MP.")).toBeGreaterThanOrEqual(0);
  });

  it("has the foe's attack before the knockouts it caused", () => {
    const { s, u } = ready("body");
    u.hp = 1;
    endTurn(s, quiet);
    expect(at(s, "is knocked out")).toBeGreaterThanOrEqual(0);
    expect(at(s, "is knocked out")).toBeLessThan(at(s, "attacks with"));
  });
});

describe("angel shards and upgrades", () => {
  const hero = () => {
    const s = seed();
    const u = addHabit(s, { name: "Pilates", attr: "body" });
    joinParty(s, u.id);
    return { s, u };
  };
  const quiet = () => 0.5;

  it("come from a boss on the road ahead, as many as its tier", () => {
    const { s } = hero();
    for (let i = 0; i < 5; i++) expect(defeatEnemy(s, quiet).pay.shards).toBeUndefined();
    expect(s.angel.shards).toBe(0);
    expect(defeatEnemy(s, quiet).pay.shards).toBe(1);
    expect(s.angel.shards).toBe(1);
    expect(s.log.some((l) => l.text.includes("leaves 1 angel shard."))).toBe(true);
    for (let i = 6; i < 17; i++) defeatEnemy(s, quiet); // Tier II's boss among them
    expect(s.angel.shards).toBe(3);
    expect(defeatEnemy(s, quiet).pay.shards).toBe(3);
    expect(s.angel.shards).toBe(6);
  });

  it("make about one upgrade a trip along the road, and more on every lap after it", () => {
    const { s } = hero();
    for (let i = 0; i < ENEMIES.length; i++) defeatEnemy(s, quiet);
    expect(s.angel.shards).toBe(36);
    expect(s.angel.shards).toBeGreaterThanOrEqual(TUNE.angel.upgrade.cost[1]);
  });

  it("don't come from a boss faced again after travelling back", () => {
    const { s } = hero();
    for (let i = 0; i < 8; i++) defeatEnemy(s, quiet);
    expect(s.angel.shards).toBe(1);
    travelTo(s, 5);
    expect(defeatEnemy(s, quiet).pay.shards).toBeUndefined();
    expect(s.angel.shards).toBe(1);
  });

  it("are shown in the battle report", () => {
    const { s } = hero();
    s.enemy = spawnEnemy(5);
    s.frontIndex = 5;
    startSession(s);
    s.session.turns = 1;
    defeatEnemy(s, quiet);
    expect(finishSession(s).payout.shards).toBe(1);
  });

  it("buy an upgrade for 30, up to level 5", () => {
    const { s } = hero();
    chooseAngel(s, "lunaria");
    s.angel.shards = 29;
    expect(upgradeAngel(s, "lunaria")).toBe(false);
    s.angel.shards = 1000;
    for (let lv = 2; lv <= 5; lv++) {
      expect(upgradeAngel(s, "lunaria")).toBe(true);
      expect(s.angel.levels.lunaria).toBe(lv);
    }
    expect(upgradeAngel(s, "lunaria")).toBe(false);
    expect(upgradeAngel(s, "nobody")).toBe(false);
    expect(s.angel.shards).toBe(1000 - 4 * 30);
  });

  it("make the chosen Angel's effects 20% stronger each, and her stay a turn longer", () => {
    const { s, u } = hero();
    chooseAngel(s, "lunaria");
    expect(angelFx(s, "lunaria")).toEqual(TUNE.angel.lunaria);
    expect(angelStay(s, "lunaria")).toBe(6);
    s.angel.shards = 30;
    upgradeAngel(s, "lunaria");
    expect(angelFx(s, "lunaria").echo).toBeCloseTo(0.6);
    expect(angelFx(s, "lunaria", 5).shelter).toBeCloseTo(0.45);
    expect(angelFx(s, "alecta", 5)).toMatchObject({ exposed: expect.closeTo(0.54), crit: expect.closeTo(0.72) });
    expect(angelStay(s, "lunaria")).toBe(7);
    // her own upgrades don't lift the party's numbers
    const lone = hero();
    expect(attackPower(u, s)).toBe(attackPower(lone.u, lone.s));
    s.enemy.maxHp = s.enemy.hp = 1e7;
    s.angel.bar = TUNE.angel.bar - 0.5;
    attack(s, u.id, quiet);
    endTurn(s, quiet);
    expect(s.angel.left).toBe(7);
    u.hp = maxHpOf(u, s);
    const res = attack(s, u.id, quiet);
    expect(res.echo.dmg).toBe(Math.round(attackPower(u, s) * 0.6));
  });

  it("of the Angel not chosen give every companion 5% more attack and max HP each", () => {
    const { s, u } = hero();
    chooseAngel(s, "lunaria");
    const power = attackPower(u, s),
      hp = maxHpOf(u, s);
    s.angel.shards = 60;
    upgradeAngel(s, "alecta");
    upgradeAngel(s, "alecta");
    expect(attackPower(u, s)).toBeCloseTo(power * 1.1);
    expect(maxHpOf(u, s)).toBe(Math.round(hp * 1.1));
    expect(angelFx(s, "lunaria")).toEqual(TUNE.angel.lunaria);
    // given the place, Alecta's favour goes, and HP above the new max comes down to it
    u.hp = maxHpOf(u, s);
    u.xp = 1e5;
    u.hp = maxHpOf(u, s);
    expect(chooseAngel(s, "alecta")).toBe(true);
    expect(attackPower(u, s)).toBe(attackPower(u));
    expect(u.hp).toBe(maxHpOf(u, s));
  });
});

describe("a blow against a foe's defense", () => {
  it("always lands for at least 60% of its power", () => {
    const worst = Math.max(...ENEMIES.map(defenseOf));
    expect(worst).toBeLessThanOrEqual(0.4);
    expect(defenseOf(ENEMIES.find((e) => e.key === "elder-dragon"))).toBeGreaterThan(0);
    expect(defenseOf(ENEMIES.find((e) => e.key === "cellar-rat"))).toBe(0);
  });

  it("takes the foe's defense off the damage dealt", () => {
    const s = seed();
    const u = addHabit(s, { name: "Pilates", attr: "body" });
    joinParty(s, u.id);
    s.enemy = spawnEnemy(ENEMIES.findIndex((e) => e.key === "frost-giant"));
    s.enemy.hp = s.enemy.maxHp = 1e6;
    const def = defenseOf(ENEMIES.find((e) => e.key === "frost-giant"));
    const res = attack(s, u.id, () => 0.5);
    expect(res.dmg).toBe(Math.round(Math.round(attackPower(u)) * (1 - def)));
    expect(blowAgainst(s, u)).toBeCloseTo(attackPower(u) * (1 - def));
  });

  it("grows faster than the level: level 10 hits far more than ten times level 1", () => {
    const s = seed();
    const u = addHabit(s, { name: "Pilates", attr: "body" });
    const p1 = attackPower(u);
    u.xp = 1e4;
    expect(attackPower(u) / p1).toBeGreaterThan(10);
  });
});

describe("a foe that gathers strength", () => {
  const quiet = () => 0.5;
  const ready = (foe = "frost-giant", n = 1) => {
    const s = seed();
    const units = [];
    for (let i = 0; i < n; i++) {
      const u = addHabit(s, { name: "Habit " + i, attr: "body" });
      joinParty(s, u.id);
      u.xp = 1e5; // tough enough to stand through a few turns
      u.hp = maxHpOf(u);
      units.push(u);
    }
    s.enemy = spawnEnemy(ENEMIES.findIndex((e) => e.key === foe));
    s.enemy.hp = s.enemy.maxHp = 1e6;
    return { s, u: units[0], units };
  };
  // The damage the party takes on a turn, with everyone healed first so no one falls.
  const taken = (s, units) => {
    units.forEach((u) => (u.hp = maxHpOf(u)));
    const before = units.reduce((t, u) => t + u.hp, 0);
    const rep = endTurn(s, quiet);
    return { rep, dmg: before - units.reduce((t, u) => t + u.hp, 0) };
  };

  it("are the giants, the dragons and the bosses from tier II on", () => {
    const chargers = ENEMIES.filter((e) => e.atk.charge);
    expect(chargers.every((e) => e.base === "giant" || e.base === "dragon" || (e.idx === 5 && e.tier >= 2))).toBe(true);
    expect(ENEMIES.filter((e) => e.base === "giant" || e.base === "dragon").every((e) => e.atk.charge)).toBe(true);
    expect(ENEMIES.filter((e) => e.idx === 5 && e.tier >= 2).every((e) => e.atk.charge)).toBe(true);
    expect(ENEMIES.find((e) => e.key === "pale-grub").atk.charge).toBeFalsy();
  });

  it("spends every third turn gathering strength, and the next one lands 2.5 times as hard", () => {
    const { s, units } = ready();
    const plain = taken(s, units).dmg;
    taken(s, units);
    const charging = taken(s, units);
    expect(charging.dmg).toBe(0);
    expect(charging.rep).toMatchObject({ charging: true, events: [] });
    expect(s.enemy.charged).toBe(true);
    expect(s.log.some((l) => l.text === "Frost Giant gathers its strength.")).toBe(true);
    const hit = taken(s, units);
    expect(hit.rep.unleashed).toBe(true);
    expect(hit.dmg / plain).toBeCloseTo(TUNE.charge.mult, 1);
    expect(s.enemy.charged).toBe(false);
    expect(s.log.some((l) => l.text.startsWith("Frost Giant unleashes Slam"))).toBe(true);
    taken(s, units);
    expect(taken(s, units).rep.charging).toBe(true);
  });

  it("is still turned aside by a guard", () => {
    const { s, u, units } = ready();
    s.enemy.charged = true;
    memberGuard(s, u.id, quiet);
    const guarded = taken(s, units).dmg;
    s.enemy.charged = true;
    expect(guarded / taken(s, units).dmg).toBeCloseTo(TUNE.guardShare, 1);
  });

  it("loses the gathered strength when charmed", () => {
    const { s, u, units } = ready();
    s.enemy.charged = true;
    s.enemy.charmed = u.id;
    const r = taken(s, units);
    expect(r.dmg).toBe(0);
    expect(r.rep).toMatchObject({ charmed: true, lostCharge: true });
    expect(s.enemy.charged).toBe(false);
    expect(s.log.some((l) => l.text.endsWith("loses its turn, and the strength it gathered."))).toBe(true);
  });

  it("forgets it when the party falls", () => {
    const { s, u } = ready();
    s.enemy.charged = true;
    u.hp = 0;
    gameOver(s);
    expect(s.enemy.charged).toBe(false);
  });

  it("is never a foe without it", () => {
    const { s, units } = ready("cellar-rat");
    for (let i = 0; i < 6; i++) expect(taken(s, units).dmg).toBeGreaterThan(0);
    expect(s.enemy.charged).toBe(false);
  });

  it("works on a foe saved before it existed", () => {
    const { s, units } = ready();
    delete s.enemy.turns;
    delete s.enemy.charged;
    taken(s, units);
    taken(s, units);
    expect(taken(s, units).rep.charging).toBe(true);
  });
});

describe("planning a turn", () => {
  const ready = (n = 3) => {
    const s = seed();
    const units = [];
    for (let i = 0; i < n; i++) {
      const u = addHabit(s, { name: "Habit " + i, attr: "body" });
      joinParty(s, u.id);
      units.push(u);
    }
    return { s, units, ids: units.map((u) => u.id) };
  };

  it("asks only those who can act, in party order", () => {
    const { s, units, ids } = ready(4);
    units[1].hp = 0;
    applyStatus(units[2], "freeze");
    expect(toPlan(s).map((u) => u.id)).toEqual([ids[0], ids[3]]);
  });

  it("moves on to the next member without a decision, wrapping round", () => {
    const { s, ids } = ready(3);
    expect(nextToPlan(s, {}, ids[0])).toBe(ids[1]);
    expect(nextToPlan(s, { [ids[1]]: { kind: "attack" } }, ids[0])).toBe(ids[2]);
    expect(nextToPlan(s, { [ids[0]]: { kind: "guard" } }, ids[2])).toBe(ids[1]);
    const all = Object.fromEntries(ids.map((id) => [id, { kind: "skip" }]));
    expect(nextToPlan(s, all, ids[0])).toBe(null);
    expect(nextToPlan(s, {}, null)).toBe(ids[0]);
  });

  it("can't plan an item twice when there is only one", () => {
    const { s, ids } = ready(2);
    s.bag.potion = 1;
    const plans = { [ids[0]]: { kind: "item", item: "potion", target: ids[1] } };
    expect(itemsLeft(s, plans, "potion")).toBe(0);
    expect(itemsLeft(s, plans, "potion", ids[0])).toBe(1);
  });

  it("can't plan the same task twice, but a deed can be cast by anyone", () => {
    const { ids } = ready(3);
    const plans = {
      [ids[0]]: { kind: "spell", task: "t1" },
      [ids[1]]: { kind: "spell", task: DEED },
    };
    expect(tasksPlanned(plans)).toEqual(["t1"]);
    expect(tasksPlanned(plans, ids[0])).toEqual([]);
  });
});
