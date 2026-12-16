// The pages, rendered on the server. Every one is the same for everyone who opens it: a reader
// needs no account and no JavaScript. The script on them (web/public.ts) only adds what a signed-in
// writer may do: "+ New post", and Edit and Delete on their own posts.
import { coverSvg, avatarClass } from "../shared/cover.ts";
import { isoDate } from "../shared/dates.ts";
import { excerpt, markdown, readingMinutes } from "../shared/markdown.ts";
import { BASE } from "../shared/protocol.ts";
import { entryFiles, type Entry } from "./assets.ts";
import { html, raw, type Html } from "./html.ts";
import type { Post } from "./posts.ts";
import { VERSIONS } from "./versions.ts";

export const postUrl = (slug: string) => `${BASE}/${encodeURIComponent(slug)}`;

/** Where the front page is with these filters (and page). */
export function frontUrl(f: { q?: string; tag?: string; by?: string; page?: number }): string {
  const params = new URLSearchParams();
  if (f.q) params.set("q", f.q);
  if (f.tag) params.set("tag", f.tag);
  if (f.by) params.set("by", f.by);
  if (f.page && f.page > 1) params.set("page", String(f.page));
  const query = params.toString();
  return `${BASE}/${query ? `?${query}` : ""}`;
}

interface Counts {
  posts: number;
  authors: number;
}

interface LayoutOptions {
  title: string;
  description?: string;
  entry: Entry;
  /** The search box's text. */
  q?: string;
  counts?: Counts;
  /** og:type article, for a post. */
  article?: boolean;
}

const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

