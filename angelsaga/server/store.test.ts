import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "./db.ts";
import { HERO_NAME_MAX, HeroError, LEGACY_FRONT, createHeroes, type Heroes } from "./heroes.ts";
import { RANKING_SIZE, createSaves, type Saves, type Summary } from "./saves.ts";

let db: DatabaseSync;
let heroes: Heroes;
let saves: Saves;
let now: number;

/** The HeroError a call throws (fails the test if it doesn't). */
function refusal(fn: () => unknown): HeroError {
  try {
    fn();
  } catch (err) {
    if (err instanceof HeroError) return err;
    throw err;
  }
  throw new Error("expected a HeroError");
}

let made = 0;
/** A Heimdall 2 user's new hero, named after them unless told otherwise. */
function hero(owner: string, heroName = owner) {
  now += 1000 * ++made; // the order heroes were made in breaks ranking ties
  return heroes.createHero(owner, heroName, "knight");
}

const summary = (s: Partial<Summary> = {}): Summary => ({
  level: 1,
  fame: 0,
  front: 0,
  dragonKills: 0,
  dragonKinds: 0,
  loops: 0,
  habits: 1,
  ...s,
});

beforeEach(() => {
  db = openDatabase(":memory:");
  now = Date.parse("2026-12-05T09:00:00Z");
  heroes = createHeroes(db, () => now);
  saves = createSaves(db, () => now);
});

