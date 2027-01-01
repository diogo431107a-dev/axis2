// The rules of the game that don't change from card to card: rarities, roles, the skill words,
// how a card's stats are worked out, and what a card definition may hold. Used by the page, which
// plays the game, and by the server, which keeps the cards and checks what it is sent.

export const RARITIES = ["E", "R", "SR", "SSR", "UR", "S"] as const;
export type Rarity = (typeof RARITIES)[number];

export interface RarityInfo {
  /** Its full name. */
  n: string;
  /** Its colour. */
  c: string;
  /** Stat multiplier. */
  m: number;
  /** Fodder points it is worth, per evolution step. */
  f: number;
  /** Sort order, highest last. */
  o: number;
  /** Fodder points to reach each star, from 0★ to 9★. */
  cost: readonly number[];
}

export const RAR: Readonly<Record<Rarity, RarityInfo>> = {
  E: { n: "Epic", c: "#7a52d1", m: 0.95, f: 1, o: 0, cost: [1, 1, 2, 2, 3, 3, 4, 4, 5] },
  R: { n: "Rare", c: "#2f7fe0", m: 1, f: 2, o: 1, cost: [2, 3, 4, 5, 6, 8, 10, 12, 15] },
  SR: { n: "Super rare", c: "#d9a514", m: 1.12, f: 5, o: 2, cost: [4, 6, 9, 13, 18, 24, 32, 42, 55] },
  SSR: { n: "Super super rare", c: "#d43a3a", m: 1.25, f: 15, o: 3, cost: [8, 13, 20, 30, 45, 65, 90, 125, 170] },
  S: { n: "Spicy", c: "#e0559a", m: 1.3, f: 15, o: 4, cost: [8, 13, 20, 30, 45, 65, 90, 125, 170] },
  UR: { n: "Ultra rare", c: "#163d8c", m: 1.35, f: 40, o: 5, cost: [30, 50, 80, 130, 200, 320, 500, 800, 1300] },
};
/** Rarities from lowest to highest, as the collection and album list them. */
export const RORD: readonly Rarity[] = ["E", "R", "SR", "SSR", "UR", "S"];
/** The rarities that shine and count for the premium summon's guarantee. */
export const HIGH: readonly Rarity[] = ["SSR", "UR", "S"];

export const WORDS = {
  slightly: 5,
  moderately: 10,
  greatly: 15,
  immensely: 20,
  tremendously: 25,
  ultimately: 30,
} as const;
export type Word = keyof typeof WORDS;

export const ROLES = ["bal", "str", "tank", "sup", "aoe"] as const;
export type Role = (typeof ROLES)[number];
/** Base ATK, DEF and HP of each role, before rarity, stars and evolution. */
export const ROLE: Readonly<Record<Role, readonly [number, number, number]>> = {
  bal: [1000, 600, 2000],
  str: [1300, 450, 1800],
  tank: [700, 900, 2500],
  sup: [800, 600, 2200],
  aoe: [750, 550, 2100],
};

export const ATTACKS = {
  all: "Attacks all enemies",
  highAtk: "Attacks 1 enemy · highest ATK",
  lowAtk: "Attacks 1 enemy · lowest ATK",
  lowHp: "Attacks 1 enemy · lowest HP",
  highHp: "Attacks 1 enemy · highest HP",
  lowDef: "Attacks 1 enemy · lowest DEF",
  highDef: "Attacks 1 enemy · highest DEF",
  women: "Attacks 1 enemy · women first",
  men: "Attacks 1 enemy · men first",
  monsters: "Attacks 1 enemy · monsters first",
  left: "Attacks 1 enemy · leftmost",
} as const;
export type Attack = keyof typeof ATTACKS;

export const TARGETS = {
  self: "itself",
  allEnemies: "all enemies",
  allAllies: "all allies",
  "enemy:highAtk": "the enemy with the highest ATK",
  "enemy:lowHp": "the enemy with the lowest HP",
  "enemy:highHp": "the enemy with the highest HP",
  "enemy:highDef": "the enemy with the highest DEF",
  "enemy:men": "one enemy, men first",
  "ally:lowHp": "the ally with the lowest HP",
  fallen: "one fallen ally",
} as const;
export type Target = keyof typeof TARGETS;

export const SKILL_KINDS = ["buff", "debuff", "heal", "chanceUp", "chanceDown", "revive"] as const;
export type SkillKind = (typeof SKILL_KINDS)[number];
export const SKILL_STATS = ["atk", "def", "hp", ""] as const;
export type SkillStat = (typeof SKILL_STATS)[number];

export interface Skill {
  /** Its name. */
  n: string;
  /** How strong: a word from WORDS. */
  w: Word;
  k: SkillKind;
  /** The stat it changes, "" for the chance skills. */
  s: SkillStat;
  t: Target;
  /** Once at the start of the battle, or at the start of every round. */
  when: "start" | "every";
  /** How many turns a change lasts; 0 for the whole battle. */
  dur: number;
  /** At most once per battle. */
  once: boolean;
}

export interface CardDef {
  /** Letters, digits and dashes; never changes once players own the card. */
  id: string;
  name: string;
  r: Rarity;
  role: Role;
  /** Gender, for "men first" and "women first": m, w, or "" for neither. */
  g: "m" | "w" | "";
  /** Kind: human or monster. */
  k: "h" | "m";
  a: Attack;
  /** The line under its name. */
  tag: string;
  lore: string;
  sk: Skill[];
}

/** A card as the page gets it: its definition, whether it is retired, and its pictures' addresses. */
export interface CardView extends CardDef {
  /** Retired cards stay with whoever owns them, but are never pulled or met in battle. */
  retired: boolean;
  /** The address of each stage's picture (base, +1, +2), or null where it has none. */
  art: (string | null)[];
}

