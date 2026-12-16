import { describe, expect, it } from "vitest";
import { summaryOf } from "./progress.js";
import { GAME_VERSION, freshAngel, seed, upgradeSave } from "./save.js";

describe("a new game", () => {
  it("starts with no companions, vices or tasks", () => {
    const s = seed({ name: "Rowan", avatar: "sage" });
    expect(s).toMatchObject({ habits: [], party: [], vices: [], tasks: [], hero: { name: "Rowan", gold: 80 } });
    expect(summaryOf(s)).toEqual({ level: 1, fame: 0, front: 0, dragonKills: 0, dragonKinds: 0, loops: 0, habits: 0 });
  });
});

describe("an older save", () => {
  it("is brought up to date one step at a time", () => {
    const s = seed({ name: "Rowan" });
    const h = { ...s.habits[0], id: "h1", name: "Stretch", attr: "body", xp: 0, checkins: 3, statuses: [] };
    delete h.note;
    delete h.days;
    delete h.lastAt;
    Object.assign(s, { v: 4, habits: [h], vices: [{ id: "v1", name: "Snacking", attr: "body", heat: 3 }] });
    delete s.angel;
    delete s.openingSeen;
    upgradeSave(s);
    expect(s.v).toBe(GAME_VERSION);
    expect(s.habits[0]).toMatchObject({ note: "", days: {}, lastAt: null });
    expect(s.vices[0]).toEqual({ id: "v1", name: "Snacking", attr: "body", times: [] });
    expect(s.angel).toEqual(freshAngel());
    expect(s.openingSeen).toBe(false);
  });

  it("gives the Angels their levels and no shards", () => {
    const s = seed({ name: "Rowan" });
    s.v = 7;
    s.angel = { who: "alecta", bar: 12, left: 0, arriving: false, deeds: 0, dealt: 0 };
    upgradeSave(s);
    expect(s.angel).toEqual({ ...freshAngel(), who: "alecta", bar: 12 });
    expect(s.angel.levels).toEqual({ lunaria: 1, alecta: 1 });
  });
});
