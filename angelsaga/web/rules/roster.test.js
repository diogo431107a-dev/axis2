import { describe, expect, it } from "vitest";
import { TUNE } from "../data.js";
import { sheetAttr } from "./core.js";
import { addHabit, joinParty, removeHabit, renameHabit, setHabitNote } from "./roster.js";
import { seed } from "./save.js";
import { addVice, logVice, removeVice } from "./vices.js";

describe("deleting", () => {
  it("takes a companion out of the party and its points off the hero's sheet", () => {
    const s = seed();
    const a = addHabit(s, { name: "Pilates", attr: "body" });
    const b = addHabit(s, { name: "Guitar", attr: "craft" });
    joinParty(s, a.id);
    joinParty(s, b.id);
    expect(sheetAttr(s, "craft")).toBe(3);
    removeHabit(s, b.id);
    expect(s.party).toEqual([a.id]);
    expect(s.habits.map((h) => h.name)).toEqual(["Pilates"]);
    expect(sheetAttr(s, "craft")).toBe(0);
  });

  it("keeps the points a vice already took", () => {
    const s = seed();
    addHabit(s, { name: "Pilates", attr: "body" });
    const v = addVice(s, { name: "Smoking", attr: "body", cost: 15, drain: 2 });
    logVice(s, v.id);
    removeVice(s, v.id);
    expect(s.vices).toEqual([]);
    expect(sheetAttr(s, "body")).toBe(1);
  });
});

describe("a companion's name", () => {
  it("can't be one already in use, case and spaces ignored", () => {
    const s = seed();
    expect(addHabit(s, { name: "Pilates", attr: "body" })).toBeTruthy();
    expect(addHabit(s, { name: " pilates ", attr: "craft" })).toBeNull();
    expect(s.habits.length).toBe(1);
    expect(addHabit(s, { name: "Pilates at home", attr: "body" })).toBeTruthy();
  });

  it("is free again once its companion is deleted", () => {
    const s = seed();
    const h = addHabit(s, { name: "Pilates", attr: "body" });
    removeHabit(s, h.id);
    expect(addHabit(s, { name: "Pilates", attr: "body" })).toBeTruthy();
  });

  it("has at most nameMax letters", () => {
    const s = seed();
    const h = addHabit(s, { name: "x".repeat(TUNE.nameMax + 5), attr: "body" });
    expect(h.name.length).toBe(TUNE.nameMax);
  });
});

describe("renaming a companion", () => {
  const two = () => {
    const s = seed();
    const a = addHabit(s, { name: "Pilates", attr: "body" });
    const b = addHabit(s, { name: "Guitar", attr: "craft" });
    joinParty(s, a.id);
    a.xp = 40;
    return { s, a, b };
  };

  it("changes only the name, and the log says so", () => {
    const { s, a } = two();
    expect(renameHabit(s, a.id, "  Morning pilates ")).toBe(a);
    expect(a).toMatchObject({ id: "h1", name: "Morning pilates", xp: 40 });
    expect(s.party).toEqual([a.id]);
    expect(s.log[0].text).toBe("Pilates is now called Morning pilates.");
  });

  it("refuses an empty name, or one another companion has", () => {
    const { s, a } = two();
    expect(renameHabit(s, a.id, "   ")).toBe("empty");
    expect(renameHabit(s, a.id, " gUITAR ")).toBe("taken");
    expect(a.name).toBe("Pilates");
  });

  it("can change only the capitals of its own name", () => {
    const { s, a } = two();
    expect(renameHabit(s, a.id, "PILATES")).toBe(a);
    expect(a.name).toBe("PILATES");
  });

  it("changes nothing and logs nothing for the same name", () => {
    const { s, a } = two();
    const lines = s.log.length;
    expect(renameHabit(s, a.id, "Pilates ")).toBe(a);
    expect(s.log.length).toBe(lines);
  });

  it("lets companions from older saves that share a name take new ones", () => {
    const { s, a, b } = two();
    b.name = "Pilates";
    expect(renameHabit(s, b.id, "Guitar")).toBe(b);
    expect(renameHabit(s, a.id, "Pilates at home")).toBe(a);
  });

  it("frees the old name", () => {
    const { s, a } = two();
    renameHabit(s, a.id, "Yoga");
    expect(addHabit(s, { name: "Pilates", attr: "body" })).toBeTruthy();
  });
});

describe("a companion's note", () => {
  it("starts empty, is trimmed and has a limit", () => {
    const s = seed();
    const h = addHabit(s, { name: "Pilates", attr: "body" });
    expect(h.note).toBe("");
    setHabitNote(s, h.id, "  Twice a week counts.  ");
    expect(h.note).toBe("Twice a week counts.");
    setHabitNote(s, h.id, "x".repeat(TUNE.noteMax + 10));
    expect(h.note.length).toBe(TUNE.noteMax);
  });
});
