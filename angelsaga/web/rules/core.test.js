import { describe, expect, it } from "vitest";
import { countSince, dayKey, historyDays } from "./core.js";
import { attack, endTurn } from "./fight.js";
import { addHabit, joinParty } from "./roster.js";
import { seed, upgradeToDated } from "./save.js";
import { addVice } from "./vices.js";

describe("dated history", () => {
  const T = new Date(2026, 10, 14, 20, 0).getTime();
  it("keeps the day of every check-in, and the Angel's extra attack is not one", () => {
    const s = seed();
    const h = addHabit(s, { name: "Pilates", attr: "body" });
    joinParty(s, h.id);
    h.days["2020-01-01"] = 3;
    attack(s, h.id, () => 0.5, T);
    expect(h.days).toEqual({ [dayKey(T)]: 1 });
    expect(h.lastAt).toBe(T);
    endTurn(s, () => 0.5);
    Object.assign(s.angel, { who: "lunaria", left: 3 });
    attack(s, h.id, () => 0.5, T + 60000);
    expect(h.days[dayKey(T)]).toBe(2);
    expect(historyDays(h.days)).toEqual([{ day: dayKey(T), n: 2 }]);
    expect(countSince(h.days, 7, T + 6 * 86400000)).toBe(2);
    expect(countSince(h.days, 7, T + 7 * 86400000)).toBe(0);
  });

  it("brings older saves up to date without inventing dates", () => {
    const s = seed();
    const h = addHabit(s, { name: "Pilates", attr: "body" });
    const v = addVice(s, { name: "Smoking", attr: "body", cost: 10, drain: 2 });
    delete h.days;
    delete h.lastAt;
    delete v.times;
    v.heat = 3;
    upgradeToDated(s);
    expect(h).toMatchObject({ days: {}, lastAt: null });
    expect(v.times).toEqual([]);
    expect(v).not.toHaveProperty("heat");
  });
});
