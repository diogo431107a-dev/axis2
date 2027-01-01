// The game's moves, as plain functions on a Game: summoning, feeding, evolving, picking a rival and
// playing out a battle. The page calls them; the tests call them with a fixed `random`.
import {
  HIGH,
  MAX_EVOLUTION,
  MAX_STARS,
  RAR,
  RORD,
  WORDS,
  stats,
  type CardDef,
  type Rarity,
  type Skill,
} from "./rules.ts";
import { addCard, markSeen, type Game, type OwnedCard } from "./save.ts";

/** A number from 0 (included) to 1 (excluded), as Math.random gives. */
export type Random = () => number;

/** The cards the game can hand out, by id. */
export type Cards = ReadonlyMap<string, CardDef>;

/** Summon odds by rarity, in percent. */
export const RATES: Readonly<Record<"free" | "paid", Readonly<Record<Rarity, number>>>> = {
  free: { E: 55, R: 27, SR: 12, SSR: 4.5, UR: 0.5, S: 1 },
  paid: { E: 30, R: 32, SR: 22, SSR: 11, UR: 2, S: 3 },
};
export const SUMMON_COST = { free: { 1: 100, 10: 900 }, paid: { 1: 60, 10: 540 } } as const;
/** Premium pulls until an SSR, UR or S is certain. */
export const PITY = 30;

export type Difficulty = "easy" | "normal" | "hard" | "brutal";
export interface DifficultyInfo {
  n: string;
  /** Odds of each rarity in the rival's hand. */
  w: Partial<Record<Rarity, number>>;
  /** Stars and evolution of the rival's cards, from–to. */
  s: [number, number];
  e: [number, number];
  coins: number;
  gems: number;
}
export const DIFF: Readonly<Record<Difficulty, DifficultyInfo>> = {
  easy: { n: "Easy", w: { E: 70, R: 30 }, s: [0, 2], e: [0, 0], coins: 80, gems: 0 },
  normal: { n: "Normal", w: { E: 10, R: 50, SR: 40 }, s: [2, 4], e: [0, 1], coins: 150, gems: 0 },
  hard: { n: "Hard", w: { R: 15, SR: 50, SSR: 30, S: 5 }, s: [4, 6], e: [0, 2], coins: 260, gems: 15 },
  brutal: { n: "Brutal", w: { SR: 15, SSR: 45, S: 15, UR: 25 }, s: [6, 9], e: [1, 4], coins: 420, gems: 40 },
};
/** Coins for a lost battle. */
export const CONSOLATION = 30;

/** The cards a new player starts with, the first five in the team. */
export const STARTER = ["militia", "scullery", "witch", "shield", "cleric", "slime", "bat", "hound", "hound", "spear"];

const ri = (random: Random, a: number, b: number) => a + Math.floor(random() * (b - a + 1));

/** A key of `w`, picked with odds proportional to its value. */
export function weightedPick<K extends string>(w: Partial<Record<K, number>>, random: Random): K {
  const keys = Object.keys(w) as K[];
  const total = keys.reduce((t, k) => t + (w[k] ?? 0), 0);
  let x = random() * total;
  for (const k of keys) {
    x -= w[k] ?? 0;
    if (x < 0) return k;
  }
  return keys[0]!;
}

/** The cards of one rarity that can be pulled or met: every card of it that isn't retired. */
const poolOf = (cards: Cards, r: Rarity) => [...cards.values()].filter((d) => d.r === r);

/** A card of rarity `r`, or of the nearest rarity below that has one. */
function cardOf(cards: Cards, r: Rarity, random: Random): CardDef {
  for (let i = RORD.indexOf(r); i >= 0; i--) {
    const pool = poolOf(cards, RORD[i]!);
    if (pool.length) return pool[ri(random, 0, pool.length - 1)]!;
  }
  const any = [...cards.values()];
  return any[ri(random, 0, any.length - 1)]!;
}

/** A card's name with its evolution: "Hedge witch+2". */
export const cardName = (cards: Cards, c: { id: string; e: number }) =>
  (cards.get(c.id)?.name ?? c.id) + (c.e ? `+${c.e}` : "");

/** A new player's game, as the first visit makes it. */
export function newPlayer(make: (starter: readonly string[]) => Game): Game {
  const g = make(STARTER);
  const third = g.cards[2]!;
  third.s = 2;
  third.p = 1;
  g.team = g.cards.slice(0, 5).map((c) => c.u);
  g.show = [g.cards[2]!.u, g.cards[4]!.u];
  return g;
}

export interface Pulled {
  /** The new card's number. */
  u: number;
  /** The first of its kind the player has owned. */
  isNew: boolean;
}

