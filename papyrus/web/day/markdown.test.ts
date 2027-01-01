import { describe, expect, it } from "vitest";
import { markdown } from "./markdown.ts";

const html = (source: string) => markdown(source).trim();

describe("the view mode's Markdown", () => {
  it("shows the usual markup and keeps line breaks", () => {
    expect(html("# Title")).toBe("<h1>Title</h1>");
    expect(html("**bold** and *italic*")).toBe("<p><strong>bold</strong> and <em>italic</em></p>");
    expect(html("one\r\ntwo")).toBe("<p>one<br>two</p>");
    expect(html("| a |\n| - |\n| b |")).toContain("<table>");
  });

  it("links #tags to their search, but not inside code, links or addresses", () => {
    expect(html("#Travel now")).toBe('<p><a href="/search?q=%23travel" data-tag="travel">#Travel</a> now</p>');
    expect(html("- with **#a_b**")).toContain('data-tag="a_b"');
    for (const source of ["C#sharp", "`#code`", "[#x](https://e.com)", "https://e.com/?q=#foo", "# heading"]) {
      expect(html(source)).not.toContain("data-tag");
    }
  });

  it("shows HTML as text, even after a tag that makes marked trust what follows", () => {
    for (const source of [
      "<script>alert(1)</script>",
      "a <img src=x onerror=alert(1)> b",
      "a <script> <img src=x onerror=alert(1)//",
      "a <pre> <img src=x onerror=alert(1)//",
    ]) {
      expect(html(source)).not.toMatch(/<(script|img|pre)/i);
    }
  });

  it("links only to http(s), and fetches no image", () => {
    expect(html("[x](https://e.com/?a=1&b=2)")).toContain('href="https://e.com/?a=1&amp;b=2" target="_blank"');
    for (const href of ["javascript:alert(1)", "data:text/html,x", "/api/data", "//e.com"]) {
      expect(html(`[x](${href})`)).not.toContain("<a");
    }
    expect(html('[x](<https://e.com/" onclick="y>)')).not.toContain('" onclick');
    expect(html("![a cat](https://e.com/cat.png)")).toBe("<p>a cat</p>");
  });
});
