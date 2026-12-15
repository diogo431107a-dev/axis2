// Your data: every board of a user as one JSON file (GET /api/data), and that file taken back in
// place of their boards (PUT /api/data). The rules are @axis2/data-exchange's: an item with one of
// the user's ids is overwritten, an item without an id is added, and what the file leaves out is
// deleted. Order in the file is the order on the screen. Field checks are the store's own.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  dataFile,
  mirror,
  previewOrApply,
  readDataFile,
  readId,
  readList,
  readObject,
  type DataFileHeader,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { LIMITS, type Color } from "../shared/protocol.ts";
import { freshRanks } from "./ranks.ts";
import {
  StoreError,
  boardName,
  cardTitle,
  color,
  description,
  dueDate,
  itemText,
  labelName,
  listName,
  nameKey,
} from "./store.ts";

export interface ValkyrieFile extends DataFileHeader {
  boards: DataBoard[];
}

export interface DataBoard {
  id: string;
  name: string;
  color: Color;
  labels: { id: string; name: string; color: Color }[];
  lists: { id: string; name: string; cards: DataCard[] }[];
  createdAt: string;
  updatedAt: string;
}

export interface DataCard {
  id: string;
  title: string;
  description: string;
  dueDate: string | null;
  /** Ids of labels of the card's board. A label can also be given by its name, or a nameless one by its colour. */
  labels: string[];
  items: { id: string; text: string; done: boolean }[];
  createdAt: string;
  updatedAt: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isUuid = (id: string) => UUID.test(id);

/** A store check, its error moved to `where`. */
function at<T>(where: string, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof StoreError) throw new DataFileError(where, err.message);
    throw err;
  }
}

// What the file says, read and checked. `parent` names the container: a saved id, or "new:<where>"
// for a container that has no id yet, which never matches a saved one.
interface InBoard extends Incoming {
  name: string;
  color: Color;
  index: number;
}
interface InList extends Incoming {
  board: InBoard;
  name: string;
  index: number;
}
interface InLabel extends Incoming {
  board: InBoard;
  name: string;
  color: Color;
  index: number;
}
interface InCard extends Incoming {
  list: InList;
  title: string;
  description: string;
  dueDate: string | null;
  labels: InLabel[];
  index: number;
}
interface InItem extends Incoming {
  card: InCard;
  text: string;
  done: boolean;
  index: number;
}

const keyOf = (item: Incoming) => item.id ?? `new:${item.where}`;