export const MAX_STARS = 9;
export const MAX_EVOLUTION = 4;
/** Pictures a card can have: base, +1 and +2. +3 and +4 keep the +2 picture. */
export const ART_STAGES = 3;

const r10 = (x: number) => Math.round(x / 10) * 10;

/** ATK, DEF and HP of a card at `stars` and `evolution`. Three skills cost 5%. */
export function stats(d: CardDef, stars = 0, evolution = 0): [number, number, number] {
  const m = RAR[d.r].m * (d.sk.length >= 3 ? 0.95 : 1) * (1 + 0.09 * stars) * (1 + 0.05 * evolution);
  const [a, df, hp] = ROLE[d.role];
  return [r10(a * m), r10(df * m), r10(hp * m)];
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** What a skill does, in a sentence. */
export function skillText(s: Skill): string {
  const W = cap(s.w);
  const S = s.s.toUpperCase();
  switch (s.k) {
    case "buff":
      return s.t === "self" ? `${W} raises its own ${S}.` : `${W} raises ${S} of ${TARGETS[s.t]}.`;
    case "debuff":
      return `${W} lowers ${S} of ${TARGETS[s.t]}.`;
    case "heal":
      return s.t === "self" ? `${W} heals itself.` : `${W} heals ${TARGETS[s.t]}.`;
    case "chanceUp":
      return `${W} raises skill chance of ${TARGETS[s.t]}.`;
    case "chanceDown":
      return `${W} lowers skill chance of ${TARGETS[s.t]}.`;
    case "revive":
      return `Revives one fallen ally with ${WORDS[s.w]}% of its HP.`;
  }
}

/** When a skill fires and how long it lasts. */
export function skillMeta(s: Skill): string {
  const parts = [s.when === "start" ? "Start of battle" : "Every turn"];
  if (s.once) parts.push("once per battle");
  else if (["buff", "debuff", "chanceUp", "chanceDown"].includes(s.k)) {
    parts.push(
      s.dur ? `${s.dur} turn${s.dur > 1 ? "s" : ""}` : s.when === "every" ? "whole battle, stacks" : "whole battle",
    );
  }
  return parts.join(" · ");
}

// ---- Checking a card definition -------------------------------------------------------------

export const CARD_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const LIMITS = { name: 60, tag: 100, lore: 600, skillName: 40, skills: 3, duration: 9 };

/** A card definition that breaks a rule, with where. */
export class CardError extends Error {
  readonly where: string;
  constructor(where: string, message: string) {
    super(`${where}: ${message}`);
    this.where = where;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function text(v: unknown, where: string, max: number, empty = false): string {
  if (typeof v !== "string") throw new CardError(where, "must be text");
  if (!empty && v.trim() === "") throw new CardError(where, "can't be empty");
  if (v.length > max) throw new CardError(where, `at most ${max} characters`);
  return v;
}

function choice<T extends string>(v: unknown, where: string, allowed: readonly T[]): T {
  if (typeof v !== "string" || !allowed.includes(v as T)) {
    throw new CardError(where, `must be one of ${allowed.map((a) => JSON.stringify(a)).join(", ")}`);
  }
  return v as T;
}

function readSkill(v: unknown, where: string): Skill {
  if (!isObj(v)) throw new CardError(where, "must be an object { … }");
  const dur = v.dur ?? 0;
  if (typeof dur !== "number" || !Number.isInteger(dur) || dur < 0 || dur > LIMITS.duration) {
    throw new CardError(`${where}.dur`, `must be a whole number from 0 to ${LIMITS.duration}`);
  }
  const once = v.once ?? false;
  if (typeof once !== "boolean") throw new CardError(`${where}.once`, "must be true or false");
  return {
    n: text(v.n, `${where}.n`, LIMITS.skillName),
    w: choice(v.w, `${where}.w`, Object.keys(WORDS) as Word[]),
    k: choice(v.k, `${where}.k`, SKILL_KINDS),
    s: choice(v.s ?? "", `${where}.s`, SKILL_STATS),
    t: choice(v.t, `${where}.t`, Object.keys(TARGETS) as Target[]),
    when: choice(v.when ?? "start", `${where}.when`, ["start", "every"] as const),
    dur,
    once,
  };
}

/** A card definition from untrusted input, or a CardError saying what is wrong and where. */
export function readCardDef(v: unknown, where = "card"): CardDef {
  if (!isObj(v)) throw new CardError(where, "must be an object { … }");
  if (typeof v.id !== "string" || !CARD_ID.test(v.id)) {
    throw new CardError(`${where}.id`, "must be 1 to 40 lowercase letters, digits and dashes");
  }
  const sk = v.sk ?? [];
  if (!Array.isArray(sk)) throw new CardError(`${where}.sk`, "must be a list [ … ]");
  if (sk.length > LIMITS.skills) throw new CardError(`${where}.sk`, `at most ${LIMITS.skills} skills`);
  return {
    id: v.id,
    name: text(v.name, `${where}.name`, LIMITS.name),
    r: choice(v.r, `${where}.r`, RARITIES),
    role: choice(v.role, `${where}.role`, ROLES),
    g: choice(v.g ?? "", `${where}.g`, ["m", "w", ""] as const),
    k: choice(v.k, `${where}.k`, ["h", "m"] as const),
    a: choice(v.a, `${where}.a`, Object.keys(ATTACKS) as Attack[]),
    tag: text(v.tag ?? "", `${where}.tag`, LIMITS.tag, true),
    lore: text(v.lore ?? "", `${where}.lore`, LIMITS.lore, true),
    sk: sk.map((s, i) => readSkill(s, `${where}.sk[${i}]`)),
  };
}
