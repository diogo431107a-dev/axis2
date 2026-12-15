// A player's game as it is saved: their purse, their cards, team, showcase and album, and a few
// counts. The page plays the game and sends all of it on every save; the server keeps it whole
// and checks only its shape, since the game is played on trust (the shop's gems are free).
import { CARD_ID, MAX_EVOLUTION, MAX_STARS } from "./rules.ts";

export const GAME_VERSION = 1;
export const TEAM_SIZE = 5;
export const SHOWCASE_SIZE = 5;
export const MAX_CARDS = 20_000;
const MAX_NUMBER = 1_000_000_000_000;

/** One card a player owns. */
export interface OwnedCard {
  /** Its number in this game, unique, never reused. */
  u: number;
  /** The card it is: CardDef.id. */
  id: string;
  /** Stars, 0 to 9. */
  s: number;
  /** Evolution, 0 to 4. */
  e: number;
  /** Fodder points toward the next star. */
  p: number;
}

export interface Game {
  v: typeof GAME_VERSION;
  coins: number;
  gems: number;
  /** Premium pulls since the last SSR, UR or S. */
  pity: number;
  /** The last card number handed out. */
  n: number;
  cards: OwnedCard[];
  /** Card numbers in the team's five places, null for an empty one. */
  team: (number | null)[];
  /** Card numbers in the showcase, at most five. */
  show: number[];
  /** Every card ever owned: which of its pictures (base, +1, +2) the player has seen. */
  seen: Record<string, [number, number, number]>;
  st: { w: number; l: number; pulls: number; bought: number };
}

/** A new player's game: some coins and gems, and ten plain cards to start with. */
export function freshGame(starter: readonly string[]): Game {
  const g: Game = {
    v: GAME_VERSION,
    coins: 1500,
    gems: 600,
    pity: 0,
    n: 0,
    cards: [],
    team: [null, null, null, null, null],
    show: [],
    seen: {},
    st: { w: 0, l: 0, pulls: 0, bought: 0 },
  };
  for (const id of starter) addCard(g, id);
  return g;
}

/** Marks a card's picture at its evolution as seen, in the album. */
export function markSeen(g: Game, c: OwnedCard): void {
  const k = Math.min(c.e, 2);
  (g.seen[c.id] ??= [0, 0, 0])[k] = 1;
}

/** Adds a new card to the player's collection. */
export function addCard(g: Game, id: string, s = 0, e = 0): OwnedCard {
  const c: OwnedCard = { u: ++g.n, id, s, e, p: 0 };
  g.cards.push(c);
  markSeen(g, c);
  return c;
}

/**
 * Drops what no longer fits: cards the game doesn't have any more, team places and showcase
 * entries for cards that are gone. `known` says which card ids exist.
 */
export function cleanGame(g: Game, known: (id: string) => boolean): Game {
  g.cards = g.cards.filter((c) => known(c.id));
  g.n = Math.max(g.n, ...g.cards.map((c) => c.u), 0);
  const has = (u: number | null) => u !== null && g.cards.some((c) => c.u === u);
  g.team = Array.from({ length: TEAM_SIZE }, (_, i) => (has(g.team[i] ?? null) ? g.team[i]! : null));
  g.show = g.show.filter(has).slice(0, SHOWCASE_SIZE);
  for (const id of Object.keys(g.seen)) if (!known(id)) delete g.seen[id];
  for (const c of g.cards) markSeen(g, c);
  return g;
}

