// Your data: the user's whole outline, and the files uploaded into it, as one JSON file; and such
// a file imported back in their place (see packages/data-exchange). Bullets nest: each has its
// `children`. The file is the truth: bullets with one of the user's ids are overwritten and moved
// where the file puts them, bullets without an id are added, and bullets the file leaves out go
// to the recycle bin (deleted, kept 30 days), like a delete in the page. Files can be renamed, or
// deleted by leaving them out, but not added: their bytes aren't in the file.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { generateNKeysBetween } from "fractional-indexing";
import {
  DataFileError,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readDataFile,
  readId,
  readList,
  readObject,
  readText,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { LIMITS, compareSiblings, isUuid, parseOp, type NodeFields } from "../shared/protocol.ts";
import type { Tree } from "./tree.ts";

/** How many bullets one file may hold, and how deep they may nest. */
export const IMPORT_LIMITS = { bullets: 500_000, depth: 1_000 } as const;

export interface DataBullet extends NodeFields {
  id: string;
  createdAt: string;
  updatedAt: string;
  children: DataBullet[];
}

export interface DataFileEntry {
  id: string;
  name: string;
  type: string;
  size: number;
  createdAt: string;
}

export interface YggdrasilFile {
  format: string;
  version: number;
  exportedAt: string;
  bullets: DataBullet[];
  files: DataFileEntry[];
}

/** What a committed import changed, for the server to tell pages and remove files' bytes. */
export interface Applied {
  rev: number;
  /** Whose pages must load the tree again. */
  notify: string[];
  /** Files deleted, whose bytes are to go too. */
  removedFiles: string[];
}

interface NodeRow {
  id: string;
  parent_id: string | null;
  rank: string;
  content: string;
  note: string;
  completed_at: string | null;
  collapsed: number;
  starred: number;
  created_at: string;
  updated_at: string;
}

/** A saved bullet, where it is: its parent and its place among its siblings. */
interface Saved {
  row: NodeRow;
  index: number;
}

interface InBullet extends Incoming {
  /** The id it will have: its own, or a new one when the file gave none. */
  key: string;
  parent: string | null;
  fields: NodeFields;
}

interface InFile extends Incoming {
  name: string;
}

const ROOT = "";
const nodeFields = (r: NodeRow): NodeFields => ({
  content: r.content,
  note: r.note,
  completedAt: r.completed_at,
  collapsed: r.collapsed === 1,
  starred: r.starred === 1,
});
const sameFields = (a: NodeFields, b: NodeFields) =>
  a.content === b.content &&
  a.note === b.note &&
  a.completedAt === b.completedAt &&
  a.collapsed === b.collapsed &&
  a.starred === b.starred;

/** A file name as an upload gets it: no control characters or slashes, 1 to 255 characters. */
function fileName(value: unknown, where: string): string {
  const name = readText(value, where, { max: LIMITS.fileNameChars });
  // oxlint-disable-next-line no-control-regex -- control characters are what it refuses
  if (/[\u0000-\u001f\u007f/\\]/.test(name)) throw new DataFileError(where, "can't hold slashes or control characters");
  return name;
}

export function createDataExchange(db: DatabaseSync, tree: Tree) {
  const { transaction, newRev, audienceOf, syncRefs } = tree.forImport;
  const COLUMNS = "id, parent_id, rank, content, note, completed_at, collapsed, starred, created_at, updated_at";
  // The user's bullets as the page shows them: none deleted, none under a deleted one.
  const selectLive = db.prepare(`
    WITH RECURSIVE live(id) AS (
      SELECT id FROM nodes WHERE owner = $owner AND parent_id IS NULL AND deleted_at IS NULL
      UNION ALL
      SELECT n.id FROM nodes n JOIN live ON n.parent_id = live.id WHERE n.deleted_at IS NULL
    )
    SELECT ${COLUMNS} FROM nodes JOIN live USING (id)`);
  const selectOwner = db.prepare("SELECT owner FROM nodes WHERE id = ?");
  const insertNode = db.prepare(`
    INSERT INTO nodes (id, owner, parent_id, rank, content, note, completed_at, collapsed, starred, rev, created_at, updated_at)
    VALUES ($id, $owner, $parent, 'a0', $content, $note, $completed, $collapsed, $starred, $rev, $now, $now)`);
  const overwriteNode = db.prepare(`
    UPDATE nodes SET parent_id = $parent, content = $content, note = $note, completed_at = $completed,
      collapsed = $collapsed, starred = $starred, deleted_at = NULL, rev = $rev, updated_at = $now
    WHERE id = $id`);
  const setRank = db.prepare("UPDATE nodes SET rank = ?, rev = ? WHERE id = ?");
  const setDeleted = db.prepare("UPDATE nodes SET deleted_at = ?, rev = ?, updated_at = ? WHERE id = ?");
  const selectFiles = db.prepare(
    "SELECT id, name, type, size, created_at FROM files WHERE owner = ? ORDER BY created_at, id",
  );
  const selectFileOwner = db.prepare("SELECT owner FROM files WHERE id = ?");
  const renameFile = db.prepare("UPDATE files SET name = ? WHERE id = ?");
  const deleteFile = db.prepare("DELETE FROM files WHERE id = ?");

  /** The user's live bullets, each container's children in their order (the top level under ROOT). */
  function liveTree(owner: string): Map<string, NodeRow[]> {
    const children = new Map<string, NodeRow[]>();
    for (const row of selectLive.all({ $owner: owner }) as unknown as NodeRow[]) {
      const key = row.parent_id ?? ROOT;
      let list = children.get(key);
      if (!list) children.set(key, (list = []));
      list.push(row);
    }
    for (const list of children.values()) list.sort(compareSiblings);
    return children;
  }

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "yggdrasil");
    const bullets: InBullet[] = [];
    /** Each container's children in the file, by key. */
    const order = new Map<string, string[]>([[ROOT, []]]);
    // Depth first, parents before their children, without recursion (outlines can be deep).
    const stack: { list: unknown[]; where: string; parent: string | null; depth: number; next: number }[] = [
      {
        list: readList(body.bullets, "bullets", { max: IMPORT_LIMITS.bullets }),
        where: "bullets",
        parent: null,
        depth: 1,
        next: 0,
      },
    ];
    while (stack.length > 0) {
      const top = stack.at(-1)!;
      if (top.next === top.list.length) {
        stack.pop();
        continue;
      }
      const where = `${top.where}[${top.next}]`;
      const o = readObject(top.list[top.next++], where);
      if (bullets.length === IMPORT_LIMITS.bullets) {
        throw new DataFileError(where, `a file can hold at most ${IMPORT_LIMITS.bullets} bullets`);
      }
      const id = readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null;
      const key = id ?? randomUUID();
      const op = parseOp({
        op: "update",
        id: key,
        content: o.content ?? "",
        note: o.note ?? "",
        completedAt: o.completedAt ?? null,
        collapsed: o.collapsed ?? false,
        starred: o.starred ?? false,
      });
      if (typeof op === "string") throw new DataFileError(where, op);
      const { content, note, completedAt, collapsed, starred } = op as NodeFields & { op: "update" };
      bullets.push({ id, where, key, parent: top.parent, fields: { content, note, completedAt, collapsed, starred } });
      order.get(top.parent ?? ROOT)!.push(key);
      order.set(key, []);
      const children = readList(o.children, `${where}.children`, { optional: true });
      if (children.length > 0) {
        if (top.depth === IMPORT_LIMITS.depth) {
          throw new DataFileError(`${where}.children`, `bullets can nest at most ${IMPORT_LIMITS.depth} deep`);
        }
        stack.push({ list: children, where: `${where}.children`, parent: key, depth: top.depth + 1, next: 0 });
      }
    }
    const files = readList(body.files, "files", { optional: true }).map((value, i): InFile => {
      const where = `files[${i}]`;
      const o = readObject(value, where);
      const id = readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null;
      if (id === null) {
        throw new DataFileError(
          `${where}.id`,
          "is missing: files can't be added by importing; upload them in Yggdrasil",
        );
      }
      return { id, where, name: fileName(o.name, `${where}.name`) };
    });
    return { bullets, order, files };
  }

  return {
    /** The user's files, for the attachments zip. */
    files(owner: string): { id: string; name: string }[] {
      return selectFiles.all(owner) as { id: string; name: string }[];
    },

    exportData(owner: string): YggdrasilFile {
      const children = liveTree(owner);
      const top: DataBullet[] = [];
      // Built without recursion; each bullet's children list is filled once it is made.
      const stack: { rows: NodeRow[]; into: DataBullet[] }[] = [{ rows: children.get(ROOT) ?? [], into: top }];
      while (stack.length > 0) {
        const { rows, into } = stack.pop()!;
        for (const row of rows) {
          const bullet: DataBullet = {
            id: row.id,
            ...nodeFields(row),
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            children: [],
          };
          into.push(bullet);
          const below = children.get(row.id);
          if (below) stack.push({ rows: below, into: bullet.children });
        }
      }
      const files = (
        selectFiles.all(owner) as { id: string; name: string; type: string; size: number; created_at: string }[]
      ).map((f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, createdAt: f.created_at }));
      return dataFile("yggdrasil", { bullets: top, files });
    },

    /**
     * Makes the user's outline and files what the file says, in one transaction (only counting,
     * if `preview`). `onApplied` hears what a committed import changed.
     */
    importData(owner: string, input: unknown, preview: boolean, onApplied?: (applied: Applied) => void): ImportResult {
      const file = readFile(input);
      let applied: Applied | undefined;
      const result = previewOrApply(transaction, preview, () => {
        const children = liveTree(owner);
        const fileKeys = new Set(file.bullets.map((b) => b.key));
        // A bullet's place counts only against the bullets kept on both sides, so deleting or
        // adding one doesn't count its siblings as changed.
        const saved = new Map<string, Saved>();
        for (const rows of children.values()) {
          rows.filter((r) => fileKeys.has(r.id)).forEach((row, index) => saved.set(row.id, { row, index }));
        }
        for (const rows of children.values())
          for (const row of rows) if (!saved.has(row.id)) saved.set(row.id, { row, index: -1 });
        const fileIndex = new Map<string, number>();
        for (const keys of file.order.values()) {
          keys.filter((k) => saved.has(k)).forEach((k, i) => fileIndex.set(k, i));
        }

        const bullets = mirror<Saved, InBullet>({
          existing: saved,
          incoming: file.bullets,
          same: (s, b) =>
            s.row.parent_id === b.parent && s.index === fileIndex.get(b.key) && sameFields(nodeFields(s.row), b.fields),
          usedElsewhere: (id) => {
            const row = selectOwner.get(id) as { owner: string } | undefined;
            return row !== undefined && row.owner !== owner;
          },
        });

        const savedFiles = new Map(
          (selectFiles.all(owner) as { id: string; name: string }[]).map((f) => [f.id, f.name] as const),
        );
        const files = mirror<string, InFile>({
          existing: savedFiles,
          incoming: file.files,
          same: (name, f) => name === f.name,
          usedElsewhere: (id) => {
            const row = selectFileOwner.get(id) as { owner: string } | undefined;
            return row !== undefined && row.owner !== owner;
          },
        });
        const unknownFile = files.add[0];
        if (unknownFile) {
          throw new DataFileError(
            `${unknownFile.where}.id`,
            "isn't one of your files: files can't be added by importing; upload them in Yggdrasil",
          );
        }

        const summary = { bullets: bullets.counts, files: files.counts };
        if (!changesAnything(summary)) return summary;

        const notify = audienceOf(owner);
        const rev = newRev(notify);
        const now = new Date().toISOString();
        const values = (b: InBullet) => ({
          $id: b.key,
          $parent: b.parent,
          $content: b.fields.content,
          $note: b.fields.note,
          $completed: b.fields.completedAt,
          $collapsed: b.fields.collapsed ? 1 : 0,
          $starred: b.fields.starred ? 1 : 0,
          $rev: rev,
          $now: now,
        });
        // New bullets, in file order (parents first). One of the user's own deleted bullets (an
        // older export brings it back) is overwritten and taken out of the recycle bin.
        for (const b of bullets.add) {
          if (selectOwner.get(b.key)) overwriteNode.run(values(b));
          else insertNode.run({ ...values(b), $owner: owner });
          syncRefs(b.key, owner, b.fields.content, b.fields.note, now);
        }
        for (const { item, saved: s } of bullets.change) {
          overwriteNode.run(values(item));
          if (s.row.content !== item.fields.content || s.row.note !== item.fields.note) {
            syncRefs(item.key, owner, item.fields.content, item.fields.note, now);
          }
        }
        // Fresh ranks where the file's order differs from the page's.
        for (const [container, keys] of file.order) {
          const before = (children.get(container) ?? []).map((r) => r.id);
          if (keys.length === before.length && keys.every((k, i) => k === before[i])) continue;
          const ranks = generateNKeysBetween(null, null, keys.length);
          keys.forEach((k, i) => setRank.run(ranks[i]!, rev, k));
        }
        // Whatever is live now and not in the file goes to the recycle bin: the bullets the file
        // leaves out, and those that came back with a bullet taken out of it. Only the topmost
        // of each are marked, as a delete in the page does.
        const left = [...liveTree(owner).values()].flat().filter((r) => !fileKeys.has(r.id));
        const leftIds = new Set(left.map((r) => r.id));
        for (const r of left) {
          if (r.parent_id === null || !leftIds.has(r.parent_id)) setDeleted.run(now, rev, now, r.id);
        }

        for (const { item } of files.change) renameFile.run(item.name, item.id);
        for (const id of files.remove) deleteFile.run(id);

        applied = { rev, notify, removedFiles: files.remove };
        return summary;
      });
      if (applied && !preview) onApplied?.(applied);
      return result;
    },
  };
}
