import { describe, expect, it } from "vitest";
import { LIMITS } from "../../shared/protocol.ts";
import type { Draft } from "../model/commands.ts";
import { CherryTreeError, nodesFromTables, parseCherryTree } from "./cherrytree.ts";
import type { SqlRow } from "./sqlite.ts";

const utf8 = (s: string) => new TextEncoder().encode(s);
const b64 = (s: string) => btoa(String.fromCharCode(...utf8(s)));

function read(xml: string) {
  let n = 0;
  return parseCherryTree(utf8(xml), { newId: () => `id${++n}`, origin: "https://y.example" });
}

/** Drafts without the ids they were given. */
const plain = (drafts: readonly Draft[]): Draft[] =>
  drafts.map((d) => ({ ...d, id: undefined, children: plain(d.children) }));

const doc = (body: string) => `<?xml version='1.0' encoding='utf-8'?>\n<cherrytree>${body}</cherrytree>`;
const node = (body: string, attrs = "") =>
  doc(`<node unique_id="1" name="N" prog_lang="custom-colors" ${attrs}>${body}</node>`);
const rich = (text: string, attrs = "") => `<rich_text ${attrs}>${text}</rich_text>`;
/** The bullets a page becomes. */
const page = (body: string) => plain(read(node(body)).drafts)[0]!.children;
const leaf = (content: string, more: Partial<Draft> = {}): Draft => ({ content, ...more, children: [] });

describe("nodes", () => {
  it("become collapsed bullets: the page's lines first, then the subnodes", () => {
    const { drafts } = read(
      doc(`<bookmarks list="2,9"/>
        <node unique_id="1" name=" Plans " prog_lang="custom-colors" tags="work home&amp;garden" is_strikethrough="1">
          <node unique_id="2" name="Empty" prog_lang="custom-colors"/>
          ${rich("One\n\n  \nTwo")}
        </node>`),
    );
    expect(drafts).toEqual([
      {
        id: "id1",
        content: "Plans #work #home-garden",
        completed: true,
        collapsed: true,
        children: [leaf("One"), leaf("Two"), leaf("Empty", { id: "id2", starred: true })],
      },
    ]);
  });

  it("of code keep it in their note, and plain text becomes lines", () => {
    const { drafts } = read(
      doc(`<node unique_id="1" name="Script" prog_lang="python3">${rich("def __init__():\n    pass\n")}</node>
        <node unique_id="2" name="Shell" prog_lang="sh">${rich("echo `date`")}</node>
        <node unique_id="3" name="Text" prog_lang="plain-text">${rich("a\nb")}</node>`),
    );
    expect(plain(drafts)).toEqual([
      leaf("Script", { note: "`def __init__():\n    pass`" }),
      leaf("Shell", { note: "echo `date`" }),
      { content: "Text", collapsed: true, children: [leaf("a"), leaf("b")] },
    ]);
  });

  it("that mirror another are copies of it, with their own subnodes", () => {
    const { drafts, attachments } = read(
      doc(`<node unique_id="3" master_id="1"><node unique_id="4" name="Mine"/></node>
        <node unique_id="1" master_id="0" name="Original">${rich("text")}
          <encoded_png char_offset="4" filename="a.pdf">${b64("pdf")}</encoded_png></node>
        <node unique_id="5" master_id="5"/><node unique_id="6" master_id="77"/>`),
    );
    expect(plain(drafts)).toEqual([
      { content: "Original", collapsed: true, children: [leaf("text[a.pdf]"), leaf("Mine")] },
      { content: "Original", collapsed: true, children: [leaf("text[a.pdf]")] },
      leaf(""),
      leaf(""),
    ]);
    expect(attachments).toHaveLength(1);
    expect(attachments[0]!.places.map((p) => p.id)).toEqual([drafts[0]!.children[0]!.id, drafts[1]!.children[0]!.id]);
  });
});

