import { afterEach, describe, expect, it, vi } from "vitest";
import type { Node } from "../../shared/protocol.ts";
import { insertDrafts, type Ctx, type Draft } from "../model/commands.ts";
import { Store } from "../model/store.ts";
import { parseCherryTree } from "./cherrytree.ts";
import { embedFiles, filesIn, toBase64, toCtd, type Embedded } from "./cherrytreeExport.ts";
import type { TextSource } from "./plaintext.ts";

const ORIGIN = "https://y.example";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FILE = `/api/files/${uuid(900)}`;
const FILE2 = `/api/files/${uuid(901)}`;

function treeOf(drafts: Draft[]): { tree: TextSource; ids: string[] } {
  const store = new Store();
  let n = 0;
  const ctx: Ctx = {
    get: (id) => store.get(id),
    children: (p) => store.children(p),
    shown: (p) => store.children(p),
    expanded: () => true,
    root: null,
    newId: () => uuid(++n),
    now: () => "2026-12-17T12:00:00.000Z",
  };
  const { ops, ids } = insertDrafts(ctx, null, null, drafts);
  store.applyAll(ops);
  return { tree: { get: (id) => store.get(id) as Node, children: (id) => store.children(id) }, ids };
}

const d = (content: string, children: Draft[] = [], more: Partial<Draft> = {}): Draft => ({
  content,
  ...more,
  children,
});

function ctd(drafts: Draft[], files?: Map<string, Embedded | null>) {
  const { tree, ids } = treeOf(drafts);
  const xml = toCtd(tree, ids, { origin: ORIGIN, files }).join("");
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  return { xml, root: doc.documentElement };
}

const named = (el: Element, name: string) => [...el.children].filter((c) => c.tagName === name);
const pageText = (el: Element) =>
  named(el, "rich_text")
    .map((r) => r.textContent)
    .join("");
const looks = (el: Element) =>
  named(el, "rich_text").map((r) => [
    r.textContent,
    Object.fromEntries([...r.attributes].map((a) => [a.name, a.value])),
  ]);

