// The editor: /blog/write for a new post, /blog/edit/<id> to change one. A form on the left, the
// post as readers will see it on the right. A new post's draft is kept in this browser until it is
// published (there are no drafts on the server); a change to a published post stays in the page.
import "./fonts.ts";
import { avatarClass, coverSvg, PALETTES, SEED_MAX } from "../shared/cover.ts";
import { isoDate } from "../shared/dates.ts";
import { markdown, readingMinutes } from "../shared/markdown.ts";
import { BASE, DEFAULT_TAG, LIMITS, type EditablePost, type PostFields, type SkaldsMe } from "../shared/protocol.ts";
import { api, ApiError, escapeHtml, fetchMe, SignedOut, signInUrl } from "./api.ts";

const root = document.getElementById("editor")!;
const postId = root.dataset.id || null;

const randomSeed = () => Math.floor(Math.random() * (SEED_MAX + 1));

function message(title: string, text: string, link?: { href: string; label: string }): void {
  root.innerHTML = `<div class="empty"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p>${
    link ? `<p><a class="btn blue" href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></p>` : ""
  }</div>`;
}

interface Draft extends PostFields {
  savedAt: number;
}

function draftStore(me: SkaldsMe) {
  // One draft per account on this browser, so two people sharing it don't see each other's.
  const key = `skalds.draft.v1.${me.id}`;
  return {
    get(): Draft | null {
      try {
        return JSON.parse(localStorage.getItem(key) ?? "null") as Draft | null;
      } catch {
        return null;
      }
    },
    set(d: PostFields | null): void {
      try {
        if (d) localStorage.setItem(key, JSON.stringify({ ...d, savedAt: Date.now() }));
        else localStorage.removeItem(key);
      } catch {
        // private mode: the draft lives in the page only
      }
    },
  };
}

