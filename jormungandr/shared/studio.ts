// The card studio's rules, shared by the server and the studio page: a picture's prompt, the
// settings every picture is made with, a take (one picture, made by CivitAI or uploaded), the shape
// an uploaded picture must have, and the card-set file that brings cards and prompts in and out.
import { ART_STAGES, CardError, readCardDef, type CardDef } from "./rules.ts";

/** The prompt of one stage's picture: base, +1 or +2. */
export interface PromptDef {
  /** A short name for the picture: "Fleece Shepherdess". */
  title: string;
  /** What it shows, in a line, for whoever reads the studio. */
  note: string;
  prompt: string;
  negative: string;
}

export const PROMPT_LIMITS = { title: 80, note: 400, prompt: 6000, negative: 6000 };

/** The samplers CivitAI's SDXL engine takes, as it spells them (from Valhalla, checked 2026-11-28). */
export const SAMPLERS = [
  { id: "euler_a", label: "Euler a" },
  { id: "euler", label: "Euler" },
  { id: "dpm++2m", label: "DPM++ 2M" },
  { id: "dpm++2mv2", label: "DPM++ 2M v2" },
  { id: "dpm++2s_a", label: "DPM++ 2S a" },
  { id: "heun", label: "Heun" },
  { id: "dpm2", label: "DPM2" },
  { id: "ipndm", label: "iPNDM" },
  { id: "ipndm_v", label: "iPNDM v" },
  { id: "ddim_trailing", label: "DDIM trailing" },
  { id: "lcm", label: "LCM" },
  { id: "tcd", label: "TCD" },
  { id: "res_multistep", label: "Res multistep" },
  { id: "res_2s", label: "Res 2S" },
] as const;
export type Sampler = (typeof SAMPLERS)[number]["id"];
const SAMPLER_IDS: readonly string[] = SAMPLERS.map((s) => s.id);

/** How every picture is made. */
export interface StudioSettings {
  /** The SDXL checkpoint's AIR, as CivitAI's API takes it; "" until one is chosen. */
  model: string;
  /** Its name, as CivitAI gives it, for showing. */
  modelName: string;
  sampler: Sampler;
  steps: number;
  cfg: number;
  clipSkip: number;
  width: number;
  height: number;
}

/** What the zodiac cards were written for, short of the checkpoint, which is chosen in the studio. */
export const DEFAULT_STUDIO: StudioSettings = {
  model: "",
  modelName: "",
  sampler: "euler_a",
  steps: 24,
  cfg: 4,
  clipSkip: 2,
  width: 832,
  height: 1216,
};

/** The shape of an SDXL checkpoint's AIR. */
export const SDXL_CHECKPOINT_AIR = /^urn:air:sdxl:checkpoint:civitai:\d+@\d+$/;

/** One picture, asked of CivitAI or uploaded, and what came of it. */
export interface Take {
  id: number;
  card: string;
  stage: number;
  /** working: CivitAI is making it; done: it can be used; failed: see error. */
  status: "working" | "done" | "failed";
  error: string | null;
  /** null for an uploaded picture. */
  seed: number | null;
  /** The name of the file it was uploaded from; null for one CivitAI made. */
  uploaded: string | null;
  /** Where the studio shows it, once done. */
  url: string | null;
  createdAt: string;
  /** When it was made the card's picture, if it was. */
  usedAt: string | null;
}

/** At most this many pictures are made at once. */
export const MAX_WORKING = 4;
/** Takes kept for each card's stage; the oldest unused ones go first. */
export const TAKES_KEPT = 12;

/** The size a card's picture should be. An uploaded one may be larger or smaller in the same proportions. */
export const PICTURE = { width: 832, height: 1216 };

/** Why a picture of this size can't be a card's, or null when its proportions are right. */
export function wrongShape(width: number, height: number): string | null {
  // A resized picture's sides are rounded to whole pixels, so each may be up to one pixel off.
  const off = Math.abs(width * PICTURE.height - height * PICTURE.width);
  if (width > 0 && height > 0 && off <= PICTURE.height) return null;
  return `The picture is ${width} × ${height}. It must be ${PICTURE.width} × ${PICTURE.height}, or another size in the same proportions`;
}

// ---- Checking what the studio is sent --------------------------------------------------------

/** Something sent to the studio that breaks a rule, with where. */
export class StudioError extends CardError {}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function text(v: unknown, where: string, max: number): string {
  if (typeof v !== "string") throw new StudioError(where, "must be text");
  if (v.length > max) throw new StudioError(where, `at most ${max} characters`);
  return v;
}

function whole(v: unknown, where: string, min: number, max: number, step = 1): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || Math.round(v / step) * step !== v) {
    throw new StudioError(where, `must be a number from ${min} to ${max}${step !== 1 ? `, in steps of ${step}` : ""}`);
  }
  return v;
}

