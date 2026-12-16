// The pages, rendered on the server. Every one is the same for everyone who opens it: a reader
// needs no account and no JavaScript. The script on them (web/public.ts) only adds what a signed-in
// editor may do: Edit and Restore for Tier 2 and up, Delete for admins.
import { isoDateTime } from "../shared/dates.ts";
import { diffLines, type DiffLine } from "../shared/diff.ts";
import { markdown, plainText, wordCount, type Resolve } from "../shared/markdown.ts";
import { BASE, newPageUrl, pageUrl, type TitleEntry } from "../shared/protocol.ts";
import { entryFiles, type Entry } from "./assets.ts";
import { html, raw, type Html } from "./html.ts";
import { VERSIONS } from "./versions.ts";
import type { Change, Page, Revision, SearchHit } from "./wiki.ts";

/** What the sidebar shows: pages A to Z (the first ones), the latest changes, the open page. */
export interface Side {
  pages: TitleEntry[];
  total: number;
  recent: Change[];
  current: string;
}

const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const sub = (slug: string, what: string) => `${BASE}/${slug}/${what}`;

/** A page's likely title from its address, as the prototype guessed: "old-norse" → "Old norse". */
export const guessTitle = (slug: string): string => {
  const s = slug.replace(/-/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

interface LayoutOptions {
  title: string;
  description?: string;
  entry: Entry;
  q?: string;
  side: Side;
}

function sidebar(s: Side): Html {
  return html`<aside id="side" aria-label="Pages">
    <h2>Pages<span>${s.total.toLocaleString("en-US")}</span></h2>
    <ul>
      ${
        s.pages.length
          ? s.pages.map(
              (p) =>
                html`<li><a href="${pageUrl(p.slug)}" ${p.slug === s.current ? raw('aria-current="page"') : ""}>${p.title}</a></li>`,
            )
          : html`<li class="mute none">No pages yet</li>`
      }
      ${s.total > s.pages.length ? html`<li><a href="${BASE}/pages">All ${s.total.toLocaleString("en-US")} pages →</a></li>` : ""}
    </ul>
    ${
      s.recent.length
        ? html`<h2>Recent changes</h2>
          <ul class="rc">
            ${s.recent.map(
              (c) => html`<li><a href="${pageUrl(c.slug)}">${c.title}</a><span>${isoDateTime(c.createdAt)}</span></li>`,
            )}
            <li><a href="${BASE}/recent">More changes →</a></li>
          </ul>`
        : ""
    }
  </aside>`;
}

function layout(o: LayoutOptions, body: Html): Html {
  const files = entryFiles(o.entry);
  const title = o.title === "Runar" ? "Runar" : `${o.title} · Runar`;
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>${title}</title>
        ${o.description ? html`<meta name="description" content="${o.description}" />` : ""}
        <meta property="og:site_name" content="Runar" />
        <meta property="og:title" content="${o.title}" />
        ${o.description ? html`<meta property="og:description" content="${o.description}" />` : ""}
        <link rel="icon" type="image/svg+xml" href="${BASE}/favicon.svg" />
        ${files.styles.map((f) => html`<link rel="stylesheet" href="${BASE}/${f}" />`)}
        ${files.scripts.map((f) => html`<script type="module" src="${BASE}/${f}"></script>`)}
      </head>
      <body>
        <header class="top">
          <a class="brand" href="${BASE}/" aria-label="Runar home">Runar</a>
          <form class="srch" method="get" action="${BASE}/search" role="search">
            <input id="q" name="q" type="search" placeholder="Search pages   ( / )" aria-label="Search pages" autocomplete="off" value="${o.q ?? ""}" />
          </form>
          <span class="sp"></span>
          <a class="btn dark tog" href="#side">Pages</a>
          <a class="btn pri" id="new" href="${BASE}/new">New page</a>
        </header>
        <div class="wrap">
          <main id="main">${body}</main>
          ${sidebar(o.side)}
        </div>
        <footer>
          <span>Runar, the Ganso Azul wiki · <a href="/">Ganso Azul</a></span>
          <span>
            <a href="${BASE}/pages">All pages</a> · <a href="${BASE}/recent">Recent changes</a>
            <span id="your-data" hidden> · <a href="${BASE}/your-data">Your data</a></span>
            <span id="deleted-link" hidden> · <a href="${BASE}/deleted">Deleted pages</a></span>
            · <span class="versions">Runar ${VERSIONS.module} · Axis 2 ${VERSIONS.suite}</span>
          </span>
        </footer>
        <div id="dlg" hidden>
          <div class="box" role="dialog" aria-modal="true" aria-labelledby="dlgt">
            <p id="dlgt"></p>
            <div class="acts"><button class="btn pri" id="dok" type="button">OK</button><button class="btn" id="dno" type="button">Cancel</button></div>
          </div>
        </div>
        <div id="toast" role="status" hidden><span id="toast-text"></span><button id="toast-undo" type="button" hidden>Undo</button></div>
      </body>
    </html>`;
}

/** The Edit and History buttons, and Delete for admins (web/public.ts shows what applies). */
function tools(p: Page): Html {
  return html`<div class="tools">
    <a class="btn" id="edit" href="${sub(p.slug, "edit")}" title="Edit (E)">Edit</a>
    <a class="btn ghost" href="${sub(p.slug, "history")}">History</a>
    <button class="btn ghost" id="delete" type="button" hidden>Delete</button>
  </div>`;
}

const article = (body: string, resolve: Resolve) => html`<div class="md">${raw(markdown(body, resolve))}</div>`;

export function readPage(p: Page, linkedFrom: TitleEntry[], resolve: Resolve, side: Side): Html {
  return layout(
    { title: p.title, description: plainText(p.body).slice(0, 160), entry: "public", side },
    html`<article id="page" data-slug="${p.slug}" data-title="${p.title}" data-rev="${p.rev}">
      <div class="head"><h1>${p.title}</h1>${tools(p)}</div>
      <p class="meta">Edited ${isoDateTime(p.updatedAt)} by ${p.authorName} · ${plural(wordCount(p.body), "word")}</p>
      ${article(p.body, resolve)}
      ${
        linkedFrom.length
          ? html`<section class="bl">
            <h2>Linked from</h2>
            <ul class="chips">
              ${linkedFrom.map((b) => html`<li><a href="${pageUrl(b.slug)}">${b.title}</a></li>`)}
            </ul>
          </section>`
          : ""
      }
    </article>`,
  );
}

export function historyPage(p: Page, revs: Revision[], side: Side): Html {
  return layout(
    { title: `History of ${p.title}`, entry: "public", side },
    html`<div id="page" data-slug="${p.slug}" data-title="${p.title}" data-rev="${p.rev}">
      <div class="head">
        <h1>History</h1>
        <div class="tools"><a class="btn" href="${pageUrl(p.slug)}">Back to page</a></div>
      </div>
      <p class="meta">${p.title} · ${plural(revs.length, "version")}, newest first. Every version is kept.</p>
      <ol class="revs">
        ${revs.map(
          (r) => html`<li>
            <div>
              <b>${isoDateTime(r.createdAt)}</b> · ${r.authorName}<br />
              <span class="mute"
                >Version ${r.n}${r.n === p.rev ? " · current" : ""}${r.title !== p.title ? html` · titled “${r.title}”` : ""} ·
                ${plural(wordCount(r.body), "word")}${r.summary ? html` · <i>${r.summary}</i>` : ""}</span
              >
            </div>
            <div class="tools">
              ${r.n === p.rev ? "" : html`<a class="btn ghost" href="${sub(p.slug, `rev/${r.n}`)}">View</a>`}
              <a class="btn ghost" href="${sub(p.slug, `diff/${r.n}`)}">Changes</a>
              ${r.n === p.rev ? "" : html`<button class="btn restore" type="button" data-n="${r.n}" hidden>Restore</button>`}
            </div>
          </li>`,
        )}
      </ol>
    </div>`,
  );
}

export function revisionPage(p: Page, r: Revision, resolve: Resolve, side: Side): Html {
  const current = r.n === p.rev;
  return layout(
    { title: `${r.title} (version ${r.n})`, entry: "public", side },
    html`<div id="page" data-slug="${p.slug}" data-title="${p.title}" data-rev="${p.rev}">
      <div class="banner">
        <span>${current ? "The current version" : "An old version"}, from <b>${isoDateTime(r.createdAt)}</b> by ${r.authorName}</span>
        <span class="tools">
          ${current ? "" : html`<button class="btn pri restore" type="button" data-n="${r.n}" hidden>Restore this version</button>`}
          <a class="btn" href="${sub(p.slug, "history")}">Back to history</a>
        </span>
      </div>
      <div class="head"><h1>${r.title}</h1></div>
      <p class="meta">Version ${r.n} · ${plural(wordCount(r.body), "word")}</p>
      ${article(r.body, resolve)}
    </div>`,
  );
}

/** Lines of context kept around each change; longer unchanged stretches are folded. */
const CONTEXT = 3;

function diffRows(lines: DiffLine[]): Html[] {
  const rows: Html[] = [];
  const near = lines.map(() => false);
  lines.forEach((l, i) => {
    if (l.kind === "same") return;
    for (let j = Math.max(0, i - CONTEXT); j <= Math.min(lines.length - 1, i + CONTEXT); j++) near[j] = true;
  });
  let folded = 0;
  const flush = () => {
    if (folded > 0) rows.push(html`<tr class="fold"><td colspan="2">… ${plural(folded, "unchanged line")} …</td></tr>`);
    folded = 0;
  };
  lines.forEach((l, i) => {
    if (l.kind === "same" && !near[i]) {
      folded++;
      return;
    }
    flush();
    const sign = l.kind === "add" ? "+" : l.kind === "del" ? "−" : "";
    rows.push(
      html`<tr class="${l.kind}"><td class="sign" aria-hidden="true">${sign}</td><td>${l.text || " "}</td></tr>`,
    );
  });
  flush();
  return rows;
}

export function diffPage(p: Page, before: Revision | null, after: Revision, side: Side): Html {
  const lines = diffLines(before?.body ?? "", after.body);
  const added = lines.filter((l) => l.kind === "add").length;
  const removed = lines.filter((l) => l.kind === "del").length;
  return layout(
    { title: `Changes to ${p.title}`, entry: "public", side },
    html`<div id="page" data-slug="${p.slug}" data-title="${p.title}" data-rev="${p.rev}">
      <div class="head">
        <h1>Changes</h1>
        <div class="tools"><a class="btn" href="${sub(p.slug, "history")}">Back to history</a></div>
      </div>
      <p class="meta">
        ${p.title} · version ${after.n}, ${isoDateTime(after.createdAt)} by ${after.authorName}${
          after.summary ? html` · <i>${after.summary}</i>` : ""
        }
      </p>
      <p class="meta">
        ${before ? html`Compared with version ${before.n} · ` : "The first version · "}${plural(added, "line")} added ·
        ${plural(removed, "line")} removed${
          before && before.title !== after.title ? html` · title was “${before.title}”` : ""
        }
      </p>
      <nav class="pager">
        ${after.n > 1 ? html`<a class="btn ghost" href="${sub(p.slug, `diff/${after.n - 1}`)}">← Older change</a>` : html`<span></span>`}
        <a class="btn ghost" href="${sub(p.slug, `rev/${after.n}`)}">View version ${after.n}</a>
        ${after.n < p.rev ? html`<a class="btn ghost" href="${sub(p.slug, `diff/${after.n + 1}`)}">Newer change →</a>` : html`<span></span>`}
      </nav>
      ${
        lines.length
          ? html`<div class="scroll"><table class="diff"><tbody>${diffRows(lines)}</tbody></table></div>`
          : html`<p class="mute">No text in either version.</p>`
      }
    </div>`,
  );
}

/** A short piece of the text around the first match, with the match marked. */
function snippet(body: string, q: string): Html {
  const text = plainText(body);
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return html`${text.slice(0, 160)}${text.length > 160 ? "…" : ""}`;
  const start = Math.max(0, i - 60);
  return html`${start ? "…" : ""}${text.slice(start, i)}<mark>${text.slice(i, i + q.length)}</mark>${text.slice(
    i + q.length,
    i + q.length + 110,
  )}${i + q.length + 110 < text.length ? "…" : ""}`;
}

export function searchPage(q: string, hits: SearchHit[], exact: string | null, side: Side): Html {
  return layout(
    { title: q ? `Search: ${q}` : "Search", entry: "public", q, side },
    html`<div class="head"><h1>Search</h1></div>
      ${
        q
          ? html`<p class="meta">${plural(hits.length, "page")} match “${q}”</p>
            <ul class="res">
              ${hits.map((h) => html`<li><a href="${pageUrl(h.slug)}">${h.title}</a><p>${snippet(h.body, q)}</p></li>`)}
            </ul>
            ${exact ? "" : html`<a class="btn pri" href="${newPageUrl(q)}">Create page “${q}”</a>`}`
          : html`<p class="meta">Type a word in the search box to find pages.</p>`
      }`,
  );
}

export function allPagesPage(pages: TitleEntry[], side: Side): Html {
  const groups = new Map<string, TitleEntry[]>();
  for (const p of pages) {
    const first = p.title.normalize("NFD").charAt(0).toUpperCase();
    const key = /[A-Z]/.test(first) ? first : "#";
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return layout(
    { title: "All pages", entry: "public", side },
    html`<div class="head"><h1>All pages</h1></div>
      <p class="meta">${plural(pages.length, "page")}, A to Z</p>
      ${[...groups].map(
        ([letter, list]) => html`<section class="az">
          <h2>${letter}</h2>
          <ul class="chips">
            ${list.map((p) => html`<li><a href="${pageUrl(p.slug)}">${p.title}</a></li>`)}
          </ul>
        </section>`,
      )}`,
  );
}

export function recentPage(changes: Change[], side: Side): Html {
  return layout(
    { title: "Recent changes", entry: "public", side },
    html`<div class="head"><h1>Recent changes</h1></div>
      <p class="meta">The latest ${plural(changes.length, "change")}, newest first</p>
      <ol class="revs">
        ${changes.map(
          (c) => html`<li>
            <div>
              <a href="${pageUrl(c.slug)}"><b>${c.title}</b></a> · ${c.authorName}<br />
              <span class="mute">${isoDateTime(c.createdAt)} · version ${c.n}${c.summary ? html` · <i>${c.summary}</i>` : ""}</span>
            </div>
            <div class="tools"><a class="btn ghost" href="${sub(c.slug, `diff/${c.n}`)}">Changes</a></div>
          </li>`,
        )}
      </ol>`,
  );
}

/**
 * A page that doesn't exist (or a deleted one). An empty wiki's front page invites the first page.
 * With no slug, a plain "not found".
 */
export function missingPage(slug: string, side: Side, emptyWiki = false): Html {
  if (emptyWiki) {
    return layout(
      { title: "Runar", entry: "public", side },
      html`<section class="empty">
        <h1>Welcome to Runar</h1>
        <p>
          Start with a Home page, then grow the wiki from it: type <code>[[Any page name]]</code> to link a page, and
          follow the link to write it.
        </p>
        <a class="btn pri" href="${newPageUrl("Home")}">Create the Home page</a>
      </section>`,
    );
  }
  const title = slug ? guessTitle(slug) : "Not found";
  return layout(
    { title, entry: "public", side },
    html`<div class="head"><h1>${title}</h1></div>
      ${
        slug
          ? html`<p class="meta">There’s no page with this name yet.</p>
            <a class="btn pri" href="${newPageUrl(title)}">Create this page</a>`
          : html`<p class="meta">There’s nothing at this address.</p>
            <a class="btn" href="${BASE}/">Go to the Home page</a>`
      }`,
  );
}

/** A page web/editor.ts or web/data.ts fills in once it knows who is there. */
export function shellPage(
  kind: "editor" | "data" | "deleted",
  title: string,
  data: { slug?: string; title?: string },
  side: Side,
): Html {
  return layout(
    { title, entry: kind === "editor" ? "editor" : "data", side },
    html`<div id="app" data-kind="${kind}" data-slug="${data.slug ?? ""}" data-title="${data.title ?? ""}">
      <p class="load">Opening…</p>
      <noscript><p>This page needs JavaScript. Reading the wiki doesn’t.</p></noscript>
    </div>`,
  );
}
