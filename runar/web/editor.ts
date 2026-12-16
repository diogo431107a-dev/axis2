// The editor: /wiki/new?title=… for a new page, /wiki/<page>/edit to change one. The title, a
// toolbar, the Markdown on the left and the page as readers will see it on the right. The words
// are kept in this browser until they are saved, so a reload or a closed tab doesn't lose them.
import "./fonts.ts";
import { markdown, wordCount } from "../shared/markdown.ts";
import {
  BASE,
  cleanTitle,
  LIMITS,
  pageUrl,
  titleProblem,
  type EditablePage,
  type RunarMe,
  type TitleEntry,
} from "../shared/protocol.ts";
import { slugify } from "../shared/slug.ts";
import { api, ApiError, ask, escapeHtml, fetchMe, flash, SignedOut, signInUrl, toast } from "./api.ts";

const root = document.getElementById("app")!;
const editSlug = root.dataset.slug || null;
const newTitle = root.dataset.title ?? "";

function message(title: string, text: string, link?: { href: string; label: string }): void {
  root.innerHTML = `<section class="empty"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${
    link ? `<a class="btn pri" href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>` : ""
  }</section>`;
}

interface Draft {
  title: string;
  body: string;
  summary: string;
  /** The page's version the draft started from (0 for a new page). */
  baseRev: number;
  at: number;
}

function draftStore(me: RunarMe, key: string) {
  // One draft per account and page on this browser, so two people sharing it don't see each other's.
  const name = `runar.draft.v1.${me.id}.${key}`;
  return {
    get(): Draft | null {
      try {
        return JSON.parse(localStorage.getItem(name) ?? "null") as Draft | null;
      } catch {
        return null;
      }
    },
    set(d: Draft | null): void {
      try {
        if (d) localStorage.setItem(name, JSON.stringify(d));
        else localStorage.removeItem(name);
      } catch {
        // private mode: the draft lives in the page only
      }
    },
  };
}

/** [label, before, after, placeholder], as in the prototype. A leading \n starts a new line. */
const TOOLBAR: [string, string, string, string][] = [
  ["Bold", "**", "**", "bold text"],
  ["Italic", "_", "_", "italic text"],
  ["Heading", "\n## ", "", "Heading"],
  ["Wiki link", "[[", "]]", "Page name"],
  ["Web link", "[", "](https://)", "link text"],
  ["List", "\n- ", "", "item"],
  ["Code", "`", "`", "code"],
];

