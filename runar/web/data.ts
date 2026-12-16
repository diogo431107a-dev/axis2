// Two pages for signed-in editors: "Your data" (every revision you wrote, as one JSON file; no
// import, since pages belong to everyone) and, for admins, the pages deleted in the last 30 days.
import "./fonts.ts";
import { WORDS } from "@axis2/data-exchange/browser";
import { isoDateTime } from "../shared/dates.ts";
import { BASE, type DeletedPage } from "../shared/protocol.ts";
import { api, escapeHtml, fetchMe, flash, SignedOut, signInUrl, toast } from "./api.ts";

const root = document.getElementById("app")!;
const kind = root.dataset.kind;

function yourData(): void {
  root.innerHTML = `<div class="head"><h1>${WORDS.title}</h1></div>
    <p class="meta">Every version of a page you saved on Runar, under your name.</p>
    <h2 class="sub">${WORDS.exportHeading}</h2>
    <p>One JSON file with each version you wrote: the page, its title and text, your summary and the time.</p>
    <p><a class="btn pri" href="${BASE}/api/data" download>Download</a></p>
    <h2 class="sub">${WORDS.importHeading}</h2>
    <p>${escapeHtml(WORDS.exportOnly("Runar"))} Wiki pages belong to everyone who wrote them, so a file can’t replace them.</p>`;
}

function deletedPages(list: DeletedPage[]): void {
  root.innerHTML = `<div class="head"><h1>Deleted pages</h1></div>
    <p class="meta">Pages deleted in the last 30 days. Bringing one back restores it with its whole history; after 30 days it is gone for good.</p>
    ${
      list.length
        ? `<ol class="revs">${list
            .map(
              (
                p,
              ) => `<li><div><b>${escapeHtml(p.title)}</b><br><span class="mute">Deleted ${escapeHtml(isoDateTime(p.deletedAt))}${
                p.deletedBy ? ` by ${escapeHtml(p.deletedBy)}` : ""
              } · kept until ${escapeHtml(isoDateTime(p.keptUntil))}</span></div>
              <div class="tools"><button class="btn" type="button" data-slug="${escapeHtml(p.slug)}">Bring back</button></div></li>`,
            )
            .join("")}</ol>`
        : `<p>No deleted pages.</p>`
    }`;
  for (const b of root.querySelectorAll<HTMLButtonElement>("button[data-slug]")) {
    b.addEventListener("click", () => {
      b.disabled = true;
      api<{ url: string }>(`/pages/${encodeURIComponent(b.dataset.slug ?? "")}/undelete`, {
        method: "POST",
        body: "{}",
      })
        .then((r) => {
          flash("Page brought back.");
          location.assign(r.url);
        })
        .catch((err: unknown) => {
          b.disabled = false;
          toast(err instanceof Error ? err.message : "Couldn’t bring the page back.");
        });
    });
  }
}

function refused(text: string): void {
  root.innerHTML = `<section class="empty"><h1>${kind === "deleted" ? "Deleted pages" : WORDS.title}</h1><p>${escapeHtml(text)}</p></section>`;
}

fetchMe()
  .then(async (me) => {
    if (kind !== "deleted") return yourData();
    if (!me.admin) return refused("Only admins see deleted pages and bring them back.");
    deletedPages(await api<DeletedPage[]>("/deleted"));
  })
  .catch((err: unknown) => {
    if (err instanceof SignedOut && !err.noAccess) return location.replace(signInUrl(err.loginUrl));
    refused(
      err instanceof SignedOut
        ? "Your plan doesn’t include editing Runar."
        : err instanceof Error
          ? err.message
          : "The sign-in service didn’t answer. Please reload the page.",
    );
  });
