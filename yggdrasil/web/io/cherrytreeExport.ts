// Bullets out as a CherryTree document (.ctd, its XML format), made entirely in the browser.
//   A bullet with bullets inside becomes a node, and so does every bullet at the top. A bullet
//   with none becomes a line on its parent's page. Pages are laid out as cherrytree.ts reads
//   them: runs of text, then the images, files and code boxes at their character offsets.
import { IMAGE_TYPES, isUuid, type Node } from "../../shared/protocol.ts";
import { isFileUrl, tokenize, type Token } from "../text/inline.ts";
import type { TextSource } from "./plaintext.ts";

/** An uploaded file as the document holds it. */
export interface Embedded {
  /** CherryTree shows only PNG; any other image goes in as a file to open. */
  png: boolean;
  base64: BlobPart;
}

/** What each uploaded file (by its /api/files/… address) became; null if it can't be had. */
export type EmbeddedFiles = ReadonlyMap<string, Embedded | null>;

export interface CtdOptions {
  /** Yggdrasil's address, which links between bullets start with. */
  origin: string;
  /** The files to put in. Without it (for a preview) "…" stands for each one's contents. */
  files?: EmbeddedFiles;
}

/** Text safe in XML: escaped, and without the characters XML can't hold at all. */
const escapeXml = (s: string) =>
  s
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const escapeAttr = (s: string) =>
  escapeXml(s).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;").replace(/\r/g, "&#13;");

type Attrs = Record<string, string>;
const attrs = (a: Attrs) =>
  Object.entries(a)
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join("");

/** What tokens say without their markup. */
const wordsOf = (tokens: readonly Token[]): string =>
  tokens
    .map((t) => {
      switch (t.type) {
        case "bold":
        case "italic":
        case "strike":
          return wordsOf(t.children);
        case "date":
          return t.time ? `${t.date} ${t.time}` : t.date;
        case "url":
          return t.url;
        case "image":
          return t.alt;
        case "file":
          return t.name;
        default:
          return t.text;
      }
    })
    .join("");

const some = (tokens: readonly Token[], types: readonly Token["type"][]): boolean =>
  tokens.some((t) => types.includes(t.type) || ("children" in t && some(t.children, types)));

