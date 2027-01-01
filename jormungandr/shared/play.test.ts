// The game's rules, played with a fixed random source.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { STARTER_CARDS } from "../server/starter.ts";
import { DIFF, PITY, evolve, feed, newPlayer, project, rivalHand, simulate, summon, type Cards } from "./play.ts";
import { readCardDef, stats, type CardDef } from "./rules.ts";
import { GameError, addCard, cleanGame, freshGame, readGame } from "./save.ts";

const cards: Cards = new Map(STARTER_CARDS.map((c) => [c.id, c]));

/** The same numbers every time (a linear congruential generator). */
function seeded(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return (x - 1) / 2147483646;
  };
}

const card = (over: Partial<CardDef>): CardDef => ({
  id: "x",
  name: "X",
  r: "SR",
  role: "str",
  g: "w",
  k: "h",
  a: "highAtk",
  tag: "",
  lore: "",
  sk: [],
  ...over,
});

describe("stats", () => {
  test("follow the role, the rarity, the stars and the evolution, as the zodiac cards were worked out", () => {
    const aries = card({
      r: "SR",
      role: "str",
      sk: [{ n: "a", w: "greatly", k: "buff", s: "atk", t: "self", when: "start", dur: 0, once: false }],
    });
    assert.deepEqual(stats(aries), [1460, 500, 2020]);
    assert.deepEqual(stats(aries, 9, 4), [3160, 1090, 4380]);
    const skill = aries.sk[0]!;
    // Three skills cost 5%: Virgo, a UR support.
    assert.deepEqual(stats(card({ r: "UR", role: "sup", sk: [skill, skill, skill] })), [1030, 770, 2820]);
  });

  test("a card definition is checked field by field", () => {
    for (const c of STARTER_CARDS) assert.deepEqual(readCardDef(c), c);
    assert.throws(() => readCardDef({ ...STARTER_CARDS[0], id: "Big Card" }), /card\.id/);
    assert.throws(() => readCardDef({ ...STARTER_CARDS[0], r: "X" }), /card\.r: must be one of/);
    assert.throws(
      () => readCardDef({ ...STARTER_CARDS[6], sk: [{ n: "a", w: "a lot", k: "buff", t: "self" }] }),
      /card\.sk\[0\]\.w/,
    );
  });
});

describe("a new player", () => {
  test("starts with 1,500 coins, 600 gems, ten cards, a team of five and two in the showcase", () => {
    const g = newPlayer(freshGame);
    assert.equal(g.coins, 1500);
    assert.equal(g.gems, 600);
    assert.equal(g.cards.length, 10);
    assert.deepEqual(g.team, [1, 2, 3, 4, 5]);
    assert.deepEqual(g.show, [3, 5]);
    assert.equal(g.cards[2]!.s, 2);
    assert.deepEqual(readGame(JSON.parse(JSON.stringify(g))), g);
  });
});

describe("summoning", () => {
  test("costs coins or gems, and refuses when the purse is short", () => {
    const g = newPlayer(freshGame);
    const pulled = summon(g, cards, "free", 10, seeded(1))!;
    assert.equal(pulled.length, 10);
    assert.equal(g.coins, 600);
    assert.equal(g.cards.length, 20);
    assert.equal(g.st.pulls, 10);
    assert.equal(summon(g, cards, "free", 10, seeded(2)), null);
    assert.equal(g.coins, 600);
  });

  test("the premium summon gives an SSR, UR or S within 30 pulls", () => {
    const g = newPlayer(freshGame);
    g.gems = 1_000_000;
    const low = () => 0; // always the first rarity listed: E
    const pulled = Array.from({ length: PITY }, () => summon(g, cards, "paid", 1, low)![0]!);
    const rarities = pulled.map((p) => cards.get(g.cards.find((c) => c.u === p.u)!.id)!.r);
    assert.deepEqual(rarities.slice(0, PITY - 1), Array(PITY - 1).fill("E"));
    assert.ok(["SSR", "UR", "S"].includes(rarities[PITY - 1]!));
    assert.equal(g.pity, 0);
  });
});

