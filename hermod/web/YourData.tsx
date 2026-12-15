import { useEffect, useRef, useState } from "react";
import { Database, Download, Upload, X } from "lucide-react";
import { SignedOutError, goToSignIn } from "@axis2/heimdall-client/browser";
import {
  WORDS,
  applyImport,
  changesAnything,
  downloadData,
  errorText,
  previewImport,
  type ImportResult,
} from "@axis2/data-exchange/browser";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = { letters: "Letters" };

/** "Your data…" at the foot of the sidebar: the same in every module of Axis 2. */
export function YourDataButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-500 rounded-lg
                   hover:bg-gray-100 hover:text-gray-700 transition-colors"
      >
        <Database className="w-4 h-4" />
        {WORDS.title}…
      </button>
      {open && <YourDataDialog onClose={() => setOpen(false)} />}
    </>
  );
}

interface Chosen {
  name: string;
  text: string;
  result: ImportResult;
}

function YourDataDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<Chosen | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (err) {
      if (err instanceof SignedOutError) return goToSignIn(err);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const onFile = (file: File | undefined) =>
    file &&
    run(async () => {
      setChosen(null);
      const text = await file.text();
      setChosen({ name: file.name, text, result: await previewImport(text) });
    });

  const onApply = () =>
    chosen &&
    run(async () => {
      await applyImport(chosen.text);
      location.reload(); // the letters on the page are the file's now
    });

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && !busy && ref.current.close()}
      className="m-auto w-[calc(100vw-2rem)] max-w-md rounded-xl border border-gray-200 p-0 shadow-xl backdrop:bg-gray-900/30"
    >
      <div className="flex items-center justify-between gap-4 border-b border-gray-200 px-5 py-3">
        <h2 className="font-semibold text-gray-800">{WORDS.title}</h2>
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
        <section>
          <h3 className="font-medium text-gray-800">{WORDS.jsonHeading}</h3>
          <p className="mt-1 text-gray-500">{WORDS.jsonText("Hermod")}</p>
          <p className="mt-1 text-gray-500">
            The file holds every letter in full, sealed ones too: opening it breaks their seal. On import, a sealed
            letter can&apos;t be changed, and stays even if the file leaves it out. Sent copies can be kept or left out
            (deleted), not changed. A new letter must be at least a month away, so an old file never sends a letter
            twice.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(downloadData)}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5
                       text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Download
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = ""; // the same file can be chosen again
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5
                       text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {WORDS.importButton}
            </button>
          </div>

          {chosen && (
            <div className="mt-3 rounded-lg border border-gray-200 p-3">
              <p className="truncate text-gray-700" title={chosen.name}>
                {chosen.name}
              </p>
              <table className="mt-2 w-full text-right tabular-nums">
                <thead className="text-xs text-gray-400">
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
                      <td className="text-gray-400">{c.unchanged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {changesAnything(chosen.result.summary) ? (
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setChosen(null)}
                    className="rounded-lg px-3 py-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onApply()}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {WORDS.applyButton}
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-gray-500">{WORDS.nothingToChange}</p>
              )}
            </div>
          )}
        </section>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}
      </div>
    </dialog>
  );
}
