// Reads the tables of a SQLite file, for CherryTree's .ctb documents. Read-only and small: no SQL,
// no indexes, just every row of a table (https://www.sqlite.org/fileformat2.html). It runs in the
// browser, where the page's Content-Security-Policy allows no WebAssembly build of SQLite, and
// keeps strangers' databases away from the server. Everything read from the file is checked
// against its bounds, so a damaged one ends in a SqliteError.

export type SqlValue = null | number | string | Uint8Array<ArrayBuffer>;
export type SqlRow = Record<string, SqlValue>;

export class SqliteError extends Error {}

const MAGIC = "SQLite format 3\0";
/** Deeper than any real b-tree: 20 levels would hold more pages than a file can have. */
const MAX_DEPTH = 20;

export const isSqlite = (bytes: Uint8Array): boolean =>
  bytes.length >= 100 && [...MAGIC].every((c, i) => bytes[i] === c.charCodeAt(0));

/** Splits a CREATE TABLE's column list at its outermost commas. */
function splitColumns(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let part = "";
  for (const c of list) {
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "[") quote = "]";
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      out.push(part);
      part = "";
      continue;
    }
    part += c;
  }
  out.push(part);
  return out;
}

interface Column {
  name: string;
  /** INTEGER PRIMARY KEY: the row holds null there, and the value is the row's id. */
  isRowId: boolean;
}

function columnsOf(sql: string): Column[] {
  const list = sql
    .slice(sql.indexOf("(") + 1, sql.lastIndexOf(")"))
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  return splitColumns(list)
    .map((c) => c.trim())
    .filter((c) => c && !/^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.test(c))
    .map((c) => {
      const m = /^(?:"([^"]*)"|'([^']*)'|`([^`]*)`|\[([^\]]*)\]|([^\s(]+))/.exec(c);
      return {
        name: m?.slice(1).find((x) => x !== undefined) ?? "",
        isRowId: /^\S+\s+integer\s+primary\s+key\b(?!\s+desc)/i.test(c),
      };
    });
}