describe("growing a card", () => {
  test("fodder adds stars by the rarity's costs; copies merge into evolutions", () => {
    const g = freshGame([]);
    const target = addCard(g, "witch");
    const food = ["militia", "slime", "bat", "goblin"].map((id) => addCard(g, id).u);
    g.team = [target.u, food[0]!, null, null, null];
    // E is worth 1 point each, R 2: 5 points. An R needs 2, then 3, for 2★.
    assert.deepEqual(project(cards, target, 5), { s: 2, p: 0, waste: 0 });
    assert.equal(feed(g, cards, target, food), 5);
    assert.equal(target.s, 2);
    assert.equal(g.cards.length, 1);
    assert.deepEqual(g.team, [target.u, null, null, null, null], "fed cards leave the team");

    const copy = addCard(g, "witch", 0, 4);
    const back = evolve(g, target, copy);
    assert.equal(target.e, 4);
    assert.equal(back, 1, "past +4, a base copy comes back");
    assert.deepEqual(g.seen.witch, [1, 0, 1], "the +2 picture is seen; +1 was skipped");
    assert.equal(g.cards.filter((c) => c.id === "witch").length, 2);
  });
});

describe("battles", () => {
  test("play out the same way from the same random numbers, and end with a winner", () => {
    const g = newPlayer(freshGame);
    const mine = g.team.map((u) => g.cards.find((c) => c.u === u)!);
    for (const diff of Object.keys(DIFF) as (keyof typeof DIFF)[]) {
      const rival = rivalHand(cards, diff, seeded(7));
      assert.equal(rival.length, 5);
      const a = simulate(cards, mine, rival, diff, seeded(11));
      const b = simulate(cards, mine, rival, diff, seeded(11));
      assert.deepEqual(
        a.F.map((f) => f.text),
        b.F.map((f) => f.text),
      );
      assert.ok(["win", "lose"].includes(a.F.at(-1)!.kind));
      assert.ok(a.F.every((f) => f.st.length === 2 && f.st[0]!.length === 5));
    }
  });

  test("a skill finds the enemy with the highest HP, and an attack the one with the lowest ATK", () => {
    const hero = card({
      id: "hero",
      a: "lowAtk",
      sk: [{ n: "Envy", w: "greatly", k: "debuff", s: "def", t: "enemy:highHp", when: "start", dur: 0, once: false }],
    });
    const foes = (["str", "aoe", "sup", "bal", "bal"] as const).map((role, i) => card({ id: `foe${i}`, role }));
    const all: Cards = new Map([readCardDef(hero), ...foes].map((c) => [c.id, c]));
    const hand = (ids: string[]) => ids.map((id) => ({ u: 0, id, s: 0, e: 0 }));
    const { F } = simulate(all, hand(Array<string>(5).fill("hero")), hand(foes.map((c) => c.id)), "easy", () => 0);
    assert.deepEqual(F.find((f) => f.kind === "skill")!.tg, [[1, 2]], "the support has the most HP");
    assert.deepEqual(F.find((f) => f.kind === "atk")!.tg, [[1, 1]], "the area attacker has the least ATK");
  });

  test("a brutal rival beats the starter team", () => {
    const g = newPlayer(freshGame);
    const mine = g.team.map((u) => g.cards.find((c) => c.u === u)!);
    const rival = rivalHand(cards, "brutal", seeded(3));
    assert.equal(simulate(cards, mine, rival, "brutal", seeded(5)).win, 1);
  });
});

describe("saved games", () => {
  test("are checked field by field, saying where", () => {
    const g = newPlayer(freshGame);
    const bad = (change: (x: Record<string, unknown>) => void) => {
      const x = JSON.parse(JSON.stringify(g)) as Record<string, unknown>;
      change(x);
      return () => readGame(x);
    };
    assert.throws(
      bad((x) => (x.v = 2)),
      /game\.v/,
    );
    assert.throws(
      bad((x) => ((x.team as unknown[])[1] = 999)),
      /game\.team\[1\]: there is no card 999/,
    );
    assert.throws(
      bad((x) => ((x.team as unknown[])[1] = 1)),
      /game\.team: has a card twice/,
    );
    assert.throws(
      bad((x) => ((x.cards as { u: number }[])[1]!.u = 1)),
      /used twice/,
    );
    assert.throws(
      bad((x) => (x.coins = -1)),
      GameError,
    );
    assert.throws(() => readGame(g, "game", (id) => id !== "hound"), /game\.cards\[7\]\.id: there is no card "hound"/);
  });

  test("lose cards the game no longer has, and their places in the team and showcase", () => {
    const g = newPlayer(freshGame);
    cleanGame(g, (id) => id !== "scullery");
    assert.equal(
      g.cards.some((c) => c.id === "scullery"),
      false,
    );
    assert.deepEqual(g.team, [1, null, 3, 4, 5]);
    assert.deepEqual(g.show, [3, 5]);
    assert.equal(g.seen.scullery, undefined);
  });
});
