import { describe, expect, it } from "vitest";
import { defeatEnemy } from "./fight.js";
import { addHabit } from "./roster.js";
import { seed } from "./save.js";
import { addVice, logVice, removeVice, viceNow, vicePreview } from "./vices.js";

describe("a vice's name", () => {
  it("can't be one another vice has, case and spaces ignored", () => {
    const s = seed();
    expect(addVice(s, { name: "Smoking", attr: "body", cost: 10, drain: 2 })).toBeTruthy();
    expect(addVice(s, { name: " SMOKING ", attr: "mind", cost: 5, drain: 1 })).toBeNull();
    expect(s.vices.length).toBe(1);
  });

  it("is free again once its vice is deleted, and may match a companion's", () => {
    const s = seed();
    const v = addVice(s, { name: "Smoking", attr: "body", cost: 10, drain: 2 });
    removeVice(s, v.id);
    expect(addVice(s, { name: "Smoking", attr: "body", cost: 10, drain: 2 })).toBeTruthy();
    addHabit(s, { name: "Doomscrolling", attr: "mind" });
    expect(addVice(s, { name: "Doomscrolling", attr: "mind", cost: 10, drain: 2 })).toBeTruthy();
  });
});

describe("logging a vice", () => {
  it("says beforehand what it will take", () => {
    const s = seed();
    addHabit(s, { name: "Pilates", attr: "body" });
    const v = addVice(s, { name: "Smoking", attr: "body", cost: 15, drain: 2 });
    expect(vicePreview(s, v)).toEqual({ drain: 2, cost: 15, canPay: true });
    s.hero.gold = 0;
    expect(vicePreview(s, v).canPay).toBe(false);
    const r = logVice(s, v.id, () => 0);
    expect(r.drained).toBe(2);
    expect(r.paid).toBe(0);
  });
});

describe("a vice repeated", () => {
  const T = new Date(2026, 10, 14, 20, 0).getTime(),
    D = 86400000;
  it("costs more for each tithe in the last 7 days, and only time cools it", () => {
    const s = seed();
    s.hero.gold = 1000;
    addHabit(s, { name: "Pilates", attr: "body" }).xp = 2000;
    const v = addVice(s, { name: "Smoking", attr: "body", cost: 10, drain: 2 });
    expect(viceNow(v, T)).toEqual({ cost: 10, drain: 2 });
    logVice(s, v.id, () => 0.5, T);
    expect(viceNow(v, T)).toEqual({ cost: 13, drain: 3 });
    const r = logVice(s, v.id, () => 0.5, T + D);
    expect(r.paid).toBe(13);
    expect(viceNow(v, T + D).cost).toBe(16);
    defeatEnemy(s, () => 0.5);
    expect(viceNow(v, T + D).cost).toBe(16);
    expect(viceNow(v, T + 7 * D).cost).toBe(13);
    expect(viceNow(v, T + 8 * D)).toEqual({ cost: 10, drain: 2 });
    expect(v.count).toBe(2);
  });
});
