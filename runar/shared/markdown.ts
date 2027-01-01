// The Markdown of pages, as HTML. The server renders pages with it and the editor previews with it,
// so what a writer sees is what readers get. It is GitHub's flavour (marked), plus wiki links:
//
//   [[Page name]]          a link to that page; vermilion while the page doesn't exist yet
//   [[Page name|text]]     the same, showing "text"
//
// Nothing a writer types becomes HTML of its own: raw HTML is shown as text, links go only to
// http(s) addresses (opened in a new tab, rel="nofollow ugc noopener"), and images show their
// description, since this version has none. Code spans and blocks keep [[…]] as typed.
import { Marked, type Tokens, type TokenizerAndRendererExtension } from "marked";
import { escapeHtml } from "./escape.ts";
import { newPageUrl, pageUrl } from "./protocol.ts";

export { escapeHtml };

/** escapeHtml, leaving an entity already written in the text (&lt;) as it is, as Markdown does. */
const escapeText = (text: string) => text.replace(/&(?!#\d{1,7};|#x[\da-f]{1,6};|\w+;)|[<>"']/gi, (c) => escapeHtml(c));

/** A page's address for a title in a wiki link, or null when no page has it. */
export type Resolve = (title: string) => string | null;

const WIKI_LINK = /^\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/;

/** Every [[target]] in a text, as typed (code included: a stray link costs nothing). */
export function wikiTargets(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/\[\[([^\]|\n]+)(?:\|[^\]\n]+)?\]\]/g)) {
    const t = m[1]!.trim();
    if (t) out.push(t);
  }
  return out;
}

interface WikiLinkToken extends Tokens.Generic {
  type: "wikilink";
  target: string;
  label: string;
}

function renderer(resolve: Resolve): Marked {
  const wikiLink: TokenizerAndRendererExtension = {
    name: "wikilink",
    level: "inline",
    start: (src) => src.indexOf("[["),
    tokenizer(src) {
      const m = WIKI_LINK.exec(src);
      if (!m || !m[1]!.trim()) return undefined;
      const target = m[1]!.trim();
      return { type: "wikilink", raw: m[0], target, label: (m[2] ?? m[1]!).trim() } satisfies WikiLinkToken;
    },
    renderer(token) {
      const { target, label } = token as WikiLinkToken;
      const slug = resolve(target);
      return slug
        ? `<a class="wl" href="${escapeHtml(pageUrl(slug))}">${escapeHtml(label)}</a>`
        : `<a class="wl new" href="${escapeHtml(newPageUrl(target))}" title="This page doesn’t exist yet">${escapeHtml(label)}</a>`;
    },
  };

  return new Marked({
    gfm: true,
    breaks: false,
    extensions: [wikiLink],
    renderer: {
      html: ({ text }) => escapeHtml(text),
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        if (!/^https?:\/\//i.test(href)) return text;
        const t = title ? ` title="${escapeHtml(title)}"` : "";
        return `<a href="${escapeHtml(href)}"${t} target="_blank" rel="nofollow ugc noopener">${text}</a>`;
      },
      image: ({ text }) => escapeHtml(text),
      // Always escaped here: marked's own renderer trusts text after an opening <code> or <pre>.
      text(token) {
        return "tokens" in token && token.tokens ? this.parser.parseInline(token.tokens) : escapeText(token.text);
      },
      checkbox: ({ checked }) => `<input type="checkbox" disabled${checked ? " checked" : ""}> `,
    },
  });
}

/** A page's HTML. */
export function markdown(source: string, resolve: Resolve): string {
  return renderer(resolve).parse(source.replace(/\r\n?/g, "\n"), { async: false });
}

/** The text without its markup, for search results. */
export function plainText(source: string): string {
  return source
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/\[\[([^\]|\n]+)\|([^\]\n]+)\]\]/g, "$2")
    .replace(/\[\[([^\]\n]+)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^(#{1,6} |> ?|[-*+] (\[[ x]\] )?|\d+\. )/gm, "")
    .replace(/[*_`#|~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Words in a text, as the prototype counted them. */
export const wordCount = (source: string): number => (source.match(/\S+/g) ?? []).length;