/** Summons `n` cards, paying with coins (free) or gems (paid). null when the purse is short. */
export function summon(g: Game, cards: Cards, kind: "free" | "paid", n: 1 | 10, random: Random): Pulled[] | null {
  const cost = SUMMON_COST[kind][n];
  const purse = kind === "free" ? "coins" : "gems";
  if (g[purse] < cost) return null;
  g[purse] -= cost;
  const owned = new Set(g.cards.map((c) => c.id));
  const out: Pulled[] = [];
  for (let i = 0; i < n; i++) {
    let r = weightedPick(RATES[kind], random);
    if (kind === "paid") {
      g.pity++;
      if (HIGH.includes(r)) g.pity = 0;
      else if (g.pity >= PITY) {
        r = weightedPick({ SSR: 11, S: 3, UR: 2 }, random);
        g.pity = 0;
      }
    }
    const d = cardOf(cards, r, random);
    const c = addCard(g, d.id);
    out.push({ u: c.u, isNew: !owned.has(d.id) });
    owned.add(d.id);
  }
  g.st.pulls += n;
  return out;
}

/** Takes cards out of the game, and out of the team and showcase. */
export function removeCards(g: Game, us: Iterable<number>): void {
  const set = new Set(us);
  g.cards = g.cards.filter((c) => !set.has(c.u));
  g.team = g.team.map((u) => (u !== null && set.has(u) ? null : u));
  g.show = g.show.filter((u) => !set.has(u));
}

/** Fodder points a card is worth when fed to another. */
export const fodderPoints = (cards: Cards, c: OwnedCard) => RAR[cards.get(c.id)!.r].f * (c.e + 1);

/** Where `pts` fodder points take a card: its stars and points, and any wasted past 9★. */
export function project(cards: Cards, c: OwnedCard, pts: number): { s: number; p: number; waste: number } {
  const cost = RAR[cards.get(c.id)!.r].cost;
  let s = c.s;
  let p = c.p + pts;
  while (s < MAX_STARS && p >= cost[s]!) {
    p -= cost[s]!;
    s++;
  }
  let waste = 0;
  if (s >= MAX_STARS) {
    waste = p;
    p = 0;
  }
  return { s, p, waste };
}

/** Feeds cards `fodder` to `c`. Returns the points it got. */
export function feed(g: Game, cards: Cards, c: OwnedCard, fodder: readonly number[]): number {
  const pts = fodder.reduce((p, u) => {
    const x = g.cards.find((y) => y.u === u);
    return p + (x ? fodderPoints(cards, x) : 0);
  }, 0);
  const pr = project(cards, c, pts);
  removeCards(g, fodder);
  c.s = pr.s;
  c.p = pr.p;
  return pts;
}

/** What merging `m` into `c` gives: the new evolution, and how many base copies come back. */
export function evolution(c: OwnedCard, m: OwnedCard): { ne: number; left: number } {
  const total = c.e + 1 + (m.e + 1);
  const ne = Math.min(MAX_EVOLUTION, total - 1);
  return { ne, left: total - (ne + 1) };
}

/** Merges copy `m` into `c`. Returns how many base copies came back. */
export function evolve(g: Game, c: OwnedCard, m: OwnedCard): number {
  const r = evolution(c, m);
  if (m.s > c.s || (m.s === c.s && m.p > c.p)) {
    c.s = m.s;
    c.p = m.p;
  }
  c.e = r.ne;
  markSeen(g, c);
  removeCards(g, [m.u]);
  for (let k = 0; k < r.left; k++) addCard(g, c.id);
  return r.left;
}

/** A card in someone's hand: the player's own, or a rival's (u 0). */
export type HandCard = Pick<OwnedCard, "u" | "id" | "s" | "e">;

/** A rival's hand of five for a difficulty. */
export function rivalHand(cards: Cards, diff: Difficulty, random: Random): HandCard[] {
  const D = DIFF[diff];
  return Array.from({ length: 5 }, () => {
    const d = cardOf(cards, weightedPick(D.w, random), random);
    return { u: 0, id: d.id, s: ri(random, D.s[0], D.s[1]), e: ri(random, D.e[0], D.e[1]) };
  });
}

// ---- The battle ------------------------------------------------------------------------------

export interface Unit {
  side: 0 | 1;
  i: number;
  d: CardDef;
  e: number;
  name: string;
  /** Base ATK and DEF, and max HP. */
  ba: number;
  bd: number;
  max: number;
  hp: number;
  alive: boolean;
  mods: { s: string; f: number; until: number }[];
  ch: { v: number; until: number }[];
  used: Record<string, 1>;
}