describe("lines", () => {
  it("nest lists and indented text", () => {
    expect(page(rich("Buy:\n• milk\n   ◇ oat\n      ▪ plain\n   ◇ soy\n• 🥚\n1. first\n   2) second\nEnd")))
      // "1. " stays, because bullets have no numbers of their own.
      .toEqual([
        leaf("Buy:"),
        {
          content: "milk",
          children: [{ content: "oat", children: [leaf("plain")] }, leaf("soy")],
        },
        leaf("🥚"),
        { content: "1. first", children: [leaf("2) second")] },
        leaf("End"),
      ]);
    expect(page(rich("a\n") + rich("b", 'indent="1"') + rich("\n") + rich("c", 'indent="2"') + rich("\nd"))).toEqual([
      { content: "a", children: [{ content: "b", children: [leaf("c")] }] },
      leaf("d"),
    ]);
  });

  it("complete checked boxes, and keep a list item's further lines in its note", () => {
    expect(page(rich("☐ open\n☑ done\n☒ dropped\n• item\n   goes on\n   and on\nnot this"))).toEqual([
      leaf("open"),
      leaf("done", { completed: true }),
      leaf("dropped", { completed: true }),
      leaf("item", { note: "goes on\nand on" }),
      leaf("not this"),
    ]);
  });

  it("keep their formatting as markup", () => {
    const runs = [
      rich("a ") + rich("bold ", 'weight="heavy"') + rich("both", 'weight="heavy" style="italic"') + rich(" z\n"),
      rich("Title", 'scale="h2"') + rich("\n"),
      rich("gone", 'strikethrough="true"') + rich(" ") + rich("x = __y__", 'family="monospace"') + rich("\n"),
      rich("under", 'underline="single" foreground="#ff0000"') + rich("lined\n"),
      rich("2 ** 3", 'weight="heavy"'),
    ];
    expect(page(runs.join("")).map((d) => d.content)).toEqual([
      "a **bold __both__** z",
      "**Title**",
      "~~gone~~ `x = __y__`",
      "underlined",
      "2 ** 3",
    ]);
  });

  it("longer than a bullet can hold go on in another", () => {
    const bullets = page(rich("🌳".repeat(60_000)));
    expect(bullets.map((d) => d.content).join("")).toBe("🌳".repeat(60_000));
    expect(bullets.length).toBeGreaterThan(1);
    for (const b of bullets) expect(b.content.length).toBeLessThanOrEqual(LIMITS.fieldChars);
  });
});

describe("links", () => {
  it("lead to web pages, to other nodes' bullets, and nowhere else", () => {
    const link = (text: string, to: string) => rich(text, `link="${to}"`) + rich("\n");
    const { drafts } = read(
      doc(
        `<node unique_id="1" name="A" prog_lang="custom-colors">${[
          link("site", "webs https://e.com/a_(b)?c=1&amp;d=2"),
          link("https://e.com/x", "webs https://e.com/x"),
          link("https://e.com/x.", "webs https://e.com/x."),
          link("there", "node 2 some anchor"),
          link("lost", "node 99"),
          link("bad", "webs javascript:alert(1)"),
          link("notes", `file ${b64("/home/ç/n.txt")}`),
          link("in /etc", `fold ${b64("/etc")}`),
        ].join("")}</node><node unique_id="2" name="B"/>`,
      ),
    );
    expect(drafts[0]!.children.map((d) => d.content)).toEqual([
      "[site](https://e.com/a_%28b%29?c=1&d=2)",
      "https://e.com/x",
      "[https://e.com/x.](https://e.com/x.)",
      `[there](https://y.example/n/${drafts[1]!.id})`,
      "lost",
      "bad (javascript:alert(1))",
      "notes (/home/ç/n.txt)",
      "in /etc",
    ]);
  });

  it("stay whole when part of them is formatted", () => {
    const to = 'link="webs https://e.com"';
    expect(page(rich("a", `${to} weight="heavy"`) + rich("b", to) + rich("c"))).toEqual([leaf("[ab](https://e.com)c")]);
  });
});