function editor(me: RunarMe, old: EditablePage | null, titles: TitleEntry[], ignoreDraft = false): void {
  const drafts = draftStore(me, old ? old.slug : `new:${slugify(newTitle)}`);
  const saved = ignoreDraft ? null : drafts.get();
  const useDraft = !!saved && (!old || saved.title !== old.title || saved.body !== old.body);
  const st: Draft = useDraft
    ? saved
    : { title: old?.title ?? newTitle, body: old?.body ?? "", summary: "", baseRev: old?.rev ?? 0, at: Date.now() };
  const back = old ? pageUrl(old.slug) : `${BASE}/`;

  // Which page a title means, as on the server: its address, else the page whose title makes it.
  const index = new Map<string, string>();
  for (const t of titles) index.set(t.slug, t.slug);
  for (const t of titles) if (!index.has(slugify(t.title))) index.set(slugify(t.title), t.slug);
  const resolve = (title: string) => index.get(slugify(title)) ?? null;

  root.innerHTML = `<form id="form" novalidate>
    <input id="et" class="et" placeholder="Page title" aria-label="Page title" maxlength="${LIMITS.title}" value="${escapeHtml(st.title)}">
    ${
      useDraft
        ? `<p class="draft">Restored your unsaved draft${
            old && saved.baseRev !== old.rev ? ", but the page has changed since you started it" : ""
          }. <button class="btn ghost" type="button" id="discard">Discard draft</button></p>`
        : ""
    }
    <div class="banner" id="banner" hidden></div>
    <div class="tb" role="toolbar" aria-label="Formatting">${TOOLBAR.map(
      (t, i) => `<button class="btn" type="button" data-tb="${i}">${t[0]}</button>`,
    ).join("")}</div>
    <div class="panes">
      <textarea id="eb" aria-label="Page text" maxlength="${LIMITS.body}" placeholder="Write in Markdown. Link pages with [[Page name]].">${escapeHtml(st.body)}</textarea>
      <div class="pv"><div class="pvl">Preview · <span id="words"></span></div><div class="md" id="pv"></div></div>
    </div>
    <p class="hint"><code>[[Page name]]</code> links a page · <code>[[Page name|text]]</code> sets the link text · Markdown for everything else · Ctrl+S saves</p>
    <label class="sum"><span>What changed</span><input id="es" maxlength="${LIMITS.summary}" placeholder="Optional: a few words for the history" value="${escapeHtml(st.summary)}"></label>
    <div class="acts">
      <button class="btn pri" id="sv" type="submit">Save page</button>
      <a class="btn" id="cancel" href="${escapeHtml(back)}">Cancel</a>
      <span id="emsg" class="emsg" role="status"></span>
    </div>
  </form>`;

  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const et = $<HTMLInputElement>("et");
  const eb = $<HTMLTextAreaElement>("eb");
  const es = $<HTMLInputElement>("es");
  const msg = $<HTMLSpanElement>("emsg");
  const pv = $<HTMLDivElement>("pv");
  const sv = $<HTMLButtonElement>("sv");

  let timer = 0;
  const preview = () => {
    pv.innerHTML = markdown(eb.value, resolve);
    $("words").textContent = `${wordCount(eb.value).toLocaleString("en-US")} words`;
  };
  const sync = () => {
    st.title = et.value;
    st.body = eb.value;
    st.summary = es.value;
    st.at = Date.now();
    const changed = !old || cleanTitle(st.title) !== old.title || st.body !== old.body;
    drafts.set(changed || st.summary ? st : null);
    window.clearTimeout(timer);
    timer = window.setTimeout(preview, 150);
  };
  for (const el of [et, eb, es]) el.addEventListener("input", sync);

  // Links in the preview lead nowhere yet.
  pv.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("a")) {
      e.preventDefault();
      toast("Links work after you save.");
    }
  });

  for (const b of root.querySelectorAll<HTMLButtonElement>("[data-tb]")) {
    b.addEventListener("click", () => {
      const [, before0, after, placeholder] = TOOLBAR[Number(b.dataset.tb)]!;
      const s = eb.selectionStart;
      const e = eb.selectionEnd;
      let before = before0;
      if (before.startsWith("\n") && (s === 0 || eb.value[s - 1] === "\n")) before = before.slice(1);
      const selected = eb.value.slice(s, e) || placeholder;
      eb.setRangeText(before + selected + after, s, e, "end");
      eb.focus();
      eb.setSelectionRange(s + before.length, s + before.length + selected.length);
      eb.dispatchEvent(new Event("input"));
    });
  }

  document.getElementById("discard")?.addEventListener("click", () => {
    drafts.set(null);
    editor(me, old, titles, true);
  });
  $("cancel").addEventListener("click", () => drafts.set(null));

  // The session may end while someone writes: say so, keep the words, and carry on once they are
  // back (signing in again in another tab, so this one isn't lost).
  let watching = false;
  function sessionEnded(err: SignedOut): void {
    const banner = $("banner");
    banner.hidden = false;
    banner.innerHTML = err.noAccess
      ? "Your plan no longer includes Runar, so this can’t be saved. Your words are kept in this browser."
      : `Your session ended. <a href="${escapeHtml(signInUrl(err.loginUrl))}" target="_blank" rel="noopener">Sign in again</a> in a new tab, then come back and save: your words are kept.`;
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

  let busy = false;
  async function save(force = false, asNew = false): Promise<void> {
    if (busy) return;
    sync();
    const title = cleanTitle(st.title);
    const problem = titleProblem(title);
    if (problem) {
      msg.textContent = problem;
      et.focus();
      return;
    }
    busy = true;
    sv.disabled = true;
    msg.textContent = "Saving…";
    const body = JSON.stringify({
      title,
      body: st.body,
      summary: st.summary,
      ...(old && !asNew ? { baseRev: st.baseRev, force } : {}),
    });
    try {
      const r = await api<{ url: string }>(old && !asNew ? `/pages/${encodeURIComponent(old.slug)}` : "/pages", {
        method: old && !asNew ? "PUT" : "POST",
        body,
      });
      drafts.set(null);
      flash("Saved.");
      location.assign(r.url);
      return;
    } catch (err) {
      busy = false;
      sv.disabled = false;
      msg.textContent = "";
      if (err instanceof SignedOut) return sessionEnded(err);
      if (!(err instanceof ApiError)) {
        msg.textContent = "Couldn’t save. Please try again.";
        return;
      }
      const d = err.data;
      if (d.conflict === true) {
        if (
          await ask(
            "Someone else saved this page while you were editing. Save your version over theirs? Theirs stays in the history.",
            "Save anyway",
          )
        ) {
          return save(true);
        }
        return;
      }
      if (d.gone === true) {
        if (await ask("This page was deleted while you were editing. Save it as a new page?", "Save as new")) {
          return save(false, true);
        }
        return;
      }
      if (err.status === 409 && typeof d.slug === "string") {
        msg.innerHTML = `${escapeHtml(err.message)} <a href="${escapeHtml(pageUrl(d.slug))}" target="_blank" rel="noopener">${escapeHtml(String(d.title ?? d.slug))}</a>`;
        return;
      }
      msg.textContent = err.message;
    }
  }

  $<HTMLFormElement>("form").addEventListener("submit", (e) => {
    e.preventDefault();
    void save();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
    }
  });

  preview();
  (st.title ? eb : et).focus();
}

async function main(): Promise<void> {
  let me: RunarMe;
  try {
    me = await fetchMe();
  } catch (err) {
    if (err instanceof SignedOut && !err.noAccess) return location.replace(signInUrl(err.loginUrl));
    if (err instanceof SignedOut) {
      return message("Editing needs Tier 2", "Anyone can read Runar; writing here is for Tier 2 and up.", {
        href: signInUrl(err.loginUrl),
        label: "See the plans",
      });
    }
    return message("Couldn’t open the editor", "The sign-in service didn’t answer. Please reload the page.");
  }
  try {
    const [old, titles] = await Promise.all([
      editSlug ? api<EditablePage>(`/pages/${encodeURIComponent(editSlug)}`) : Promise.resolve(null),
      api<TitleEntry[]>("/titles"),
    ]);
    // A new page whose title is taken: edit that page instead.
    if (!old && newTitle) {
      const slug = slugify(newTitle);
      const existing = titles.find((t) => t.slug === slug) ?? titles.find((t) => slugify(t.title) === slug);
      if (existing) return location.replace(`${BASE}/${existing.slug}/edit`);
    }
    editor(me, old, titles);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return message("This page doesn’t exist", "It may have been deleted.", {
        href: `${BASE}/`,
        label: "Go to the Home page",
      });
    }
    message("Couldn’t open the editor", err instanceof Error ? err.message : "Please reload the page.");
  }
}

void main();