/** Opens a SQLite file held in memory. Throws SqliteError if it isn't one, or is damaged. */
export function openSqlite(bytes: Uint8Array<ArrayBuffer>) {
  if (!isSqlite(bytes)) throw new SqliteError("This isn’t a SQLite file.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const declared = view.getUint16(16);
  const pageSize = declared === 1 ? 65536 : declared;
  const usable = pageSize - bytes[20]!;
  if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0 || usable < 480) throw damaged();
  const encoding = view.getUint32(56);
  const decoder = new TextDecoder(encoding === 2 ? "utf-16le" : encoding === 3 ? "utf-16be" : "utf-8", {
    ignoreBOM: true,
  });

  function damaged(): SqliteError {
    return new SqliteError("This file is damaged or incomplete.");
  }

  /** Where page `n` (from 1) starts. */
  function pageStart(n: number): number {
    const start = (n - 1) * pageSize;
    if (n < 1 || start + pageSize > bytes.length) throw damaged();
    return start;
  }

  /** A variable-length integer: its value, and the position after it. */
  function varint(pos: number, end: number): [number, number] {
    let value = 0n;
    for (let i = 0; i < 9; i++) {
      if (pos >= end) throw damaged();
      const byte = bytes[pos++]!;
      if (i === 8) return [Number(BigInt.asIntN(64, (value << 8n) | BigInt(byte))), pos];
      value = (value << 7n) | BigInt(byte & 0x7f);
      if (byte < 0x80) break;
    }
    return [Number(value), pos];
  }

  /** A cell's payload: what is on its page, and the rest from its chain of overflow pages. */
  function payload(pos: number, size: number, pageEnd: number): Uint8Array<ArrayBuffer> {
    if (size < 0 || size > bytes.length) throw damaged();
    const max = usable - 35;
    let local = size;
    if (size > max) {
      const min = Math.floor(((usable - 12) * 32) / 255) - 23;
      const fit = min + ((size - min) % (usable - 4));
      local = fit <= max ? fit : min;
    }
    if (pos + local + (local < size ? 4 : 0) > pageEnd) throw damaged();
    if (local === size) return bytes.subarray(pos, pos + size);
    const out = new Uint8Array(size);
    out.set(bytes.subarray(pos, pos + local));
    let next = view.getUint32(pos + local);
    // Each page brings bytes of a payload no larger than the file, so a looping chain ends too.
    for (let filled = local; filled < size;) {
      const start = pageStart(next);
      const n = Math.min(usable - 4, size - filled);
      out.set(bytes.subarray(start + 4, start + 4 + n), filled);
      filled += n;
      next = view.getUint32(start);
    }
    return out;
  }

  /** A record's values, in column order. */
  function record(data: Uint8Array<ArrayBuffer>): SqlValue[] {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    // varint() reads the file itself; a record may be pieced together, so it has its own.
    const read = (pos: number): [number, number] => {
      let value = 0;
      for (let i = 0; i < 9; i++) {
        const byte = data[pos++];
        if (byte === undefined) throw damaged();
        value = value * 128 + (byte & 0x7f);
        if (byte < 0x80) return [value, pos];
      }
      throw damaged();
    };
    let [headerSize, pos] = read(0);
    if (headerSize > data.length) throw damaged();
    const out: SqlValue[] = [];
    let at = headerSize;
    while (pos < headerSize) {
      let type: number;
      [type, pos] = read(pos);
      const size = type >= 12 ? (type - (type % 2 === 0 ? 12 : 13)) / 2 : [0, 1, 2, 3, 4, 6, 8, 8, 0, 0, 0, 0][type]!;
      if (at + size > data.length) throw damaged();
      if (type === 0) out.push(null);
      else if (type === 8 || type === 9) out.push(type - 8);
      else if (type === 7) out.push(dv.getFloat64(at));
      else if (type === 6) out.push(Number(dv.getBigInt64(at)));
      else if (type === 5) out.push(dv.getInt16(at) * 2 ** 32 + dv.getUint32(at + 2));
      else if (type === 4) out.push(dv.getInt32(at));
      else if (type === 3) out.push(dv.getInt8(at) * 65536 + dv.getUint16(at + 1));
      else if (type === 2) out.push(dv.getInt16(at));
      else if (type === 1) out.push(dv.getInt8(at));
      else if (type < 12) throw damaged();
      else {
        const part = data.subarray(at, at + size);
        out.push(type % 2 === 0 ? part : decoder.decode(part));
      }
      at += size;
    }
    return out;
  }

  /** Calls `onRow` for each row of the table whose b-tree starts at page `root`, in rowid order. */
  function scan(root: number, onRow: (values: SqlValue[], rowId: number) => void): void {
    const seen = new Set<number>();
    const visit = (n: number, depth: number) => {
      if (depth > MAX_DEPTH || seen.has(n)) throw damaged();
      seen.add(n);
      const start = pageStart(n);
      const end = start + usable;
      const head = n === 1 ? start + 100 : start;
      const kind = bytes[head];
      const cells = view.getUint16(head + 3);
      const pointers = head + (kind === 5 ? 12 : 8);
      if ((kind !== 5 && kind !== 13) || pointers + cells * 2 > end) throw damaged();
      for (let i = 0; i < cells; i++) {
        const cell = start + view.getUint16(pointers + i * 2);
        if (cell + 4 > end) throw damaged();
        if (kind === 5) {
          visit(view.getUint32(cell), depth + 1);
          continue;
        }
        const [size, afterSize] = varint(cell, end);
        const [rowId, pos] = varint(afterSize, end);
        onRow(record(payload(pos, size, end)), rowId);
      }
      if (kind === 5) visit(view.getUint32(head + 8), depth + 1);
    };
    visit(root, 0);
  }

  const tables = new Map<string, { root: number; columns: Column[] }>();
  // sqlite_schema: type, name, tbl_name, rootpage, sql
  scan(1, ([type, name, , root, sql]) => {
    if (type === "table" && typeof name === "string" && typeof root === "number" && typeof sql === "string")
      tables.set(name.toLowerCase(), { root, columns: columnsOf(sql) });
  });

  return {
    has: (table: string): boolean => tables.has(table),

    /** Every row of a table, by column name. A column added after a row was written is null in it. */
    rows(table: string): SqlRow[] {
      const t = tables.get(table);
      if (!t) return [];
      const out: SqlRow[] = [];
      scan(t.root, (values, rowId) => {
        const row: SqlRow = {};
        t.columns.forEach((c, i) => (row[c.name] = values[i] ?? (c.isRowId ? rowId : null)));
        out.push(row);
      });
      return out;
    },
  };
}