describe("the database", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  it("starts with the heroes, their saves and its own values, and keeps them on reopening", () => {
    dir = mkdtempSync(join(tmpdir(), "angelsaga-"));
    const file = join(dir, "angelsaga.db");
    const first = openDatabase(file);
    const tables = (first.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[])
      .map((t) => t.name)
      .sort();
    expect(tables).toEqual(["meta", "players", "saves"]);
    expect(first.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
    expect(first.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    createHeroes(first).createHero("u-1", "Ana", "sage");
    first.close();

    const again = openDatabase(file);
    expect(createHeroes(again).heroOf("u-1")).toMatchObject({ heroName: "Ana", avatar: "sage" });
    again.close();
  });
});

describe("heroes", () => {
  it("has none until the player makes one", () => {
    expect(heroes.heroOf("prefsbs")).toBeNull();
    const h = heroes.createHero("prefsbs", "  Prefsbs,   Destroyer of Delayed Tasks ", "sage");
    expect(h).toMatchObject({ heroName: "Prefsbs, Destroyer of Delayed Tasks", avatar: "sage" });
    expect(heroes.heroOf("prefsbs")).toEqual(h);
  });

  it("makes one hero per player", () => {
    hero("ana");
    expect(refusal(() => heroes.createHero("ana", "Another", "knight")).status).toBe(409);
  });

  it("refuses a hero name already taken, in any case", () => {
    hero("ana", "Rowan the Steadfast");
    const taken = refusal(() => heroes.createHero("bob", "ROWAN THE STEADFAST", "knight"));
    expect(taken.status).toBe(409);
    expect(heroes.heroOf("bob")).toBeNull();
  });

  it(`allows names of up to ${HERO_NAME_MAX} letters`, () => {
    expect(hero("ana", "é".repeat(HERO_NAME_MAX)).heroName).toHaveLength(HERO_NAME_MAX);
    expect(refusal(() => heroes.createHero("bob", "x".repeat(HERO_NAME_MAX + 1), "knight")).status).toBe(400);
    expect(refusal(() => heroes.createHero("bob", "   ", "knight")).status).toBe(400);
    expect(refusal(() => heroes.createHero("bob", "Bob", "dragon")).status).toBe(400);
  });
});

describe("saves", () => {
  it("refuses a save made from an older revision, and hands back the newer one", () => {
    const p = hero("ana");
    expect(saves.save(p.id, 0, { v: 4, gold: 1 }, summary())).toEqual({ ok: true, revision: 1 });
    expect(saves.save(p.id, 1, { v: 4, gold: 2 }, summary())).toEqual({ ok: true, revision: 2 });
    // another tab, still at revision 1
    expect(saves.save(p.id, 1, { v: 4, gold: 99 }, summary())).toEqual({
      ok: false,
      current: { revision: 2, state: { v: 4, gold: 2 } },
    });
    // and a second first save
    expect(saves.save(p.id, 0, { v: 4, gold: 99 }, summary())).toMatchObject({ ok: false });
  });

  it("refuses a tab still playing the old game after starting over", () => {
    const p = hero("ana");
    saves.save(p.id, 0, { v: 4 }, summary());
    heroes.startOver("ana", "Ana Again", "sage", false);
    expect(saves.load(p.id)).toBeNull();
    expect(saves.save(p.id, 1, { v: 4 }, summary({ fame: 99 }))).toEqual({ ok: false, current: null });
    expect(saves.ranking("fame", "ana").you).toMatchObject({ heroName: "Ana Again", fame: 0 });
    // The new hero's game starts at revision 1.
    expect(saves.save(p.id, 0, { v: 4 }, summary())).toEqual({ ok: true, revision: 1 });
  });

  it("keeps the numbers on the hero's record", () => {
    const p = hero("ana");
    saves.save(p.id, 0, { v: 4 }, summary({ level: 3, fame: 7, front: 2, dragonKills: 1, dragonKinds: 1, loops: 0 }));
    expect(saves.ranking("level").rows[0]).toMatchObject({ level: 3, fame: 7, front: 2, dragonKills: 1 });
    // A refused save changes nothing.
    saves.save(p.id, 0, { v: 4 }, summary({ level: 50 }));
    expect(saves.ranking("level").rows[0]).toMatchObject({ level: 3 });
  });
});

/** Plays the owner's hero in play up to `front`, the furthest foe reached. */
function playTo(owner: string, front: number, s: Partial<Summary> = {}) {
  const h = heroes.heroOf(owner)!;
  const current = saves.load(h.id);
  const result = saves.save(h.id, current?.revision ?? 0, { v: 4 }, summary({ front, ...s }));
  expect(result.ok).toBe(true);
}

const rowsOf = (owner?: string) =>
  saves.ranking("fame", owner).rows.map((r) => [r.heroName, r.fame, r.you, r.yours] as const);

describe("starting over", () => {
  it("lets the new hero take the old one's row, from nothing, when the player lets it go", () => {
    const a = hero("prefsbs", "Prefsbs the First");
    playTo("prefsbs", LEGACY_FRONT, { fame: 50, level: 9 });
    const b = heroes.startOver("prefsbs", "Prefsbs, Destroyer of Delayed Tasks", "mystic", false);
    expect(b).toEqual({ id: a.id, heroName: "Prefsbs, Destroyer of Delayed Tasks", avatar: "mystic" });
    expect(saves.load(a.id)).toBeNull();
    expect(rowsOf("prefsbs")).toEqual([["Prefsbs, Destroyer of Delayed Tasks", 0, true, false]]);
    expect(saves.ranking("fame").rows[0]).toMatchObject({ level: 1, front: 0 });
  });

  it("keeps a legacy for every hero past the first boss, with one hero in play", () => {
    // odin's first hero beats the first boss and stays as a legacy...
    hero("odin", "Odin Crushing House Chores");
    playTo("odin", LEGACY_FRONT, { fame: 40 });
    const second = heroes.startOver("odin", "Odin loves Football", "ranger", true);
    // ...and so does his second, while he plays a third.
    playTo("odin", LEGACY_FRONT + 3, { fame: 60 });
    const third = heroes.startOver("odin", "Odin the Third", "sage", true);
    playTo("odin", 1, { fame: 5 });
    expect(third.id).not.toBe(second.id);
    expect(heroes.heroOf("odin")).toEqual(third);
    hero("freya", "Freya");
    playTo("freya", 2, { fame: 10 });

    expect(rowsOf("odin")).toEqual([
      ["Odin loves Football", 60, false, true],
      ["Odin Crushing House Chores", 40, false, true],
      ["Freya", 10, false, false],
      ["Odin the Third", 5, true, false],
    ]);
    // Anyone else sees the heroes, unmarked.
    expect(rowsOf("freya").map(([name, , you, yours]) => [name, you, yours])).toEqual([
      ["Odin loves Football", false, false],
      ["Odin Crushing House Chores", false, false],
      ["Freya", true, false],
      ["Odin the Third", false, false],
    ]);
    // Only the hero in play has a game.
    expect(db.prepare("SELECT count(*) AS n FROM saves").get()).toEqual({ n: 2 });
    // A legacy's name stays taken, for its owner too.
    expect(refusal(() => heroes.startOver("odin", "odin loves football", "knight", false)).status).toBe(409);
    expect(refusal(() => heroes.createHero("john", "Odin Crushing House Chores", "knight")).status).toBe(409);
    // Letting the third go replaces only the third.
    heroes.startOver("odin", "Odin the Fourth", "knight", false);
    expect(rowsOf("odin").map(([name]) => name)).toEqual([
      "Odin loves Football",
      "Odin Crushing House Chores",
      "Freya",
      "Odin the Fourth",
    ]);
  });

  it("keeps no legacy before the first boss is beaten", () => {
    hero("ana", "Ana");
    playTo("ana", LEGACY_FRONT - 1, { fame: 20 });
    const refused = refusal(() => heroes.startOver("ana", "Ana Again", "sage", true));
    expect(refused.status).toBe(409);
    expect(refused.message).toMatch(/first boss/);
    // Nothing changed: the same hero, its game and its record.
    expect(heroes.heroOf("ana")?.heroName).toBe("Ana");
    expect(saves.load(heroes.heroOf("ana")!.id)).not.toBeNull();
    expect(rowsOf("ana")).toEqual([["Ana", 20, true, false]]);
  });

  it("frees the old name when letting go, refuses another hero's, and may keep one's own", () => {
    hero("ana", "Ana");
    hero("bob", "Bob");
    expect(refusal(() => heroes.startOver("ana", "BOB", "knight", false)).status).toBe(409);
    expect(heroes.heroOf("ana")?.heroName).toBe("Ana"); // nothing changed
    expect(heroes.startOver("ana", "ana", "ranger", false).heroName).toBe("ana");
    heroes.startOver("ana", "Ana the Second", "ranger", false);
    expect(heroes.startOver("bob", "Ana", "knight", false).heroName).toBe("Ana");
  });

  it("needs a hero to start over from", () => {
    expect(refusal(() => heroes.startOver("nobody", "New", "knight", false)).status).toBe(404);
  });
});

describe("users deleted in Heimdall 2", () => {
  it("leave their legacies in the Hall of Fame, and their games go", () => {
    hero("odin", "Odin Crushing House Chores");
    playTo("odin", LEGACY_FRONT, { fame: 40 });
    heroes.startOver("odin", "Odin loves Football", "ranger", true);
    playTo("odin", LEGACY_FRONT, { fame: 30 });
    hero("freya", "Freya");
    playTo("freya", 1);

    expect(heroes.lastDeletedSeq()).toBe(0);
    expect(heroes.forgetOwners(["odin", "someone-without-heroes"], 4)).toEqual([
      { owner: "odin", kept: ["Odin Crushing House Chores", "Odin loves Football"], deleted: [] },
    ]);
    expect(heroes.lastDeletedSeq()).toBe(4);
    expect(heroes.heroOf("odin")).toBeNull();
    expect(rowsOf("freya").map(([name]) => name)).toEqual([
      "Odin Crushing House Chores",
      "Odin loves Football",
      "Freya",
    ]);
    expect(
      db.prepare("SELECT count(*) AS n FROM players WHERE owner IS NULL AND retired_at IS NOT NULL").get(),
    ).toEqual({
      n: 2,
    });
    expect(db.prepare("SELECT count(*) AS n FROM saves").get()).toEqual({ n: 1 }); // freya's
    // Hearing of it again changes nothing.
    expect(heroes.forgetOwners(["odin"], 5)).toEqual([]);
    expect(heroes.lastDeletedSeq()).toBe(5);
    // If odin comes back, he starts a new hero, and the old ones aren't marked his.
    hero("odin", "Odin Returns");
    expect(rowsOf("odin").map(([name, , you, yours]) => [name, you, yours])).toEqual([
      ["Odin Crushing House Chores", false, false],
      ["Odin loves Football", false, false],
      ["Freya", false, false],
      ["Odin Returns", true, false],
    ]);
  });

  it("take a hero in play that hadn't beaten the first boss with them", () => {
    hero("odin", "Odin Crushing House Chores");
    playTo("odin", LEGACY_FRONT, { fame: 40 });
    heroes.startOver("odin", "Odin the Brief", "ranger", true);
    playTo("odin", 2);
    hero("john", "John");
    expect(heroes.forgetOwners(["john", "odin"], 1)).toEqual([
      { owner: "john", kept: [], deleted: ["John"] },
      { owner: "odin", kept: ["Odin Crushing House Chores"], deleted: ["Odin the Brief"] },
    ]);
    expect(rowsOf().map(([name]) => name)).toEqual(["Odin Crushing House Chores"]);
    expect(db.prepare("SELECT count(*) AS n FROM saves").get()).toEqual({ n: 0 });
    // Their names are free again.
    expect(hero("freya", "Odin the Brief").heroName).toBe("Odin the Brief");
  });
});

describe("ranking", () => {
  it("sorts by fame then level, or by level then fame, and the first heroes first on a tie", () => {
    const a = hero("ana");
    const b = hero("bob");
    const c = hero("cyd");
    saves.save(a.id, 0, { v: 4 }, summary({ fame: 10, level: 3 }));
    saves.save(b.id, 0, { v: 4 }, summary({ fame: 10, level: 5 }));
    saves.save(c.id, 0, { v: 4 }, summary({ fame: 2, level: 9 }));
    expect(saves.ranking("fame").rows.map((r) => r.heroName)).toEqual(["bob", "ana", "cyd"]);
    expect(saves.ranking("level").rows.map((r) => r.heroName)).toEqual(["cyd", "bob", "ana"]);
    saves.save(a.id, 1, { v: 4 }, summary({ fame: 10, level: 5 }));
    expect(saves.ranking("fame", "ana").rows.map((r) => [r.rank, r.heroName, r.you])).toEqual([
      [1, "ana", true],
      [2, "bob", false],
      [3, "cyd", false],
    ]);
  });

  it("lists heroes without habits too, and never whose hero it is", () => {
    const a = hero("prefsbs", "Prefsbs, Destroyer of Delayed Tasks");
    saves.save(a.id, 0, { v: 4 }, summary({ habits: 0 }));
    const ranking = saves.ranking("fame", "prefsbs");
    expect(ranking.rows.map((r) => r.heroName)).toEqual(["Prefsbs, Destroyer of Delayed Tasks"]);
    expect(ranking.you).toMatchObject({ rank: 1, you: true });
    expect(JSON.stringify(ranking)).not.toMatch(/"prefsbs"|owner/);
  });

  it("shows the top, and the player's own row below it", () => {
    for (let i = 0; i <= RANKING_SIZE; i++) {
      const { id } = heroes.createHero(`player${i}`, `Hero ${i}`, "knight");
      saves.save(id, 0, { v: 4 }, summary({ fame: 1000 - i }));
    }
    const { rows, you } = saves.ranking("fame", `player${RANKING_SIZE}`);
    expect(rows).toHaveLength(RANKING_SIZE);
    expect(you).toMatchObject({ rank: RANKING_SIZE + 1, heroName: `Hero ${RANKING_SIZE}`, you: true });
  });
});