function editor(me: SkaldsMe, old: EditablePost | null, tags: string[]): void {
  const drafts = draftStore(me);
  const draft = old ? null : drafts.get();
  const st: PostFields = old
    ? { title: old.title, tag: old.tag, body: old.body, pal: old.pal, seed: old.seed }
    : {
        title: draft?.title ?? "",
        tag: draft?.tag ?? "",
        body: draft?.body ?? "",
        pal: draft?.pal ?? Math.floor(Math.random() * PALETTES.length),
        seed: draft?.seed ?? randomSeed(),
      };
  const authorKey = old?.authorKey ?? me.authorKey ?? me.id;
  const authorName = old?.authorName ?? me.name;
  const back = old ? `${BASE}/${encodeURIComponent(old.slug)}` : `${BASE}/`;

  root.innerHTML = `<div class="edit"><form id="form" novalidate>
    <a class="back" href="${escapeHtml(back)}">← ${old ? "Back to post" : "All posts"}</a>
    <h2 class="title">${old ? "Edit post" : "New post"}</h2>
    <div class="banner" id="banner" hidden></div>
    <label for="f-title">Title</label>
    <input id="f-title" required maxlength="${LIMITS.title}" placeholder="A headline worth reading" value="${escapeHtml(st.title)}">
    <label for="f-tag">Tag</label>
    <input id="f-tag" maxlength="${LIMITS.tag}" placeholder="e.g. Life, Code, Chess" value="${escapeHtml(st.tag)}" list="taglist">
    <datalist id="taglist">${tags.map((t) => `<option value="${escapeHtml(t)}">`).join("")}</datalist>
    <span class="label">Cover</span>
    <div class="swatches">${PALETTES.map(
      (_c, i) =>
        `<button type="button" class="sw" data-pal="${i}" aria-pressed="${i === st.pal}" aria-label="Palette ${i + 1}"><span class="sw-${i}"></span></button>`,
    ).join("")}<button type="button" class="btn ghost" id="shuffle">Shuffle shapes</button></div>
    <label for="f-body">Story</label>
    <textarea id="f-body" required maxlength="${LIMITS.body}" placeholder="Start writing…">${escapeHtml(st.body)}</textarea>
    <p class="hint">A blank line starts a new paragraph. ## heading · **bold** · *italic* · \`code\` · - list · &gt; quote · [link](https://…)</p>
    <p class="error" id="error" hidden></p>
    <div class="row"><button class="btn blue" type="submit" id="publish">${old ? "Save changes" : "Publish"}</button>${
      old ? "" : '<button class="btn ghost" type="button" id="clear">Clear draft</button>'
    }</div>
  </form><aside class="prev" aria-label="Preview"><div id="preview"></div></aside></div>`;

  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const form = $<HTMLFormElement>("form");
  const error = $<HTMLParagraphElement>("error");

  const sync = () => {
    st.title = $<HTMLInputElement>("f-title").value;
    st.tag = $<HTMLInputElement>("f-tag").value;
    st.body = $<HTMLTextAreaElement>("f-body").value;
    const initial = escapeHtml((authorName.trim()[0] ?? "?").toUpperCase());
    $("preview").innerHTML = `<span class="cover">${coverSvg(st.pal, st.seed)}</span>
      <div class="meta"><span class="by"><span class="av ${avatarClass(authorKey)}">${initial}</span>${escapeHtml(authorName)}</span>
      <b>${escapeHtml(st.tag.trim() || DEFAULT_TAG)}</b><span>${isoDate(old?.createdAt ?? Date.now())}</span>
      <span>${readingMinutes(st.body)} min read</span></div>
      <h1>${st.title.trim() ? escapeHtml(st.title) : '<span class="muted">Untitled</span>'}</h1>
      <div class="body">${st.body.trim() ? markdown(st.body) : '<p class="muted">Your words appear here as you type.</p>'}</div>`;
    if (!old) drafts.set(st);
  };

  form.addEventListener("input", sync);
  for (const b of form.querySelectorAll<HTMLButtonElement>(".sw")) {
    b.addEventListener("click", () => {
      st.pal = Number(b.dataset.pal);
      for (const x of form.querySelectorAll(".sw")) x.setAttribute("aria-pressed", String(x === b));
      sync();
    });
  }
  $("shuffle").addEventListener("click", () => {
    st.seed = randomSeed();
    sync();
  });
  document.getElementById("clear")?.addEventListener("click", () => {
    drafts.set(null);
    editor(me, null, tags);
  });

  // The session may end while someone writes: say so, keep the words, and carry on once they are
  // back (signing in again in another tab, so this one isn't lost).
  let watching = false;
  function sessionEnded(err: SignedOut): void {
    const banner = $("banner");
    banner.hidden = false;
    banner.innerHTML = err.noAccess
      ? "Your plan no longer includes Skalds, so this can't be saved. Your words are still here."
      : `Your session ended. <a href="${escapeHtml(signInUrl(err.loginUrl))}" target="_blank" rel="noopener">Sign in again</a> in a new tab, then come back and save: your words are still here.`;
    if (watching) return;
    watching = true;
    window.addEventListener("focus", () => {
      fetchMe()
        .then((now) => {
          if (now.id === me.id) banner.hidden = true;
          else location.reload();
        })
        .catch(() => {
          // still signed out
        });
    });
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    sync();
    if (!st.title.trim() || !st.body.trim()) {
      error.hidden = false;
      error.textContent = "A post needs a title and a story.";
      return;
    }
    error.hidden = true;
    const button = $<HTMLButtonElement>("publish");
    button.disabled = true;
    api<{ url: string }>(old ? `/posts/${encodeURIComponent(old.id)}` : "/posts", {
      method: old ? "PUT" : "POST",
      body: JSON.stringify(st),
    })
      .then((saved) => {
        if (!old) drafts.set(null);
        location.assign(saved.url);
      })
      .catch((err: unknown) => {
        button.disabled = false;
        if (err instanceof SignedOut) return sessionEnded(err);
        error.hidden = false;
        error.textContent = err instanceof Error ? err.message : "Couldn’t save. Please try again.";
      });
  });

  sync();
  $<HTMLInputElement>("f-title").focus();
}

async function main(): Promise<void> {
  let me: SkaldsMe;
  try {
    me = await fetchMe();
  } catch (err) {
    if (err instanceof SignedOut && !err.noAccess) return location.replace(signInUrl(err.loginUrl));
    if (err instanceof SignedOut) {
      return message("Publishing needs Tier 2", "Anyone can read Skalds; writing here is for Tier 2 and up.", {
        href: signInUrl(err.loginUrl),
        label: "See the plans",
      });
    }
    return message("Couldn’t open the editor", "The sign-in service didn’t answer. Please reload the page.");
  }
  try {
    const [old, tags] = await Promise.all([
      postId ? api<EditablePost>(`/posts/${encodeURIComponent(postId)}`) : Promise.resolve(null),
      api<string[]>("/tags"),
    ]);
    editor(me, old, tags);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return message("This post can’t be edited here", "It may have been deleted, or it is someone else’s.", {
        href: `${BASE}/`,
        label: "Back to all posts",
      });
    }
    message("Couldn’t open the editor", err instanceof Error ? err.message : "Please reload the page.");
  }
}

void main();