/** The code in a note that is nothing else, as an imported code box is. */
const onlyCode = (note: string) => /^`([^`]+)`$/.exec(note.trim())?.[1] ?? null;
/** The name an imported code box gets, with its language. */
const CODE_LABEL = /^Code(?: \((.+)\))?$/;

/** A title's words, and the tags at its end, which CherryTree keeps apart from it. */
function titleOf(content: string): { name: string; tags: string[] } {
  const tokens = tokenize(content);
  const tags: string[] = [];
  for (;;) {
    const last = tokens.at(-1);
    if (last?.type === "text" && !last.text.trim()) tokens.pop();
    else if (last?.type === "tag" && wordsOf(tokens.slice(0, -1)).trim()) {
      tags.unshift(last.name);
      tokens.pop();
    } else break;
  }
  return { name: wordsOf(tokens).trim(), tags };
}

/** A node's page as it is written: text at its end, or a widget, which takes up one character. */
class Page {
  readonly #runs: { attrs: string; text: string }[] = [];
  readonly #widgets: BlobPart[] = [];
  #pos = 0;
  readonly #files: EmbeddedFiles | undefined;
  readonly #linkTo: (url: string) => string;
  readonly #origin: string;

  constructor(options: CtdOptions, linkTo: (url: string) => string) {
    this.#files = options.files;
    this.#origin = options.origin;
    this.#linkTo = linkTo;
  }

  text(text: string, look: Attrs = {}): void {
    // Counted as it will be read: what XML drops isn't there, and a pair of surrogates is one.
    // oxlint-disable-next-line no-control-regex
    const kept = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
    if (!kept) return;
    for (const _ of kept) this.#pos++;
    const key = attrs(look);
    const last = this.#runs.at(-1);
    if (last?.attrs === key) last.text += kept;
    else this.#runs.push({ attrs: key, text: kept });
  }

  /** Starts a new line, unless the page is still empty. */
  line(): void {
    if (this.#pos > 0) this.text("\n");
  }

  code(text: string, syntax: string): void {
    const look = { frame_width: "700", frame_height: String(Math.min(500, 30 + 20 * text.split("\n").length)) };
    const more = { width_in_pixels: "1", syntax_highlighting: syntax, highlight_brackets: "1", show_line_numbers: "0" };
    this.#widget("codebox", { ...look, ...more }, escapeXml(text));
  }

  markup(source: string, look: Attrs = {}): void {
    this.#tokens(tokenize(source), look);
  }

  #tokens(tokens: readonly Token[], look: Attrs): void {
    for (const t of tokens) {
      switch (t.type) {
        case "bold":
          this.#tokens(t.children, { ...look, weight: "heavy" });
          break;
        case "italic":
          this.#tokens(t.children, { ...look, style: "italic" });
          break;
        case "strike":
          this.#tokens(t.children, { ...look, strikethrough: "true" });
          break;
        case "code":
          this.text(t.text, { ...look, family: "monospace" });
          break;
        case "link":
        case "url":
          this.text(t.type === "url" ? t.url : t.text, { ...look, link: this.#linkTo(t.url) });
          break;
        case "image":
        case "file":
          this.#file(t.type === "image" ? t.alt || "image.png" : t.name, t.url, t.type === "image", look);
          break;
        default:
          this.text(wordsOf([t]), look);
      }
    }
  }

  #file(name: string, url: string, image: boolean, look: Attrs): void {
    const file = this.#files ? this.#files.get(url) : { png: image, base64: "…" };
    // One that can't be had stays a link to where it was.
    if (!file) return this.text(name, { ...look, link: `webs ${this.#origin}${url}` });
    if (image && file.png) this.#widget("encoded_png", { link: "" }, file.base64);
    else this.#widget("encoded_png", { filename: name, time: String(Math.floor(Date.now() / 1000)) }, file.base64);
  }

  #widget(tag: string, look: Attrs, body: BlobPart): void {
    const place = { char_offset: String(this.#pos++), justification: "left" };
    this.#widgets.push(`<${tag}${attrs({ ...place, ...look })}>`, body, `</${tag}>\n`);
  }

  xml(): BlobPart[] {
    return [...this.#runs.map((r) => `<rich_text${r.attrs}>${escapeXml(r.text)}</rich_text>\n`), ...this.#widgets];
  }
}

/** Whether a bullet is a node of the document, when it isn't at its top. */
const isNode = (tree: TextSource, id: string) => tree.children(id).length > 0;

/** The bullets and everything under them as a .ctd document, in parts for a Blob. */
export function toCtd(tree: TextSource, ids: readonly string[], options: CtdOptions): BlobPart[] {
  const numbers = new Map<string, number>();
  const bookmarks: number[] = [];
  const number = (id: string) => {
    const node = tree.get(id);
    if (!node) return;
    numbers.set(id, numbers.size + 1);
    if (node.starred) bookmarks.push(numbers.size);
    for (const kid of tree.children(id)) if (isNode(tree, kid)) number(kid);
  };
  ids.forEach(number);

  const linkTo = (url: string) => {
    const path = url.startsWith(`${options.origin}/n/`) ? url.slice(options.origin.length + 3) : "";
    const node = isUuid(path) ? numbers.get(path.toLowerCase()) : undefined;
    return node === undefined ? `webs ${url}` : `node ${node}`;
  };

  /** A note under what it belongs to: a code box if it is only code, else its text. */
  const note = (page: Page, text: string, syntax: string | undefined, look: Attrs) => {
    if (!text.trim()) return;
    const code = onlyCode(text);
    page.line();
    if (code !== null && (code.includes("\n") || syntax !== undefined)) page.code(code, syntax ?? "plain-text");
    else page.markup(text, look);
  };

  const line = (page: Page, node: Node) => {
    const label = onlyCode(node.note) !== null ? CODE_LABEL.exec(node.content) : null;
    if (!label || node.completedAt) {
      page.line();
      if (node.completedAt) page.text("☑ ");
      page.markup(node.content);
    }
    note(page, node.note, label ? (label[1] ?? "plain-text") : undefined, { indent: "1" });
  };

  const parts: BlobPart[] = ['<?xml version="1.0" encoding="UTF-8"?>\n<cherrytree>\n'];
  parts.push(`<bookmarks list="${bookmarks.join(",")}"/>\n`);
  const now = String(Math.floor(Date.now() / 1000));
  const write = (id: string) => {
    const node = tree.get(id);
    if (!node) return;
    const { name, tags } = titleOf(node.content);
    const page = new Page(options, linkTo);
    // A title is plain text, so one that leads or shows something is repeated where it can.
    if (some(tokenize(node.content), ["link", "url", "image", "file"])) page.markup(node.content);
    note(page, node.note, undefined, {});
    const kids = tree.children(id);
    for (const kid of kids) if (!isNode(tree, kid)) line(page, tree.get(kid)!);
    const look = {
      unique_id: String(numbers.get(id)),
      master_id: "0",
      name,
      prog_lang: "custom-colors",
      tags: tags.join(" "),
      readonly: "0",
      nosearch_me: "0",
      nosearch_ch: "0",
      custom_icon_id: "0",
      is_bold: "0",
      is_italic: "0",
      is_underline: "0",
      is_strikethrough: node.completedAt ? "1" : "0",
      foreground: "",
      ts_creation: now,
      ts_lastsave: now,
    };
    parts.push(`<node${attrs(look)}>\n`, ...page.xml());
    for (const kid of kids) if (isNode(tree, kid)) write(kid);
    parts.push("</node>\n");
  };
  ids.forEach(write);
  parts.push("</cherrytree>\n");
  return parts;
}

/** The uploaded files that bullets and everything under them show or link to, each once. */
export function filesIn(tree: TextSource, ids: readonly string[]): { url: string; name: string; image: boolean }[] {
  const out = new Map<string, { url: string; name: string; image: boolean }>();
  const look = (tokens: readonly Token[]) => {
    for (const t of tokens) {
      if ("children" in t) look(t.children);
      else if ((t.type === "image" || t.type === "file") && isFileUrl(t.url)) {
        const image = t.type === "image" || (out.get(t.url)?.image ?? false);
        out.set(t.url, { url: t.url, name: t.type === "image" ? t.alt || "image" : t.name, image });
      }
    }
  };
  const walk = (id: string) => {
    const node = tree.get(id);
    if (!node) return;
    for (const text of [node.content, node.note]) if (text.includes("](")) look(tokenize(text));
    tree.children(id).forEach(walk);
  };
  ids.forEach(walk);
  return [...out.values()];
}

/** Bytes as base64, a piece at a time: one string couldn't hold a large file. */
export async function toBase64(data: Blob): Promise<Blob> {
  const STEP = 3 * 256 * 1024; // a multiple of 3, so the pieces join without padding between them
  const parts: string[] = [];
  for (let at = 0; at < data.size; at += STEP) {
    const bytes = new Uint8Array(await data.slice(at, at + STEP).arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    parts.push(btoa(binary));
  }
  return new Blob(parts);
}

/** An image as PNG, or null if this browser can't read it. */
async function toPng(image: Blob): Promise<Blob | null> {
  if (image.type === "image/png") return image;
  try {
    const bitmap = await createImageBitmap(image);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    bitmap.close();
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return png?.type === "image/png" ? png : null;
  } catch {
    return null;
  }
}

/** Downloads the files a document needs, one at a time. `progress` is told before each. */
export async function embedFiles(
  files: readonly { url: string; image: boolean }[],
  progress: (done: number) => void,
  signal?: AbortSignal,
): Promise<Map<string, Embedded | null>> {
  const out = new Map<string, Embedded | null>();
  for (const { url, image } of files) {
    progress(out.size);
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error(`the server answered ${res.status}`);
      const data = await res.blob();
      const png = image && IMAGE_TYPES.has(data.type) ? await toPng(data) : null;
      out.set(url, { png: png !== null, base64: await toBase64(png ?? data) });
    } catch (err) {
      if (signal?.aborted) throw err;
      console.error(`${url}:`, err);
      out.set(url, null);
    }
  }
  return out;
}
