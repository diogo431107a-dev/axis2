// Your data: every map of a user as one JSON file, each node nested in its parent with its id, and
// such a file imported back in its place (see packages/data-exchange). The file is the truth:
// maps, nodes and arrows with one of the user's ids are overwritten (a node may move to another
// parent, or another map), those without an id are added, nodes and arrows the file leaves out
// are deleted as the editor deletes them (purged after PURGE_AFTER_DAYS; one whose id is in the
// file comes back), and maps it leaves out are deleted for good, as the sidebar deletes them.
// Pages showing a map the import changed load it again.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readBoolean,
  readChoice,
  readDataFile,
  readId,
  readList,
  readObject,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import {
  LIMITS,
  SIDES,
  compareSiblings,
  labelError,
  textError,
  type DataArrow,
  type DataMap,
  type DataNode,
  type Side,
} from "../shared/protocol.ts";
import { transaction } from "./errors.ts";
import { freshRanks } from "./ranks.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (id: string) => UUID.test(id);

/** What a node row holds that an import may change. */
interface NodeRow {
  id: string;
  map_id: string;
  parent_id: string | null;
  rank: string;
  side: Side | null;
  text: string;
  collapsed: number;
}

interface ArrowRow {
  id: string;
  map_id: string;
  from_id: string;
  to_id: string;
  label: string;
}

interface MapRow {
  id: string;
  rank: string;
  rev: number;
  root_id: string;
}

interface InMap extends Incoming {
  /** the map's id once known: the file's, or a new one */
  key: string;
  root: InNode;
}

interface InNode extends Incoming {
  key: string;
  map: string;
  /** the parent's key; null for the root */
  parent: string | null;
  text: string;
  /** as the file says: undefined when left out (a main branch keeps its side, or Mimir picks one) */
  side: Side | null | undefined;
  collapsed: boolean;
  children: InNode[];
}

interface InArrow extends Incoming {
  map: string;
  from: string;
  to: string;
  label: string;
}

const where = (path: string, check: string | null) => {
  if (check) throw new DataFileError(path, check);
};

