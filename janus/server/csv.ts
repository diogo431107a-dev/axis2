// KeePassXC's CSV, both ways, as its own CsvExporter writes it: the columns below, every field in
// double quotes (a quote inside doubled), UTF-8 without a byte order mark, lines ending in "\n".
// A field may hold line breaks (notes). Group is the path from KeePassXC's root group, whose name
// comes first ("Root/Work/Servers"); entries in its recycle bin are left out when reading.
import { DataFileError } from "@axis2/data-exchange/server";
import { EMPTY_FIELDS, VaultError, entryFields, groupName, totpParams } from "./vault.ts";
import type { AddedEntry, JanusFile, DataGroup } from "./data.ts";

export const KEEPASS_COLUMNS = [
  "Group",
  "Title",
  "Username",
  "Password",
  "URL",
  "Notes",
  "TOTP",
  "Icon",
  "Last Modified",
  "Created",
] as const;

/** The name KeePassXC gives its root group; the first part of every Group. */
const ROOT = "Root";
const RECYCLE_BIN = "Recycle Bin";

const quote = (field: string) => `"${field.replaceAll('"', '""')}"`;
/** An ISO time in UTC to the second, as KeePassXC writes them. */
const isoSeconds = (iso: string) => `${iso.slice(0, 19)}Z`;

/** Janus's file (Your data's JSON) as KeePassXC's CSV. */
export function toKeepassCsv(file: Pick<JanusFile, "entries" | "groups">): string {
  const lines = [KEEPASS_COLUMNS.map(quote).join(",")];
  const walk = (path: string[], entries: JanusFile["entries"], groups: DataGroup[]) => {
    for (const e of entries) {
      lines.push(
        [
          [ROOT, ...path].join("/"),
          e.title,
          e.username,
          e.password,
          e.url,
          e.notes,
          e.totp ?? "",
          "0",
          isoSeconds(e.updatedAt),
          isoSeconds(e.createdAt),
        ]
          .map(quote)
          .join(","),
      );
    }
    for (const g of groups) walk([...path, g.name], g.entries, g.groups);
  };
  walk([], file.entries, file.groups);
  return `${lines.join("\n")}\n`;
}

/** Splits CSV text into rows of fields (RFC 4180: quoted fields may hold commas, quotes and line breaks). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    // A blank line is no row.
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  };
  for (; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") endField();
    else if (c === "\n") endRow();
    else if (c === "\r") {
      if (text[i + 1] === "\n") i++;
      endRow();
    } else field += c;
  }
  if (quoted) throw new DataFileError(`row ${rows.length + 1}`, "a quoted field never ends");
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

const timeOr = (value: string | undefined, fallback: string) =>
  value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : fallback;

/**
 * The entries of a KeePassXC CSV, checked. Columns are found by their names in the first row
 * (any order, any case), so other apps' CSVs with the same headers work too. The first part of
 * Group, KeePassXC's root group, is dropped; rows in its recycle bin are skipped. TOTP may be an
 * otpauth:// link or a bare Base32 secret. Icon is ignored. A bad row refuses the whole file.
 */
export function readKeepassCsv(text: string, max: number): AddedEntry[] {
  const rows = parseCsv(text);
  const header = rows.shift()?.map((h) => h.trim().toLowerCase());
  if (!header) throw new DataFileError("row 1", "the file is empty");
  const column = new Map(header.map((h, i) => [h, i]));
  if (!column.has("title") || !column.has("password")) {
    throw new DataFileError(
      "row 1",
      "this isn't KeePassXC's CSV: the first row must name the columns, Title and Password among them",
    );
  }
  if (rows.length > max) throw new DataFileError(`row ${max + 2}`, `at most ${max} entries can be imported at once`);
  const get = (row: string[], name: string) => {
    const i = column.get(name);
    return i === undefined ? undefined : row[i];
  };
  const now = new Date().toISOString();
  const entries: AddedEntry[] = [];
  rows.forEach((row, r) => {
    const where = `row ${r + 2}`;
    try {
      const path = (get(row, "group") ?? "").split("/").map((p) => p.trim());
      path.shift(); // KeePassXC's root group
      if (path[0] === RECYCLE_BIN) return;
      const group = path.filter(Boolean).map((name) => groupName(name));
      const fields = {
        ...EMPTY_FIELDS,
        ...entryFields({
          title: get(row, "title") ?? "",
          username: get(row, "username") ?? "",
          password: get(row, "password") ?? "",
          url: get(row, "url") ?? "",
          notes: (get(row, "notes") ?? "").replace(/\r\n?/g, "\n"),
        }),
      };
      const secret = get(row, "totp")?.trim();
      entries.push({
        group,
        fields,
        totp: secret ? totpParams(secret) : null,
        times: { createdAt: timeOr(get(row, "created"), now), updatedAt: timeOr(get(row, "last modified"), now) },
      });
    } catch (err) {
      if (err instanceof VaultError) throw new DataFileError(where, err.message);
      throw err;
    }
  });
  return entries;
}
