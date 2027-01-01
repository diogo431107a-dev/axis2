// Stoa's calculations. Pure functions, no page: a profile goes in, numbers come out. The server uses
// this file too, to know which answers exist. Any answer may be null, which means "I don't know" and
// falls back to an average.

export const DAY = 864e5;
export const YEAR = 365.2425;

export type Sex = "m" | "f";

export interface Profile {
  /** YYYY-MM-DD */
  born?: string | null;
  sex?: Sex | null;
  /** ISO 3166-1 alpha-2, a key of LIFE */
  country?: string | null;
  /** City names from CITIES */
  home?: string | null;
  dream?: string | null;
  /** 0 not on an island, walks; 1 islander, sails; 2 islander, walks anyway */
  way?: number | null;
  /** 0 never, 1 quit, 2 some days, 3 daily */
  smoke?: number | null;
  /** 0 never, 1 now and then, 2 most weeks, 3 most days */
  drink?: number | null;
  /** 0 hardly, 1 once or twice a week, 2 three or four times, 3 nearly daily */
  move?: number | null;
  /** Keys of HEALTH, empty for none. Never stored. */
  health?: readonly string[] | null;
  /** Hours a night */
  sleep?: number | null;
  /** Hours a day, for fun */
  screen?: number | null;
  /** Hours a week */
  work?: number | null;
  /** Evenings a month */
  friends?: number | null;
  /** Keys of PETS (facts.ts) */
  pets?: readonly string[] | null;
  /** Books a year */
  books?: number | null;
  /** Cups a day */
  coffee?: number | null;
  /** Orgasms: a week for men, a month for women. Asked of adults only. Never stored. */
  climax?: number | null;
}

export interface Factor {
  k: string;
  label: string;
  /** Relative risk against the average person */
  hr: number;
  years: number;
}

export interface Estimate {
  birth: Date;
  now: Date;
  /** Ages and spans in years */
  age: number;
  e0: number;
  left: number;
  /** What would be left without any of the factors */
  base: number;
  total: number;
  /** How much of the life has gone, 0 to 1 */
  frac: number;
  factors: Factor[];
  hr: number;
  end: Date;
  low: number;
  mid: number;
  high: number;
  /** The chance of reaching an age */
  chance(age: number): number;
}

export type Use = "sleep" | "work" | "screen" | "care" | "yours";

export interface Budget {
  /** Hours of an average day */
  day: Record<Use, number>;
  /** Years of what is left */
  years: Record<Use, number>;
  workYears: number;
  /** The answers added up to more than 24 hours, and were squeezed */
  over: boolean;
}

interface Expectancy {
  m: number;
  f: number;
}

const WORLD: Expectancy = { m: 70.55, f: 75.89 };

/** Life expectancy at birth, men then women. UN World Population Prospects 2024, year 2023. */
// prettier-ignore
const LIFE_ROWS = `AO 62.10 67.14 | AR 74.81 79.88 | AU 82.10 85.74 | AT 79.54 84.32 | BD 73.03 76.37
BE 79.86 84.33 | BO 66.13 71.14 | BR 72.76 78.98 | CA 80.43 84.83 | CL 79.24 83.08 | CN 75.20 80.93
CO 74.95 80.45 | CU 75.67 80.52 | CZ 77.00 82.64 | DK 80.02 83.86 | EC 74.66 80.14 | EG 69.49 73.81
ET 64.08 70.73 | FI 79.17 84.67 | FR 80.43 86.09 | DE 79.02 83.76 | GH 63.13 67.94 | GR 79.29 84.33
HU 73.71 80.19 | IS 80.98 84.51 | IN 70.52 73.60 | ID 69.04 73.27 | IR 75.79 79.63 | IE 80.37 84.48
IL 80.18 84.59 | IT 81.57 85.75 | JP 81.69 87.74 | KE 61.46 65.92 | MY 74.27 79.37 | MX 72.24 77.81
MA 73.17 77.60 | MZ 60.30 66.54 | NP 68.83 71.84 | NL 80.54 83.74 | NZ 80.41 83.77 | NG 54.18 54.74
NO 81.75 84.85 | PK 65.33 70.16 | PY 70.89 76.95 | PE 75.41 80.12 | PH 66.89 72.82 | PL 74.88 82.35
PT 79.44 85.12 | RO 72.40 79.56 | RU 67.26 79.04 | SA 77.10 81.16 | SG 81.24 86.24 | ZA 62.61 69.60
KR 81.19 87.16 | ES 80.96 86.31 | LK 74.24 80.59 | SE 81.44 85.10 | CH 82.01 85.83 | TW 77.63 83.61
TH 72.16 80.86 | TR 74.53 79.86 | UA 66.90 80.20 | AE 81.98 84.20 | GB 79.36 83.21 | US 76.86 81.85
UY 74.19 81.92 | VE 68.72 76.50 | VN 69.88 79.26`;

