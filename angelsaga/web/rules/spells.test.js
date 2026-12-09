import { describe, expect, it } from "vitest";
import { ENEMIES, SCHOOLS } from "../data.js";
import { dayKey, maxHpOf, spawnEnemy } from "./core.js";
import { endTurn } from "./fight.js";
import { addHabit, joinParty } from "./roster.js";
import { seed } from "./save.js";
import { DEED, addTask, castSpell, spellActive, spellInfo } from "./spells.js";

describe("a deed as a spell", () => {
  const ready = (attr = "vitality") => {
    const s = seed();
    const u = addHabit(s, { name: "Sleep", attr });
    joinParty(s, u.id);
    return { s, u };
  };

  it("needs no task, costs MP and counts the habit and the cast", () => {
    const { s, u } = ready();
    u.hp = 10;
    const now = new Date(2026, 11, 4, 9).getTime();
    const mp = u.mp;
    const res = castSpell(s, u.id, DEED, () => 0.5, now);
    expect(res).toBeTruthy();
    expect(u.mp).toBeLessThan(mp);
    expect(u.checkins).toBe(1);
    expect(u.casts).toBe(1);
    expect(u.days).toEqual({ [dayKey(now)]: 1 });
    expect(u.hp).toBeGreaterThan(10);
    expect(s.angel.deeds).toBe(1);
  });

  it("can't be cast twice in a turn, or without the MP", () => {
    const { s, u } = ready();
    expect(castSpell(s, u.id, DEED)).toBeTruthy();
    expect(castSpell(s, u.id, DEED)).toBeNull();
    endTurn(s, () => 0.5);
    u.hp = maxHpOf(u);
    u.mp = 0;
    expect(castSpell(s, u.id, DEED)).toBeNull();
  });

  it("leaves a task cast as it was: the task is done and the habit is not counted", () => {
    const { s, u } = ready("body");
    const t = addTask(s, { name: "Move the sofa", school: "force" });
    castSpell(s, u.id, t.id, () => 0.5);
    expect(t.done).toBe(true);
    expect(u.checkins).toBe(0);
    expect(u.casts).toBe(1);
  });
});

describe("a spell explains itself", () => {
  const quiet = () => 0.5;
  const ready = (attr) => {
    const s = seed();
    const u = addHabit(s, { name: "Habit", attr });
    joinParty(s, u.id);
    s.enemy = spawnEnemy(ENEMIES.findIndex((e) => e.key === "frost-giant"));
    s.enemy.hp = s.enemy.maxHp = 1e6;
    return { s, u };
  };

  it("says what its own school does, and when", () => {
    const { s, u } = ready("body");
    const i = spellInfo(s, u);
    expect(i.school).toBe("force");
    expect(i.when).toBe("now");
    expect(i.does).toBe(SCHOOLS.force.does);
    expect(spellInfo(s, ready("order").u).when).toBe("turn");
    expect(spellInfo(s, ready("mind").u).when).toBe("foe");
  });

  it("gives Force's damage as a cast would deal it", () => {
    const { s, u } = ready("body");
    const said = Number(spellInfo(s, u).now.match(/About (\d+) damage/)[1]);
    const dealt = castSpell(s, u.id, DEED, quiet).dmg;
    expect(Math.abs(said - dealt)).toBeLessThanOrEqual(1);
  });

  it("grows at the next level", () => {
    const num = (t) => Number(t.match(/(\d+)/)[1]);
    for (const attr of ["body", "vitality", "mind", "craft", "order", "resolve"]) {
      const { s, u } = ready(attr);
      expect(num(spellInfo(s, u, 5).now)).toBeGreaterThan(num(spellInfo(s, u, 1).now));
    }
  });

  it("keeps Charm's odds in words", () => {
    const { s, u } = ready("charisma");
    expect(spellInfo(s, u).now).not.toMatch(/\d/);
  });

  it("knows Ward and Anthem last only the turn they were cast", () => {
    for (const [attr, sc] of [
      ["order", "ward"],
      ["craft", "anthem"],
    ]) {
      const { s, u } = ready(attr);
      expect(spellActive(s, sc)).toBe(false);
      castSpell(s, u.id, DEED, quiet);
      expect(spellActive(s, sc)).toBe(true);
      expect(spellInfo(s, u).active).toBe(true);
      endTurn(s, quiet);
      expect(spellActive(s, sc)).toBe(false);
    }
  });

  it("knows Insight and Charm wait on the foe until its turn uses them up", () => {
    for (const [attr, sc] of [
      ["mind", "insight"],
      ["charisma", "charm"],
    ]) {
      const { s, u } = ready(attr);
      castSpell(s, u.id, DEED, () => 0); // a sure charm
      expect(spellActive(s, sc)).toBe(true);
      endTurn(s, quiet);
      expect(spellActive(s, sc)).toBe(false);
    }
  });
});
