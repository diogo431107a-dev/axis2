// The little Markdown that posts are written in, as HTML. The server renders posts with it and the
// editor previews with it, so what an author sees is what readers get.
//
// Everything is escaped first; only the markup below is made, so no HTML a writer types reaches a
// page. Links must be https:// and leave the site with rel="nofollow ugc noopener".
//
//   ## Heading, ### Smaller heading     > quote          - list item
//   **bold**  *italic*  `code`          ```  code block  ```
//   [text](https://…)                    a blank line starts a new paragraph

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** One line's text, already escaped: code spans, links, bold and italic. */
function inline(escaped: string): string {
  // Code spans and links are set aside first, so * inside them stays as it is.
  const kept: string[] = [];
  const keep = (markup: string) => `\u0000${kept.push(markup) - 1}\u0000`;
  let text = escaped.replaceAll("\u0000", "");
  text = text.replace(/`([^`]+)`/g, (_m, code: string) => keep(`<code>${code}</code>`));
  text = text.replace(/\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g, (_m, label: string, href: string) =>
    keep(`<a href="${href}" target="_blank" rel="nofollow ugc noopener">${label}</a>`),
  );
  text = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>");
  // Split on the marker: every odd part is the number of something kept.
  return text
    .split("\u0000")
    .map((part, i) => (i % 2 === 1 ? (kept[Number(part)] ?? "") : part))
    .join("");
}

/** The post's HTML. */
export function markdown(source: string): string {
  const lines = escapeHtml(source.replace(/\r\n?/g, "\n")).split("\n");
  const out: string[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      endParagraph();
      const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]!); i++) code.push(lines[i]!);
      out.push(`<pre><code>${code.join("\n")}</code></pre>`);
      continue;
    }
    if (line.trim() === "") {
      endParagraph();
      continue;
    }
    const heading = /^(#{2,3}) (.*)$/.exec(line);
    if (heading) {
      endParagraph();
      const level = heading[1]!.length;
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
      continue;
    }
    if (/^&gt; ?/.test(line)) {
      endParagraph();
      const quote: string[] = [];
      for (; i < lines.length && /^&gt; ?/.test(lines[i]!); i++) quote.push(lines[i]!.replace(/^&gt; ?/, ""));
      i--;
      out.push(`<blockquote>${quote.map(inline).join("<br>")}</blockquote>`);
      continue;
    }
    if (/^- /.test(line)) {
      endParagraph();
      const items: string[] = [];
      for (; i < lines.length && /^- /.test(lines[i]!); i++) items.push(lines[i]!.slice(2));
      i--;
      out.push(`<ul>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
      continue;
    }
    paragraph.push(line);
  }
  endParagraph();
  return out.join("\n");
}

/** The text without its markup, for excerpts and search results. */
export function plainText(source: string): string {
  return source
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/^(#{1,6} |> ?|- )/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** At most `max` characters of the plain text, cut at a word, with "…" when cut. */
export function excerpt(source: string, max: number): string {
  const text = plainText(source);
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Minutes to read, at 220 words a minute; at least 1. */
export function readingMinutes(source: string): number {
  const words = plainText(source).split(" ").filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}
