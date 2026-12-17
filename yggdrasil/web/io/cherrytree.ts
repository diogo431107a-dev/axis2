// CherryTree documents in: .ctd (XML) and .ctb (SQLite), read entirely in the browser.
//   Both hold a tree of nodes. A node's page is text in runs of one formatting each, and "widgets"
//   (images, files, code boxes, tables, formulas) placed at character offsets in that text.
//   A node becomes a bullet; each line of its page a bullet inside it, lists nested by their
//   indentation; code, tables and formulas the note of the line they are in.
// The images and files are handed back apart from the bullets, which show their names until the
// importer has uploaded them. The formats are read into one model, then converted once.
import { LIMITS } from "../../shared/protocol.ts";
import type { Draft } from "../model/commands.ts";
import type { Field } from "../model/ui.ts";
import { isSafeUrl } from "../text/inline.ts";
import { SqliteError, isSqlite, openSqlite, type SqlRow } from "./sqlite.ts";

export class CherryTreeError extends Error {}

/** An image or file of the document, and where its name stands in the bullets until it is uploaded. */
export interface Attachment {
  name: string;
  bytes: () => Uint8Array<ArrayBuffer>;
  /** More than one when its node is shared: each copy shows it. */
  places: { id: string; field: Field; placeholder: string }[];
}

export interface Imported {
  drafts: Draft[];
  attachments: Attachment[];
}

export interface ReadOptions {
  newId: () => string;
  /** Yggdrasil's address, for links between nodes: `<origin>/n/<id>`. */
  origin: string;
}

// ---- The document, whichever format it came in ------------------------------------------------

interface Format {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
  /** CherryTree's link property: "webs <url>", "node <id> [anchor]", "file <base64>", "fold <base64>". */
  link: string;
}

interface Run extends Format {
  text: string;
  indent: number;
}

type Content =
  | { kind: "code"; text: string; syntax: string }
  | { kind: "table"; rows: string[][] }
  | { kind: "formula"; text: string }
  | { kind: "image"; bytes: () => Uint8Array<ArrayBuffer>; link: string }
  | { kind: "file"; bytes: () => Uint8Array<ArrayBuffer>; name: string }
  /** A place to link to. It takes up one character, like the others, and shows nothing here. */
  | { kind: "anchor" };

interface Widget {
  offset: number;
  content: Content;
}

interface CtNode {
  id: number;
  /** The node this one mirrors (its name and page are that one's), or 0. */
  masterId: number;
  name: string;
  syntax: string;
  tags: string;
  struck: boolean;
  starred: boolean;
  runs: Run[];
  widgets: Widget[];
  children: CtNode[];
}

const RICH_TEXT = "custom-colors";
const PLAIN_TEXT = "plain-text";
const LATEX_FILE = "__ct_special.tex";
const SEVEN_ZIP = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c];
const NOT_CHERRYTREE = "This isn’t a CherryTree document.";

/** Reads a CherryTree document. Throws CherryTreeError if it isn't one that can be read. */
export function parseCherryTree(bytes: Uint8Array<ArrayBuffer>, options: ReadOptions): Imported {
  if (SEVEN_ZIP.every((b, i) => bytes[i] === b)) {
    throw new CherryTreeError(
      "This document is password-protected (.ctz or .ctx). In CherryTree, save it without a password, as .ctb or .ctd, and import that.",
    );
  }
  return convert(isSqlite(bytes) ? readCtb(bytes) : readCtd(new TextDecoder().decode(bytes)), options);
}

// ---- .ctd -------------------------------------------------------------------------------------

/** Parses XML, or returns null if it isn't well formed. */
function parseXml(xml: string): Element | null {
  // Pasted text can leave control characters in a document that XML doesn't allow. The declaration
  // names an encoding, which no longer matters: this is text already. Line breaks are one character
  // each, as XML has them, or every offset after one would be off.
  // oxlint-disable-next-line no-control-regex
  const allowed = xml.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/\r\n?/g, "\n");
  const doc = new DOMParser().parseFromString(allowed.replace(/^\s*<\?xml\s[^>]*\?>\s*/, ""), "text/xml");
  return doc.getElementsByTagName("parsererror").length > 0 ? null : doc.documentElement;
}

