// The Markdown of a page, as HTML, for the view mode. It is GitHub's flavour (marked), except that a
// line break stays a line break: most pages are plain text. #tags become links to their search.
//
// Nothing typed in a page becomes HTML of its own: raw HTML is shown as text, links go only to
// http(s) addresses, in a new tab, and an image shows its description, so that opening a page never
// fetches anything from elsewhere.
import { Marked } from "marked";
import { findTags } from "../../shared/tags.ts";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

/** Text with its #tags as links. data-tag is how the page knows a click on one. */
function withTags(text: string): string {
  let html = "";
  let at = 0;
  for (const { tag, start, end } of findTags(text)) {
    html += escapeHtml(text.slice(at, start));
    html += `<a href="/search?q=${encodeURIComponent(`#${tag}`)}" data-tag="${escapeHtml(tag)}">${escapeHtml(text.slice(start, end))}</a>`;
    at = end;
  }
  return html + escapeHtml(text.slice(at));
}

// Inside a link, a #tag stays text: links don't nest.
let inLink = false;

const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: ({ text, block }) =>
      block ? `<p>${escapeHtml(text.trim()).replaceAll("\n", "<br>")}</p>\n` : escapeHtml(text),
    // Always escaped here: marked's own renderer trusts text after an opening <pre> or <script>.
    text(token) {
      if ("tokens" in token && token.tokens) return this.parser.parseInline(token.tokens);
      return inLink ? escapeHtml(token.text) : withTags(token.text);
    },
    link({ href, tokens }) {
      const safe = /^https?:\/\//i.test(href);
      if (!safe) return this.parser.parseInline(tokens);
      inLink = true;
      try {
        const text = this.parser.parseInline(tokens);
        return `<a href="${escapeHtml(href)}" target="_blank" rel="nofollow noopener noreferrer">${text}</a>`;
      } finally {
        inLink = false;
      }
    },
    image: ({ text }) => escapeHtml(text),
  },
});

export function markdown(source: string): string {
  return marked.parse(source.replace(/\r\n?/g, "\n"), { async: false });
}