/** A stage's prompt from untrusted input. Its prompt can't be empty; the rest can. */
export function readPrompt(v: unknown, where = "prompt"): PromptDef {
  if (!isObj(v)) throw new StudioError(where, "must be an object { … }");
  const out = {
    title: text(v.title ?? "", `${where}.title`, PROMPT_LIMITS.title).trim(),
    note: text(v.note ?? "", `${where}.note`, PROMPT_LIMITS.note).trim(),
    prompt: text(v.prompt, `${where}.prompt`, PROMPT_LIMITS.prompt).trim(),
    negative: text(v.negative ?? "", `${where}.negative`, PROMPT_LIMITS.negative).trim(),
  };
  if (!out.prompt) throw new StudioError(`${where}.prompt`, "can't be empty");
  return out;
}

/** Settings from untrusted input, on top of `base`: what isn't given stays as it was. */
export function readSettings(v: unknown, base: StudioSettings, where = "settings"): StudioSettings {
  if (!isObj(v)) throw new StudioError(where, "must be an object { … }");
  const out = { ...base };
  if (v.model !== undefined) {
    const model = text(v.model, `${where}.model`, 200).trim();
    if (model && !SDXL_CHECKPOINT_AIR.test(model)) {
      throw new StudioError(`${where}.model`, "must be an SDXL checkpoint's AIR: urn:air:sdxl:checkpoint:civitai:…@…");
    }
    out.model = model;
    out.modelName = model ? text(v.modelName ?? model, `${where}.modelName`, 200).trim() || model : "";
  }
  if (v.sampler !== undefined) {
    if (typeof v.sampler !== "string" || !SAMPLER_IDS.includes(v.sampler)) {
      throw new StudioError(`${where}.sampler`, `must be one of ${SAMPLER_IDS.join(", ")}`);
    }
    out.sampler = v.sampler as Sampler;
  }
  if (v.steps !== undefined) out.steps = whole(v.steps, `${where}.steps`, 1, 60);
  if (v.cfg !== undefined) out.cfg = whole(v.cfg, `${where}.cfg`, 1, 20, 0.5);
  if (v.clipSkip !== undefined) out.clipSkip = whole(v.clipSkip, `${where}.clipSkip`, 1, 3);
  if (v.width !== undefined) out.width = whole(v.width, `${where}.width`, 512, 2048, 8);
  if (v.height !== undefined) out.height = whole(v.height, `${where}.height`, 512, 2048, 8);
  return out;
}

// ---- The card-set file -----------------------------------------------------------------------

export const CARD_SET_FORMAT = "jormungandr-cards";

/** A card in a card-set file: its definition, whether it is in the game, and its prompts. */
export interface SetCard extends CardDef {
  /** Pulled and met in battle. A new card left without it stays out of the game until it is put in. */
  inGame?: boolean;
  /** Base, +1 and +2; null (or missing) leaves that stage's prompt as it is. */
  prompts?: (PromptDef | null)[];
}

export interface CardSet {
  format: typeof CARD_SET_FORMAT;
  version: 1;
  /** The settings it was written for; the checkpoint only when it names one. */
  settings?: Partial<StudioSettings>;
  cards: SetCard[];
}

/** A card-set file from untrusted input. Cards are matched by id; a set never deletes one. */
export function readCardSet(v: unknown): { cards: SetCard[]; settings: Record<string, unknown> | null } {
  if (!isObj(v)) throw new StudioError("file", "must be a JSON object { … }");
  if (v.format !== CARD_SET_FORMAT) {
    throw new StudioError("format", `must be "${CARD_SET_FORMAT}": this isn't a Jörmungandr card set`);
  }
  if (v.version !== 1) throw new StudioError("version", "must be 1");
  if (!Array.isArray(v.cards)) throw new StudioError("cards", "must be a list [ … ]");
  if (v.cards.length > 500) throw new StudioError("cards", "at most 500 cards in one file");
  const seen = new Set<string>();
  const cards = v.cards.map((c: unknown, i): SetCard => {
    const where = `cards[${i}]`;
    const def = readCardDef(c, where);
    if (seen.has(def.id)) throw new StudioError(`${where}.id`, `"${def.id}" is in the file twice`);
    seen.add(def.id);
    const raw = c as Record<string, unknown>;
    const out: SetCard = { ...def };
    if (raw.inGame !== undefined) {
      if (typeof raw.inGame !== "boolean") throw new StudioError(`${where}.inGame`, "must be true or false");
      out.inGame = raw.inGame;
    }
    if (raw.prompts !== undefined) {
      if (!Array.isArray(raw.prompts) || raw.prompts.length > ART_STAGES) {
        throw new StudioError(`${where}.prompts`, `must be a list of up to ${ART_STAGES}: base, +1, +2`);
      }
      out.prompts = raw.prompts.map((p: unknown, s) => (p == null ? null : readPrompt(p, `${where}.prompts[${s}]`)));
    }
    return out;
  });
  if (v.settings !== undefined && !isObj(v.settings)) throw new StudioError("settings", "must be an object { … }");
  return { cards, settings: (v.settings as Record<string, unknown> | undefined) ?? null };
}
