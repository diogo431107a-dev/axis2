// The Markdown of pages: what it makes, and that nothing typed becomes HTML of its own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { diffLines } from "./diff.ts";
import { markdown, plainText, wikiTargets, wordCount } from "./markdown.ts";
import { slugify } from "./slug.ts";

const PAGES: Record<string, string> = { home: "Home", "runes-of-power": "Runes of power" };
const resolve = (title: string) => {
  const s = slugify(title);
  return PAGES[s] ? s : null;
};
const md = (s: string) => markdown(s, resolve);

test("ordinary Markdown: headings, emphasis, lists, tables, code", () => {
  const out = md("# Title\n\n**bold** _it_ `code`\n\n- one\n- two\n\n1. a\n\n| A | B |\n|---|---|\n| 1 | 2 |\n");
  assert.match(out, /<h1>Title<\/h1>/);
  assert.match(out, /<strong>bold<\/strong> <em>it<\/em> <code>code<\/code>/);
  assert.match(out, /<ul>\s*<li>one<\/li>/);
  assert.match(out, /<ol>/);
  assert.match(out, /<table>/);
});

test("wiki links: blue to a page that exists, vermilion to one that doesn't", () => {
  const out = md("See [[Runes of power]], [[runes of POWER|the runes]] and [[Not yet]].");
  assert.match(out, /<a class="wl" href="\/wiki\/runes-of-power">Runes of power<\/a>/);
  assert.match(out, /<a class="wl" href="\/wiki\/runes-of-power">the runes<\/a>/);
  assert.match(out, /<a class="wl new" href="\/wiki\/new\?title=Not%20yet" title="[^"]+">Not yet<\/a>/);
  assert.match(md("[[Home]]"), /href="\/wiki\/"/);
});

test("wiki links stay as typed in code", () => {
  assert.match(md("`[[Home]]`"), /<code>\[\[Home\]\]<\/code>/);
  assert.match(md("```\n[[Home]]\n```"), /\[\[Home\]\]/);
  assert.doesNotMatch(md("```\n[[Home]]\n```"), /<a /);
});

test("raw HTML is shown as text", () => {
  for (const evil of [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    'a <b onclick="x()">b</b>',
    "<div>\n<iframe src=https://evil></iframe>\n</div>",
    "| a |\n|---|\n| <svg onload=alert(1)> |",
  ]) {
    const out = md(evil);
    assert.doesNotMatch(out, /<(script|img|iframe|svg|div|b)[\s>]/i, out);
  }
});

test("links go only to http(s), into a new tab", () => {
  assert.match(
    md("[site](https://example.com)"),
    /<a href="https:\/\/example.com" target="_blank" rel="nofollow ugc noopener">site<\/a>/,
  );
  for (const evil of [
    "[x](javascript:alert(1))",
    "[x](data:text/html,hi)",
    "[x](JaVaScRiPt:alert(1))",
    "<javascript:alert(1)>",
  ]) {
    assert.doesNotMatch(md(evil), /href=/i, evil);
  }
  assert.doesNotMatch(md('[x](https://a.b/" onclick="y)'), /" onclick/);
});

test("wiki-link labels and targets are escaped", () => {
  const out = md('[[A "quoted" <page>|<b>label</b>]]');
  assert.doesNotMatch(out, /<b>/);
  assert.match(out, /title=A%20%22quoted%22%20%3Cpage%3E/);
});

test("images show only their description", () => {
  const out = md("![a goose](https://example.com/g.png)");
  assert.doesNotMatch(out, /<img/);
  assert.match(out, /a goose/);
});

test("task lists are read-only", () => {
  assert.match(md("- [x] done\n- [ ] todo"), /<input type="checkbox" disabled checked>/);
});

test("helpers: targets, plain text, word count", () => {
  assert.deepEqual(wikiTargets("[[A]] and [[ B |c]] [[]]"), ["A", "B"]);
  assert.equal(plainText("## Hi\n\n**x** [[A|b]] [l](https://x)"), "Hi x b l");
  assert.equal(wordCount("  one two\nthree "), 3);
});

test("slugs: accents, symbols, reserved words, length", () => {
  assert.equal(slugify("Café & Co."), "cafe-co");
  assert.equal(slugify("!!!"), "page");
  assert.equal(slugify("Search"), "p-search");
  assert.equal(slugify("x".repeat(80)).length, 60);
  assert.equal(slugify(`${"a".repeat(59)} b`), "a".repeat(59));
});

test("line diff", () => {
  const kinds = (a: string, b: string) => diffLines(a, b).map((l) => `${l.kind[0]}${l.text}`);
  assert.deepEqual(kinds("a\nb\nc", "a\nx\nc"), ["sa", "db", "ax", "sc"]);
  assert.deepEqual(kinds("", "a"), ["aa"]);
  assert.deepEqual(kinds("a\nb", ""), ["da", "db"]);
  assert.deepEqual(kinds("a\nb\nc\nd", "b\nc\nd\ne"), ["da", "sb", "sc", "sd", "ae"]);
  // Every line of both sides is accounted for, in order.
  const a = Array.from({ length: 300 }, (_, i) => String(i % 7)).join("\n");
  const b = Array.from({ length: 280 }, (_, i) => String(i % 5)).join("\n");
  const d = diffLines(a, b);
  assert.equal(
    d
      .filter((l) => l.kind !== "add")
      .map((l) => l.text)
      .join("\n"),
    a,
  );
  assert.equal(
    d
      .filter((l) => l.kind !== "del")
      .map((l) => l.text)
      .join("\n"),
    b,
  );
});

test("text after an opening tag is text too", () => {
  for (const tag of ["code", "pre", "kbd", "script"]) {
    for (const source of [`a <${tag}> <img/src=x>`, `<${tag}> <a/href=//example.com>x</a>`, `- <${tag}> <h1/id=x>`]) {
      assert.doesNotMatch(md(source), /<(img|a|h1|code|pre|kbd|script)\b/i, source);
    }
  }
  assert.match(md("a &lt; b & c <d"), /a &lt; b &amp; c &lt;d/);
});
