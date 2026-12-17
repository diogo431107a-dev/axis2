import { useEffect, useState } from "react";
import { UserPlus, X } from "lucide-react";
import { SignedOutError } from "@axis2/heimdall-client/browser";
import type { Group, Permission, Share, ShareResult } from "../../shared/protocol.ts";
import { api, describeError } from "../api.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { field, iconButton, label, primaryButton, secondaryButton } from "../ui/buttons.ts";
import { who } from "../util.ts";

interface ShareDialogProps {
  group: Group;
  /** whether it is inside another group the user shares, whose people see it too */
  inShared: boolean;
  /** after any change, so the sidebar shows whether the group is shared */
  onChanged: () => void;
  onSignedOut: (err: SignedOutError) => void;
  onClose: () => void;
}

const PERMISSIONS: { value: Permission; text: string }[] = [
  { value: "read", text: "Read only" },
  { value: "write", text: "Read & write" },
];

/**
 * Who a group is shared with, for its owner. Someone is added by their exact username or email
 * address: Janus can't list or search the people who have accounts. They see the group at once,
 * with everything in it; "Read & write" also lets them change that and add to it.
 */
export function ShareDialog({ group, inShared, onChanged, onSignedOut, onClose }: ShareDialogProps) {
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
      if (err instanceof SignedOutError) {
        onSignedOut(err);
        onClose();
        return null;
      }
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
            text: `${group.name} is shared with ${name}, but their plan doesn't include Janus yet. They'll see it once it does.`,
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
    const done = await run(() => api(`${base}/${encodeURIComponent(share.id)}`, { method: "DELETE" }));
    if (done === null) return;
    setShares((list) => list?.filter((s) => s.id !== share.id) ?? null);
    setMessage({
      text:
        `${group.name} is no longer shared with ${who(share.person)}. They may have kept what they saw: ` +
        "change the passwords that matter.",
      tone: "info",
    });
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
          <p className="mt-1 text-xs text-gray-500">
            They see the group right away, with every password, file and subgroup in it, now and later. Read & write
            also lets them change and add entries and subgroups, move entries to your recycle bin, and see TOTP setup
            links.
          </p>
        </div>

        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`rounded-lg p-3 text-sm ${
              message.tone === "error" ? "bg-red-50 text-red-800" : "bg-gray-50 text-gray-700"
            }`}
          >
            {message.text}
          </p>
        )}

        <div>
          <h3 className={label}>Shared with</h3>
          {shares === null ? (
            <p className="text-sm text-gray-400">Loading…</p>
          ) : shares.length === 0 ? (
            <p className="text-sm text-gray-500">Nobody yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {shares.map((s) => (
                <li key={s.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-gray-700">{who(s.person)}</span>
                  <select
                    aria-label={`What ${who(s.person)} may do`}
                    value={s.permission}
                    disabled={busy}
                    onChange={(e) => void change(s.id, e.target.value as Permission)}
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

        {inShared && (
          <p className="text-sm text-gray-500">
            This group is inside another one you share, so the people that one is shared with see it too.
          </p>
        )}

        <div className="flex justify-end pt-2">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Done
          </button>
        </div>
      </form>
    </Dialog>
  );
}