const isTrue = (v: string | null) => v !== null && /^(1|true)$/i.test(v.trim());
const childrenNamed = (el: Element, name: string) => [...el.children].filter((c) => c.tagName === name);
const attr = (el: Element, name: string) => el.getAttribute(name) ?? "";
const idOf = (text: string) => Number.parseInt(text, 10) || 0;

function readCtd(xml: string): CtNode[] {
  if (!/<cherrytree[\s/>]/.test(xml)) throw new CherryTreeError(NOT_CHERRYTREE);
  const root = parseXml(xml);
  if (!root) throw new CherryTreeError("This file isn’t valid XML.");
  if (root.tagName !== "cherrytree") throw new CherryTreeError(NOT_CHERRYTREE);
  const starred = new Set(childrenNamed(root, "bookmarks").flatMap((b) => attr(b, "list").split(",").map(idOf)));
  const read = (el: Element): CtNode => {
    const id = idOf(attr(el, "unique_id"));
    return {
      id,
      masterId: idOf(attr(el, "master_id")),
      name: attr(el, "name"),
      syntax: attr(el, "prog_lang") || RICH_TEXT,
      tags: attr(el, "tags"),
      struck: isTrue(el.getAttribute("is_strikethrough")),
      starred: starred.has(id),
      runs: runsOf(el),
      widgets: [...el.children].flatMap(widgetOf),
      children: childrenNamed(el, "node").map(read),
    };
  };
  return childrenNamed(root, "node").map(read);
}

const runsOf = (el: Element): Run[] =>
  childrenNamed(el, "rich_text").map((r) => ({
    text: r.textContent ?? "",
    bold: attr(r, "weight") === "heavy" || /^h[1-6]$/.test(attr(r, "scale")),
    italic: attr(r, "style") === "italic",
    strike: isTrue(r.getAttribute("strikethrough")),
    code: attr(r, "family") === "monospace",
    link: attr(r, "link"),
    indent: idOf(attr(r, "indent")),
  }));

const tableOf = (el: Element): Content => {
  const rows = childrenNamed(el, "row").map((row) => childrenNamed(row, "cell").map((c) => c.textContent ?? ""));
  // The heading row is stored last.
  const heading = rows.pop();
  return { kind: "table", rows: heading ? [heading, ...rows] : [] };
};

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/\s+/g, ""));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function widgetOf(el: Element): Widget[] {
  const text = () => el.textContent ?? "";
  let content: Content;
  if (el.tagName === "codebox") content = { kind: "code", text: text(), syntax: attr(el, "syntax_highlighting") };
  else if (el.tagName === "table") content = tableOf(el);
  else if (el.tagName !== "encoded_png") return [];
  else if (attr(el, "anchor")) content = { kind: "anchor" };
  else if (attr(el, "filename") === LATEX_FILE) content = { kind: "formula", text: text() };
  else {
    const data = text();
    const bytes = () => fromBase64(data);
    const name = attr(el, "filename");
    content = name ? { kind: "file", name, bytes } : { kind: "image", link: attr(el, "link"), bytes };
  }
  return [{ offset: idOf(attr(el, "char_offset")), content }];
}

// ---- .ctb -------------------------------------------------------------------------------------

function readCtb(bytes: Uint8Array<ArrayBuffer>): CtNode[] {
  try {
    const db = openSqlite(bytes);
    if (!db.has("node") || !db.has("children")) throw new CherryTreeError(NOT_CHERRYTREE);
    return nodesFromTables((name) => db.rows(name));
  } catch (err) {
    throw err instanceof SqliteError ? new CherryTreeError(err.message) : err;
  }
}

const num = (v: SqlRow[string] | undefined) => (typeof v === "number" ? v : 0);
const str = (v: SqlRow[string] | undefined) =>
  typeof v === "string" ? v : v instanceof Uint8Array ? new TextDecoder().decode(v) : "";
const blob = (v: SqlRow[string] | undefined) =>
  v instanceof Uint8Array ? v : new TextEncoder().encode(typeof v === "string" ? v : "");

function groupBy(rows: SqlRow[], column: string): Map<number, SqlRow[]> {
  const out = new Map<number, SqlRow[]>();
  for (const row of rows) {
    const key = num(row[column]);
    const list = out.get(key);
    if (list) list.push(row);
    else out.set(key, [row]);
  }
  return out;
}

