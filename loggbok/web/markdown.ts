// The Markdown of a note, as HTML, for the view mode. It is GitHub's flavour (marked), except that
// a line break stays a line break: most notes are plain text.
//
// Notes can be shared, so nothing typed in one becomes HTML of its own: raw HTML is shown as text,
// links go only to http(s) addresses, in a new tab, and an image shows its description, so that
// opening a note never fetches anything from an address someone else chose.
import { Marked } from "marked";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: ({ text, block }) =>
      block ? `<p>${escapeHtml(text.trim()).replaceAll("\n", "<br>")}</p>\n` : escapeHtml(text),
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!/^https?:\/\//i.test(href)) return text;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="nofollow ugc noopener noreferrer">${text}</a>`;
    },
    image: ({ text }) => escapeHtml(text),
  },
});

export function markdown(source: string): string {
  return marked.parse(source.replace(/\r\n?/g, "\n"), { async: false });
}
