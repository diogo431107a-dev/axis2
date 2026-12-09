import { describe, expect, it } from "vitest";
import { ENEMIES } from "../data.js";
import { defeatEnemy } from "./fight.js";
import { summaryOf } from "./progress.js";
import { addHabit, joinParty } from "./roster.js";
import { seed } from "./save.js";

describe("the ranking's summary", () => {
  it("counts fame, the road and the kinds of dragon slain", () => {
    const s = seed();
    const h = addHabit(s, { name: "Pilates", attr: "body" });
    joinParty(s, h.id);
    defeatEnemy(s);
    expect(summaryOf(s)).toMatchObject({ fame: 1, front: 1, habits: 1 });
    const dragon = ENEMIES.find((e) => e.tier === 8);
    s.defeated[dragon.key] = 2;
    expect(summaryOf(s).dragonKinds).toBe(1);
  });
});
