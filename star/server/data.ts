// Your data: the user's whole sky as one JSON file, each relative nested in the star it is tied
// to, and such a file imported back in its place (see packages/data-exchange). The file is the
// truth: stars and connections with one of the user's ids are overwritten (a star may be tied to
// another one, or become a main star), those without an id are added, and those the file leaves
// out are deleted. A star's place in the file doesn't matter: the Greek letters follow the order
// stars were made in, and a star that keeps its id keeps its letter.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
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
import { HUES, LIMITS } from "../shared/protocol.ts";
import { transaction } from "./errors.ts";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const isId = (id: string) => ID.test(id);
/** How far from its star a relative the file gives no place is put (the page spreads them out). */
const ORBIT = 80;

/** A star in Your data's file: a main star at the top, relatives in `stars`. */
export interface DataStar {
  id: string;
  name: string;
  memo: string;
  /** What this star is to the one it is nested in; empty on a main star. */
  relation: string;
  /** The constellation's colour, 0 to HUES - 1: only on main stars. */
  hue?: number;
  x: number;
  y: number;
  stars: DataStar[];
}

export interface DataLink {
  id: string;
  a: string;
  b: string;
  relation: string;
}

interface StarRow {
  id: string;
  parent_id: string | null;
  name: string;
  memo: string;
  relation: string;
  hue: number;
  x: number;
  y: number;
  created_at: string;
}

interface LinkRow {
  id: string;
  a: string;
  b: string;
  relation: string;
  created_at: string;
}

interface InStar extends Incoming {
  key: string;
  parent: string | null;
  /** the key of the main star of its constellation */
  main: string;
  name: string;
  memo: string;
  relation: string;
  hue: number | undefined;
  x: number | undefined;
  y: number | undefined;
}

interface InLink extends Incoming {
  a: string;
  b: string;
  relation: string;
}

function coordinate(value: unknown, where: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > LIMITS.coordinate) {
    throw new DataFileError(where, `must be a number from -${LIMITS.coordinate} to ${LIMITS.coordinate}`);
  }
  return value;
}

function hue(value: unknown, where: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= HUES) {
    throw new DataFileError(where, `must be a whole number from 0 to ${HUES - 1}`);
  }
  return value;
}

