// The card studio, for admins: each card's definition, the prompt of each of its three pictures,
// and the pictures CivitAI makes from them or an admin uploads ("takes"), one of which an admin
// makes the card's picture. Also the card-set file that brings cards and prompts in and out.
//
// A take is made in the background: asked for, then looked at until CivitAI has finished, then
// downloaded into takes/. While any is being made the service doesn't stop for being idle, and a
// take the service stopped in the middle of is picked up again at the next start.
import type { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { previewOrApply, type ImportResult } from "@axis2/data-exchange/server";
import { ART_STAGES, CardError, readCardDef, type CardDef } from "../shared/rules.ts";
import {
  CARD_SET_FORMAT,
  DEFAULT_STUDIO,
  MAX_WORKING,
  TAKES_KEPT,
  wrongShape,
  readCardSet,
  readPrompt,
  readSettings,
  type CardSet,
  type PromptDef,
  type StudioSettings,
  type Take,
} from "../shared/studio.ts";
import { CivitaiError, randomSeed, type Civitai, type PictureJob } from "./civitai.ts";
import { imageSize } from "./image-size.ts";
import { MAX_ART_BYTES, StoreError, sniffImage, type Store } from "./store.ts";

export interface StudioOptions {
  db: DatabaseSync;
  store: Store;
  takesFolder: string;
  /** null without a CivitAI key: the studio then edits cards and prompts but makes no pictures. */
  civitai: Civitai | null;
  now?: () => Date;
  log?: (line: string) => void;
}

interface TakeRow {
  id: number;
  card_id: string;
  stage: number;
  status: Take["status"];
  job: string;
  workflow: string | null;
  file: string | null;
  error: string | null;
  created_at: string;
  used_at: string | null;
}

/** A refusal in the card's or the prompt's own words, as a 400. */
const checked = <T>(work: () => T): T => {
  try {
    return work();
  } catch (err) {
    if (err instanceof CardError) throw new StoreError(400, err.message);
    throw err;
  }
};

export function createStudio({
  db,
  store,
  takesFolder,
  civitai,
  now = () => new Date(),
  log = console.log,
}: StudioOptions) {
  const takesDir = resolve(takesFolder);
  const at = () => now().toISOString();
  const { transaction } = store;
  /** Takes being made by this process, right now. */
  let running = 0;

  // ---- Settings ------------------------------------------------------------------------------

  function settings(): StudioSettings {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'studio_settings'").get() as
      { value: string } | undefined;
    return { ...DEFAULT_STUDIO, ...(row ? (JSON.parse(row.value) as Partial<StudioSettings>) : {}) };
  }

  function writeSettings(next: StudioSettings) {
    db.prepare(
      `INSERT INTO meta (key, value) VALUES ('studio_settings', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    ).run(JSON.stringify(next));
  }

  function setSettings(input: unknown): StudioSettings {
    const next = checked(() => readSettings(input, settings()));
    writeSettings(next);
    return next;
  }

  /** Looks up the checkpoint a CivitAI link or AIR names, and makes it the one pictures are made on. */
  async function chooseCheckpoint(link: unknown): Promise<StudioSettings> {
    if (typeof link !== "string" || !link.trim()) throw new StoreError(400, "Paste a checkpoint's CivitAI link or AIR");
    if (!civitai) throw new StoreError(409, "There is no CivitAI key, so the studio can't look checkpoints up");
    try {
      const found = await civitai.checkpoint(link);
      return setSettings({ model: found.air, modelName: found.name });
    } catch (err) {
      if (err instanceof CivitaiError) throw new StoreError(400, err.message);
      throw err;
    }
  }

  // ---- Prompts -------------------------------------------------------------------------------

  const noPrompts = (): (PromptDef | null)[] => Array<PromptDef | null>(ART_STAGES).fill(null);

  /** Every card's prompts, by card: base, +1, +2, null where there is none. */
  function allPrompts(): Record<string, (PromptDef | null)[]> {
    const rows = db
      .prepare("SELECT card_id, stage, title, note, prompt, negative FROM prompts")
      .all() as unknown as (PromptDef & {
      card_id: string;
      stage: number;
    })[];
    const out: Record<string, (PromptDef | null)[]> = {};
    for (const { card_id, stage, ...p } of rows) (out[card_id] ??= noPrompts())[stage] = p;
    return out;
  }

  function promptOf(card: string, stage: number): PromptDef | null {
    return (
      (db
        .prepare("SELECT title, note, prompt, negative FROM prompts WHERE card_id = ? AND stage = ?")
        .get(card, stage) as PromptDef | undefined) ?? null
    );
  }

  function checkStage(card: string, stage: number) {
    if (!store.cardExists(card)) throw new StoreError(404, "No such card");
    if (!Number.isInteger(stage) || stage < 0 || stage >= ART_STAGES) {
      throw new StoreError(400, "The stage is 0 (base), 1 (+1) or 2 (+2)");
    }
  }

  /** Writes a stage's prompt, or deletes it (null). Returns what changed. Run inside a transaction. */
  function writePrompt(
    card: string,
    stage: number,
    p: PromptDef | null,
  ): "added" | "changed" | "deleted" | "unchanged" {
    const old = promptOf(card, stage);
    if (!p) {
      if (!old) return "unchanged";
      db.prepare("DELETE FROM prompts WHERE card_id = ? AND stage = ?").run(card, stage);
      return "deleted";
    }
    if (old && JSON.stringify(old) === JSON.stringify(p)) return "unchanged";
    db.prepare(
      `INSERT INTO prompts (card_id, stage, title, note, prompt, negative, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (card_id, stage) DO UPDATE SET title = excluded.title, note = excluded.note,
         prompt = excluded.prompt, negative = excluded.negative, updated_at = excluded.updated_at`,
    ).run(card, stage, p.title, p.note, p.prompt, p.negative, at());
    return old ? "changed" : "added";
  }

  function setPrompt(card: string, stage: number, input: unknown): PromptDef | null {
    checkStage(card, stage);
    const p = input === null ? null : checked(() => readPrompt(input));
    transaction(() => writePrompt(card, stage, p));
    return p;
  }

  // ---- Cards ---------------------------------------------------------------------------------

  /** A new card, out of the game until an admin puts it in. */
  function createCard(input: unknown): CardDef {
    const def = checked(() => readCardDef(input));
    if (store.cardExists(def.id)) throw new StoreError(409, `There is already a card "${def.id}"`);
    transaction(() => store.writeCard(def, false));
    return def;
  }

  /** Changes a card's definition (never its id) and, when given, whether it is in the game. */
  function updateCard(id: string, input: unknown, inGame: unknown): CardDef {
    if (!store.cardExists(id)) throw new StoreError(404, "No such card");
    if (inGame !== undefined && typeof inGame !== "boolean") throw new StoreError(400, "inGame must be true or false");
    const def = checked(() => readCardDef(input));
    if (def.id !== id) throw new StoreError(400, "A card's id never changes: players' games name it");
    transaction(() => store.writeCard(def, inGame as boolean | undefined));
    return def;
  }

  // ---- Takes ---------------------------------------------------------------------------------

  // The browser keeps a take's picture for good, and SQLite gives the id of a take thrown away to the
  // next one, so the address also says when the take was made.
  const takeUrl = (r: TakeRow) => `/api/studio/takes/${r.id}/image?v=${Date.parse(r.created_at)}`;

  /** What a take's `job` holds: what CivitAI was asked for, or the name of the file uploaded. */
  const jobOf = (r: TakeRow) => JSON.parse(r.job) as Partial<PictureJob> & { uploaded?: string };

  const toTake = (r: TakeRow): Take => ({
    id: r.id,
    card: r.card_id,
    stage: r.stage,
    status: r.status,
    error: r.error,
    seed: jobOf(r).seed ?? null,
    uploaded: jobOf(r).uploaded ?? null,
    url: r.status === "done" ? takeUrl(r) : null,
    createdAt: r.created_at,
    usedAt: r.used_at,
  });

  const rowOf = (id: number) => db.prepare("SELECT * FROM takes WHERE id = ?").get(id) as TakeRow | undefined;

  /** Every take, newest first. */
  const listTakes = (): Take[] =>
    (db.prepare("SELECT * FROM takes ORDER BY id DESC").all() as unknown as TakeRow[]).map(toTake);

  const working = () =>
    (db.prepare("SELECT COUNT(*) AS n FROM takes WHERE status = 'working'").get() as { n: number }).n;

  /** What CivitAI is asked for: the stage's prompt, on the studio's checkpoint and settings. */
  function jobFor(card: string, stage: number): PictureJob {
    checkStage(card, stage);
    const s = settings();
    if (!s.model) throw new StoreError(409, "Choose the checkpoint first, in the studio's settings");
    const p = promptOf(card, stage);
    if (!p) throw new StoreError(409, "Write this picture's prompt first");
    return {
      model: s.model,
      prompt: p.prompt,
      negativePrompt: p.negative,
      width: s.width,
      height: s.height,
      steps: s.steps,
      cfgScale: s.cfg,
      sampleMethod: s.sampler,
      clipSkip: s.clipSkip,
      seed: randomSeed(),
    };
  }

  function needCivitai(): Civitai {
    if (!civitai) {
      throw new StoreError(
        409,
        "There is no CivitAI key: put it in /etc/axis2/jormungandr-civitai.key (see the README)",
      );
    }
    return civitai;
  }

  /** What a picture of this stage would cost, in Buzz (null when CivitAI doesn't say). */
  async function estimate(card: string, stage: number): Promise<number | null> {
    const api = needCivitai();
    const job = jobFor(card, stage);
    try {
      return await api.estimate(job);
    } catch (err) {
      if (err instanceof CivitaiError) throw new StoreError(502, err.message);
      throw err;
    }
  }

  /** Asks CivitAI for a new picture of a card's stage. It is made in the background. */
  function generate(card: string, stage: number): Take {
    const api = needCivitai();
    const job = jobFor(card, stage);
    if (working() >= MAX_WORKING) {
      throw new StoreError(429, `${MAX_WORKING} pictures are already being made: wait for one to finish`);
    }
    const { lastInsertRowid } = db
      .prepare("INSERT INTO takes (card_id, stage, status, job, created_at) VALUES (?, ?, 'working', ?, ?)")
      .run(card, stage, JSON.stringify(job), at());
    const id = Number(lastInsertRowid);
    void make(api, id, job, null);
    return toTake(rowOf(id)!);
  }

  /** Keeps an uploaded picture as a finished take of a card's stage, exactly as it was sent. */
  function uploadTake(card: string, stage: number, name: string, bytes: Uint8Array): Take {
    checkStage(card, stage);
    if (bytes.length > MAX_ART_BYTES) throw new StoreError(413, "The picture is larger than 20 MB");
    const kind = sniffImage(bytes.subarray(0, 16));
    if (!kind) throw new StoreError(415, "That isn't a JPEG, PNG or WebP picture");
    const size = imageSize(bytes);
    if (!size) throw new StoreError(415, "The picture is damaged: it doesn't say how large it is");
    const wrong = wrongShape(size.width, size.height);
    if (wrong) throw new StoreError(400, wrong);
    const id = transaction(() => {
      const time = at();
      const { lastInsertRowid } = db
        .prepare(
          "INSERT INTO takes (card_id, stage, status, job, created_at, finished_at) VALUES (?, ?, 'done', ?, ?, ?)",
        )
        .run(card, stage, JSON.stringify({ uploaded: name.slice(0, 200) }), time, time);
      const file = `take-${lastInsertRowid}.${kind.ext}`;
      mkdirSync(takesDir, { recursive: true, mode: 0o700 });
      writeFileSync(join(takesDir, file), bytes);
      db.prepare("UPDATE takes SET file = ? WHERE id = ?").run(file, lastInsertRowid);
      return Number(lastInsertRowid);
    });
    prune(card, stage);
    return toTake(rowOf(id)!);
  }

  /** Makes a take: asks for it (unless CivitAI already has it), waits for it, and keeps it. */
  async function make(api: Civitai, id: number, job: PictureJob, workflow: string | null) {
    running++;
    try {
      let first: Parameters<Civitai["finish"]>[0];
      if (workflow) first = workflow;
      else {
        first = await api.submit(job);
        db.prepare("UPDATE takes SET workflow = ? WHERE id = ?").run(first.id, id);
      }
      const bytes = await api.download(await api.finish(first));
      const kind = sniffImage(bytes.subarray(0, 16))!;
      const file = `take-${id}.${kind.ext}`;
      mkdirSync(takesDir, { recursive: true, mode: 0o700 });
      writeFileSync(join(takesDir, file), bytes);
      const row = rowOf(id);
      if (!row) {
        // Thrown away while it was being made.
        rmSync(join(takesDir, file), { force: true });
        return;
      }
      db.prepare("UPDATE takes SET status = 'done', file = ?, finished_at = ? WHERE id = ?").run(file, at(), id);
      prune(row.card_id, row.stage);
    } catch (err) {
      const message = err instanceof CivitaiError ? err.message : `Something went wrong: ${(err as Error).message}`;
      try {
        db.prepare("UPDATE takes SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(
          message,
          at(),
          id,
        );
      } catch {
        // The database closed under it (the service is stopping): the take is picked up at the next start.
      }
      if (!(err instanceof CivitaiError)) log(`Take ${id} failed: ${(err as Error).stack ?? String(err)}`);
    } finally {
      running--;
    }
  }

  /** Keeps the newest TAKES_KEPT finished takes of a card's stage; older ones go, files and all. */
  function prune(card: string, stage: number) {
    const old = db
      .prepare(
        `SELECT id, file FROM takes WHERE card_id = ? AND stage = ? AND status != 'working'
         ORDER BY id DESC LIMIT -1 OFFSET ?`,
      )
      .all(card, stage, TAKES_KEPT) as { id: number; file: string | null }[];
    for (const t of old) dropTake(t.id, t.file);
  }

  function dropTake(id: number, file: string | null) {
    db.prepare("DELETE FROM takes WHERE id = ?").run(id);
    if (file) rmSync(join(takesDir, file), { force: true });
  }

  /** At start-up: takes the last run stopped in the middle of are looked at again, or given up. */
  function resume(): number {
    const rows = db.prepare("SELECT * FROM takes WHERE status = 'working'").all() as unknown as TakeRow[];
    for (const r of rows) {
      if (civitai && r.workflow) void make(civitai, r.id, JSON.parse(r.job) as PictureJob, r.workflow);
      else {
        db.prepare("UPDATE takes SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(
          civitai ? "Jörmungandr stopped before CivitAI took it: make it again" : "There is no CivitAI key any more",
          at(),
          r.id,
        );
      }
    }
    return rows.length;
  }

  /** A finished take's file, for the studio to show. */
  function takeFile(id: number): { path: string; type: string } | null {
    const row = rowOf(id);
    if (!row?.file) return null;
    const path = join(takesDir, row.file);
    let head: Buffer;
    try {
      head = readFileSync(path).subarray(0, 16);
    } catch {
      return null;
    }
    const kind = sniffImage(head);
    return kind ? { path, type: kind.type } : null;
  }

  /** Makes a take the picture of its card's stage. Returns the picture's address. */
  function useTake(id: number): string {
    const row = rowOf(id);
    if (!row) throw new StoreError(404, "No such take");
    if (row.status !== "done" || !row.file) throw new StoreError(409, "That take isn't finished");
    const url = store.setArt(row.card_id, row.stage, readFileSync(join(takesDir, row.file)));
    db.prepare("UPDATE takes SET used_at = ? WHERE id = ?").run(at(), id);
    return url;
  }

  function removeTake(id: number): void {
    const row = rowOf(id);
    if (!row) throw new StoreError(404, "No such take");
    if (row.status === "working") throw new StoreError(409, "It is still being made: wait for it, then throw it away");
    dropTake(id, row.file);
  }

  // ---- Card sets -----------------------------------------------------------------------------

  /** Every card with its prompts, and the settings, as one file to keep, edit and import again. */
  function exportSet(): CardSet {
    const prompts = allPrompts();
    const { cards } = store.listCards();
    const { model, modelName, ...rest } = settings();
    return {
      format: CARD_SET_FORMAT,
      version: 1,
      settings: model ? { model, modelName, ...rest } : rest,
      cards: cards.map(({ retired, art: _art, ...def }) => ({
        ...def,
        inGame: !retired,
        prompts: prompts[def.id] ?? noPrompts(),
      })),
    };
  }

  /**
   * Brings in a card-set file: cards are matched by id, new ones added (out of the game unless the
   * file puts them in), existing ones changed; prompts likewise. Nothing is ever deleted. The
   * settings it carries replace the studio's.
   */
  function importSet(input: unknown, preview: boolean): ImportResult {
    const set = checked(() => readCardSet(input));
    const next = set.settings ? checked(() => readSettings(set.settings, settings())) : null;
    return previewOrApply(transaction, preview, () => {
      const counts = () => ({ added: 0, changed: 0, deleted: 0, unchanged: 0 });
      const summary = { cards: counts(), prompts: counts(), settings: counts() };
      for (const c of set.cards) {
        const { inGame, prompts, ...def } = c;
        summary.cards[store.writeCard(def, inGame)]++;
        for (const [stage, p] of (prompts ?? []).entries()) {
          if (p) summary.prompts[writePrompt(def.id, stage, p) as "added" | "changed" | "unchanged"]++;
        }
      }
      if (next) {
        const same = JSON.stringify(next) === JSON.stringify(settings());
        if (!same) writeSettings(next);
        summary.settings[same ? "unchanged" : "changed"]++;
      }
      return summary;
    });
  }

  return {
    hasKey: civitai !== null,
    settings,
    setSettings,
    chooseCheckpoint,
    allPrompts,
    setPrompt,
    createCard,
    updateCard,
    listTakes,
    estimate,
    generate,
    uploadTake,
    resume,
    takeFile,
    useTake,
    removeTake,
    exportSet,
    importSet,
    /** True while a picture is being made: the service doesn't stop for being idle then. */
    busy: () => running > 0,
  };
}

export type Studio = ReturnType<typeof createStudio>;
