import { useEffect, useState } from "react";
import { UserPlus, X } from "lucide-react";
import type { Group, Permission, Share, ShareResult } from "../../shared/protocol.ts";
import { api, describeError } from "../api.ts";
import { who } from "../format.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { field, iconButton, label, primaryButton, secondaryButton } from "../ui/buttons.ts";

interface ShareDialogProps {
  group: Group;
  /** after any change, so the sidebar shows whether the group is shared */
  onChanged: () => void;
  onClose: () => void;
}

const PERMISSIONS: { value: Permission; text: string }[] = [
  { value: "read", text: "Read only" },
  { value: "write", text: "Read & write" },
];

/**
 * Who a group is shared with, for its owner. Someone is added by their exact username or email
 * address: Vinr can't list or search the people who have accounts. They see the group at once,
 * with everyone in it; "Read & write" also lets them change those contacts and add new ones.
 */
export function ShareDialog({ group, onChanged, onClose }: ShareDialogProps) {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [q, setQ] = useState("");
  const [permission, setPermission] = useState<Permission>("read");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const base = `/api/groups/${group.id}/shares`;

  useEffect(() => {
    api<Share[]>(base)
      .then(setShares)
      .catch((err: unknown) => setMessage({ text: describeError(err), tone: "error" }));
  }, [base]);

  async function run<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setMessage(null);
    try {
      const out = await fn();
      onChanged();
      return out;
    } catch (err) {
      setMessage({ text: describeError(err), tone: "error" });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const result = await run(() => api<ShareResult>(base, { method: "POST", body: { q: q.trim(), permission } }));
    if (!result) return;
    setShares(result.shares);
    setQ("");
    const name = who(result.added);
    setMessage(
      result.added.allowed
        ? { text: `${group.name} is shared with ${name}.`, tone: "info" }
        : {
            text: `${group.name} is shared with ${name}, but their plan doesn't include Vinr yet. They'll see it once it does.`,
            tone: "info",
          },
    );
  }

  async function change(person: string, to: Permission) {
    const result = await run(() =>
      api<Share[]>(`${base}/${encodeURIComponent(person)}`, { method: "PUT", body: { permission: to } }),
    );
    if (result) setShares(result);
  }

  async function remove(share: Share) {
    const done = await run(() => api(`${base}/${encodeURIComponent(share.username)}`, { method: "DELETE" }));
    if (done !== null) setShares((list) => list?.filter((s) => s.username !== share.username) ?? null);
  }

  return (
    <Dialog title={`Share ${group.name}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) void add();
        }}
      >
        <div>
          <label htmlFor="share-with" className={label}>
            Share with
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="share-with"
              data-autofocus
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
            <button type="submit" className={primaryButton} disabled={busy || !q.trim()}>
              <UserPlus className="h-4 w-4" aria-hidden /> Add
            </button>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            They see the group, with everyone in it, right away. Read & write also lets them change those contacts and
            add new ones.
          </p>
        </div>

        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`rounded-lg p-3 text-sm ${
              message.tone === "error" ? "bg-red-50 text-red-800" : "bg-stone-50 text-stone-700"
            }`}
          >
            {message.text}
          </p>
        )}

        <div>
          <h3 className={label}>Shared with</h3>
          {shares === null ? (
            <p className="text-sm text-stone-400">Loading…</p>
          ) : shares.length === 0 ? (
            <p className="text-sm text-stone-500">Nobody yet: only you see this group.</p>
          ) : (
            <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
              {shares.map((s) => (
                <li key={s.username} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-stone-700">{who(s.person)}</span>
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
                    className={iconButton}
                    disabled={busy}
                    onClick={() => void remove(s)}
                    aria-label={`Stop sharing with ${who(s.person)}`}
                    title="Stop sharing with them"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Done
          </button>
        </div>
      </form>
    </Dialog>
  );
}