export function createDataExchange(db: DatabaseSync) {
  const selectStars = db.prepare(
    "SELECT id, parent_id, name, memo, relation, hue, x, y, created_at FROM stars WHERE owner = ? ORDER BY seq",
  );
  const selectLinks = db.prepare(
    "SELECT id, a_id AS a, b_id AS b, relation, created_at FROM links WHERE owner = ? ORDER BY created_at, id",
  );
  const starOwner = db.prepare("SELECT owner FROM stars WHERE id = ?");
  const linkOwner = db.prepare("SELECT owner FROM links WHERE id = ?");
  const nextSeq = db.prepare("SELECT coalesce(max(seq), 0) + 1 AS seq FROM stars WHERE owner = ?");
  const insertStar = db.prepare(`
    INSERT INTO stars (id, owner, seq, parent_id, name, memo, relation, hue, x, y, created_at, updated_at)
    VALUES ($id, $owner, $seq, $parent, $name, $memo, $relation, $hue, $x, $y, $now, $now)`);
  const updateStar = db.prepare(`
    UPDATE stars SET parent_id = $parent, name = $name, memo = $memo, relation = $relation, hue = $hue,
      x = $x, y = $y, updated_at = $now WHERE id = $id`);
  const deleteStars = db.prepare("DELETE FROM stars WHERE id IN (SELECT value FROM json_each(?))");
  const insertLink = db.prepare(`
    INSERT INTO links (id, owner, a_id, b_id, relation, created_at) VALUES ($id, $owner, $a, $b, $relation, $now)`);
  const deleteLinks = db.prepare("DELETE FROM links WHERE id IN (SELECT value FROM json_each(?))");
  const bumpRev = db.prepare(`
    INSERT INTO skies (owner, rev, last_batch) VALUES (?, 1, NULL)
    ON CONFLICT (owner) DO UPDATE SET rev = rev + 1, last_batch = NULL`);

  const usedBy = (owner: string, stmt: typeof starOwner) => (id: string) => {
    const row = stmt.get(id) as { owner: string } | undefined;
    return row !== undefined && row.owner !== owner;
  };

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "star");
    const stars: InStar[] = [];
    // Depth first, without recursion: a family can be charted many generations deep.
    const stack: { value: unknown; at: string; parent: InStar | null }[] = readList(body.stars, "stars")
      .map((value, i) => ({ value, at: `stars[${i}]`, parent: null }))
      .reverse();
    while (stack.length > 0) {
      const { value, at, parent } = stack.pop()!;
      const o = readObject(value, at);
      if (stars.length === LIMITS.starsPerUser) {
        throw new DataFileError(at, `a sky can have at most ${LIMITS.starsPerUser} stars`);
      }
      const id = readId(o.id, `${at}.id`, isId);
      const key = id ?? randomUUID();
      const star: InStar = {
        id,
        where: at,
        key,
        parent: parent?.key ?? null,
        main: parent?.main ?? key,
        name: readText(o.name, `${at}.name`, { max: LIMITS.name, optional: true }),
        memo: readText(o.memo, `${at}.memo`, { max: LIMITS.memo, optional: true }),
        relation: parent ? readText(o.relation, `${at}.relation`, { max: LIMITS.relation, optional: true }) : "",
        hue: parent ? undefined : hue(o.hue, `${at}.hue`),
        x: coordinate(o.x, `${at}.x`),
        y: coordinate(o.y, `${at}.y`),
      };
      stars.push(star);
      const children = readList(o.stars, `${at}.stars`, { optional: true });
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ value: children[i], at: `${at}.stars[${i}]`, parent: star });
      }
    }

    const byKey = new Map(stars.map((s) => [s.key, s]));
    const pairs = new Set<string>();
    const linkList = readList(body.links, "links", { optional: true });
    if (linkList.length > LIMITS.linksPerUser) {
      throw new DataFileError("links", `a sky can have at most ${LIMITS.linksPerUser} connections`);
    }
    const links: InLink[] = linkList.map((value, i) => {
      const at = `links[${i}]`;
      const o = readObject(value, at);
      const end = (name: "a" | "b") => {
        const ref = readId(o[name], `${at}.${name}`, isId);
        if (!ref || !byKey.has(ref)) throw new DataFileError(`${at}.${name}`, "must be the id of a star in the file");
        return ref;
      };
      const a = end("a");
      const b = end("b");
      if (a === b) throw new DataFileError(at, "a star can't be connected to itself");
      if (byKey.get(a)!.parent === b || byKey.get(b)!.parent === a) {
        throw new DataFileError(at, "those two stars are already tied together");
      }
      const pair = a < b ? `${a} ${b}` : `${b} ${a}`;
      if (pairs.has(pair)) throw new DataFileError(at, "those two stars are already connected");
      pairs.add(pair);
      return {
        id: readId(o.id, `${at}.id`, isId),
        where: at,
        a,
        b,
        relation: readText(o.relation, `${at}.relation`, { max: LIMITS.relation, optional: true }),
      };
    });
    return { stars, links };
  }

  return {
    exportData(owner: string) {
      const rows = selectStars.all(owner) as unknown as StarRow[];
      const made = new Map<string, DataStar>();
      for (const r of rows) {
        const star: DataStar = {
          id: r.id,
          name: r.name,
          memo: r.memo,
          relation: r.relation,
          x: r.x,
          y: r.y,
          stars: [],
        };
        if (r.parent_id === null) star.hue = r.hue;
        made.set(r.id, star);
      }
      const top: DataStar[] = [];
      for (const r of rows) (r.parent_id === null ? top : made.get(r.parent_id)!.stars).push(made.get(r.id)!);
      const links: DataLink[] = (selectLinks.all(owner) as unknown as LinkRow[]).map(({ id, a, b, relation }) => ({
        id,
        a,
        b,
        relation,
      }));
      return dataFile("star", { stars: top, links });
    },

    /** Makes the owner's sky what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const file = readFile(input);
      return previewOrApply(
        (fn) => transaction(db, fn),
        preview,
        () => {
          const starRows = selectStars.all(owner) as unknown as StarRow[];
          const saved = new Map(starRows.map((s) => [s.id, s]));

          // What the file leaves to Star: a main star's colour, and where a new star goes.
          const mains = file.stars.filter((s) => s.parent === null);
          const hueOf = new Map<string, number>();
          mains.forEach((s, i) => hueOf.set(s.key, s.hue ?? saved.get(s.key)?.hue ?? i % HUES));
          const place = new Map<string, { x: number; y: number }>();
          const placed = new Map<string, number>(); // how many relatives were put around each star
          for (const s of file.stars) {
            const before = saved.get(s.key);
            let x = s.x ?? before?.x;
            let y = s.y ?? before?.y;
            if (x === undefined || y === undefined) {
              const around = s.parent === null ? { x: 0, y: 0 } : place.get(s.parent)!;
              const n = placed.get(s.parent ?? "") ?? 0;
              placed.set(s.parent ?? "", n + 1);
              const angle = n * 2.4; // the golden angle, roughly: never two in the same spot
              const r = s.parent === null ? ORBIT * 4 * Math.sqrt(n) : ORBIT;
              x ??= Math.round(around.x + r * Math.cos(angle));
              y ??= Math.round(around.y + r * Math.sin(angle));
            }
            place.set(s.key, { x, y });
          }
          const final = (s: InStar) => ({
            $parent: s.parent,
            $name: s.name,
            $memo: s.memo,
            $relation: s.relation,
            $hue: hueOf.get(s.main)!,
            $x: place.get(s.key)!.x,
            $y: place.get(s.key)!.y,
          });

          const stars = mirror<StarRow, InStar>({
            existing: saved,
            incoming: file.stars,
            same: (row, s) => {
              const f = final(s);
              return (
                row.parent_id === f.$parent &&
                row.name === f.$name &&
                row.memo === f.$memo &&
                row.relation === f.$relation &&
                (s.parent !== null || row.hue === f.$hue) &&
                row.x === f.$x &&
                row.y === f.$y
              );
            },
            usedElsewhere: usedBy(owner, starOwner),
          });
          const linkRows = selectLinks.all(owner) as unknown as LinkRow[];
          const links = mirror<LinkRow, InLink>({
            existing: new Map(linkRows.map((l) => [l.id, l])),
            incoming: file.links,
            same: (row, l) => row.a === l.a && row.b === l.b && row.relation === l.relation,
            usedElsewhere: usedBy(owner, linkOwner),
          });
          const summary = { stars: stars.counts, connections: links.counts };
          if (!changesAnything(summary)) return summary;

          const $now = new Date().toISOString();
          // Connections that go or change first: the same two stars can be connected only once.
          deleteLinks.run(JSON.stringify([...links.remove, ...links.change.map((c) => c.item.id)]));
          // Stars, each after the one it is tied to; then those the file leaves out, all at once
          // (anything tied to them that stays is tied elsewhere by then).
          const changed = new Set(stars.change.map((c) => c.item.key));
          let seq = (nextSeq.get(owner) as { seq: number }).seq;
          for (const s of file.stars) {
            if (saved.has(s.key)) {
              if (changed.has(s.key)) updateStar.run({ $id: s.key, $now, ...final(s) });
            } else insertStar.run({ $id: s.key, $owner: owner, $seq: seq++, $now, ...final(s) });
          }
          deleteStars.run(JSON.stringify(stars.remove));
          const createdAt = new Map(linkRows.map((l) => [l.id, l.created_at]));
          for (const l of [...links.change.map((c) => c.item), ...links.add]) {
            const id = l.id ?? randomUUID();
            insertLink.run({
              $id: id,
              $owner: owner,
              $a: l.a,
              $b: l.b,
              $relation: l.relation,
              $now: createdAt.get(id) ?? $now,
            });
          }
          // Open pages see a new revision and load the sky again.
          bumpRev.run(owner);
          return summary;
        },
      );
    },
  };
}