/** The nodes of a .ctb document from its tables (by name; one it doesn't have is empty). */
export function nodesFromTables(rows: (table: string) => SqlRow[]): CtNode[] {
  const nodes = new Map(rows("node").map((r) => [num(r.node_id), r]));
  const starred = new Set(rows("bookmark").map((r) => num(r.node_id)));
  const codeboxes = groupBy(rows("codebox"), "node_id");
  const tables = groupBy(rows("grid"), "node_id");
  const images = groupBy(rows("image"), "node_id");
  const children = groupBy(rows("children"), "father_id");
  for (const list of children.values()) list.sort((a, b) => num(a.sequence) - num(b.sequence));

  const widgetsOf = (id: number, node: SqlRow): Widget[] => [
    ...(node.has_codebox ? (codeboxes.get(id) ?? []) : []).map((r): Widget => ({
      offset: num(r.offset),
      content: { kind: "code", text: str(r.txt), syntax: str(r.syntax) },
    })),
    ...(node.has_table ? (tables.get(id) ?? []) : []).flatMap((r): Widget[] => {
      const el = parseXml(str(r.txt));
      return el ? [{ offset: num(r.offset), content: tableOf(el) }] : [];
    }),
    ...(node.has_image ? (images.get(id) ?? []) : []).map((r): Widget => {
      const name = str(r.filename);
      const bytes = () => blob(r.png);
      return {
        offset: num(r.offset),
        content: str(r.anchor)
          ? { kind: "anchor" }
          : name === LATEX_FILE
            ? { kind: "formula", text: str(r.png) }
            : name
              ? { kind: "file", name, bytes }
              : { kind: "image", link: str(r.link), bytes },
      };
    }),
  ];

  const seen = new Set<number>();
  const read = (place: SqlRow): CtNode[] => {
    const id = num(place.node_id);
    // A node is in one place only; a damaged file could put it inside itself.
    if (seen.has(id)) return [];
    seen.add(id);
    const node = nodes.get(id) ?? {};
    const syntax = str(node.syntax) || RICH_TEXT;
    const rich = syntax === RICH_TEXT;
    const text = str(node.txt);
    const page = rich && text ? parseXml(text) : null;
    return [
      {
        id,
        masterId: num(place.master_id),
        name: str(node.name),
        syntax,
        tags: str(node.tags),
        // is_richtxt also holds the title's look: bit 29 is strikethrough.
        struck: Math.floor(num(node.is_richtxt) / 2 ** 29) % 2 === 1,
        starred: starred.has(id),
        // A page that can't be parsed comes in as it is stored, rather than not at all.
        runs: page ? runsOf(page) : text ? [{ ...PLAIN, text, indent: 0 }] : [],
        widgets: rich ? widgetsOf(id, node) : [],
        children: (children.get(id) ?? []).flatMap(read),
      },
    ];
  };
  return (children.get(0) ?? []).flatMap(read);
}

// ---- Pages as bullets -------------------------------------------------------------------------

const PLAIN: Format = { bold: false, italic: false, strike: false, code: false, link: "" };

/** Text in one formatting, or a widget, in the order they stand on the page. */
type Piece = Run | { content: Content };
const isText = (p: Piece): p is Run => "text" in p;

/**
 * The page with its widgets in place. Offsets count Unicode characters (not JavaScript's UTF-16
 * units), and each widget before counts as one.
 */
function layOut(runs: readonly Run[], widgets: readonly Widget[]): Piece[] {
  const waiting = [...widgets].sort((a, b) => a.offset - b.offset);
  const out: Piece[] = [];
  let next = 0;
  let pos = 0;
  for (const run of runs) {
    const { text } = run;
    let from = 0;
    for (let i = 0; i < text.length && next < waiting.length;) {
      while (next < waiting.length && waiting[next]!.offset <= pos) {
        if (i > from) out.push({ ...run, text: text.slice(from, i) });
        from = i;
        out.push({ content: waiting[next++]!.content });
        pos++;
      }
      i += text.codePointAt(i)! > 0xffff ? 2 : 1;
      pos++;
    }
    if (from < text.length) out.push({ ...run, text: text.slice(from) });
  }
  for (const w of waiting.slice(next)) out.push({ content: w.content });
  return out;
}

