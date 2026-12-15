import { useState } from "react";
import { Download } from "lucide-react";
import { SignedOutError } from "@axis2/heimdall2-client/browser";
import { WORDS, downloadData, errorText } from "@axis2/data-exchange/browser";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { primaryButton, secondaryButton } from "../ui/buttons.ts";

interface YourDataDialogProps {
  onError: (err: unknown) => void;
  onClose: () => void;
}

/** Your data: what the user has in Althing, as one JSON file. On record, so nothing comes back in. */
export function YourDataDialog({ onError, onClose }: YourDataDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true);
    setError("");
    try {
      await downloadData();
    } catch (err) {
      if (err instanceof SignedOutError) return onError(err);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={WORDS.title} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <section className="space-y-2">
          <h3 className="font-medium text-stone-800">{WORDS.jsonHeading}</h3>
          <p className="text-stone-500">
            Your profile and every nickname you have had, the rooms you have been in with the messages you wrote there,
            and your direct conversations, as one JSON file to keep or read. {WORDS.exportOnly("Althing")} Everything
            said here is on record.
          </p>
          <button type="button" className={primaryButton} disabled={busy} onClick={() => void download()}>
            <Download className="h-4 w-4" aria-hidden /> Download
          </button>
        </section>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}