function readFile(input: unknown) {
  const file = readDataFile(input, "valkyrie");
  const boards: InBoard[] = [];
  const lists: InList[] = [];
  const labels: InLabel[] = [];
  const cards: InCard[] = [];
  const items: InItem[] = [];
  const names = new Map<string, string>();
  readList(file.boards, "boards", { max: LIMITS.boards }).forEach((value, b) => {
    const where = `boards[${b}]`;
    const o = readObject(value, where);
    const board: InBoard = {
      where,
      id: readId(o.id, `${where}.id`, isUuid),
      name: at(`${where}.name`, () => boardName(o.name)),
      color: at(`${where}.color`, () => color(o.color)),
      index: b,
    };
    const clash = names.get(nameKey(board.name));
    if (clash)
      throw new DataFileError(`${where}.name`, `${clash} is also called ${board.name}; board names must differ`);
    names.set(nameKey(board.name), where);
    boards.push(board);

    const boardLabels = readList(o.labels, `${where}.labels`, { max: LIMITS.labels, optional: true }).map(
      (value, i): InLabel => {
        const lw = `${where}.labels[${i}]`;
        const l = readObject(value, lw);
        return {
          where: lw,
          id: readId(l.id, `${lw}.id`, isUuid),
          board,
          name: at(`${lw}.name`, () => labelName(l.name)),
          color: at(`${lw}.color`, () => color(l.color)),
          index: i,
        };
      },
    );
    labels.push(...boardLabels);
    /**
     * A card's label: an id of one of this board's labels, else the name of exactly one of them,
     * else the colour of exactly one of those that have no name (a label can be just a colour).
     */
    const labelOf = (ref: unknown, rw: string): InLabel => {
      if (typeof ref !== "string") throw new DataFileError(rw, "must be a label's id, name or colour");
      const byId = boardLabels.find((l) => l.id === ref);
      if (byId) return byId;
      let found = boardLabels.filter((l) => l.name !== "" && nameKey(l.name) === nameKey(ref));
      if (found.length === 0) found = boardLabels.filter((l) => l.name === "" && l.color === ref);
      if (found.length === 1) return found[0]!;
      throw new DataFileError(
        rw,
        found.length > 1 ? `${ref} fits more than one label of this board` : "isn't a label of this card's board",
      );
    };

    let boardCards = 0;
    readList(o.lists, `${where}.lists`, { max: LIMITS.lists, optional: true }).forEach((value, li) => {
      const lw = `${where}.lists[${li}]`;
      const l = readObject(value, lw);
      const list: InList = {
        where: lw,
        id: readId(l.id, `${lw}.id`, isUuid),
        board,
        name: at(`${lw}.name`, () => listName(l.name)),
        index: li,
      };
      lists.push(list);
      const listCards = readList(l.cards, `${lw}.cards`, { optional: true });
      boardCards += listCards.length;
      if (boardCards > LIMITS.boardCards)
        throw new DataFileError(`${where}`, `at most ${LIMITS.boardCards} cards on a board`);
      listCards.forEach((value, ci) => {
        const cw = `${lw}.cards[${ci}]`;
        const c = readObject(value, cw);
        const refs = readList(c.labels, `${cw}.labels`, { optional: true });
        const card: InCard = {
          where: cw,
          id: readId(c.id, `${cw}.id`, isUuid),
          list,
          title: at(`${cw}.title`, () => cardTitle(c.title)),
          description: at(`${cw}.description`, () => description(c.description)),
          dueDate: at(`${cw}.dueDate`, () => dueDate(c.dueDate)),
          labels: [...new Set(refs.map((ref, i) => labelOf(ref, `${cw}.labels[${i}]`)))],
          index: ci,
        };
        cards.push(card);
        readList(c.items, `${cw}.items`, { max: LIMITS.items, optional: true }).forEach((value, ii) => {
          const iw = `${cw}.items[${ii}]`;
          const it = readObject(value, iw);
          if (it.done !== undefined && typeof it.done !== "boolean")
            throw new DataFileError(`${iw}.done`, "must be true or false");
          items.push({
            where: iw,
            id: readId(it.id, `${iw}.id`, isUuid),
            card,
            text: at(`${iw}.text`, () => itemText(it.text)),
            done: it.done === true,
            index: ii,
          });
        });
      });
    });
  });
  if (cards.length > LIMITS.cards) throw new DataFileError("boards", `at most ${LIMITS.cards} cards in all`);
  return { boards, lists, labels, cards, items };
}

interface Saved {
  boards: Map<string, { name: string; color: Color; index: number }>;
  lists: Map<string, { parent: string; name: string; index: number }>;
  labels: Map<string, { parent: string; name: string; color: Color; index: number }>;
  cards: Map<
    string,
    { parent: string; title: string; description: string; dueDate: string | null; labels: string; index: number }
  >;
  items: Map<string, { parent: string; text: string; done: boolean; index: number }>;
}

/** Positions among siblings, from rows already sorted by parent and rank. */
function indexed<R extends { id: string }>(rows: R[], parentOf: (r: R) => string) {
  const next = new Map<string, number>();
  return rows.map((r) => {
    const parent = parentOf(r);
    const index = next.get(parent) ?? 0;
    next.set(parent, index + 1);
    return { row: r, parent, index };
  });
}

/**
 * Each item's place among its siblings that are kept on both sides (saved, and in the file), so
 * adding or deleting one doesn't count the ones after it as moved. Compared by `same`.
 */
function keptPlaces<S extends { index: number; parent?: string }, I extends Incoming & { index: number }>(
  saved: ReadonlyMap<string, S>,
  incoming: readonly I[],
  parentOf: (item: I) => string,
): (item: I) => boolean {
  const inFile = new Set(incoming.map((i) => i.id).filter((id) => id !== null));
  const savedPlace = new Map<string, number>();
  const groups = new Map<string, [string, S][]>();
  for (const entry of saved) {
    if (!inFile.has(entry[0])) continue;
    const key = entry[1].parent ?? "";
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a[1].index - b[1].index).forEach(([id], i) => savedPlace.set(id, i));
  }
  const filePlace = new Map<I, number>();
  const fileGroups = new Map<string, I[]>();
  for (const item of incoming) {
    if (item.id === null || !saved.has(item.id)) continue;
    const key = parentOf(item);
    fileGroups.set(key, [...(fileGroups.get(key) ?? []), item]);
  }
  for (const group of fileGroups.values()) {
    group.sort((a, b) => a.index - b.index).forEach((item, i) => filePlace.set(item, i));
  }
  return (item) => item.id !== null && savedPlace.get(item.id) === filePlace.get(item);
}

