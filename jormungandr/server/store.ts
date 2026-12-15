// Everything Jörmungandr keeps: the cards and their pictures, which every player shares, and each
// player's own game.
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DataFileError, dataFile, readDataFile, previewOrApply, type ImportResult } from "@axis2/data-exchange/server";
import { ART_STAGES, readCardDef, type CardDef, type CardView } from "../shared/rules.ts";
import { GameError, readGame, type Game } from "../shared/save.ts";
import { inTransaction } from "./db.ts";

export interface Save {
  revision: number;
  game: Game;
}

/** A refused save hands back the game saved in the meantime, or null when there is none. */
export type SaveResult = { ok: true; revision: number } | { ok: false; current: Save | null };

/** The largest picture kept, in bytes. */
export const MAX_ART_BYTES = 20 * 1024 * 1024;

/** The type and file ending of an image, from its first bytes; null for anything else. */
export function sniffImage(head: Uint8Array): { type: string; ext: string } | null {
  const ascii = (start: number, text: string) => [...text].every((c, i) => head[start + i] === c.charCodeAt(0));
  if (head[0] === 0x89 && ascii(1, "PNG\r\n\x1a\n")) return { type: "image/png", ext: "png" };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return { type: "image/webp", ext: "webp" };
  return null;
}

/** A refusal to show the user, with its HTTP status. */
export class StoreError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createStore(db: DatabaseSync, artFolder: string, now: () => Date = () => new Date()) {
  const artDir = resolve(artFolder);
  const transaction = inTransaction(db);
  const at = () => now().toISOString();

