// The Markdown of posts: what it makes, and that nothing a writer types becomes HTML.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coverSvg, paletteIndex } from "./cover.ts";
import { excerpt, markdown, plainText, readingMinutes } from "./markdown.ts";

test("paragraphs, line breaks, headings, quotes, lists and code blocks", () => {
  assert.equal(markdown("One\ntwo\n\nThree"), "<p>One<br>two</p>\n<p>Three</p>");
  assert.equal(markdown("## Big\n### Small"), "<h2>Big</h2>\n<h3>Small</h3>");
  assert.equal(markdown("> said\n> twice"), "<blockquote>said<br>twice</blockquote>");
  assert.equal(markdown("- a\n- b\nafter"), "<ul><li>a</li><li>b</li></ul>\n<p>after</p>");
  assert.equal(
    markdown("```\nlet x = 1;\n\n*not italic*\n```\nnext"),
    "<pre><code>let x = 1;\n\n*not italic*</code></pre>\n<p>next</p>",
    "a code block keeps its blank lines and its stars",
  );
  assert.equal(markdown("# one hash is a paragraph"), "<p># one hash is a paragraph</p>");
});

test("bold, italic, code and https links", () => {
  assert.equal(markdown("**b** *i* `c*d*`"), "<p><strong>b</strong> <em>i</em> <code>c*d*</code></p>");
  assert.equal(
    markdown("[Ganso](https://www.gansoazul.com.br/a_*b*)"),
    '<p><a href="https://www.gansoazul.com.br/a_*b*" target="_blank" rel="nofollow ugc noopener">Ganso</a></p>',
    "stars in an address stay in it",
  );
});

test("nothing a writer types becomes HTML", () => {
  assert.equal(markdown("<script>alert(1)</script>"), "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  assert.equal(markdown('<img src=x onerror="alert(1)">'), "<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>");
  assert.equal(markdown("[x](javascript:alert(1))"), "<p>[x](javascript:alert(1))</p>", "only https links");
  assert.equal(markdown("[x](http://plain.test)"), "<p>[x](http://plain.test)</p>");
  const quoted = markdown('[x](https://a.test/"onmouseover="alert(1))');
  assert.doesNotMatch(quoted, /" onmouseover|"onmouseover/, "a quote can't end the address");
  assert.match(quoted, /&quot;onmouseover=&quot;/);
  assert.equal(markdown("`<b>`"), "<p><code>&lt;b&gt;</code></p>");
  assert.equal(markdown("a\u0000 0\u0000 b"), "<p>a 0 b</p>", "the placeholder character can't be smuggled in");
});

test("plain text, excerpts and reading time", () => {
  assert.equal(plainText("## Title\n\n**Bold** and [link](https://x.test)\n\n```\ncode\n```"), "Title Bold and link");
  assert.equal(excerpt("one two three four five", 12), "one two…");
  assert.equal(excerpt("short", 12), "short");
  assert.equal(readingMinutes("word"), 1);
  assert.equal(readingMinutes(Array(660).fill("word").join(" ")), 3);
});

test("covers come only from numbers, the same every time", () => {
  assert.equal(coverSvg(2, 41), coverSvg(2, 41));
  assert.notEqual(coverSvg(2, 41), coverSvg(2, 42));
  assert.match(coverSvg(99, -5), /^<svg viewBox="0 0 320 200"/);
  assert.equal(paletteIndex(7), 1);
  assert.equal(paletteIndex(-1), 0);
});