describe("toCtd", () => {
  it("makes bullets with bullets inside nodes, and the others lines", () => {
    const { root } = ctd([
      d("**Plans** #work #home", [
        d("one"),
        d("Sub", [d("inner")], { completed: true, starred: true }),
        d("two", [], { completed: true, note: "more\nlines" }),
      ]),
      d("Alone #tag"),
      d("#only"),
    ]);
    const [plans, alone, only] = named(root, "node");
    expect(plans!.getAttribute("name")).toBe("Plans");
    expect(plans!.getAttribute("tags")).toBe("work home");
    expect(pageText(plans!)).toBe("one\n☑ two\nmore\nlines");
    expect(looks(plans!)).toEqual([
      ["one\n☑ two\n", {}],
      ["more\nlines", { indent: "1" }],
    ]);
    const [sub] = named(plans!, "node");
    expect(sub!.getAttribute("is_strikethrough")).toBe("1");
    expect(pageText(sub!)).toBe("inner");
    expect(named(root, "bookmarks")[0]!.getAttribute("list")).toBe(sub!.getAttribute("unique_id"));
    expect([alone!.getAttribute("name"), alone!.getAttribute("tags")]).toEqual(["Alone", "tag"]);
    expect([only!.getAttribute("name"), only!.getAttribute("tags")]).toEqual(["#only", ""]);
  });

  it("writes formatting, dates and links", () => {
    const { root } = ctd([
      d("A", [
        d("**b __i__** ~~s~~ `c` !(2026-12-17 14:30) #t"),
        d(`[node](${ORIGIN}/n/${uuid(4)}) [line](${ORIGIN}/n/${uuid(2)}) https://e.com`),
        d("B", [d("x")]),
      ]),
    ]);
    const web = (url: string) => ({ link: `webs ${url}` });
    expect(looks(named(root, "node")[0]!)).toEqual([
      ["b ", { weight: "heavy" }],
      ["i", { weight: "heavy", style: "italic" }],
      [" ", {}],
      ["s", { strikethrough: "true" }],
      [" ", {}],
      ["c", { family: "monospace" }],
      [" 2026-12-17 14:30 #t\n", {}],
      ["node", { link: "node 2" }],
      [" ", {}],
      ["line", web(`${ORIGIN}/n/${uuid(2)}`)],
      [" ", {}],
      ["https://e.com", web("https://e.com")],
    ]);
  });

  it("puts images, files and code at their offsets", () => {
    const files = new Map([
      [FILE, { png: true, base64: "UE5H" }],
      [FILE2, { png: false, base64: "UERG" }],
    ]);
    const { root } = ctd(
      [d("A", [d(`🌳 ![p](${FILE}) and [r "1".pdf](${FILE2})`), d("Code (python)", [], { note: "`a < b`" })])],
      files,
    );
    const [a] = named(root, "node");
    expect(pageText(a!)).toBe("🌳  and \n");
    const [image, file] = named(a!, "encoded_png");
    expect([image!.getAttribute("char_offset"), image!.getAttribute("filename"), image!.textContent]).toEqual([
      "2",
      null,
      "UE5H",
    ]);
    expect([file!.getAttribute("char_offset"), file!.getAttribute("filename"), file!.textContent]).toEqual([
      "8",
      'r "1".pdf',
      "UERG",
    ]);
    const [code] = named(a!, "codebox");
    expect([code!.getAttribute("char_offset"), code!.getAttribute("syntax_highlighting"), code!.textContent]).toEqual([
      "10",
      "python",
      "a < b",
    ]);
  });

  it("links to a file that can't be had, and repeats a title that shows something", () => {
    const { root } = ctd([d(`See ![p](${FILE})`)], new Map([[FILE, null]]));
    const [see] = named(root, "node");
    expect(see!.getAttribute("name")).toBe("See p");
    expect(looks(see!)).toEqual([
      ["See ", {}],
      ["p", { link: `webs ${ORIGIN}${FILE}` }],
    ]);
  });

  it("escapes what XML can't hold", () => {
    const { root } = ctd([d('a "q" <b> & \u0001c', [d("<x> & \u0002y")])]);
    const [a] = named(root, "node");
    expect(a!.getAttribute("name")).toBe('a "q" <b> & c');
    expect(pageText(a!)).toBe("<x> & y");
  });

  it("is read back with its text, formatting, links, files and code", () => {
    const { tree, ids } = treeOf([
      d("Trip #travel", [
        d("**Pack** the `bag` and [go](https://e.com/a)"),
        d("done", [], { completed: true }),
        d("Code (sh)", [], { note: "`ls\npwd`" }),
        d(`🌳🌳 ![image-1.png](${FILE}) then [r.pdf](${FILE2}) end`),
        d("Days", [d(`back to [Trip](${ORIGIN}/n/${uuid(1)})`)], { starred: true, collapsed: true }),
      ]),
    ]);
    const files = new Map([
      [FILE, { png: true, base64: btoa("PNG") }],
      [FILE2, { png: false, base64: btoa("PDF") }],
    ]);
    const xml = toCtd(tree, ids, { origin: ORIGIN, files }).join("");
    let n = 0;
    const back = parseCherryTree(new TextEncoder().encode(xml), { newId: () => uuid(++n), origin: ORIGIN });
    const bare = (list: Draft[]): Draft[] => list.map((x) => ({ ...x, id: undefined, children: bare(x.children) }));
    expect(bare(back.drafts)).toEqual([
      d(
        "Trip #travel",
        [
          d("**Pack** the `bag` and [go](https://e.com/a)"),
          d("done", [], { completed: true }),
          d("Code (sh)", [], { note: "`ls\npwd`" }),
          d("🌳🌳 [image-1.png] then [r.pdf] end"),
          d("Days", [d(`back to [Trip](${ORIGIN}/n/${uuid(1)})`)], { starred: true, collapsed: true }),
        ],
        { collapsed: true },
      ),
    ]);
    expect(back.attachments.map((a) => new TextDecoder().decode(a.bytes()))).toEqual(["PNG", "PDF"]);
  });
});

describe("the files of an export", () => {
  afterEach(() => vi.restoreAllMocks());

  it("are found wherever they are, each once", () => {
    const { tree, ids } = treeOf([
      d("a", [d(`**![p](${FILE})**`, [], { note: `[f](${FILE2}) [again](${FILE})` })]),
      d(`\`![code](${FILE})\` [web](https://e.com)`),
    ]);
    expect(filesIn(tree, ids)).toEqual([
      { url: FILE, name: "again", image: true },
      { url: FILE2, name: "f", image: false },
    ]);
  });

  it("are fetched and encoded; one that fails is null", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) =>
      url === FILE
        ? new Response(new Blob(["PNG"], { type: "image/png" }), { headers: { "Content-Type": "image/png" } })
        : new Response("no", { status: 404 }),
    );
    const seen: number[] = [];
    const wanted = [
      { url: FILE, image: true },
      { url: FILE2, image: false },
    ];
    const files = await embedFiles(wanted, (n) => seen.push(n));
    vi.unstubAllGlobals();
    expect(seen).toEqual([0, 1]);
    expect(files.get(FILE)!.png).toBe(true);
    expect(await (files.get(FILE)!.base64 as Blob).text()).toBe(btoa("PNG"));
    expect(files.get(FILE2)).toBeNull();
  });

  it("are encoded in pieces that join", async () => {
    const bytes = Uint8Array.from({ length: 2_000_003 }, (_, i) => (i * 7) % 256);
    const text = await (await toBase64(new Blob([bytes]))).text();
    const back = atob(text);
    expect(back.length).toBe(bytes.length);
    expect(bytes.every((b, i) => back.charCodeAt(i) === b)).toBe(true);
  });
});
