import { useEffect, useRef, useState } from "react";
import { SignedOutError } from "@axis2/heimdall2-client/browser";
import { WORDS, downloadData, errorText } from "@axis2/data-exchange/browser";
import { describeError } from "../api.ts";

/**
 * Your data: the whole drawer as one JSON file, from a button at the foot of the drawer. Tyr is
 * written by hand and only added to, so nothing comes back in.
 */
export function YourDataButton() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
  }, [open]);

  async function download() {
    setBusy(true);
    setError("");
    try {
      await downloadData();
    } catch (err) {
      setError(err instanceof SignedOutError ? describeError(err) : errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>
        {WORDS.title}…
      </button>
      {open && (
        <dialog
          ref={ref}
          className="about"
          aria-label={WORDS.title}
          onClose={() => {
            setOpen(false);
            setError("");
          }}
        >
          <p className="about-name">{WORDS.title}</p>
          <p className="about-what">
            Your whole drawer as one JSON file, to keep or read: every file, entry and place, every version of every
            answer, care notes, words given, concerns, corrections, what was said about you, and incidents with their
            history. {WORDS.exportOnly("Tyr")} Entries are written by hand and only added to.
          </p>
          <p className="about-dev">
            The file isn't encrypted, and holds what they asked you not to repeat. Keep it safe.
          </p>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <div className="your-data-actions">
            <button type="button" className="btn sm" disabled={busy} onClick={() => void download()}>
              {busy ? "Downloading…" : "Download"}
            </button>
            <button type="button" className="btn ghost sm" onClick={() => ref.current?.close()}>
              Close
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