export const LIFE: ReadonlyMap<string, Expectancy> = new Map(
  LIFE_ROWS.split(/\s*[|\n]\s*/).map((row) => {
    const [code = "", m, f] = row.split(" ");
    return [code, { m: Number(m), f: Number(f) }];
  }),
);

// Rough relative risks against the average person, rounded from large cohort studies.
const HABITS: readonly { k: "smoke" | "drink" | "move"; levels: readonly (readonly [string, number])[] }[] = [
  {
    k: "smoke",
    levels: [
      ["Never smoked", 0.8],
      ["Used to smoke", 1.1],
      ["Smokes some days", 1.5],
      ["Smokes daily", 2.25],
    ],
  },
  {
    k: "drink",
    levels: [
      ["Doesn’t drink", 0.97],
      ["Drinks now and then", 0.95],
      ["Drinks most weeks", 1.05],
      ["Drinks most days", 1.35],
    ],
  },
  {
    k: "move",
    levels: [
      ["Hardly exercises", 1.25],
      ["Exercises once or twice a week", 1],
      ["Exercises three or four times a week", 0.87],
      ["Exercises nearly every day", 0.8],
    ],
  },
];

export const HEALTH: Readonly<Record<string, readonly [label: string, hr: number]>> = {
  heart: ["Heart disease", 1.8],
  pressure: ["High blood pressure", 1.25],
  diabetes: ["Diabetes", 1.6],
  lungs: ["Lung disease", 1.8],
  kidney: ["Kidney disease", 1.7],
  cancer: ["Cancer, now or before", 1.6],
};

// Gompertz mortality: the yearly risk of dying grows by a fixed rate with age.
const B = 10;
const surv = (age: number, t: number, M: number, hr: number) =>
  Math.exp(-hr * Math.exp((age - M) / B) * (Math.exp(t / B) - 1));

/** Years left on average at `age`, for a modal age at death `M` and a relative risk `hr`. */
export function expect(age: number, M: number, hr: number): number {
  let sum = 0;
  for (let t = 0.125; t < 130; t += 0.25) sum += surv(age, t, M, hr) * 0.25;
  return sum;
}

const quant = (age: number, M: number, hr: number, q: number) =>
  B * Math.log(1 - Math.log(q) / (hr * Math.exp((age - M) / B)));

function modal(e0: number): number {
  let lo = 30;
  let hi = 120;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (expect(0, m, 1) < e0) lo = m;
    else hi = m;
  }
  return lo;
}

export function estimate(p: Profile, now: Date = new Date()): Estimate {
  // 31: about the world's median age
  const birth = p.born ? new Date(`${p.born}T00:00`) : new Date(+now - 31 * YEAR * DAY);
  const age = (+now - +birth) / DAY / YEAR;
  const c = LIFE.get(p.country ?? "") ?? WORLD;
  const e0 = p.sex ? c[p.sex] : (c.f + c.m) / 2;
  // Life expectancy at birth counts deaths in youth. Whoever got this far has outlived those, more so
  // where it is low.
  const M = modal(e0 + Math.min(1, age / 30) * Math.max(0, 85 - e0) * 0.25);
  const factors: Factor[] = [];
  const add = (k: string, label: string, hr: number) => {
    if (hr !== 1) factors.push({ k, label, hr, years: 0 });
  };
  for (const { k, levels } of HABITS) {
    const level = levels[p[k] ?? -1];
    if (level) add(k, ...level);
  }
  for (const h of p.health ?? []) {
    const issue = HEALTH[h];
    if (issue) add(h, ...issue);
  }
  if (p.sleep != null && p.sleep < 6) add("sleep", "Sleeps under 6 hours", 1.1);
  if (p.sleep != null && p.sleep > 9) add("sleep", "Sleeps over 9 hours", 1.1);
  const hr = Math.min(
    6,
    factors.reduce((a, x) => a * x.hr, 1),
  );
  const left = expect(age, M, hr);
  for (const x of factors) x.years = left - expect(age, M, hr / x.hr);
  return {
    birth,
    now,
    age,
    e0,
    left,
    base: expect(age, M, 1),
    total: age + left,
    frac: age / (age + left),
    factors,
    hr,
    end: new Date(+now + left * YEAR * DAY),
    low: age + quant(age, M, hr, 0.9),
    mid: age + quant(age, M, hr, 0.5),
    high: age + quant(age, M, hr, 0.1),
    chance: (a) => (a <= age ? 1 : surv(age, a - age, M, hr)),
  };
}

