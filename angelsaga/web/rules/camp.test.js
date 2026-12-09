import { describe, expect, it } from "vitest";
import { buyItem } from "./camp.js";
import { seed } from "./save.js";

describe("the shop", () => {
  it("sells a Phoenix Feather for 72 gold", () => {
    const s = seed();
    s.hero.gold = 72;
    const n = s.bag.feather;
    expect(buyItem(s, "feather")).toBe(true);
    expect(s.bag.feather).toBe(n + 1);
    expect(s.hero.gold).toBe(0);
  });
});