/** A saved game that breaks a rule, with where. */
export class GameError extends Error {
  readonly where: string;
  constructor(where: string, message: string) {
    super(`${where}: ${message}`);
    this.where = where;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function int(v: unknown, where: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new GameError(where, `must be a whole number from ${min} to ${max}`);
  }
  return v;
}

/**
 * A game from untrusted input, checked field by field; extra fields are dropped. `known`, when
 * given, refuses cards the game doesn't have (an import names them; a save from the page never
 * holds any).
 */
export function readGame(v: unknown, where = "game", known?: (id: string) => boolean): Game {
  if (!isObj(v)) throw new GameError(where, "must be an object { … }");
  if (v.v !== GAME_VERSION) throw new GameError(`${where}.v`, `must be ${GAME_VERSION}`);
  if (!Array.isArray(v.cards)) throw new GameError(`${where}.cards`, "must be a list [ … ]");
  if (v.cards.length > MAX_CARDS) throw new GameError(`${where}.cards`, `at most ${MAX_CARDS} cards`);
  const numbers = new Set<number>();
  const cards = v.cards.map((c, i): OwnedCard => {
    const at = `${where}.cards[${i}]`;
    if (!isObj(c)) throw new GameError(at, "must be an object { … }");
    if (typeof c.id !== "string" || !CARD_ID.test(c.id)) throw new GameError(`${at}.id`, "isn't a card id");
    if (known && !known(c.id)) throw new GameError(`${at}.id`, `there is no card "${c.id}"`);
    const u = int(c.u, `${at}.u`, 1, MAX_NUMBER);
    if (numbers.has(u)) throw new GameError(`${at}.u`, `${u} is used twice`);
    numbers.add(u);
    return {
      u,
      id: c.id,
      s: int(c.s, `${at}.s`, 0, MAX_STARS),
      e: int(c.e, `${at}.e`, 0, MAX_EVOLUTION),
      p: int(c.p, `${at}.p`, 0, MAX_NUMBER),
    };
  });
  const n = int(v.n, `${where}.n`, 0, MAX_NUMBER);
  if (cards.some((c) => c.u > n)) throw new GameError(`${where}.n`, "must be at least every card's u");
  const owned = (u: unknown, at: string): number => {
    const x = int(u, at, 1, MAX_NUMBER);
    if (!numbers.has(x)) throw new GameError(at, `there is no card ${x} in cards`);
    return x;
  };
  if (!Array.isArray(v.team) || v.team.length !== TEAM_SIZE) {
    throw new GameError(`${where}.team`, `must be a list of ${TEAM_SIZE} card numbers or null`);
  }
  const team = v.team.map((u, i) => (u === null ? null : owned(u, `${where}.team[${i}]`)));
  if (new Set(team.filter((u) => u !== null)).size !== team.filter((u) => u !== null).length) {
    throw new GameError(`${where}.team`, "has a card twice");
  }
  if (!Array.isArray(v.show) || v.show.length > SHOWCASE_SIZE) {
    throw new GameError(`${where}.show`, `must be a list of at most ${SHOWCASE_SIZE} card numbers`);
  }
  const show = v.show.map((u, i) => owned(u, `${where}.show[${i}]`));
  if (new Set(show).size !== show.length) throw new GameError(`${where}.show`, "has a card twice");
  if (!isObj(v.seen)) throw new GameError(`${where}.seen`, "must be an object { … }");
  const seen: Game["seen"] = {};
  for (const [id, marks] of Object.entries(v.seen)) {
    const at = `${where}.seen.${id}`;
    if (!CARD_ID.test(id)) throw new GameError(at, "isn't a card id");
    if (known && !known(id)) throw new GameError(at, `there is no card "${id}"`);
    if (!Array.isArray(marks) || marks.length !== 3 || marks.some((m) => m !== 0 && m !== 1)) {
      throw new GameError(at, "must be three 0s or 1s, for the base, +1 and +2 pictures");
    }
    seen[id] = [marks[0], marks[1], marks[2]] as [number, number, number];
  }
  const st = isObj(v.st) ? v.st : {};
  return {
    v: GAME_VERSION,
    coins: int(v.coins, `${where}.coins`, 0, MAX_NUMBER),
    gems: int(v.gems, `${where}.gems`, 0, MAX_NUMBER),
    pity: int(v.pity ?? 0, `${where}.pity`, 0, MAX_NUMBER),
    n,
    cards,
    team,
    show,
    seen,
    st: {
      w: int(st.w ?? 0, `${where}.st.w`, 0, MAX_NUMBER),
      l: int(st.l ?? 0, `${where}.st.l`, 0, MAX_NUMBER),
      pulls: int(st.pulls ?? 0, `${where}.st.pulls`, 0, MAX_NUMBER),
      bought: int(st.bought ?? 0, `${where}.st.bought`, 0, MAX_NUMBER),
    },
  };
}