/** One step of the battle, as the page plays it back. */
export interface Frame {
  r: number;
  text: string;
  kind: "info" | "round" | "miss" | "skill" | "atk" | "win" | "lose";
  /** The acting card, and the cards it hit: [side, index]. */
  act: [number, number] | null;
  tg: [number, number][];
  /** Each card's HP, alive, ATK, DEF and skill chance after this step. */
  st: [number, number, number, number, number][][];
}

export interface Battle {
  T: [Unit[], Unit[]];
  F: Frame[];
  /** 0: the player won; 1: the rival did. */
  win: 0 | 1;
}

export const MAX_ROUNDS = 20;

const current = (u: Unit, stat: "atk" | "def") =>
  Math.round((stat === "atk" ? u.ba : u.bd) * u.mods.filter((m) => m.s === stat).reduce((p, m) => p * m.f, 1));
const chanceOf = (u: Unit) => Math.max(10, Math.min(90, 50 + u.ch.reduce((p, m) => p + m.v, 0)));

function pick(list: Unit[], rule: string): Unit[] {
  const L = list.filter((u) => u.alive);
  if (!L.length) return [];
  if (rule === "all") return L;
  const trait = (
    {
      women: (u: Unit) => u.d.g === "w",
      men: (u: Unit) => u.d.g === "m",
      monsters: (u: Unit) => u.d.k === "m",
    } as Record<string, (u: Unit) => boolean>
  )[rule];
  if (trait) {
    const t = L.filter(trait);
    return [(t.length ? t : L)[0]!];
  }
  const by = (
    {
      highAtk: (a: Unit, b: Unit) => current(b, "atk") - current(a, "atk"),
      lowAtk: (a: Unit, b: Unit) => current(a, "atk") - current(b, "atk"),
      lowHp: (a: Unit, b: Unit) => a.hp - b.hp,
      highHp: (a: Unit, b: Unit) => b.hp - a.hp,
      lowDef: (a: Unit, b: Unit) => current(a, "def") - current(b, "def"),
      highDef: (a: Unit, b: Unit) => current(b, "def") - current(a, "def"),
    } as Record<string, (a: Unit, b: Unit) => number>
  )[rule];
  return [by ? L.slice().sort((a, b) => by(a, b) || a.i - b.i)[0]! : L[0]!];
}

function targets(u: Unit, t: string, own: Unit[], opp: Unit[]): Unit[] {
  if (t === "self") return u.alive ? [u] : [];
  if (t === "allAllies") return own.filter((x) => x.alive);
  if (t === "allEnemies") return opp.filter((x) => x.alive);
  const [w, rule = ""] = t.split(":");
  return pick(w === "ally" ? own : opp, rule);
}

const names = (tg: Unit[]) => (tg.length > 2 ? `${tg.length} cards` : tg.map((t) => t.name).join(" and "));

function apply(u: Unit, s: Skill, own: Unit[], opp: Unit[], r: number): { text: string; tg: Unit[] } {
  const p = WORDS[s.w];
  if (s.k === "revive") {
    const f = own.find((x) => !x.alive)!;
    f.alive = true;
    f.hp = Math.max(1, Math.round((f.max * p) / 100));
    f.mods = [];
    f.ch = [];
    return { text: `${f.name} rises with ${f.hp} HP.`, tg: [f] };
  }
  const tg = targets(u, s.t, own, opp);
  if (!tg.length) return { text: "no target.", tg };
  const until = s.dur ? r + s.dur - 1 : Infinity;
  const dur = s.dur ? ` for ${s.dur} turn${s.dur > 1 ? "s" : ""}` : "";
  if (s.k === "buff" || s.k === "debuff") {
    const f = s.k === "buff" ? 1 + p / 100 : 1 - p / 100;
    for (const t of tg) t.mods.push({ s: s.s, f, until });
    return { text: `${s.s.toUpperCase()} ${s.k === "buff" ? "+" : "−"}${p}% on ${names(tg)}${dur}.`, tg };
  }
  if (s.k === "heal") {
    const parts = tg.map((t) => {
      const before = t.hp;
      t.hp = Math.min(t.max, t.hp + Math.round((t.hp * p) / 100));
      return `${t.name} +${t.hp - before}`;
    });
    return { text: `heals ${parts.join(", ")} (${p}% of current HP).`, tg };
  }
  const v = s.k === "chanceUp" ? p : -p;
  for (const t of tg) t.ch.push({ v, until });
  return { text: `skill chance ${v > 0 ? "+" : "−"}${p} on ${names(tg)}${dur}.`, tg };
}