describe("widgets", () => {
  const png = (offset: number, attrs = "") =>
    `<encoded_png char_offset="${offset}" ${attrs}>${b64("png")}</encoded_png>`;

  it("go where their offset says, counting characters and the widgets before them", () => {
    const { drafts, attachments } = read(
      // "🌳a" + image + "b" + anchor + file + "c"
      node(
        rich("🌳a") +
          rich("bc", 'weight="heavy"') +
          png(5, 'filename="dir/r[1].pdf"') +
          png(2) +
          '<encoded_png char_offset="4" anchor="here"/>',
      ),
    );
    expect(plain(drafts)[0]!.children).toEqual([leaf("🌳a[image-1.png]**b**[r(1).pdf]**c**")]);
    const { id } = drafts[0]!.children[0]!;
    expect(attachments.map(({ name, places }) => ({ name, places }))).toEqual([
      { name: "image-1.png", places: [{ id, field: "content", placeholder: "[image-1.png]" }] },
      { name: "r(1).pdf", places: [{ id, field: "content", placeholder: "[r(1).pdf]" }] },
    ]);
    expect(new TextDecoder().decode(attachments[1]!.bytes())).toBe("png");
  });

  it("go to the same place in a file with Windows line breaks", () => {
    const body = node(rich("one\n\ntwo\n") + png(9)).replaceAll("\n", "\r\n");
    expect(plain(read(body).drafts)[0]!.children).toEqual([leaf("one"), leaf("two"), leaf("[image-1.png]")]);
  });

  it("with the same name are told apart, and an image keeps its link", () => {
    const { attachments, drafts } = read(
      node(png(0, 'filename="a.txt"') + png(1, 'filename="a.txt"') + png(2, 'link="webs https://e.com"')),
    );
    expect(attachments.map((a) => a.name)).toEqual(["a.txt", "a (2).txt", "image-1.png"]);
    expect(drafts[0]!.children[0]!.content).toBe("[a.txt][a (2).txt][image-1.png] [link](https://e.com)");
  });

  const table = `<row><cell>1</cell><cell>two\nlines</cell></row><row><cell>H1</cell><cell>H2</cell></row>`;
  it("of text become notes, with a table's heading first", () => {
    const latex = "\\documentclass{article}\n\\begin{document}\n$a^2$\n\\end{document}";
    expect(
      page(
        rich("See: \n\n\n\n") +
          '<codebox char_offset="5" syntax_highlighting="python">a = __b__\nc\n</codebox>' +
          '<codebox char_offset="7" syntax_highlighting="plain-text">x</codebox>' +
          `<table char_offset="9">${table}</table>` +
          `<encoded_png char_offset="11" filename="__ct_special.tex">${latex}</encoded_png>`,
      ),
    ).toEqual([
      leaf("See:", { note: "`a = __b__\nc`" }),
      leaf("Code", { note: "`x`" }),
      leaf("Table", { note: "H1 | H2\n1 | two lines" }),
      leaf("Formula", { note: "`$a^2$`" }),
    ]);
  });

  it("of code too long for a note go on in bullets inside", () => {
    const code = Array.from({ length: 30_000 }, (_, i) => `line ${i}`).join("\n");
    const [bullet] = page(`<codebox char_offset="0" syntax_highlighting="c">${code}</codebox>`);
    const notes = [bullet!.note!, ...bullet!.children.map((c) => c.note!)];
    expect(notes.map((n) => n.slice(1, -1)).join("\n")).toBe(code);
    expect(bullet!.children[0]!.content).toBe("Code (c), continued");
    for (const n of notes) expect(n.length).toBeLessThanOrEqual(LIMITS.fieldChars);
  });
});

