// "Your data": your own posts as one JSON file, and back. The words are the suite's (WORDS), so
// every module says the same thing.
import "./fonts.ts";
import { WORDS } from "@axis2/data-exchange/browser";
import { BASE } from "../shared/protocol.ts";
import { api, escapeHtml, fetchMe, SignedOut, signInUrl } from "./api.ts";

interface Counts {
  added: number;
  changed: number;
  deleted: number;
  unchanged: number;
}
interface ImportResult {
  preview: boolean;
  summary: { posts?: Counts };
}

const root = document.getElementById("data")!;

function render(): void {
  root.innerHTML = `<div class="data">
    <a class="back" href="${BASE}/">← All posts</a>
    <h1>${WORDS.title}</h1>
    <p class="muted">Your own posts on Skalds, published under your name.</p>
    <h2>${WORDS.exportHeading}</h2>
    <p>${escapeHtml(WORDS.exportText)}</p>
    <p><a class="btn blue" href="${BASE}/api/data" download>Download</a></p>
    <h2>${WORDS.importHeading}</h2>
    <p>${escapeHtml(WORDS.importText("Skalds"))} Posts it adds are published at once; posts it leaves out are deleted.</p>
    <input type="file" id="file" accept="application/json,.json" hidden>
    <p><button class="btn ghost" type="button" id="choose">${WORDS.importButton}</button></p>
    <div id="result"></div>
  </div>`;
  const file = document.getElementById("file") as HTMLInputElement;
  const result = document.getElementById("result")!;
  document.getElementById("choose")!.addEventListener("click", () => file.click());

  const send = (text: string, preview: boolean) =>
    api<ImportResult>(`/data${preview ? "?preview=1" : ""}`, { method: "PUT", body: text });

  const fail = (err: unknown) => {
    if (err instanceof SignedOut) return location.replace(signInUrl(err.loginUrl));
    result.innerHTML = `<p class="error">${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`;
  };

  file.addEventListener("change", () => {
    const chosen = file.files?.[0];
    file.value = "";
    if (!chosen) return;
    void chosen.text().then((text) =>
      send(text, true)
        .then(({ summary }) => {
          const c = summary.posts ?? { added: 0, changed: 0, deleted: 0, unchanged: 0 };
          if (c.added + c.changed + c.deleted === 0) {
            result.innerHTML = `<p>${escapeHtml(WORDS.nothingToChange)}</p>`;
            return;
          }
          const w = WORDS.columns;
          result.innerHTML = `<table><thead><tr><th></th><th>${w.added}</th><th>${w.changed}</th><th>${w.deleted}</th><th>${w.unchanged}</th></tr></thead>
            <tbody><tr><th>Posts</th><td>${c.added}</td><td>${c.changed}</td><td class="${c.deleted > 0 ? "gone" : ""}">${c.deleted}</td><td>${c.unchanged}</td></tr></tbody></table>
            <p><button class="btn blue" type="button" id="apply">${WORDS.applyButton}</button></p>`;
          document.getElementById("apply")!.addEventListener("click", (e) => {
            (e.currentTarget as HTMLButtonElement).disabled = true;
            send(text, false)
              .then(() => {
                result.innerHTML = `<p>Done. <a href="${BASE}/">See the posts</a></p>`;
              })
              .catch(fail);
          });
        })
        .catch(fail),
    );
  });
}

fetchMe()
  .then(render)
  .catch((err: unknown) => {
    if (err instanceof SignedOut && !err.noAccess) return location.replace(signInUrl(err.loginUrl));
    root.innerHTML = `<div class="empty"><h2>${WORDS.title}</h2><p>${
      err instanceof SignedOut
        ? "Your plan doesn’t include Skalds."
        : "The sign-in service didn’t answer. Please reload the page."
    }</p></div>`;
  });