/** More of a line than this goes on in another bullet, so that with its markup it stays within LIMITS. */
const LINE_CHARS = 50_000;
/** A note's share of LIMITS.fieldChars: names in it grow when the files are uploaded. */
const NOTE_CHARS = LIMITS.fieldChars - 10_000;

function linesOf(pieces: readonly Piece[]): Piece[][] {
  const lines: Piece[][] = [[]];
  let length = 0;
  const start = () => {
    lines.push([]);
    length = 0;
  };
  for (const piece of pieces) {
    if (!isText(piece)) {
      lines.at(-1)!.push(piece);
      continue;
    }
    piece.text.split(/\r\n?|\n/).forEach((part, i) => {
      if (i > 0) start();
      for (let rest = part; rest;) {
        if (length >= LINE_CHARS) start();
        // Never between the two halves of one character.
        let n = LINE_CHARS - length;
        if (n < rest.length && rest.codePointAt(n - 1)! > 0xffff) n++;
        lines.at(-1)!.push({ ...piece, text: rest.slice(0, n) });
        length += Math.min(n, rest.length);
        rest = rest.slice(n);
      }
    });
  }
  return lines;
}

/** Cuts text into parts a note can hold, at line breaks where there are any. */
function noteParts(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > NOTE_CHARS) {
    const line = rest.lastIndexOf("\n", NOTE_CHARS);
    const cut = line > 0 ? line : NOTE_CHARS;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(line > 0 ? cut + 1 : cut);
  }
  parts.push(rest);
  return parts;
}

// CherryTree's lists are text: 3 spaces per level, then a bullet, a box or a number, then a space.
const LIST_ITEM = /^\s*(?:(?:[•◇▪\-→⇒]|([☐☑☒])) |(?=[1-9]\d*[.)\->] ))/;

/** Code as markup: between backticks nothing in it counts as markup. It can't hold one itself. */
const asCode = (text: string) => (text && !text.includes("`") ? `\`${text}\`` : text);

/** What a widget shown in a note says there, in parts a note can hold, and what it is called. */
function blockOf(content: Content): { label: string; parts: string[] } | null {
  switch (content.kind) {
    case "code": {
      const named = content.syntax && content.syntax !== PLAIN_TEXT;
      const parts = noteParts(content.text.replace(/\r\n?/g, "\n").replace(/\s+$/, "")).map(asCode);
      return { label: named ? `Code (${content.syntax})` : "Code", parts };
    }
    case "table": {
      const rows = content.rows.map((row) => row.map((cell) => cell.trim().replace(/\s*\n\s*/g, " ")).join(" | "));
      return { label: "Table", parts: noteParts(rows.join("\n")) };
    }
    case "formula": {
      const body = /\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(content.text)?.[1] ?? content.text;
      return { label: "Formula", parts: noteParts(body.trim()).map(asCode) };
    }
    default:
      return null;
  }
}

/** A link with its address, or the text alone where a link can't lead anywhere. */
function linkMarkup(text: string, url: string, next: string): string {
  if (!text.trim()) return text;
  if (!isSafeUrl(url)) return text === url ? text : `${text} (${url})`;
  const address = url.replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
  // An address on its own is a link already, if it ends where the text does.
  if (text === address && /^https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]$/.test(text) && !/^\S/.test(next)) return text;
  return `[${text.replace(/\[/g, "(").replace(/\]/g, ")")}](${address})`;
}

const MARKS = [
  ["bold", "**"],
  ["italic", "__"],
  ["strike", "~~"],
] as const;

/** Runs of a line as markup: each formatting around the longest stretch that has it. */
function markup(runs: readonly Run[], linkOf: (run: Run, next: string) => string, depth = 0): string {
  const mark = MARKS[depth];
  if (!mark) {
    return runs
      .map((r, i) => {
        if (r.link) return linkOf(r, runs[i + 1]?.text ?? "");
        return r.code && r.text.trim() ? asCode(r.text) : r.text;
      })
      .join("");
  }
  const [name, marker] = mark;
  let out = "";
  for (let i = 0; i < runs.length;) {
    let end = i + 1;
    while (end < runs.length && runs[end]![name] === runs[i]![name]) end++;
    const inner = markup(runs.slice(i, end), linkOf, depth + 1);
    const core = inner.trim();
    // Spaces stay outside, and text holding the marker itself would end it early.
    if (!runs[i]![name] || !core || core.includes(marker)) out += inner;
    else {
      const start = inner.indexOf(core);
      out += inner.slice(0, start) + marker + core + marker + inner.slice(start + core.length);
    }
    i = end;
  }
  return out;
}

