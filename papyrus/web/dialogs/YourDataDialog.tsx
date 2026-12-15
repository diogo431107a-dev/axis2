import { useState } from "react";
import { Download, FileText, Upload } from "lucide-react";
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
import type { DataFile } from "../../shared/protocol.ts";
import { api } from "../api.ts";
import { toMarkdown } from "../io/markdown.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { dangerButton, primaryButton, secondaryButton } from "../ui/buttons.ts";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = {
  journals: "Journals",
  pages: "Pages",
  templates: "Templates",
  settings: "Settings",
};

interface YourDataDialogProps {
  onError: (err: unknown) => void;
  onClose: () => void;
}

function download(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Your data, the one place to get data in and out, each format's export and import side by side:
 * everything as JSON, imported back in its place; and Markdown, to read or print.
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

  const exportMarkdown = () =>
    run(async () => {
      const file = await api<DataFile>("/api/data");
      download(`papyrus-${file.exportedAt.slice(0, 10)}.md`, "text/markdown", toMarkdown(file));
    });

  const apply = () =>
    chosen &&
    run(async () => {
      await applyImport(chosen.text);
      location.reload(); // the journals on the page are the file's now
    });

  return (
    <Dialog title={WORDS.title} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">{WORDS.jsonHeading}</h3>
          <p className="text-stone-500">{WORDS.jsonText("Papyrus")}</p>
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
          <h3 className="font-medium text-gray-800">Markdown</h3>
          <p className="text-stone-500">
            Every journal as one Markdown file, to read or print elsewhere. It can't be imported back.
          </p>
          <button type="button" className={secondaryButton} disabled={busy} onClick={() => void exportMarkdown()}>
            <FileText className="h-4 w-4" aria-hidden /> Export Markdown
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
