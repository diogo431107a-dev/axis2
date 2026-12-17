import { useState } from "react";
import { AlertTriangle, Download, Upload } from "lucide-react";
import { SignedOutError } from "@axis2/heimdall-client/browser";
import {
  WORDS,
  applyImport,
  changesAnything,
  downloadData,
  downloadFile,
  errorText,
  previewImport,
  type ImportResult,
  type ImportSummary,
} from "@axis2/data-exchange/browser";
import { api } from "../api.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { dangerButton, primaryButton, secondaryButton } from "../ui/buttons.ts";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = { groups: "Groups", entries: "Entries", attachments: "Attachments" };

interface YourDataDialogProps {
  onError: (err: unknown) => void;
  onClose: () => void;
}

interface Chosen {
  format: "json" | "csv";
  name: string;
  text: string;
  result: ImportResult;
}

const importCsv = (csv: string, preview: boolean) =>
  api<ImportResult>(`/api/data.csv${preview ? "?preview=1" : ""}`, { method: "POST", body: { csv } });

/**
 * Your data, the one place to get the vault in and out, each format's export and import side by
 * side: everything as JSON, imported back in its place; and KeePassXC's CSV, whose import only adds.
 */
export function YourDataDialog({ onError, onClose }: YourDataDialogProps) {
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<Chosen | null>(null);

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

  const choose = (format: Chosen["format"], file: File) =>
    run(async () => {
      setChosen(null);
      const text = await file.text();
      const result = format === "json" ? await previewImport(text) : await importCsv(text, true);
      setChosen({ format, name: file.name, text, result });
    });

  const apply = () =>
    chosen &&
    run(async () => {
      if (chosen.format === "json") await applyImport(chosen.text);
      else await importCsv(chosen.text, false);
      location.reload(); // the vault on the page is out of date now
    });

  const picker = (format: Chosen["format"], accept: string) => (
    <label className={`${secondaryButton} cursor-pointer`}>
      <Upload className="w-4 h-4" aria-hidden /> {WORDS.importButton}
      <input
        type="file"
        accept={accept}
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void choose(format, file);
        }}
      />
    </label>
  );

  const preview = (format: Chosen["format"]) =>
    chosen?.format === format && (
      <div className="rounded-lg border border-gray-200 p-3">
        <p className="truncate text-gray-700" title={chosen.name}>
          {chosen.name}
        </p>
        <Counts summary={chosen.result.summary} />
        {changesAnything(chosen.result.summary) ? (
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => setChosen(null)}>
              Cancel
            </button>
            {format === "json" ? (
              <button type="button" className={dangerButton} disabled={busy} onClick={() => void apply()}>
                {WORDS.applyButton}
              </button>
            ) : (
              <button type="button" className={primaryButton} disabled={busy} onClick={() => void apply()}>
                Add them
              </button>
            )}
          </div>
        ) : (
          <p className="mt-2 text-gray-500">{WORDS.nothingToChange}</p>
        )}
      </div>
    );

  return (
    <Dialog title={WORDS.title} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
          Downloaded files are not encrypted: they hold every password, TOTP secret and attached SSH key in plain text.
          Keep them where only you can read them, and delete copies you no longer need.
        </p>
        <label className="flex items-center gap-2 text-gray-700">
          <input
            type="checkbox"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
            className="accent-blue-700"
          />
          I understand; the files stay private
        </label>

        <section className="space-y-2">
          <h3 className="font-semibold text-gray-800">{WORDS.jsonHeading}</h3>
          <p className="text-gray-500">
            {WORDS.jsonText("Janus")} Attachments are in the file too, with their contents.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryButton}
              disabled={!understood || busy}
              onClick={() => void run(downloadData)}
            >
              <Download className="w-4 h-4" aria-hidden /> Download
            </button>
            {picker("json", ".json,application/json")}
          </div>
          {preview("json")}
        </section>

        <section className="space-y-2 border-t border-gray-200 pt-5">
          <h3 className="font-semibold text-gray-800">KeePassXC CSV</h3>
          <p className="text-gray-500">
            The CSV that KeePassXC exports (Database → Export → CSV File) and imports. Importing one only adds: groups
            are matched by name, and entries already here are skipped. Nothing is changed or deleted. A CSV can't hold
            attachments, so the downloaded one leaves them out.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={secondaryButton}
              disabled={!understood || busy}
              onClick={() => void run(() => downloadFile("/api/data.csv"))}
            >
              <Download className="w-4 h-4" aria-hidden /> Download
            </button>
            {picker("csv", ".csv,text/csv")}
          </div>
          {preview("csv")}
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

/** An import's counts: what would be added, changed, deleted and left as it is. */
function Counts({ summary }: { summary: ImportSummary }) {
  return (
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
        {Object.entries(summary).map(([kind, c]) => (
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
  );
}