/** Neighbouring runs that look the same as one; a link is one run, however it is formatted inside. */
function joined(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const last = out.at(-1);
    const same = last && last.link === run.link;
    if (same && run.link) {
      last.text += run.text;
      for (const key of ["bold", "italic", "strike", "code"] as const) last[key] &&= run[key];
    } else if (same && (["bold", "italic", "strike", "code"] as const).every((k) => last[k] === run[k])) {
      last.text += run.text;
    } else out.push({ ...run });
  }
  return out;
}

/** CherryTree separates a node's tags with spaces; characters a #tag can't have become "-". */
const tagsMarkup = (tags: string) =>
  tags
    .split(/[\s,]+/)
    .map((t) =>
      t
        .replace(/[^\p{L}\p{N}_\-/.]+/gu, "-")
        .replace(/^[^\p{L}\p{N}_]+/u, "")
        .replace(/[./-]+$/, ""),
    )
    .filter(Boolean)
    .map((t) => ` #${t}`)
    .join("");

function convert(roots: readonly CtNode[], { newId, origin }: ReadOptions): Imported {
  const byId = new Map<number, CtNode>();
  const bulletOf = new Map<CtNode, string>();
  const index = (node: CtNode) => {
    bulletOf.set(node, newId());
    if (!byId.has(node.id)) byId.set(node.id, node);
    node.children.forEach(index);
  };
  roots.forEach(index);

  // One per image or file, however many copies of its node there are.
  const attachments = new Map<Content, Attachment>();
  const names = new Set<string>();
  let images = 0;
  /** Adds a place where an image or file is shown, and returns what stands there for now. */
  function attach(content: Content & { kind: "image" | "file" }, draft: Draft, field: Field): string {
    let attachment = attachments.get(content);
    if (!attachment) {
      const given =
        content.kind === "image"
          ? `image-${++images}.png`
          : // Only the name of a path, and no brackets, which would end its markup early.
            content.name
              .replace(/^.*[/\\]/, "")
              .replace(/\[/g, "(")
              .replace(/\]/g, ")")
              .replace(/\s+/g, " ")
              .trim() || "file";
      const [, stem, ext] = /^(.*?)(\.[^.]{1,20})?$/.exec(given)!;
      // Each has a name of its own, so one can't be put in another's place.
      let name = `${stem!.slice(0, 200)}${ext ?? ""}`;
      for (let n = 2; names.has(name); n++) name = `${stem!.slice(0, 200)} (${n})${ext ?? ""}`;
      names.add(name);
      attachments.set(content, (attachment = { name, bytes: content.bytes, places: [] }));
    }
    const placeholder = `[${attachment.name}]`;
    attachment.places.push({ id: (draft.id ??= newId()), field, placeholder });
    return placeholder;
  }

  function linkOf({ text, link }: Pick<Run, "text" | "link">, next: string): string {
    const [type, target = ""] = link.split(" ");
    if (type === "webs") {
      const url = link.slice(5).trim();
      return linkMarkup(text, /^www\./i.test(url) ? `http://${url}` : url, next);
    }
    if (type === "node") {
      const node = byId.get(idOf(target));
      return node ? linkMarkup(text, `${origin}/n/${bulletOf.get(node)}`, next) : text;
    }
    if (type === "file" || type === "fold") {
      try {
        const path = new TextDecoder().decode(fromBase64(target));
        return text.includes(path) || !text.trim() ? text : `${text} (${path})`;
      } catch {
        // not base64: the text is all there is
      }
    }
    return text;
  }

  /** A line's text and images as markup, for `draft`'s text or note. */
  function inline(pieces: readonly Piece[], draft: Draft, field: Field): string {
    const runs = pieces.flatMap((p): Run[] => {
      if (isText(p)) return [p];
      const { content } = p;
      if (content.kind !== "image" && content.kind !== "file") return [];
      const shown: Run = { ...PLAIN, text: attach(content, draft, field), indent: 0 };
      if (content.kind === "file" || !content.link) return [shown];
      return [shown, { ...PLAIN, text: ` ${linkOf({ text: "link", link: content.link }, "")}`, indent: 0 }];
    });
    const text = markup(joined(runs), linkOf).trim();
    if (text.length <= NOTE_CHARS) return text;
    return runs
      .map((r) => r.text)
      .join("")
      .trim();
  }

  const addNote = (draft: Draft, text: string, between: string): boolean => {
    const note = draft.note ? draft.note + between + text : text;
    if (note.length > NOTE_CHARS + 2) return false;
    draft.note = note;
    return true;
  };

  /** Puts code, a table or a formula in a bullet's note; what doesn't fit goes into bullets inside it. */
  function addBlock(draft: Draft, content: Content): void {
    const block = blockOf(content);
    if (!block) return;
    if (!draft.content) draft.content = block.label;
    for (const part of block.parts) {
      if (!part || (draft.children.length === 0 && addNote(draft, part, "\n\n"))) continue;
      draft.children.push({ content: `${block.label}, continued`, note: part, children: [] });
    }
  }

  /** A page's lines as bullets, each inside the one above it that is indented less. */
  function page(node: CtNode): Draft[] {
    const out: Draft[] = [];
    const above: { indent: number; draft: Draft; listItem: boolean }[] = [];
    for (const line of linesOf(layOut(node.runs, node.widgets))) {
      const text = line.map((p) => (isText(p) ? p.text : "\ufffc")).join("");
      if (!text.trim()) continue;
      const item = LIST_ITEM.exec(text);
      const spaces = /^\s*/.exec(text)![0].replace(/\t/g, "    ").length;
      const first = line.find(isText);
      const indent = spaces + 3 * (first?.indent ?? 0);

      // A line without a bullet, as far in as the text of the list item above, goes on with it.
      const last = above.at(-1);
      if (!item && last?.listItem && spaces > 0 && indent >= last.indent + 2 && line.every(isText)) {
        if (addNote(last.draft, inline(line, last.draft, "note"), "\n")) continue;
      }

      const draft: Draft = { content: "", children: [] };
      draft.content = inline(item ? withoutStart(line, item[0].length) : line, draft, "content");
      if (item?.[1] && item[1] !== "☐") draft.completed = true;
      for (const p of line) if (!isText(p)) addBlock(draft, p.content);
      // Only an anchor, or an empty list item.
      if (!draft.content && !draft.note) continue;
      while (above.length > 0 && above.at(-1)!.indent >= indent) above.pop();
      (above.at(-1)?.draft.children ?? out).push(draft);
      above.push({ indent, draft, listItem: item !== null });
    }
    return out;
  }

  const bullet = (node: CtNode): Draft => {
    // A shared node has only its place and its subnodes; the rest is its master's.
    const seen = new Set<CtNode>();
    let source = node;
    while (source.masterId > 0 && !seen.has(source)) {
      seen.add(source);
      source = byId.get(source.masterId) ?? { ...source, masterId: 0 };
    }
    const draft: Draft = {
      id: bulletOf.get(node)!,
      content: (source.name.replace(/\s+/g, " ").trim() + tagsMarkup(source.tags)).trim().slice(0, NOTE_CHARS),
      children: [],
    };
    if (source.syntax === RICH_TEXT || source.syntax === PLAIN_TEXT) draft.children = page(source);
    else {
      const text = source.runs.map((r) => r.text).join("");
      addBlock(draft, { kind: "code", text, syntax: source.syntax });
    }
    draft.children.push(...node.children.map(bullet));
    if (source.struck) draft.completed = true;
    if (node.starred) draft.starred = true;
    if (draft.children.length > 0) draft.collapsed = true;
    return draft;
  };

  const drafts = roots.map(bullet);
  return { drafts, attachments: [...attachments.values()] };
}

/** A line without its first `length` characters. */
function withoutStart(line: readonly Piece[], length: number): Piece[] {
  let left = length;
  return line.map((p) => {
    if (!isText(p) || left === 0) return p;
    const cut = Math.min(left, p.text.length);
    left -= cut;
    return { ...p, text: p.text.slice(cut) };
  });
}
