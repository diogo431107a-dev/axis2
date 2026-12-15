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
import type { Calendar } from "../../shared/protocol.ts";
import { count } from "../format.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { dangerButton, primaryButton, secondaryButton } from "../ui/buttons.ts";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = { calendars: "Calendars", events: "Events", settings: "Settings" };

interface YourDataDialogProps {
  /** the user's own calendars, each of which can be exported as .ics */
  calendars: Calendar[];
  onImportIcs: () => void;
  onExportIcs: (calendar: Calendar) => void;
  onError: (err: unknown) => void;
  onClose: () => void;
}

/**
 * Your data, the one place to get data in and out, each format's export and import side by side:
 * everything as JSON, imported back in its place; and .ics files to and from other calendar apps.
 */
export function YourDataDialog({ calendars, onImportIcs, onExportIcs, onError, onClose }: YourDataDialogProps) {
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
      location.reload(); // the calendars on the page are the file's now
    });

  return (
    <Dialog title={WORDS.title} onClose={onClose} canClose={() => !busy}>
      <div className="space-y-5 text-sm">
        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">Everything, as JSON</h3>
          <p className="text-stone-500">
            {WORDS.exportText} {WORDS.importText("Chronos")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryButton} disabled={busy} onClick={() => void run(downloadData)}>
              <Download className="h-4 w-4" aria-hidden /> Download
            </button>
            <label className={`${secondaryButton} cursor-pointer`}>
              <Upload className="h-4 w-4" aria-hidden /> Import…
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
            <div className="rounded-lg border border-gray-200 p-3">
              <p className="truncate text-gray-700" title={chosen.name}>
                {chosen.name}
              </p>
              <table className="mt-2 w-full text-right tabular-nums">
                <thead className="text-xs text-stone-400">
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
                    <tr key={kind} className="text-gray-700">
                      <td className="text-left">{KINDS[kind] ?? kind}</td>
                      <td>{c.added}</td>
                      <td>{c.changed}</td>
                      <td className={c.deleted > 0 ? "font-semibold text-red-600" : ""}>{c.deleted}</td>
                      <td className="text-stone-400">{c.unchanged}</td>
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
                <p className="mt-2 text-stone-500">{WORDS.nothingToChange}</p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">iCalendar (.ics)</h3>
          <p className="text-stone-500">
            To and from other calendar apps. Importing adds a file's events to a new calendar or one of yours, and
            replaces nothing else; export takes one calendar at a time.
          </p>
          <button type="button" className={secondaryButton} disabled={busy} onClick={onImportIcs}>
            <Upload className="h-4 w-4" aria-hidden /> Import .ics…
          </button>
          {calendars.length > 0 && (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {calendars.map((c) => (
                <li key={c.id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="flex-1 truncate text-gray-700">{c.name}</span>
                  <span className="text-xs text-stone-400">{count(c.events, "event", "events")}</span>
                  <button
                    type="button"
                    className={secondaryButton}
                    disabled={busy || c.events === 0}
                    onClick={() => onExportIcs(c)}
                  >
                    <Download className="h-4 w-4" aria-hidden /> Export .ics
                  </button>
                </li>
              ))}
            </ul>
          )}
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