  const meta = (key: string): string | null =>
    (db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
  const setMeta = (key: string, value: string) =>
    db
      .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .run(key, value);

  /** The cards' version: goes up whenever a card or picture changes, so open pages reload them. */
  const cardsVersion = () => Number(meta("cards_version") ?? 0);
  const bumpCards = () => setMeta("cards_version", String(cardsVersion() + 1));

  // ---- Cards ---------------------------------------------------------------------------------

  /** Writes `cards` into an empty database, in their order. Does nothing once there are cards. */
  function seedIfEmpty(cards: readonly CardDef[]): number {
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM cards").get() as { n: number };
    if (n > 0) return 0;
    transaction(() => {
      const insert = db.prepare("INSERT INTO cards (id, position, def, updated_at) VALUES (?, ?, ?, ?)");
      cards.forEach((c, i) => insert.run(c.id, i, JSON.stringify(readCardDef(c, `starter[${i}]`)), at()));
      bumpCards();
    });
    return cards.length;
  }

  const artUrl = (card: string, stage: number, hash: string) => `/api/art/${card}/${stage}?v=${hash}`;

  /** Every card, retired ones included, in the album's order, with its pictures. */
  function listCards(): { version: number; cards: CardView[] } {
    const rows = db.prepare("SELECT id, def, retired FROM cards ORDER BY position, id").all() as {
      id: string;
      def: string;
      retired: number;
    }[];
    const art = db.prepare("SELECT card_id, stage, hash FROM art").all() as {
      card_id: string;
      stage: number;
      hash: string;
    }[];
    const byCard = new Map<string, (string | null)[]>();
    for (const a of art) {
      const list = byCard.get(a.card_id) ?? Array<string | null>(ART_STAGES).fill(null);
      list[a.stage] = artUrl(a.card_id, a.stage, a.hash);
      byCard.set(a.card_id, list);
    }
    return {
      version: cardsVersion(),
      cards: rows.map((r) => ({
        ...(JSON.parse(r.def) as CardDef),
        retired: r.retired === 1,
        art: byCard.get(r.id) ?? Array<string | null>(ART_STAGES).fill(null),
      })),
    };
  }

  const cardExists = (id: string) => !!db.prepare("SELECT 1 FROM cards WHERE id = ?").get(id);

  /** A card's definition and whether it is in the game, or null. */
  function cardOf(id: string): { def: CardDef; inGame: boolean } | null {
    const row = db.prepare("SELECT def, retired FROM cards WHERE id = ?").get(id) as
      { def: string; retired: number } | undefined;
    return row ? { def: JSON.parse(row.def) as CardDef, inGame: row.retired === 0 } : null;
  }

  /**
   * Writes a card: a new one goes last, out of the game unless `inGame` says otherwise; an existing
   * one keeps its place, and its state unless `inGame` is given. Returns whether anything changed.
   * The caller checks the definition (readCardDef) and runs it in a transaction with whatever else
   * it changes.
   */
  function writeCard(def: CardDef, inGame?: boolean): "added" | "changed" | "unchanged" {
    const old = cardOf(def.id);
    const json = JSON.stringify(def);
    if (!old) {
      const { p } = db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM cards").get() as { p: number };
      db.prepare("INSERT INTO cards (id, position, def, retired, updated_at) VALUES (?, ?, ?, ?, ?)").run(
        def.id,
        p,
        json,
        inGame ? 0 : 1,
        at(),
      );
      bumpCards();
      return "added";
    }
    const playing = inGame ?? old.inGame;
    if (JSON.stringify(old.def) === json && playing === old.inGame) return "unchanged";
    db.prepare("UPDATE cards SET def = ?, retired = ?, updated_at = ? WHERE id = ?").run(
      json,
      playing ? 0 : 1,
      at(),
      def.id,
    );
    bumpCards();
    return "changed";
  }

  // ---- Pictures ------------------------------------------------------------------------------

  /** The picture of a card's stage: its file and type, and the hash its address carries. */
  function artOf(card: string, stage: number): { path: string; type: string; hash: string } | null {
    const row = db.prepare("SELECT file, type, hash FROM art WHERE card_id = ? AND stage = ?").get(card, stage) as
      { file: string; type: string; hash: string } | undefined;
    return row ? { path: join(artDir, row.file), type: row.type, hash: row.hash } : null;
  }

  function checkStage(card: string, stage: number) {
    if (!cardExists(card)) throw new StoreError(404, "No such card");
    if (!Number.isInteger(stage) || stage < 0 || stage >= ART_STAGES) {
      throw new StoreError(400, "The stage is 0 (base), 1 (+1) or 2 (+2)");
    }
  }

  /** Makes `bytes` the picture of a card's stage, replacing the one it had. Returns its address. */
  function setArt(card: string, stage: number, bytes: Uint8Array): string {
    checkStage(card, stage);
    if (bytes.length === 0) throw new StoreError(400, "The picture is empty");
    if (bytes.length > MAX_ART_BYTES) throw new StoreError(413, "The picture is larger than 20 MB");
    const kind = sniffImage(bytes.subarray(0, 16));
    if (!kind) throw new StoreError(415, "That isn't a JPEG, PNG or WebP picture");
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    const file = `${card}-${stage}-${hash}.${kind.ext}`;
    mkdirSync(artDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(artDir, file), bytes);
    const old = artOf(card, stage);
    transaction(() => {
      db.prepare(
        `INSERT INTO art (card_id, stage, file, type, hash, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (card_id, stage) DO UPDATE SET file = excluded.file, type = excluded.type,
           hash = excluded.hash, updated_at = excluded.updated_at`,
      ).run(card, stage, file, kind.type, hash, at());
      bumpCards();
    });
    if (old && old.path !== join(artDir, file)) rmSync(old.path, { force: true });
    return artUrl(card, stage, hash);
  }

  /** Takes a card's stage back to the drawn placeholder (or the stage below's picture). */
  function removeArt(card: string, stage: number): boolean {
    checkStage(card, stage);
    const old = artOf(card, stage);
    if (!old) return false;
    transaction(() => {
      db.prepare("DELETE FROM art WHERE card_id = ? AND stage = ?").run(card, stage);
      bumpCards();
    });
    rmSync(old.path, { force: true });
    return true;
  }

  // ---- Games ---------------------------------------------------------------------------------

  function load(owner: string): Save | null {
    const row = db.prepare("SELECT revision, game FROM saves WHERE owner = ?").get(owner) as
      { revision: number; game: string } | undefined;
    return row ? { revision: row.revision, game: JSON.parse(row.game) as Game } : null;
  }

  /**
   * Saves the game if `baseRevision` is the revision the page loaded or last saved (0 for a first
   * save). Otherwise another tab or device saved in between, or an import replaced the game, and
   * the newer game (or none) is handed back instead of being overwritten.
   */
  function save(owner: string, baseRevision: number, game: Game): SaveResult {
    return transaction(() => {
      const current = load(owner);
      if ((current?.revision ?? 0) !== baseRevision) return { ok: false, current };
      const revision = baseRevision + 1;
      db.prepare(
        `INSERT INTO saves (owner, revision, game, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (owner) DO UPDATE SET revision = excluded.revision, game = excluded.game,
           updated_at = excluded.updated_at`,
      ).run(owner, revision, JSON.stringify(game), at());
      return { ok: true, revision };
    });
  }

  // ---- Your data -----------------------------------------------------------------------------

  /** The player's game as a data file; `game` is null before their first visit. */
  const exportData = (owner: string) => dataFile("jormungandr", { game: load(owner)?.game ?? null });

  /**
   * Replaces the player's game with the file's: `game` is a whole game, or null to start over at
   * the next visit. Open pages find their game replaced at their next save, and reload.
   */
  function importData(owner: string, input: unknown, preview: boolean): ImportResult {
    const file = readDataFile(input, "jormungandr");
    if (!("game" in file)) throw new DataFileError("game", "is missing: give a game, or null to start over");
    let game: Game | null = null;
    if (file.game !== null) {
      try {
        game = readGame(file.game, "game", cardExists);
      } catch (err) {
        if (err instanceof GameError) throw new DataFileError(err.where, err.message.slice(err.where.length + 2));
        throw err;
      }
    }
    return previewOrApply(transaction, preview, () => {
      const current = load(owner);
      const counts = { added: 0, changed: 0, deleted: 0, unchanged: 0 };
      if (!current && !game) return { games: counts };
      if (current && game && JSON.stringify(current.game) === JSON.stringify(game)) {
        counts.unchanged = 1;
        return { games: counts };
      }
      if (!game) {
        db.prepare("DELETE FROM saves WHERE owner = ?").run(owner);
        counts.deleted = 1;
        return { games: counts };
      }
      db.prepare(
        `INSERT INTO saves (owner, revision, game, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (owner) DO UPDATE SET revision = excluded.revision, game = excluded.game,
           updated_at = excluded.updated_at`,
      ).run(owner, (current?.revision ?? 0) + 1, JSON.stringify(game), at());
      if (current) counts.changed = 1;
      else counts.added = 1;
      return { games: counts };
    });
  }

  // ---- Deleted users -------------------------------------------------------------------------

  const lastDeletedSeq = () => Number(meta("deleted_seq") ?? 0);

  /** Deletes the games of users deleted in Heimdall, and saves `seq`, in one step. */
  function forgetOwners(ids: readonly string[], seq: number): number {
    return transaction(() => {
      let n = 0;
      const del = db.prepare("DELETE FROM saves WHERE owner = ?");
      for (const id of ids) n += Number(del.run(id).changes);
      setMeta("deleted_seq", String(seq));
      return n;
    });
  }

  return {
    seedIfEmpty,
    listCards,
    cardExists,
    cardOf,
    writeCard,
    transaction,
    artOf,
    setArt,
    removeArt,
    load,
    save,
    exportData,
    importData,
    lastDeletedSeq,
    forgetOwners,
  };
}

export type Store = ReturnType<typeof createStore>;

export { GameError };
