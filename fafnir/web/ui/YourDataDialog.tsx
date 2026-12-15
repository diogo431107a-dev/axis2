import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { SignedOutError } from "@axis2/heimdall2-client/browser";
import {
  WORDS,
  applyImport,
  changesAnything,
  downloadData,
  errorText,
  previewImport,
  type ImportResult,
} from "@axis2/data-exchange/browser";
import { Dialog } from "./Dialog.tsx";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = {
  accounts: "Accounts",
  categories: "Categories",
  entries: "Entries",
  budgets: "Budgets",
};

interface YourDataDialogProps {
  onSignedOut: (err: SignedOutError) => void;
  onClose: () => void;
}

/** Your data: the books as one JSON file, and such a file imported back in their place; and a spreadsheet. */
export function YourDataDialog({ onSignedOut, onClose }: YourDataDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<{ name: string; text: string; result: ImportResult } | null>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (err) {
      if (err instanceof SignedOutError) return onSignedOut(err);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const choose = (file: File) =>
    run(async () => {
      setChosen(null);
      const text = await file.text();
      setChosen({ name: file.name, text, result: await previewImport(text) });
    });

  const apply = () =>
    chosen &&
    run(async () => {
      await applyImport(chosen.text);
      location.reload(); // the books on the page are the file's now
    });

  return (
    <Dialog title={WORDS.title} onClose={onClose}>
      <div className="yd">
        <h3>{WORDS.jsonHeading}</h3>
        <p className="muted">
          {WORDS.jsonText("Fafnir")} An entry is saved again by the same rules as its form: its dollars stay as they are
          unless its date or amount changes, or the file gives other dollars.
        </p>
        <div className="yd-row">
          <button type="button" className="btn primary" disabled={busy} onClick={() => void run(downloadData)}>
            <Download aria-hidden /> Download
          </button>
          <label className="btn">
            <Upload aria-hidden /> {WORDS.importButton}
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void choose(file);
              }}
            />
          </label>
        </div>

        {chosen && (
          <div className="yd-check">
            <p className="yd-file" title={chosen.name}>
              {chosen.name}
            </p>
            <table className="yd-counts">
              <thead>
                <tr>
                  <th>{WORDS.columns.kind}</th>
                  <th>{WORDS.columns.added}</th>
                  <th>{WORDS.columns.changed}</th>
                  <th>{WORDS.columns.deleted}</th>
                  <th>{WORDS.columns.unchanged}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(chosen.result.summary).map(([kind, c]) => (
                  <tr key={kind}>
                    <th scope="row">{KINDS[kind] ?? kind}</th>
                    <td>{c.added}</td>
                    <td>{c.changed}</td>
                    <td className={c.deleted > 0 ? "yd-gone" : undefined}>{c.deleted}</td>
                    <td className="yd-same">{c.unchanged}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {changesAnything(chosen.result.summary) ? (
              <div className="yd-row yd-end">
                <button type="button" className="btn quiet" disabled={busy} onClick={() => setChosen(null)}>
                  Cancel
                </button>
                <button type="button" className="btn danger" disabled={busy} onClick={() => void apply()}>
                  {WORDS.applyButton}
                </button>
              </div>
            ) : (
              <p className="muted">{WORDS.nothingToChange}</p>
            )}
          </div>
        )}

        <h3>Spreadsheet (CSV)</h3>
        <p className="muted">Every entry as a row, to open in a spreadsheet. It can't be imported back.</p>
        <div className="yd-row">
          <a className="btn" href="/api/export.csv" download>
            <Download aria-hidden /> Download
          </a>
        </div>

        {error && (
          <p role="alert" className="yd-error">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