export function createDataExchange(db: DatabaseSync) {
  const q = (sql: string) => db.prepare(sql);
  const boardRows = q("SELECT * FROM boards WHERE owner = ? ORDER BY rank, id");
  const listRows = q("SELECT * FROM lists WHERE owner = ? ORDER BY board_id, rank, id");
  const labelRows = q("SELECT * FROM labels WHERE owner = ? ORDER BY board_id, rank, id");
  const cardRows = q("SELECT * FROM cards WHERE owner = ? ORDER BY list_id, rank, id");
  const itemRows = q("SELECT * FROM checklist_items WHERE owner = ? ORDER BY card_id, rank, id");
  const cardLabelRows = q(
    "SELECT cl.card_id, cl.label_id FROM card_labels cl JOIN cards c ON c.id = cl.card_id WHERE c.owner = ? ORDER BY cl.label_id",
  );
  const used = {
    boards: q("SELECT 1 FROM boards WHERE id = ?"),
    lists: q("SELECT 1 FROM lists WHERE id = ?"),
    labels: q("SELECT 1 FROM labels WHERE id = ?"),
    cards: q("SELECT 1 FROM cards WHERE id = ?"),
    items: q("SELECT 1 FROM checklist_items WHERE id = ?"),
  };
  const nextRev = q("UPDATE meta SET value = value + 1 WHERE key = 'rev' RETURNING value");
  const insertBoard = q(
    "INSERT INTO boards (id, owner, name, color, rank, created_at, updated_at) VALUES (?, ?, ?, ?, '', ?, ?)",
  );
  const updateBoard = q("UPDATE boards SET name = ?, color = ?, updated_at = ? WHERE id = ?");
  const rankBoard = q("UPDATE boards SET rank = ? WHERE id = ?");
  const deleteBoard = q("DELETE FROM boards WHERE id = ? AND owner = ?");
  const insertList = q(
    "INSERT INTO lists (id, owner, board_id, name, rank, created_at, updated_at) VALUES (?, ?, ?, ?, '', ?, ?)",
  );
  const updateList = q("UPDATE lists SET board_id = ?, name = ?, updated_at = ? WHERE id = ?");
  const rankList = q("UPDATE lists SET rank = ? WHERE id = ?");
  const deleteList = q("DELETE FROM lists WHERE id = ? AND owner = ?");
  const insertLabel = q("INSERT INTO labels (id, owner, board_id, name, color, rank) VALUES (?, ?, ?, ?, ?, '')");
  const updateLabel = q("UPDATE labels SET board_id = ?, name = ?, color = ? WHERE id = ?");
  const rankLabel = q("UPDATE labels SET rank = ? WHERE id = ?");
  const deleteLabel = q("DELETE FROM labels WHERE id = ? AND owner = ?");
  const insertCard = q(
    `INSERT INTO cards (id, owner, board_id, list_id, rank, title, description, due_date, rev, created_at, updated_at)
     VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)`,
  );
  const updateCard = q(
    "UPDATE cards SET board_id = ?, list_id = ?, title = ?, description = ?, due_date = ?, rev = ?, updated_at = ? WHERE id = ?",
  );
  const rankCard = q("UPDATE cards SET rank = ? WHERE id = ?");
  const deleteCard = q("DELETE FROM cards WHERE id = ? AND owner = ?");
  const clearCardLabels = q("DELETE FROM card_labels WHERE card_id = ?");
  const insertCardLabel = q("INSERT OR IGNORE INTO card_labels (card_id, label_id) VALUES (?, ?)");
  const insertItem = q("INSERT INTO checklist_items (id, owner, card_id, text, done, rank) VALUES (?, ?, ?, ?, ?, '')");
  const updateItem = q("UPDATE checklist_items SET card_id = ?, text = ?, done = ? WHERE id = ?");
  const rankItem = q("UPDATE checklist_items SET rank = ? WHERE id = ?");
  const deleteItem = q("DELETE FROM checklist_items WHERE id = ? AND owner = ?");

  type Row = Record<string, string | number | null>;
  const all = (stmt: ReturnType<typeof q>, owner: string) => stmt.all(owner) as Row[];

  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  /** Every board of the owner, in the order shown, with everything on it. */
  function exportData(owner: string): ValkyrieFile {
    const byParent = <R extends Row>(rows: R[], key: string) => {
      const map = new Map<string, R[]>();
      for (const r of rows) {
        const k = String(r[key]);
        map.set(k, [...(map.get(k) ?? []), r]);
      }
      return map;
    };
    const lists = byParent(all(listRows, owner), "board_id");
    const labels = byParent(all(labelRows, owner), "board_id");
    const cards = byParent(all(cardRows, owner), "list_id");
    const items = byParent(all(itemRows, owner), "card_id");
    const cardLabels = byParent(all(cardLabelRows, owner), "card_id");
    return dataFile("valkyrie", {
      boards: all(boardRows, owner).map((b): DataBoard => {
        const boardLabels = labels.get(String(b.id)) ?? [];
        const order = new Map(boardLabels.map((l, i) => [String(l.id), i]));
        return {
          id: String(b.id),
          name: String(b.name),
          color: b.color as Color,
          labels: boardLabels.map((l) => ({ id: String(l.id), name: String(l.name), color: l.color as Color })),
          lists: (lists.get(String(b.id)) ?? []).map((l) => ({
            id: String(l.id),
            name: String(l.name),
            cards: (cards.get(String(l.id)) ?? []).map((c): DataCard => ({
              id: String(c.id),
              title: String(c.title),
              description: String(c.description),
              dueDate: c.due_date === null ? null : String(c.due_date),
              labels: (cardLabels.get(String(c.id)) ?? [])
                .map((cl) => String(cl.label_id))
                .sort((x, y) => order.get(x)! - order.get(y)!),
              items: (items.get(String(c.id)) ?? []).map((i) => ({
                id: String(i.id),
                text: String(i.text),
                done: i.done === 1,
              })),
              createdAt: String(c.created_at),
              updatedAt: String(c.updated_at),
            })),
          })),
          createdAt: String(b.created_at),
          updatedAt: String(b.updated_at),
        };
      }),
    });
  }

  function saved(owner: string): Saved {
    const labelsOf = new Map<string, string[]>();
    for (const r of all(cardLabelRows, owner)) {
      labelsOf.set(String(r.card_id), [...(labelsOf.get(String(r.card_id)) ?? []), String(r.label_id)]);
    }
    return {
      boards: new Map(
        all(boardRows, owner).map((r, index) => [
          String(r.id),
          { name: String(r.name), color: r.color as Color, index },
        ]),
      ),
      lists: new Map(
        indexed(all(listRows, owner) as (Row & { id: string })[], (r) => String(r.board_id)).map(
          ({ row, parent, index }) => [row.id, { parent, name: String(row.name), index }],
        ),
      ),
      labels: new Map(
        indexed(all(labelRows, owner) as (Row & { id: string })[], (r) => String(r.board_id)).map(
          ({ row, parent, index }) => [row.id, { parent, name: String(row.name), color: row.color as Color, index }],
        ),
      ),
      cards: new Map(
        indexed(all(cardRows, owner) as (Row & { id: string })[], (r) => String(r.list_id)).map(
          ({ row, parent, index }) => [
            row.id,
            {
              parent,
              title: String(row.title),
              description: String(row.description),
              dueDate: row.due_date === null ? null : String(row.due_date),
              labels: (labelsOf.get(row.id) ?? []).sort().join(","),
              index,
            },
          ],
        ),
      ),
      items: new Map(
        indexed(all(itemRows, owner) as (Row & { id: string })[], (r) => String(r.card_id)).map(
          ({ row, parent, index }) => [row.id, { parent, text: String(row.text), done: row.done === 1, index }],
        ),
      ),
    };
  }

  /** Replaces the owner's boards with the file's, or counts what that would do. */
  function importData(owner: string, input: unknown, preview: boolean): ImportResult {
    const file = readFile(input);
    return previewOrApply(transaction, preview, () => {
      const was = saved(owner);
      const isUsed = (stmt: ReturnType<typeof q>) => (id: string) => stmt.get(id) !== undefined;
      const place = {
        boards: keptPlaces(was.boards, file.boards, () => ""),
        lists: keptPlaces(was.lists, file.lists, (l) => keyOf(l.board)),
        labels: keptPlaces(was.labels, file.labels, (l) => keyOf(l.board)),
        cards: keptPlaces(was.cards, file.cards, (c) => keyOf(c.list)),
        items: keptPlaces(was.items, file.items, (i) => keyOf(i.card)),
      };
      const boards = mirror({
        existing: was.boards,
        incoming: file.boards,
        same: (s, b) => s.name === b.name && s.color === b.color && place.boards(b),
        usedElsewhere: isUsed(used.boards),
      });
      const lists = mirror({
        existing: was.lists,
        incoming: file.lists,
        same: (s, l) => s.parent === keyOf(l.board) && s.name === l.name && place.lists(l),
        usedElsewhere: isUsed(used.lists),
      });
      const labels = mirror({
        existing: was.labels,
        incoming: file.labels,
        same: (s, l) => s.parent === keyOf(l.board) && s.name === l.name && s.color === l.color && place.labels(l),
        usedElsewhere: isUsed(used.labels),
      });
      const cards = mirror({
        existing: was.cards,
        incoming: file.cards,
        same: (s, c) =>
          s.parent === keyOf(c.list) &&
          s.title === c.title &&
          s.description === c.description &&
          s.dueDate === c.dueDate &&
          s.labels === c.labels.map(keyOf).sort().join(",") &&
          place.cards(c),
        usedElsewhere: isUsed(used.cards),
      });
      const items = mirror({
        existing: was.items,
        incoming: file.items,
        same: (s, i) => s.parent === keyOf(i.card) && s.text === i.text && s.done === i.done && place.items(i),
        usedElsewhere: isUsed(used.items),
      });

      // The id each item has in the database once written: its own, or a new one.
      const ids = new Map<Incoming, string>();
      const idOf = (item: Incoming) => {
        let id = ids.get(item);
        if (!id) {
          id = item.id ?? randomUUID();
          ids.set(item, id);
        }
        return id;
      };
      const now = new Date().toISOString();
      const newRev = () => (nextRev.get() as { value: number }).value;

      // Adds and changes first, parents before children, so a list moved off a board that
      // goes is moved before that board is deleted.
      for (const b of boards.add) insertBoard.run(idOf(b), owner, b.name, b.color, now, now);
      for (const { item: b } of boards.change) updateBoard.run(b.name, b.color, now, b.id);
      for (const l of labels.add) insertLabel.run(idOf(l), owner, idOf(l.board), l.name, l.color);
      for (const { item: l } of labels.change) updateLabel.run(idOf(l.board), l.name, l.color, l.id);
      for (const l of lists.add) insertList.run(idOf(l), owner, idOf(l.board), l.name, now, now);
      for (const { item: l } of lists.change) updateList.run(idOf(l.board), l.name, now, l.id);
      const writeLabels = (c: InCard) => {
        clearCardLabels.run(idOf(c));
        for (const l of c.labels) insertCardLabel.run(idOf(c), idOf(l));
      };
      for (const c of cards.add) {
        insertCard.run(
          idOf(c),
          owner,
          idOf(c.list.board),
          idOf(c.list),
          c.title,
          c.description,
          c.dueDate,
          newRev(),
          now,
          now,
        );
        writeLabels(c);
      }
      for (const { item: c } of cards.change) {
        updateCard.run(idOf(c.list.board), idOf(c.list), c.title, c.description, c.dueDate, newRev(), now, c.id);
        writeLabels(c);
      }
      for (const i of items.add) insertItem.run(idOf(i), owner, idOf(i.card), i.text, i.done ? 1 : 0);
      for (const { item: i } of items.change) updateItem.run(idOf(i.card), i.text, i.done ? 1 : 0, i.id);

      for (const id of items.remove) deleteItem.run(id, owner);
      for (const id of cards.remove) deleteCard.run(id, owner);
      for (const id of labels.remove) deleteLabel.run(id, owner);
      for (const id of lists.remove) deleteList.run(id, owner);
      for (const id of boards.remove) deleteBoard.run(id, owner);

      // Order: every container's children get fresh ranks in the file's order.
      const rank = <T extends Incoming>(rows: T[], parentOf: (r: T) => unknown, set: ReturnType<typeof q>) => {
        const groups = new Map<unknown, T[]>();
        for (const r of rows) groups.set(parentOf(r), [...(groups.get(parentOf(r)) ?? []), r]);
        for (const group of groups.values()) {
          const ranks = freshRanks(group.length);
          group.forEach((r, n) => set.run(ranks[n]!, idOf(r)));
        }
      };
      rank(file.boards, () => owner, rankBoard);
      rank(file.lists, (l) => l.board, rankList);
      rank(file.labels, (l) => l.board, rankLabel);
      rank(file.cards, (c) => c.list, rankCard);
      rank(file.items, (i) => i.card, rankItem);

      return {
        boards: boards.counts,
        lists: lists.counts,
        labels: labels.counts,
        cards: cards.counts,
        items: items.counts,
      };
    });
  }

  return { exportData, importData };
}
