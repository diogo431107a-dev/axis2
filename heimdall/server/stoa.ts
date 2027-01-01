// Stoa: the life clock at /stoa. This is the server's part: the answers it keeps, and the page's files.
// The calculations and the page's script are in web/stoa, and run in the browser.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { extname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { CITIES } from "../web/stoa/cities.ts";
import { parseDate } from "../web/stoa/dates.ts";
import { DAY, LIFE, YEAR } from "../web/stoa/engine.ts";
import { PETS } from "../web/stoa/facts.ts";
import { countryName } from "./countries.ts";

// ---- The page's files -------------------------------------------------------------------------

export const ASSETS = "/stoa/assets/";

export interface Asset {
  type: string;
  etag: string;
  body: Buffer;
}

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".ts": "text/javascript; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/**
 * Every file the page may load, read once: a request can only name one of these. The build puts them
 * in dist/web/stoa. In development they come from the checkout, with the types taken out of the scripts.
 */
function loadAssets(): Map<string, Asset> {
  const dir = new URL("../web/stoa/", import.meta.url);
  const assets = new Map<string, Asset>();
  for (const name of readdirSync(dir)) {
    const type = TYPES[extname(name)];
    if (!type || name.endsWith(".d.ts")) continue;
    let body: Buffer = readFileSync(new URL(name, dir));
    if (name.endsWith(".ts")) body = Buffer.from(stripTypeScriptTypes(body.toString("utf8")));
    const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`;
    assets.set(name, { type, etag, body });
  }
  return assets;
}

export const STOA_ASSETS: ReadonlyMap<string, Asset> = loadAssets();

export const STOA_SCRIPT = STOA_ASSETS.has("app.js") ? "app.js" : "app.ts";

/** Stoa's own policy: its files and its one request come from Heimdall, and nothing from anywhere else. */
export const STOA_CSP = [
  "default-src 'none'",
  "style-src 'self'",
  "script-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "media-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

export const STOA_COUNTRIES: readonly (readonly [string, string])[] = [...LIFE.keys()]
  .map((code) => [code, countryName(code)] as const)
  .sort((a, b) => a[1].localeCompare(b[1], "en"));

// ---- The answers ------------------------------------------------------------------------------

/** What is kept. Health issues and orgasms are not in it: they stay in the browser, asked each time. */
export type StoredAnswers = Record<string, string | number | string[] | null>;

type Check = (value: unknown, now: number) => boolean;

const between =
  (min: number, max: number): Check =>
  (v) =>
    typeof v === "number" && v >= min && v <= max;
const level =
  (max: number): Check =>
  (v) =>
    Number.isInteger(v) && Number(v) >= 0 && Number(v) <= max;
const cityNames = new Set(CITIES.map((c) => c.name));
const city: Check = (v) => typeof v === "string" && cityNames.has(v);

const CHECKS: Readonly<Record<string, Check>> = {
  born: (v, now) => {
    if (typeof v !== "string" || parseDate(v) !== v) return false;
    const age = (now - Date.parse(v)) / DAY / YEAR;
    // A little wider than the question's 10 to 110, as the browser counts in its own time zone.
    return age > 9.99 && age < 110.01;
  },
  sex: (v) => v === "m" || v === "f",
  country: (v) => typeof v === "string" && LIFE.has(v),
  home: city,
  dream: city,
  way: level(2),
  smoke: level(3),
  drink: level(3),
  move: level(3),
  sleep: between(2, 14),
  screen: between(0, 16),
  work: between(0, 100),
  friends: between(0, 31),
  pets: (v) => Array.isArray(v) && v.length <= 20 && v.every((p) => typeof p === "string" && Object.hasOwn(PETS, p)),
  books: between(0, 300),
  coffee: between(0, 20),
};

/** The answers to keep, or null if they aren't Stoa's. Whatever isn't in CHECKS is refused, not dropped. */
export function parseAnswers(text: string, now: number): StoredAnswers | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const answers = value as StoredAnswers;
  for (const [k, v] of Object.entries(answers)) {
    if (!Object.hasOwn(CHECKS, k)) return null;
    // null is "I don't know", which the gender question doesn't take.
    if (v === null ? k === "sex" : !CHECKS[k]!(v, now)) return null;
  }
  return answers.sex ? answers : null;
}

export class StoaAnswers {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  get(userId: string): StoredAnswers | null {
    const r = this.db.prepare("SELECT answers FROM stoa_answers WHERE user_id = ?").get(userId);
    return r ? (JSON.parse((r as { answers: string }).answers) as StoredAnswers) : null;
  }

  has(userId: string): boolean {
    return this.db.prepare("SELECT 1 FROM stoa_answers WHERE user_id = ?").get(userId) !== undefined;
  }

  save(userId: string, answers: StoredAnswers): void {
    this.db
      .prepare(
        "INSERT INTO stoa_answers (user_id, answers) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET answers = excluded.answers",
      )
      .run(userId, JSON.stringify(answers));
  }

  forget(userId: string): void {
    this.db.prepare("DELETE FROM stoa_answers WHERE user_id = ?").run(userId);
  }
}