export function createDataExchange(db: DatabaseSync) {
  const selectMaps = db.prepare(`
    SELECT m.id, m.rank, m.rev, r.id AS root_id FROM maps m JOIN nodes r ON r.map_id = m.id AND r.parent_id IS NULL
    WHERE m.owner = ? ORDER BY m.rank, m.id`);
  // Every live node of the owner: the roots, and nodes not inside a deleted branch.
  const selectLiveNodes = db.prepare(`
    WITH RECURSIVE live(id) AS (
      SELECT n.id FROM nodes n JOIN maps m ON m.id = n.map_id WHERE m.owner = $owner AND n.parent_id IS NULL
      UNION ALL
      SELECT n.id FROM nodes n JOIN live ON n.parent_id = live.id WHERE n.deleted_at IS NULL
    )
    SELECT id, map_id, parent_id, rank, side, text, collapsed FROM nodes JOIN live USING (id)`);
  const selectArrows = db.prepare(`
    SELECT a.id, a.map_id, a.from_id, a.to_id, a.label FROM arrows a JOIN maps m ON m.id = a.map_id
    WHERE m.owner = ? AND a.deleted_at IS NULL`);
  const nodeOwner = db.prepare("SELECT m.owner FROM nodes n JOIN maps m ON m.id = n.map_id WHERE n.id = ?");
  const arrowOwner = db.prepare("SELECT m.owner FROM arrows a JOIN maps m ON m.id = a.map_id WHERE a.id = ?");
  const mapOwner = db.prepare("SELECT owner FROM maps WHERE id = ?");

  const insertMap = db.prepare(
    "INSERT INTO maps (id, owner, rank, rev, purged_rev, created_at, updated_at) VALUES (?, ?, ?, 0, 0, ?, ?)",
  );
  const setMapRank = db.prepare("UPDATE maps SET rank = ? WHERE id = ?");
  const setMapRev = db.prepare("UPDATE maps SET rev = $rev, purged_rev = $rev, updated_at = $now WHERE id = $id");
  const deleteMap = db.prepare("DELETE FROM maps WHERE id = ?");
  const insertNode = db.prepare(`
    INSERT INTO nodes (id, map_id, parent_id, rank, side, text, collapsed, rev, created_at, updated_at)
    VALUES ($id, $map, $parent, $rank, $side, $text, $collapsed, $rev, $now, $now)`);
  const updateNode = db.prepare(`
    UPDATE nodes SET map_id = $map, parent_id = $parent, rank = $rank, side = $side, text = $text,
      collapsed = $collapsed, deleted_at = NULL, rev = $rev, updated_at = $now WHERE id = $id`);
  const deleteNode = db.prepare("UPDATE nodes SET deleted_at = $now, rev = $rev, updated_at = $now WHERE id = $id");
  // A node that moved to another map takes the deleted nodes still under it along.
  const moveDeletedUnder = db.prepare(`
    WITH RECURSIVE sub(id) AS (
      SELECT id FROM nodes WHERE parent_id = $id
      UNION ALL
      SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id
    )
    UPDATE nodes SET map_id = $map WHERE id IN (SELECT id FROM sub) AND map_id <> $map`);
  const insertArrow = db.prepare(`
    INSERT INTO arrows (id, map_id, from_id, to_id, label, rev, created_at, updated_at)
    VALUES ($id, $map, $from, $to, $label, $rev, $now, $now)`);
  const updateArrow = db.prepare(`
    UPDATE arrows SET map_id = $map, from_id = $from, to_id = $to, label = $label, deleted_at = NULL,
      rev = $rev, updated_at = $now WHERE id = $id`);
  const deleteArrow = db.prepare("UPDATE arrows SET deleted_at = $now, rev = $rev, updated_at = $now WHERE id = $id");
  const nodeExists = db.prepare("SELECT 1 FROM nodes WHERE id = ?");
  const arrowExists = db.prepare("SELECT 1 FROM arrows WHERE id = ?");
  const countMapNodes = db.prepare("SELECT count(*) AS n FROM nodes WHERE map_id = ?");
  const countMapArrows = db.prepare("SELECT count(*) AS n FROM arrows WHERE map_id = ?");
  const countUserNodes = db.prepare(
    "SELECT count(*) AS n FROM nodes WHERE map_id IN (SELECT id FROM maps WHERE owner = ?)",
  );
  const count = (stmt: typeof countMapNodes, arg: string) => (stmt.get(arg) as { n: number }).n;

  const usedBy = (owner: string, stmt: typeof mapOwner) => (id: string) => {
    const row = stmt.get(id) as { owner: string } | undefined;
    return row !== undefined && row.owner !== owner;
  };

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown, mapRoots: ReadonlyMap<string, string>) {
    const body = readDataFile(input, "mimir");
    const maps: InMap[] = [];
    const nodes: InNode[] = [];
    const arrows: InArrow[] = [];
    const list = readList(body.maps, "maps");
    if (list.length > LIMITS.maps) throw new DataFileError("maps", `at most ${LIMITS.maps} maps`);

    list.forEach((value, m) => {
      const at = `maps[${m}]`;
      const o = readObject(value, at);
      const id = readId(o.id, `${at}.id`, isUuid)?.toLowerCase() ?? null;
      const key = id ?? randomUUID();
      const savedRoot = id === null ? undefined : mapRoots.get(id);

      // Pre-order, without recursion: a map may be thousands of levels deep.
      const first = nodes.length;
      let root: InNode | undefined;
      const stack: { value: unknown; at: string; parent: InNode | null; depth: number }[] = [
        { value: o.root, at: `${at}.root`, parent: null, depth: 0 },
      ];
      while (stack.length > 0) {
        const s = stack.pop()!;
        const n = readObject(s.value, s.at);
        let nodeId = readId(n.id, `${s.at}.id`, isUuid)?.toLowerCase() ?? null;
        if (s.depth === 0 && savedRoot !== undefined) {
          // A map's centre is its centre for good: it keeps its id.
          if (nodeId !== null && nodeId !== savedRoot) {
            throw new DataFileError(`${s.at}.id`, "the centre of a map keeps its id");
          }
          nodeId = savedRoot;
        }
        where(`${s.at}.text`, textError(n.text));
        const node: InNode = {
          id: nodeId,
          where: s.at,
          key: nodeId ?? randomUUID(),
          map: key,
          parent: s.parent?.key ?? null,
          text: n.text as string,
          side:
            s.depth === 1 && n.side !== undefined && n.side !== null
              ? readChoice(n.side, `${s.at}.side`, SIDES)
              : s.depth === 1
                ? undefined
                : null,
          collapsed: s.depth > 0 && readBoolean(n.collapsed, `${s.at}.collapsed`, false),
          children: [],
        };
        if (s.parent) s.parent.children.push(node);
        else root = node;
        nodes.push(node);
        if (nodes.length - first > LIMITS.mapNodes) {
          throw new DataFileError(s.at, `a map holds at most ${LIMITS.mapNodes} nodes`);
        }
        const children = readList(n.children, `${s.at}.children`, { optional: true });
        for (let i = children.length - 1; i >= 0; i--) {
          stack.push({ value: children[i], at: `${s.at}.children[${i}]`, parent: node, depth: s.depth + 1 });
        }
      }
      maps.push({ id, where: at, key, root: root! });

      const here = new Set(nodes.slice(first).map((n) => n.key));
      const arrowList = readList(o.arrows, `${at}.arrows`, { optional: true });
      if (arrowList.length > LIMITS.mapArrows) {
        throw new DataFileError(`${at}.arrows`, `a map holds at most ${LIMITS.mapArrows} arrows`);
      }
      arrowList.forEach((value, i) => {
        const aat = `${at}.arrows[${i}]`;
        const a = readObject(value, aat);
        const end = (name: "from" | "to") => {
          const ref = readId(a[name], `${aat}.${name}`, isUuid)?.toLowerCase();
          if (!ref || !here.has(ref)) {
            throw new DataFileError(`${aat}.${name}`, "must be the id of a node in this map");
          }
          return ref;
        };
        const from = end("from");
        const to = end("to");
        if (from === to) throw new DataFileError(aat, "an arrow joins two different nodes");
        const label = a.label ?? "";
        where(`${aat}.label`, labelError(label));
        arrows.push({
          id: readId(a.id, `${aat}.id`, isUuid)?.toLowerCase() ?? null,
          where: aat,
          map: key,
          from,
          to,
          label: label as string,
        });
      });
    });
    if (nodes.length > LIMITS.userNodes) {
      throw new DataFileError("maps", `at most ${LIMITS.userNodes} nodes in all your maps`);
    }
    return { maps, nodes, arrows };
  }

  return {
    exportData(owner: string) {
      const nodes = selectLiveNodes.all({ $owner: owner }) as unknown as NodeRow[];
      const kids = new Map<string, NodeRow[]>();
      for (const row of nodes) {
        if (row.parent_id === null) continue;
        const list = kids.get(row.parent_id);
        if (list) list.push(row);
        else kids.set(row.parent_id, [row]);
      }
      for (const list of kids.values()) list.sort(compareSiblings);
      const live = new Set(nodes.map((n) => n.id));
      const arrowsOf = new Map<string, DataArrow[]>();
      for (const a of selectArrows.all(owner) as unknown as ArrowRow[]) {
        // An arrow to a node inside a deleted branch is hidden with it.
        if (!live.has(a.from_id) || !live.has(a.to_id)) continue;
        const list = arrowsOf.get(a.map_id) ?? [];
        list.push({ id: a.id, from: a.from_id, to: a.to_id, label: a.label });
        arrowsOf.set(a.map_id, list);
      }
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const out = (row: NodeRow): DataNode => {
        const node: DataNode = { id: row.id, text: row.text };
        if (row.side) node.side = row.side;
        if (row.collapsed) node.collapsed = true;
        return node;
      };
      const maps: DataMap[] = (selectMaps.all(owner) as unknown as MapRow[]).map((m) => {
        const root = out(byId.get(m.root_id)!);
        // Pre-order, without recursion.
        const stack: { row: NodeRow; node: DataNode }[] = [{ row: byId.get(m.root_id)!, node: root }];
        while (stack.length > 0) {
          const { row, node } = stack.pop()!;
          const children = kids.get(row.id) ?? [];
          if (children.length === 0) continue;
          node.children = children.map(out);
          for (let i = children.length - 1; i >= 0; i--) stack.push({ row: children[i]!, node: node.children[i]! });
        }
        return { id: m.id, root, arrows: arrowsOf.get(m.id) ?? [] };
      });
      return dataFile("mimir", { maps });
    },

    /** Makes the owner's maps what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const mapRows = selectMaps.all(owner) as unknown as MapRow[];
      const file = readFile(input, new Map(mapRows.map((m) => [m.id, m.root_id])));
      return previewOrApply(
        (fn) => transaction(db, fn),
        preview,
        () => {
          const nodeRows = selectLiveNodes.all({ $owner: owner }) as unknown as NodeRow[];
          const savedNode = new Map(nodeRows.map((n) => [n.id, n]));
          const arrowRows = (selectArrows.all(owner) as unknown as ArrowRow[]).filter(
            (a) => savedNode.has(a.from_id) && savedNode.has(a.to_id),
          );
          const inFile = new Map(file.nodes.map((n) => [n.key, n]));

          // A node's place counts only against the siblings it keeps on both sides.
          const savedKids = new Map<string, string[]>();
          for (const n of [...nodeRows].sort(compareSiblings)) {
            if (n.parent_id === null) continue;
            savedKids.set(n.parent_id, [...(savedKids.get(n.parent_id) ?? []), n.id]);
          }
          const kept = (id: string, parent: string) =>
            savedNode.get(id)?.parent_id === parent && inFile.get(id)?.parent === parent;
          const placeMoved = (n: InNode) => {
            if (n.parent === null) return false;
            const parent = n.parent;
            const before = (savedKids.get(parent) ?? []).filter((id) => kept(id, parent));
            const after = inFile
              .get(parent)!
              .children.map((c) => c.key)
              .filter((id) => kept(id, parent));
            return before.indexOf(n.key) !== after.indexOf(n.key);
          };

          // Sides: as the file says; left out, a main branch keeps its side, and a new one goes
          // to the side with fewer nodes so far.
          const sideOf = new Map<string, Side | null>();
          for (const m of file.maps) {
            const size = (n: InNode): number => {
              let total = 0;
              const stack = [n];
              while (stack.length > 0) {
                total++;
                stack.push(...stack.pop()!.children);
              }
              return total;
            };
            const total = { left: 0, right: 0 };
            const pending: InNode[] = [];
            for (const c of m.root.children) {
              const side =
                c.side ?? (savedNode.get(c.key)?.parent_id === m.root.key ? savedNode.get(c.key)!.side : null);
              if (side) {
                sideOf.set(c.key, side);
                total[side] += size(c);
              } else pending.push(c);
            }
            for (const c of pending) {
              const side: Side = total.left < total.right ? "left" : "right";
              sideOf.set(c.key, side);
              total[side] += size(c);
            }
          }
          const finalSide = (n: InNode) => (n.side === null ? null : (sideOf.get(n.key) ?? null));

          const maps = mirror<MapRow, InMap>({
            existing: new Map(mapRows.map((m) => [m.id, m])),
            incoming: file.maps,
            same: (s, m) => {
              const kept = (id: string) => file.maps.some((f) => f.id === id);
              const before = mapRows.filter((r) => kept(r.id)).map((r) => r.id);
              const after = file.maps
                .filter((f) => f.id !== null && mapRows.some((r) => r.id === f.id))
                .map((f) => f.key);
              return before.indexOf(s.id) === after.indexOf(m.key);
            },
            usedElsewhere: usedBy(owner, mapOwner),
          });
          const nodes = mirror<NodeRow, InNode>({
            existing: savedNode,
            incoming: file.nodes,
            same: (s, n) =>
              s.map_id === n.map &&
              s.parent_id === n.parent &&
              s.text === n.text &&
              s.side === finalSide(n) &&
              (s.collapsed === 1) === n.collapsed &&
              !placeMoved(n),
            usedElsewhere: usedBy(owner, nodeOwner),
          });
          const arrows = mirror<ArrowRow, InArrow>({
            existing: new Map(arrowRows.map((a) => [a.id, a])),
            incoming: file.arrows,
            same: (s, a) => s.map_id === a.map && s.from_id === a.from && s.to_id === a.to && s.label === a.label,
            usedElsewhere: usedBy(owner, arrowOwner),
          });
          const summary = { maps: maps.counts, nodes: nodes.counts, arrows: arrows.counts };
          if (!changesAnything(summary)) return summary;

          const $now = new Date().toISOString();
          const savedMap = new Map(mapRows.map((m) => [m.id, m]));
          const goingMaps = new Set(maps.remove);
          const touched = new Set<string>();
          const revOf = (mapId: string) => (savedMap.get(mapId)?.rev ?? 0) + 1;

          // Maps: new ones, then every map's rank in the file's order.
          for (const m of maps.add) insertMap.run(m.key, owner, "a0", $now, $now);
          const ranks = freshRanks(file.maps.length);
          file.maps.forEach((m, i) => setMapRank.run(ranks[i]!, m.key));

          // Nodes, parents first. A parent whose children aren't the same ones in the same order
          // as before gets new ranks for all of them.
          const rankOf = new Map<string, string>();
          for (const n of file.nodes) {
            if (n.children.length === 0) continue;
            const before = savedKids.get(n.key) ?? [];
            const after = n.children.map((c) => c.key);
            if (before.length === after.length && before.every((id, i) => id === after[i])) {
              for (const c of n.children) rankOf.set(c.key, savedNode.get(c.key)!.rank);
            } else {
              const fresh = freshRanks(after.length);
              after.forEach((id, i) => rankOf.set(id, fresh[i]!));
            }
          }
          const changed = new Set(nodes.change.map((c) => c.item.key));
          const added = new Set(nodes.add.map((n) => n.key));
          for (const n of file.nodes) {
            const saved = savedNode.get(n.key);
            const $rank = n.parent === null ? "a0" : rankOf.get(n.key)!;
            if (!added.has(n.key) && !changed.has(n.key) && saved?.rank === $rank) continue;
            const values = {
              $id: n.key,
              $map: n.map,
              $parent: n.parent,
              $rank,
              $side: finalSide(n),
              $text: n.text,
              $collapsed: n.collapsed ? 1 : 0,
              $rev: revOf(n.map),
              $now,
            };
            if (nodeExists.get(n.key)) updateNode.run(values);
            else insertNode.run(values);
            touched.add(n.map);
            if (saved && saved.map_id !== n.map) {
              touched.add(saved.map_id);
              moveDeletedUnder.run({ $id: n.key, $map: n.map });
            }
          }
          for (const id of nodes.remove) {
            const mapId = savedNode.get(id)!.map_id;
            if (goingMaps.has(mapId)) continue;
            deleteNode.run({ $id: id, $rev: revOf(mapId), $now });
            touched.add(mapId);
          }

          // Arrows.
          const arrowWork = [...arrows.change.map((c) => c.item), ...arrows.add];
          for (const a of arrowWork) {
            const values = {
              $id: a.id ?? randomUUID(),
              $map: a.map,
              $from: a.from,
              $to: a.to,
              $label: a.label,
              $rev: revOf(a.map),
              $now,
            };
            if (arrowExists.get(values.$id)) updateArrow.run(values);
            else insertArrow.run(values);
            touched.add(a.map);
          }
          for (const id of arrows.remove) {
            const mapId = arrowRows.find((a) => a.id === id)!.map_id;
            if (goingMaps.has(mapId)) continue;
            deleteArrow.run({ $id: id, $rev: revOf(mapId), $now });
            touched.add(mapId);
          }

          for (const id of goingMaps) deleteMap.run(id);
          // Pages showing a changed map load it again (as after a purge).
          for (const id of touched) {
            if (!goingMaps.has(id)) setMapRev.run({ $id: id, $rev: revOf(id), $now });
          }

          // Deleted nodes and arrows count until they are purged, as in the editor.
          for (const m of file.maps) {
            if (count(countMapNodes, m.key) > LIMITS.mapNodes) {
              throw new DataFileError(m.where, `a map holds at most ${LIMITS.mapNodes} nodes, deleted ones included`);
            }
            if (count(countMapArrows, m.key) > LIMITS.mapArrows) {
              throw new DataFileError(m.where, `a map holds at most ${LIMITS.mapArrows} arrows, deleted ones included`);
            }
          }
          if (count(countUserNodes, owner) > LIMITS.userNodes) {
            throw new DataFileError(
              "maps",
              `at most ${LIMITS.userNodes} nodes in all your maps, deleted ones included`,
            );
          }
          return summary;
        },
      );
    },
  };
}
