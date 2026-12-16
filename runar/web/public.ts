// The public pages' script. Reading needs none of it: it only shows an editor what they may do.
//   - Edit and New page for Tier 2 and up; "Sign in to edit" or "Editing needs Tier 2" otherwise;
//   - Restore in the history and on old versions, for editors;
//   - Delete, with Undo, and the list of deleted pages, for admins;
//   - the keys: / searches, E edits.
import "./fonts.ts";
import { BASE } from "../shared/protocol.ts";
import { api, ApiError, ask, fetchMe, flash, SignedOut, signInUrl, takeFlash, toast } from "./api.ts";

const UNDO_KEY = "runar.undo";

interface Deleted {
  slug: string;
  title: string;
  undoUntil: string;
}

const failed = (err: unknown) =>
  err instanceof SignedOut
    ? "Your session ended. Sign in again, then try once more."
    : err instanceof Error
      ? err.message
      : "Something went wrong.";

function offerUndo(): void {
  let deleted: Deleted | null = null;
  try {
    deleted = JSON.parse(sessionStorage.getItem(UNDO_KEY) ?? "null") as Deleted | null;
  } catch {
    // nothing to offer
  }
  sessionStorage.removeItem(UNDO_KEY);
  if (!deleted || Date.parse(deleted.undoUntil) < Date.now()) return;
  const { slug, title } = deleted;
  toast(`Deleted “${title}”`, () => {
    api<{ url: string }>(`/pages/${encodeURIComponent(slug)}/undelete`, { method: "POST", body: "{}" })
      .then((r) => {
        flash("Page brought back.");
        location.assign(r.url);
      })
      .catch((err: unknown) => toast(failed(err)));
  });
}

let mayEdit = false;

function keys(): void {
  document.addEventListener("keydown", (e) => {
    const target = e.target as HTMLElement;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
    if (e.ctrlKey || e.metaKey || e.altKey || !document.getElementById("dlg")?.hidden) return;
    if (e.key === "/") {
      e.preventDefault();
      document.getElementById("q")?.focus();
    } else if (e.key === "e" && mayEdit) {
      const edit = document.getElementById("edit") as HTMLAnchorElement | null;
      if (edit) {
        e.preventDefault();
        location.assign(edit.href);
      }
    }
  });
}

function editorTools(admin: boolean): void {
  mayEdit = true;
  const show = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
  };
  show("your-data");
  if (admin) show("deleted-link");

  const page = document.getElementById("page");
  const slug = page?.dataset.slug ?? "";
  if (!page || !slug) return;

  for (const button of document.querySelectorAll<HTMLButtonElement>("button.restore")) {
    button.hidden = false;
    button.addEventListener("click", () => {
      const n = Number(button.dataset.n);
      void ask(`Restore version ${n}? It becomes a new version; nothing is lost.`, "Restore").then((ok) => {
        if (!ok) return;
        button.disabled = true;
        api<{ url: string }>(`/pages/${encodeURIComponent(slug)}/restore-rev`, {
          method: "POST",
          body: JSON.stringify({ n }),
        })
          .then((r) => {
            flash(`Version ${n} restored.`);
            location.assign(r.url);
          })
          .catch((err: unknown) => {
            button.disabled = false;
            toast(failed(err));
          });
      });
    });
  }

  const del = document.getElementById("delete") as HTMLButtonElement | null;
  if (!admin || !del) return;
  del.hidden = false;
  del.addEventListener("click", () => {
    const title = page.dataset.title ?? slug;
    void ask(`Delete “${title}”? An admin can bring it back, with its history, for 30 days.`, "Delete page").then(
      (ok) => {
        if (!ok) return;
        del.disabled = true;
        api<Deleted>(`/pages/${encodeURIComponent(slug)}`, { method: "DELETE" })
          .then((d) => {
            sessionStorage.setItem(UNDO_KEY, JSON.stringify(d));
            location.assign(`${BASE}/`);
          })
          .catch((err: unknown) => {
            del.disabled = false;
            toast(err instanceof ApiError || err instanceof SignedOut ? failed(err) : "Couldn’t delete the page.");
          });
      },
    );
  });
}

/** Where Edit and New page would be: a way to sign in, or the plans page. */
function noEditing(err: SignedOut): void {
  const label = err.noAccess ? "Editing needs Tier 2" : "Sign in to edit";
  const edit = document.getElementById("edit") as HTMLAnchorElement | null;
  const add = document.getElementById("new") as HTMLAnchorElement | null;
  const target = edit ?? add;
  if (!target) return;
  if (edit && add) add.hidden = true;
  // After signing in, Heimdall comes back to the editor itself.
  target.href = signInUrl(err.loginUrl, target.href);
  target.textContent = label;
  target.removeAttribute("title");
}

async function main(): Promise<void> {
  keys();
  const message = takeFlash();
  if (message) toast(message);
  offerUndo();
  try {
    const me = await fetchMe();
    editorTools(me.admin);
  } catch (err) {
    if (err instanceof SignedOut) noEditing(err);
  }
}

void main();