/** Plays out a battle between the player's hand `A` and the rival's `B`, every step recorded. */
export function simulate(cards: Cards, A: HandCard[], B: HandCard[], diff: Difficulty, random: Random): Battle {
  const make = (c: HandCard, side: 0 | 1, i: number): Unit => {
    const d = cards.get(c.id)!;
    const [a, df, hp] = stats(d, c.s, c.e);
    return {
      side,
      i,
      d,
      e: c.e,
      name: cardName(cards, c),
      ba: a,
      bd: df,
      max: hp,
      hp,
      alive: true,
      mods: [],
      ch: [],
      used: {},
    };
  };
  const T: [Unit[], Unit[]] = [A.map((c, i) => make(c, 0, i)), B.map((c, i) => make(c, 1, i))];
  const first: 0 | 1 = random() < 0.5 ? 0 : 1;
  const F: Frame[] = [];
  let r = 0;
  const snap = () =>
    T.map((sd) =>
      sd.map(
        (u) =>
          [u.hp, u.alive ? 1 : 0, current(u, "atk"), current(u, "def"), chanceOf(u)] as [
            number,
            number,
            number,
            number,
            number,
          ],
      ),
    );
  const pos = (u: Unit): [number, number] => [u.side, u.i];
  const log = (text: string, kind: Frame["kind"], act?: Unit, tg?: Unit[]) =>
    F.push({ r, text, kind, act: act ? pos(act) : null, tg: (tg ?? []).map(pos), st: snap() });
  const order = () => {
    const o: Unit[] = [];
    for (let i = 0; i < 5; i++) for (const sd of [first, 1 - first]) if (T[sd]![i]) o.push(T[sd]![i]!);
    return o;
  };
  const over = () => T.some((sd) => sd.every((u) => !u.alive));
  log(`${first === 0 ? "You start" : "Your rival starts"}. Card 1 opens.`, "info");
  while (!over() && r < MAX_ROUNDS) {
    r++;
    log(`Round ${r}`, "round");
    for (const u of order()) {
      if (!u.alive || over()) continue;
      const own = T[u.side];
      const opp = T[1 - u.side]!;
      for (const s of u.d.sk) {
        if (s.when === "start" && r !== 1) continue;
        if (s.once && u.used[s.n]) continue;
        if (s.k === "revive" && !own.some((x) => !x.alive)) continue;
        const ch = chanceOf(u);
        if (random() * 100 >= ch) {
          log(`${u.name} flips for ${s.n} (${ch}%): miss.`, "miss", u);
          continue;
        }
        const res = apply(u, s, own, opp, r);
        if (s.once) u.used[s.n] = 1;
        log(`${u.name} flips for ${s.n} (${ch}%): ${res.text}`, "skill", u, res.tg);
      }
    }
    for (const u of order()) {
      if (!u.alive || over()) continue;
      const tg = pick(T[1 - u.side]!, u.d.a);
      const parts: string[] = [];
      for (const t of tg) {
        const a = current(u, "atk");
        const dmg = Math.max(a - current(t, "def"), Math.round(a * 0.1));
        t.hp = Math.max(0, t.hp - dmg);
        parts.push(`${t.name} −${dmg}${t.hp <= 0 ? " (falls)" : ""}`);
        if (t.hp <= 0) t.alive = false;
      }
      log(`${u.name} attacks: ${parts.join(", ")}.`, "atk", u, tg);
    }
    for (const sd of T) {
      for (const u of sd) {
        u.mods = u.mods.filter((m) => m.until > r);
        u.ch = u.ch.filter((m) => m.until > r);
      }
    }
  }
  let win: 0 | 1;
  if (T[1].every((u) => !u.alive)) win = 0;
  else if (T[0].every((u) => !u.alive)) win = 1;
  else {
    const left = (sd: Unit[]) => sd.reduce((p, u) => p + u.hp / u.max, 0);
    win = left(T[0]) >= left(T[1]) ? 0 : 1;
    log(`Round ${MAX_ROUNDS} reached: the side with more HP left wins.`, "info");
  }
  const D = DIFF[diff];
  log(
    win === 0
      ? `You win! +${D.coins} coins${D.gems ? ` +${D.gems} gems` : ""}.`
      : `You lose. +${CONSOLATION} coins for trying.`,
    win === 0 ? "win" : "lose",
  );
  return { T, F, win };
}

/** Pays out a battle: coins (and gems) for a win, a few coins for a loss. */
export function reward(g: Game, battle: Battle, diff: Difficulty): void {
  const D = DIFF[diff];
  if (battle.win === 0) {
    g.coins += D.coins;
    g.gems += D.gems;
    g.st.w++;
  } else {
    g.coins += CONSOLATION;
    g.st.l++;
  }
}
