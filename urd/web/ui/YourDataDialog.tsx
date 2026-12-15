import { useState } from "react";
import { Download, Sheet, Upload } from "lucide-react";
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
import { closeDialog } from "./closeDialog.ts";
import { dangerButton, primaryButton, secondaryButton } from "./buttons.ts";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = { projects: "Projects", sessions: "Sessions" };

interface YourDataDialogProps {
  onError: (err: unknown) => void;
  onClose: () => void;
}

/**
 * Your data, the one place to get data in and out, each format's export and import side by side:
 * everything as JSON, imported back in its place; and every session as CSV, for a spreadsheet.
 */
export function YourDataDialog({ onError, onClose }: YourDataDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<{ name: string; text: string; result: ImportResult } | null>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (err) {
      if (err instanceof SignedOutError) return onError(err);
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
      location.reload(); // the sessions on the page are the file's now
    });

  return (
    <Dialog title={WORDS.title} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <section className="space-y-2">
          <h3 className="font-medium text-zinc-800 dark:text-zinc-100">{WORDS.jsonHeading}</h3>
          <p className="text-zinc-500 dark:text-zinc-400">{WORDS.jsonText("Urd")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryButton} disabled={busy} onClick={() => void run(downloadData)}>
              <Download className="h-4 w-4" aria-hidden /> Download
            </button>
            <label className={`${secondaryButton} cursor-pointer`}>
              <Upload className="h-4 w-4" aria-hidden /> {WORDS.importButton}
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
            <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <p className="truncate text-zinc-700 dark:text-zinc-300" title={chosen.name}>
                {chosen.name}
              </p>
              <table className="mt-2 w-full text-right tabular-nums">
                <thead className="text-xs text-zinc-400">
                  <tr>
                    <th className="text-left font-normal">{WORDS.columns.kind}</th>
                    <th className="font-normal">{WORDS.columns.added}</th>
                    <th className="font-normal">{WORDS.columns.changed}</th>
                    <th className="font-normal">{WORDS.columns.deleted}</th>
                    <th className="font-normal">{WORDS.columns.unchanged}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(chosen.result.summary).map(([kind, c]) => (
                    <tr key={kind} className="text-zinc-700 dark:text-zinc-300">
                      <td className="text-left">{KINDS[kind] ?? kind}</td>
                      <td>{c.added}</td>
                      <td>{c.changed}</td>
                      <td className={c.deleted > 0 ? "font-semibold text-red-600" : ""}>{c.deleted}</td>
                      <td className="text-zinc-400">{c.unchanged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {changesAnything(chosen.result.summary) ? (
                <div className="mt-3 flex justify-end gap-2">
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => setChosen(null)}>
                    Cancel
                  </button>
                  <button type="button" className={dangerButton} disabled={busy} onClick={() => void apply()}>
                    {WORDS.applyButton}
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-zinc-500 dark:text-zinc-400">{WORDS.nothingToChange}</p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-medium text-zinc-800 dark:text-zinc-100">CSV, for a spreadsheet</h3>
          <p className="text-zinc-500 dark:text-zinc-400">
            Every session with its day, times, length, project, task and tags. It can&apos;t be imported back.
          </p>
          <a href="/api/export.csv" download className={secondaryButton}>
            <Sheet className="h-4 w-4" aria-hidden /> Download CSV
          </a>
        </section>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700 dark:bg-red-950 dark:text-red-300">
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