/** Kilometres between two places, in a straight line over the globe. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Typical answers: each pair holds up to that age. Rounded, rough. */
const TYPICAL = {
  sleep: [
    [18, 8.5],
    [26, 8],
    [65, 7],
    [999, 7.5],
  ],
  screen: [
    [30, 4.5],
    [50, 3.5],
    [65, 4],
    [999, 5],
  ],
  work: [
    [18, 30],
    [25, 35],
    [60, 42],
    [65, 30],
    [999, 4],
  ],
  friends: [
    [25, 8],
    [40, 4],
    [65, 3],
    [999, 4],
  ],
  books: [
    [18, 6],
    [65, 4],
    [999, 6],
  ],
  coffee: [
    [18, 0],
    [30, 1],
    [999, 2],
  ],
} satisfies Record<string, [number, number][]>;

export type Guessable = keyof typeof TYPICAL | "climax";

/** A typical answer by age, for anyone who would rather have Stoa estimate. */
export function typical(k: Guessable, age: number, sex: Sex | null | undefined): number {
  if (k === "climax") return Math.round((joy(sex, age, age).year / perYear(sex)) * 2) / 2;
  return TYPICAL[k].find(([to]) => age < to)?.[1] ?? 0;
}

/** How many of the periods the orgasm question asks about are in a year: weeks for men, months for women. */
export const perYear = (sex: Sex | null | undefined): number => (sex === "m" ? YEAR / 7 : 12);

/** Lifetime count from 18, had and left: the curve in joy(), scaled to the person's own pace today. */
export function climax(
  rate: number,
  e: Pick<Estimate, "age" | "total">,
  sex: Sex | null | undefined,
): [number, number] {
  const j = joy(sex, e.age, e.total);
  const k = (rate * perYear(sex)) / j.year;
  return [j.had * k, j.left * k];
}

/** Hours of an average day, and the years each use takes out of what is left. */
export function budget(p: Profile, e: Pick<Estimate, "age" | "left">): Budget {
  const asked = { sleep: p.sleep ?? 7.5, work: (((p.work ?? 40) / 7) * 47) / 52, screen: p.screen ?? 3, care: 3.5 };
  const sum = asked.sleep + asked.work + asked.screen + asked.care;
  const k = sum > 24 ? 24 / sum : 1;
  const sleep = asked.sleep * k;
  const work = asked.work * k;
  const screen = asked.screen * k;
  const care = asked.care * k;
  const workYears = Math.min(e.left, Math.max(65 - e.age, work ? 3 : 0));
  const y = {
    sleep: (e.left * sleep) / 24,
    work: (workYears * work) / 24,
    screen: (e.left * screen) / 24,
    care: (e.left * care) / 24,
  };
  return {
    day: { sleep, work, screen, care, yours: Math.max(0, 24 - sleep - work - screen - care) },
    years: { ...y, yours: Math.max(0, e.left - y.sleep - y.work - y.screen - y.care) },
    workYears,
    over: k < 1,
  };
}

/**
 * Orgasms, counted from 18. The yearly rate is flat to 25, then falls 3.2% a year.
 * Peak: sex about 80 times a year, times the share that ends in one, plus a guessed solo part.
 */
export function joy(
  sex: Sex | null | undefined,
  age: number,
  total: number,
): { year: number; had: number; left: number } {
  const k = 0.032;
  const share = sex === "m" ? 0.95 : sex === "f" ? 0.65 : 0.8;
  const solo = sex === "m" ? 78 : sex === "f" ? 26 : 52;
  const peak = 80 * share + solo;
  const upTo = (a: number) =>
    peak * (Math.max(0, Math.min(a, 25) - 18) + (a > 25 ? (1 - Math.exp(-k * (a - 25))) / k : 0));
  return { year: peak * Math.exp(-k * Math.max(0, age - 25)), had: upTo(age), left: upTo(total) - upTo(age) };
}