function layout(o: LayoutOptions, body: Html): Html {
  const files = entryFiles(o.entry);
  const title = o.title === "Skalds" ? "Skalds" : `${o.title} · Skalds`;
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>${title}</title>
        ${o.description ? html`<meta name="description" content="${o.description}" />` : ""}
        <meta property="og:site_name" content="Skalds" />
        <meta property="og:title" content="${o.title}" />
        ${o.description ? html`<meta property="og:description" content="${o.description}" />` : ""}
        <meta property="og:type" content="${o.article ? "article" : "website"}" />
        <link rel="icon" type="image/svg+xml" href="${BASE}/favicon.svg" />
        ${files.styles.map((f) => html`<link rel="stylesheet" href="${BASE}/${f}" />`)}
        ${files.scripts.map((f) => html`<script type="module" src="${BASE}/${f}"></script>`)}
      </head>
      <body>
        <header class="mast">
          <div class="wrap">
            <a class="logo" href="${BASE}/">Skalds</a>
            <nav>
              <form method="get" action="${BASE}/" role="search">
                <input name="q" type="search" placeholder="Search posts" aria-label="Search posts" value="${o.q ?? ""}" />
              </form>
              <a class="btn dark" id="write" href="${BASE}/write">Write</a>
            </nav>
          </div>
        </header>
        <main class="wrap" id="main">${body}</main>
        <footer>
          <div class="wrap">
            <span>Skalds — stories told, no comments. <a href="/">Ganso Azul</a></span>
            <span>
              ${o.counts ? html`${plural(o.counts.posts, "post")} · ${plural(o.counts.authors, "skald")} · ` : ""}
              <a href="${BASE}/your-data" id="your-data" hidden>Your data</a>
              <span class="versions">Skalds ${VERSIONS.module} · Axis 2 ${VERSIONS.suite}</span>
            </span>
          </div>
        </footer>
        <div class="toast" id="toast" role="status" hidden>
          <span id="toast-text"></span><button id="toast-undo" type="button" hidden>Undo</button>
        </div>
      </body>
    </html>`;
}

const cover = (p: Post) => html`<span class="cover">${raw(coverSvg(p.pal, p.seed))}</span>`;

function byline(p: Post): Html {
  const initial = (p.authorName.trim()[0] ?? "?").toUpperCase();
  return html`<span class="by"
    ><span class="av ${avatarClass(p.authorKey)}" aria-hidden="true">${initial}</span>${p.authorName}</span
  >`;
}

function meta(p: Post, links: boolean): Html {
  return html`<div class="meta">
    ${links ? html`<a class="by-link" href="${frontUrl({ by: p.authorKey })}">${byline(p)}</a>` : byline(p)}
    ${links ? html`<a class="tag-link" href="${frontUrl({ tag: p.tag })}"><b>${p.tag}</b></a>` : html`<b>${p.tag}</b>`}
    <span>${isoDate(p.createdAt)}</span>
    <span>${readingMinutes(p.body)} min read</span>
  </div>`;
}

export interface FrontOptions {
  posts: Post[];
  total: number;
  page: number;
  pages: number;
  q: string;
  tag: string;
  by: string;
  tags: string[];
  authors: { key: string; name: string }[];
  counts: Counts;
}

export function frontPage(o: FrontOptions): Html {
  const filtered = Boolean(o.q || o.tag || o.by);
  const chip = (label: string, href: string, on: boolean) =>
    html`<a class="tag" href="${href}" ${on ? raw('aria-current="page"') : ""}>${label}</a>`;
  const chips = html`<nav class="tags" aria-label="Tags and authors">
    ${chip("All", frontUrl({}), !o.tag && !o.by)}
    ${o.tags.map((t) => chip(t, frontUrl({ tag: t }), t === o.tag))}
    ${o.authors.length > 1 ? o.authors.map((a) => chip(a.name, frontUrl({ by: a.key }), a.key === o.by)) : ""}
  </nav>`;

  let body: Html;
  if (o.counts.posts === 0) {
    body = html`<div class="empty">
      <h2>The hall is quiet</h2>
      <p>No stories yet. Be the first skald to tell one.</p>
      <p><a class="btn blue" href="${BASE}/write">Write the first post</a></p>
    </div>`;
  } else if (o.posts.length === 0) {
    body = html`${chips}
      <div class="empty">
        <h2>No matches</h2>
        <p>Try another word, tag or author.</p>
        <p><a class="btn ghost" href="${BASE}/">All posts</a></p>
      </div>`;
  } else {
    const [first, ...rest] = o.posts;
    const hero = o.page === 1 ? first! : null;
    const grid = hero ? rest : o.posts;
    body = html`${chips}
      ${o.q ? html`<p class="note">${plural(o.total, "post")} found for “${o.q}”.</p>` : ""}
      ${
        hero
          ? html`<a class="hero" href="${postUrl(hero.slug)}"
              >${cover(hero)}
              <div>
                ${meta(hero, false)}
                <h2>${hero.title}</h2>
                <p>${excerpt(hero.body, 240)}</p>
              </div></a
            >`
          : ""
      }
      ${
        grid.length > 0
          ? html`<div class="grid">
              ${grid.map(
                (p) =>
                  html`<a class="card" href="${postUrl(p.slug)}"
                    >${cover(p)}${meta(p, false)}
                    <h3>${p.title}</h3>
                    <p>${excerpt(p.body, 180)}</p></a
                  >`,
              )}
            </div>`
          : ""
      }
      ${
        o.pages > 1
          ? html`<nav class="pager" aria-label="Pages">
              ${o.page > 1 ? html`<a class="btn ghost" href="${frontUrl({ q: o.q, tag: o.tag, by: o.by, page: o.page - 1 })}">← Newer</a>` : html`<span></span>`}
              <span class="note">Page ${o.page} of ${o.pages}</span>
              ${o.page < o.pages ? html`<a class="btn ghost" href="${frontUrl({ q: o.q, tag: o.tag, by: o.by, page: o.page + 1 })}">Older →</a>` : html`<span></span>`}
            </nav>`
          : ""
      }`;
  }
  const heading = o.tag ? `Tagged ${o.tag}` : o.by ? (o.authors.find((a) => a.key === o.by)?.name ?? "Skalds") : "";
  return layout(
    {
      title: filtered && heading ? heading : "Skalds",
      description: "Stories by the skalds of Ganso Azul.",
      entry: "public",
      q: o.q,
      counts: o.counts,
    },
    body,
  );
}

export function postPage(p: Post, next: Post | null, counts: Counts): Html {
  return layout(
    { title: p.title, description: excerpt(p.body, 160), entry: "public", counts, article: true },
    html`<article class="post" id="post" data-id="${p.id}" data-author="${p.authorKey}" data-title="${p.title}">
      <header>
        <a class="back" href="${BASE}/">← All posts</a>
        <h1>${p.title}</h1>
        ${meta(p, true)} ${p.updatedAt ? html`<div class="meta">Edited ${isoDate(p.updatedAt)}</div>` : ""}
      </header>
      ${cover(p)}
      <div class="body">${raw(markdown(p.body))}</div>
      <div class="tools" id="tools" hidden>
        <a class="btn ghost" href="${BASE}/edit/${p.id}">Edit</a>
        <button class="btn warn" id="delete" type="button">Delete</button>
      </div>
      ${
        next
          ? html`<div class="next">
              <div class="meta">Read next</div>
              <a class="card" href="${postUrl(next.slug)}"
                >${cover(next)}
                <div>
                  <h3>${next.title}</h3>
                  <div class="meta">${byline(next)}</div>
                </div></a
              >
            </div>`
          : ""
      }
    </article>`,
  );
}

/** The editor's page: web/editor.ts fills it in once it knows who is writing. */
export function editorPage(postId: string | null): Html {
  return layout(
    { title: postId ? "Edit post" : "New post", entry: "editor" },
    html`<div id="editor" data-id="${postId ?? ""}">
      <div class="state">
        <h2>Opening the editor…</h2>
        <noscript><p>Writing a post needs JavaScript. Reading doesn't.</p></noscript>
      </div>
    </div>`,
  );
}

/** "Your data": web/data.ts fills it in. */
export function dataPage(): Html {
  return layout(
    { title: "Your data", entry: "data" },
    html`<div id="data">
      <div class="state">
        <h2>Your data</h2>
        <noscript><p>This page needs JavaScript.</p></noscript>
      </div>
    </div>`,
  );
}

export function notFoundPage(counts: Counts): Html {
  return layout(
    { title: "Post not found", entry: "public", counts },
    html`<div class="empty">
      <h2>Post not found</h2>
      <p>It may have been deleted, or the address is wrong.</p>
      <p><a class="btn blue" href="${BASE}/">Back to all posts</a></p>
    </div>`,
  );
}
