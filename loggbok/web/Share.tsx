// Sharing a note: who it is shared with, for its owner. Someone is added by their exact username
// or email address: Loggbok can't list or search the people who have accounts. They see the note
// at once; "Read & write" also lets them change it. Deleting and sharing it stay the owner's.
import { useEffect, useRef, useState } from "react";
import { UserPlus, X } from "lucide-react";
import { SignedOutError, apiFetch } from "@axis2/heimdall-client/browser";

export type Permission = "read" | "write";

/** Someone's username and display name as Heimdall has them now. */
export interface Person {
  username: string;
  name: string;
}

interface Share {
  /** Heimdall's id for them. */
  username: string;
  permission: Permission;
  person: Person | null;
}

interface ShareResult {
  shares: Share[];
  added: Person & { id: string; allowed: boolean };
}

const PERMISSIONS: { value: Permission; text: string }[] = [
  { value: "read", text: "Read only" },
  { value: "write", text: "Read & write" },
];

/** Someone as Heimdall names them now: "Freya Njord (freya)", or "freya" when the name is the username. */
export function who(person: Person | null | undefined): string {
  if (!person) return "someone who no longer has an account";
  return person.name && person.name !== person.username ? `${person.name} (${person.username})` : person.username;
}

function describe(e: unknown): string {
  if (e instanceof SignedOutError) return "Your session has ended. Sign in again, then try again.";
  if (e instanceof Error) {
    try {
      const { error } = JSON.parse(e.message) as { error?: string };
      if (error) return error;
    } catch {
      // below
    }
  }
  console.error(e);
  return "Something went wrong. Try again in a moment.";
}

const field =
  "px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-gray-700 placeholder-gray-300 " +
  "focus:outline-none focus:ring-2 focus:ring-indigo-400";

interface ShareDialogProps {
  noteId: string;
  title: string;
  /** After any change, so the list shows whether the note is shared. */
  onChanged: () => void;
  onClose: () => void;
}

export function ShareDialog({ noteId, title, onChanged, onClose }: ShareDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [q, setQ] = useState("");
  const [permission, setPermission] = useState<Permission>("read");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const base = `/api/notes/${noteId}/shares`;
  const name = title.trim() || "Untitled";

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    apiFetch<Share[]>(base)
      .then((list) => setShares(list ?? []))
      .catch((e: unknown) => setMessage({ text: describe(e), tone: "error" }));
  }, [base]);

  async function run<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setMessage(null);
    try {
      const out = await fn();
      onChanged();
      return out;
    } catch (e) {
      setMessage({ text: describe(e), tone: "error" });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const result = await run(() =>
      apiFetch<ShareResult>(base, { method: "POST", body: JSON.stringify({ q: q.trim(), permission }) }),
    );
    if (!result) return;
    setShares(result.shares);
    setQ("");
    setMessage({
      text: result.added.allowed
        ? `“${name}” is shared with ${who(result.added)}.`
        : `“${name}” is shared with ${who(result.added)}, but their plan doesn't include Loggbok yet. They'll see it once it does.`,
      tone: "info",
    });
  }

  async function change(person: string, to: Permission) {
    const result = await run(() =>
      apiFetch<Share[]>(`${base}/${encodeURIComponent(person)}`, {
        method: "PUT",
        body: JSON.stringify({ permission: to }),
      }),
    );
    if (result) setShares(result);
  }

  async function remove(share: Share) {
    const done = await run(async () => {
      await apiFetch(`${base}/${encodeURIComponent(share.username)}`, { method: "DELETE" });
      return true;
    });
    if (done) setShares((list) => list?.filter((s) => s.username !== share.username) ?? null);
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      className="m-auto w-[calc(100vw-2rem)] max-w-lg rounded-xl border border-gray-200 p-0 shadow-xl backdrop:bg-gray-900/30"
    >
      <div className="flex items-center justify-between gap-4 border-b border-gray-200 px-5 py-3">
        <h2 className="truncate font-semibold text-gray-800">Share “{name}”</h2>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label="Close"
          className="-mr-1 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 p-5 text-sm">
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) void add();
          }}
        >
          <label htmlFor="share-with" className="block font-medium text-gray-800">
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
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-white
                         hover:bg-indigo-700 disabled:bg-gray-200 disabled:text-gray-400"
            >
              <UserPlus className="h-4 w-4" /> Add
            </button>
          </div>
          <p className="text-xs text-gray-500">They see it right away. Read & write also lets them change it.</p>
        </form>

        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`rounded-lg p-3 ${message.tone === "error" ? "bg-red-50 text-red-700" : "bg-gray-50 text-gray-700"}`}
          >
            {message.text}
          </p>
        )}

        <section>
          <h3 className="mb-1 font-medium text-gray-800">Shared with</h3>
          {shares === null ? (
            <p className="text-gray-400">Loading…</p>
          ) : shares.length === 0 ? (
            <p className="text-gray-500">Nobody yet: only you see this note.</p>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {shares.map((s) => (
                <li key={s.username} className="flex items-center gap-2 px-3 py-2">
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
        </section>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-gray-700 hover:bg-gray-50"
          >
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
