// Share… (a bullet's menu): who one of the user's own bullets is shared with. Someone is added by
// their exact username or email address: Yggdrasil can't list or search the people who have
// accounts. They see the bullet, with everything under it, at once; "Read & write" also lets them
// change it. Whatever they add stays in the owner's outline.
import { useEffect, useState } from "react";
import { UserPlus, X } from "lucide-react";
import type { Permission, Share, ShareResult } from "../../shared/protocol.ts";
import { plainText } from "../text/plain.ts";
import { useOutliner } from "./hooks.ts";
import { ShareError, shareRequest } from "./share.ts";

const PERMISSIONS: { value: Permission; text: string }[] = [
  { value: "read", text: "Read only" },
  { value: "write", text: "Read & write" },
];

/** Someone as Heimdall names them now: "Freya Njord (freya)", or "freya" when the name is the username. */
function who(person: { username: string; name: string } | null | undefined): string {
  if (!person) return "someone who no longer has an account";
  return person.name && person.name !== person.username ? `${person.name} (${person.username})` : person.username;
}

const field =
  "rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm text-gray-800 placeholder-gray-300 " +
  "focus:outline-none focus:ring-2 focus:ring-green-600 focus:border-transparent";

export function ShareDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const o = useOutliner();
  const name = plainText(o.store.get(id)?.content ?? "") || "Untitled";
  const short = name.length > 40 ? `${name.slice(0, 40)}…` : name;
  const base = `/api/nodes/${id}/shares`;
  const [shares, setShares] = useState<Share[] | null>(null);
  const [q, setQ] = useState("");
  const [permission, setPermission] = useState<Permission>("read");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    shareRequest<Share[]>(o, "GET", base)
      .then(setShares)
      .catch((err: unknown) => setMessage({ text: describe(err), tone: "error" }));
  }, [o, base]);

  async function run<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setMessage(null);
    try {
      return await fn();
    } catch (err) {
      setMessage({ text: describe(err), tone: "error" });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const result = await run(() => shareRequest<ShareResult>(o, "POST", base, { q: q.trim(), permission }));
    if (!result) return;
    setShares(result.shares);
    setQ("");
    setMessage({
      text: result.added.allowed
        ? `“${short}” is shared with ${who(result.added)}.`
        : `“${short}” is shared with ${who(result.added)}, but their plan doesn't include Yggdrasil yet. They'll see it once it does.`,
      tone: "info",
    });
  }

  async function change(person: string, to: Permission) {
    const result = await run(() =>
      shareRequest<Share[]>(o, "PUT", `${base}/${encodeURIComponent(person)}`, { permission: to }),
    );
    if (result) setShares(result);
  }

  async function remove(share: Share) {
    const done = await run(async () => {
      await shareRequest(o, "DELETE", `${base}/${encodeURIComponent(share.username)}`);
      return true;
    });
    if (done) setShares((list) => list?.filter((s) => s.username !== share.username) ?? null);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-lg bg-white p-5 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="share-title" className="truncate text-lg font-semibold text-gray-900">
            Share “{short}”
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded p-1 text-gray-400 hover:text-gray-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) void add();
          }}
        >
          <label htmlFor="share-with" className="block text-sm font-medium text-gray-700">
            Share with
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="share-with"
              autoFocus
              value={q}
              maxLength={320}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Exact username or email address"
              className={`${field} min-w-0 flex-1`}
            />
            <select
              aria-label="What they may do"
              value={permission}
              onChange={(e) => setPermission(e.target.value as Permission)}
              className={field}
            >
              {PERMISSIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.text}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy || !q.trim()}
              className="flex items-center gap-1.5 rounded-md bg-green-700 px-3 py-1.5 text-sm text-white hover:bg-green-800 disabled:bg-gray-200 disabled:text-gray-400"
            >
              <UserPlus className="h-4 w-4" /> Add
            </button>
          </div>
          <p className="text-xs text-gray-500">
            They see it, with everything under it, right away. Read & write also lets them change it.
          </p>
        </form>

        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`rounded-md p-3 text-sm ${message.tone === "error" ? "bg-red-50 text-red-800" : "bg-gray-50 text-gray-700"}`}
          >
            {message.text}
          </p>
        )}

        <div>
          <h3 className="mb-1 text-sm font-medium text-gray-700">Shared with</h3>
          {shares === null ? (
            <p className="text-sm text-gray-400">Loading…</p>
          ) : shares.length === 0 ? (
            <p className="text-sm text-gray-500">Nobody yet: only you see this bullet.</p>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
              {shares.map((s) => (
                <li key={s.username} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-gray-700">{who(s.person)}</span>
                  <select
                    aria-label={`What ${who(s.person)} may do`}
                    value={s.permission}
                    disabled={busy}
                    onChange={(e) => void change(s.username, e.target.value as Permission)}
                    className={`${field} py-1`}
                  >
                    {PERMISSIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.text}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(s)}
                    aria-label={`Stop sharing with ${who(s.person)}`}
                    title="Stop sharing with them"
                    className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

function describe(err: unknown): string {
  if (err instanceof ShareError) return err.message;
  console.error(err);
  return "Something went wrong. Try again in a moment.";
}
