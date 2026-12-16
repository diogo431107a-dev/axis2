// The public pages' script. Reading needs none of it: it only shows a writer what they may do.
//   - the masthead's Write link: "+ New post", "Sign in to write" or "Writing needs Tier 2";
//   - on a post they may change (theirs, or any for an admin): Edit and Delete;
//   - after a delete: a toast with Undo, for a few minutes.
import "./fonts.ts";
import { BASE } from "../shared/protocol.ts";
import { api, fetchMe, SignedOut, signInUrl, toast } from "./api.ts";

const UNDO_KEY = "skalds.undo";

interface Deleted {
  id: string;
  title: string;
  undoUntil: string;
}

function offerUndo(): void {
  let deleted: Deleted | null = null;
  try {
    deleted = JSON.parse(sessionStorage.getItem(UNDO_KEY) ?? "null") as Deleted | null;
  } catch {
    // nothing to offer
  }
  sessionStorage.removeItem(UNDO_KEY);
  if (!deleted || Date.parse(deleted.undoUntil) < Date.now()) return;
  const { id, title } = deleted;
  toast(`Deleted “${title}”`, () => {
    api<{ url: string }>(`/posts/${encodeURIComponent(id)}/restore`, { method: "POST", body: "{}" })
      .then((r) => location.assign(r.url))
      .catch((err: unknown) => toast(err instanceof Error ? err.message : "Couldn’t bring the post back"));
  });
}

async function main(): Promise<void> {
  offerUndo();
  const write = document.getElementById("write") as HTMLAnchorElement | null;
  try {
    const me = await fetchMe();
    if (write) write.textContent = "+ New post";
    const data = document.getElementById("your-data");
    if (data) data.hidden = false;

    const post = document.getElementById("post");
    const tools = document.getElementById("tools");
    if (post && tools && (me.admin || (me.authorKey !== null && me.authorKey === post.dataset.author))) {
      tools.hidden = false;
      document.getElementById("delete")?.addEventListener("click", (e) => {
        const button = e.currentTarget as HTMLButtonElement;
        button.disabled = true;
        api<Deleted>(`/posts/${encodeURIComponent(post.dataset.id ?? "")}`, { method: "DELETE" })
          .then((deleted) => {
            sessionStorage.setItem(UNDO_KEY, JSON.stringify(deleted));
            location.assign(`${BASE}/`);
          })
          .catch((err: unknown) => {
            button.disabled = false;
            toast(
              err instanceof SignedOut
                ? "Your session ended. Sign in again to delete."
                : String((err as Error).message),
            );
          });
      });
    }
  } catch (err) {
    if (!(err instanceof SignedOut) || !write) return;
    // Heimdall sends a signed-in user whose plan doesn't include Skalds to its plans page.
    write.href = signInUrl(err.loginUrl);
    write.textContent = err.noAccess ? "Writing needs Tier 2" : "Sign in to write";
  }
}

void main();