describe("files", () => {
  it("that aren't CherryTree's, or are protected, are refused", () => {
    const bytes = (b: number[]) => parseCherryTree(new Uint8Array(b), { newId: () => "x", origin: "" });
    expect(() => bytes([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4])).toThrow(/password/);
    expect(() => read("<opml><body/></opml>")).toThrow(CherryTreeError);
    expect(() => read("<html><cherrytree/></html>")).toThrow(CherryTreeError);
    expect(() => read("<cherrytree><node></cherrytree>")).toThrow(CherryTreeError);
    expect(() => bytes([...utf8("SQLite format 3\0"), ...new Array<number>(200).fill(0)])).toThrow(CherryTreeError);
  });

  it("with characters XML doesn't allow are still read", () => {
    expect(plain(read(node(rich("a\u0001b"))).drafts)[0]!.children).toEqual([leaf("ab")]);
  });

  it("give the same nodes as .ctb and as .ctd", () => {
    const run = rich("🌳 bold", 'weight="heavy"') + rich("\nend");
    const grid = "<row><cell>1</cell></row><row><cell>H</cell></row>";
    const tables: Record<string, SqlRow[]> = {
      node: [
        // is_richtxt: rich, with a struck-through title
        row(1, "A", `<?xml version="1.0"?><node>${run}</node>`, "custom-colors", "t", 1 + 2 ** 29, 1, 1, 1),
        // Widgets left over from before it was code aren't shown.
        row(2, "B", "x < 1", "c", "", 0, 0, 0, 1),
        row(3, "Broken", "<node>", "custom-colors", "", 1, 0, 0, 0),
      ],
      children: [
        { node_id: 2, father_id: 0, sequence: 2, master_id: 0 },
        { node_id: 1, father_id: 0, sequence: 1, master_id: null },
        { node_id: 3, father_id: 2, sequence: 1, master_id: 0 },
        { node_id: 4, father_id: 1, sequence: 1, master_id: 2 },
        { node_id: 8, father_id: 9, sequence: 1, master_id: 0 },
        { node_id: 9, father_id: 8, sequence: 1, master_id: 0 },
      ],
      codebox: [{ node_id: 1, offset: 8, txt: "c", syntax: "sh" }],
      grid: [{ node_id: 1, offset: 10, txt: `<table>${grid}</table>` }],
      image: [
        { node_id: 1, offset: 1, anchor: "", png: utf8("png"), filename: "", link: "" },
        { node_id: 2, offset: 0, anchor: "", png: utf8("png"), filename: "", link: "" },
      ],
      bookmark: [{ node_id: 2, sequence: 1 }],
    };
    const fromCtb = nodesFromTables((name) => tables[name] ?? []);
    expect(fromCtb[1]!.children[0]!.runs[0]!.text).toBe("<node>");
    expect(fromCtb).toMatchObject([
      { id: 1, struck: true, tags: "t", starred: false, children: [{ id: 4, masterId: 2 }] },
      { id: 2, starred: true, widgets: [], runs: [{ text: "x < 1" }] },
    ]);
    const ctd = read(
      doc(`<node unique_id="1" name="A" prog_lang="custom-colors">${run}
        <codebox char_offset="8" syntax_highlighting="sh">c</codebox><table char_offset="10">${grid}</table>
        <encoded_png char_offset="1">${b64("png")}</encoded_png></node>`),
    );
    // What each node holds, apart from how its bytes are fetched.
    const shape = (x: unknown) => JSON.parse(JSON.stringify(x)) as unknown;
    const widgets = [...fromCtb[0]!.widgets].sort((a, b) => a.offset - b.offset);
    expect(shape(widgets)).toEqual([
      { offset: 1, content: { kind: "image", link: "" } },
      { offset: 8, content: { kind: "code", text: "c", syntax: "sh" } },
      { offset: 10, content: { kind: "table", rows: [["H"], ["1"]] } },
    ]);
    expect(plain(ctd.drafts)[0]!.children).toEqual([
      leaf("**🌳**[image-1.png] **bold**"),
      leaf("end", { note: "`c`\n\nH\n1" }),
    ]);
  });

  function row(id: number, name: string, txt: string, syntax: string, tags: string, look: number, ...has: number[]) {
    const [has_codebox, has_table, has_image] = has as [number, number, number];
    return { node_id: id, name, txt, syntax, tags, is_ro: 0, is_richtxt: look, has_codebox, has_table, has_image };
  }
});
