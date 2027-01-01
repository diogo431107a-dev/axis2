import assert from "node:assert/strict";
import { test } from "node:test";
import { markdown } from "./markdown.ts";

test("shows the usual markup", () => {
  assert.equal(markdown("# Title").trim(), "<h1>Title</h1>");
  assert.equal(markdown("**bold** and *italic*").trim(), "<p><strong>bold</strong> and <em>italic</em></p>");
  assert.match(markdown("- one\n- two"), /<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/);
  assert.match(markdown("| a |\n| - |\n| b |"), /<table>/);
});

test("keeps the line breaks of plain text, Windows' too", () => {
  assert.equal(markdown("one\r\ntwo").trim(), "<p>one<br>two</p>");
});

test("HTML in a note is text", () => {
  for (const source of [
    "<script>alert(1)</script>",
    "a <img src=x onerror=alert(1)> b",
    "<div onclick='x'>\nhi\n</div>",
  ]) {
    const html = markdown(source);
    assert.doesNotMatch(html, /<(script|img|div)/i, source);
    assert.match(html, /&lt;/);
  }
  assert.match(markdown("`<b>`"), /<code>&lt;b&gt;<\/code>/);
});

test("links go only to http(s) addresses, and can't break out of their attribute", () => {
  assert.match(
    markdown("[x](https://example.com/?a=1&b=2)"),
    /href="https:\/\/example\.com\/\?a=1&amp;b=2" target="_blank"/,
  );
  for (const href of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,x",
    "/api/notes",
    "//example.com",
  ]) {
    assert.doesNotMatch(markdown(`[x](${href})`), /<a/, href);
  }
  assert.doesNotMatch(markdown('[x](<https://e.com/" onclick="y>)'), /" onclick/);
});

test("an image is its description: nothing is fetched", () => {
  assert.equal(markdown("![a cat](https://example.com/cat.png)").trim(), "<p>a cat</p>");
});

test("text after an opening tag is text too", () => {
  for (const tag of ["code", "pre", "kbd", "script"]) {
    for (const source of [`a <${tag}> <img/src=x>`, `<${tag}> <a/href=//example.com>x</a>`, `- <${tag}> <h1/id=x>`]) {
      assert.doesNotMatch(markdown(source), /<(img|a|h1|code|pre|kbd|script)\b/i, source);
    }
  }
  assert.match(markdown("a &lt; b & c <d"), /a &lt; b &amp; c &lt;d/);
});
