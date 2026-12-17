// Your data, the one place to get data in and out: the whole outline as JSON to edit and import
// back in its place (see packages/data-exchange); OPML, CherryTree, text and Markdown to and from
// other outliners; and a zip of the uploaded files that the server keeps for a while.
import { useEffect, useState } from "react";
import { Download, Upload, X } from "lucide-react";
import { SignedOutError, goToSignIn } from "@axis2/heimdall-client/browser";
import {
  ATTACHMENTS_ZIP_URL,
  WORDS,
  applyImport,
  attachmentStatus,
  changesAnything,
  deleteAttachments,
  downloadData,
  errorText,
  formatBytes,
  previewImport,
  startAttachments,
  type ArchiveStatus,
  type ImportResult,
} from "@axis2/data-exchange/browser";

import { importCherryTree, importError, importOpml } from "../io/importer.ts";
import { localDate } from "../text/dates.ts";
import { useOutliner } from "./hooks.ts";

const KINDS: Record<string, string> = { bullets: "Bullets", files: "Files" };

const button =
  "flex items-center gap-1.5 rounded-md border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:text-gray-300";
const strongButton =
  "flex items-center gap-1.5 rounded-md bg-green-700 px-3 py-1.5 text-sm text-white hover:bg-green-800 disabled:bg-gray-200 disabled:text-gray-400";
const dangerButton =
  "flex items-center gap-1.5 rounded-md bg-red-700 px-3 py-1.5 text-sm text-white hover:bg-red-800 disabled:bg-gray-200";

/** "2026-12-15 14:30", on this device's clock. */
const when = (iso: string) => {
  const d = new Date(iso);
  return `${localDate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * Your data: everything there is to get the outline out and back in, each format's export and
 * import side by side. `onExport` opens the export to other outliners.
 */
export function YourDataDialog({ onClose, onExport }: { onClose: () => void; onExport: () => void }) {
  const o = useOutliner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<{ name: string; text: string; result: ImportResult } | null>(null);
  const [zip, setZip] = useState<ArchiveStatus | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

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

  // The zip's state, asked again every few seconds while it is being made.
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      attachmentStatus()
        .then((s) => {
          if (stop) return;
          setZip(s);
          if (s.state === "working") timer = setTimeout(ask, 2000);
        })
        .catch((err) => !stop && setError(errorText(err)));
    if (zip === null || zip.state === "working") void ask();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [zip?.state]); // oxlint-disable-line react-hooks/exhaustive-deps -- asks again when the state changes

  const choose = (file: File) =>
    run(async () => {
      setChosen(null);
      const text = await file.text();
      setChosen({ name: file.name, text, result: await previewImport(text) });
    });

  // The file's bullets land under a new bullet in the zoomed-in one, where the page shows them. A
  // CherryTree document's images and files go on uploading, with the page's progress bar.
  const addFile = (file: File, format: "opml" | "cherrytree") =>
    run(async () => {
      try {
        if (format === "opml") importOpml(o, await file.text(), file.name);
        else await importCherryTree(o, file);
      } catch (err) {
        const why = importError(file, err);
        throw why ? new Error(why) : err;
      }
      onClose();
    });

  const apply = () =>
    run(async () => {
      if (!chosen) return;
      await applyImport(chosen.text);
      // The page loads the outline again by itself: the import tells every open tab.
      onClose();
    });

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4"
      onMouseDown={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-title"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col gap-5 overflow-y-auto rounded-lg bg-white p-5 text-sm shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="data-title" className="text-lg font-semibold text-gray-900">
            {WORDS.title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded p-1 text-gray-400 hover:text-gray-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">{WORDS.jsonHeading}</h3>
          <p className="text-gray-500">
            {WORDS.jsonText("Yggdrasil")} Deleted bullets go to the recycle bin. Files can be renamed or deleted, but
            new ones are uploaded in the outline.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={strongButton} disabled={busy} onClick={() => void run(downloadData)}>
              <Download className="h-4 w-4" /> Download
            </button>
            <label className={`${button} w-fit cursor-pointer`}>
              <Upload className="h-4 w-4" /> {WORDS.importButton}
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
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
                  <button type="button" className={button} disabled={busy} onClick={() => setChosen(null)}>
                    Cancel
                  </button>
                  <button type="button" className={dangerButton} disabled={busy} onClick={() => void apply()}>
                    {WORDS.applyButton}
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-gray-500">{WORDS.nothingToChange}</p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">Other outliners</h3>
          <p className="text-gray-500">
            OPML, CherryTree, plain text and Markdown, to read elsewhere or to move bullets between programs. Export
            takes the whole outline or the bullet you are zoomed into. Importing OPML or a CherryTree document (.ctb or
            .ctd) adds what the file holds under a new bullet and replaces nothing; you can also drop the file on the
            outline.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy} onClick={onExport}>
              <Download className="h-4 w-4" /> Export…
            </button>
            <label className={`${button} w-fit cursor-pointer`}>
              <Upload className="h-4 w-4" /> Import OPML…
              <input
                type="file"
                accept=".opml,.xml,text/x-opml,application/xml,text/xml"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (file) void addFile(file, "opml");
                }}
              />
            </label>
            <label className={`${button} w-fit cursor-pointer`}>
              <Upload className="h-4 w-4" /> Import CherryTree…
              <input
                type="file"
                // The password-protected ones can't be read, but choosing one says what to do.
                accept=".ctb,.ctd,.ctz,.ctx"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (file) void addFile(file, "cherrytree");
                }}
              />
            </label>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium text-gray-800">{WORDS.attachmentsHeading}</h3>
          <p className="text-gray-500">{WORDS.attachmentsText}</p>
          {zip?.state === "working" ? (
            <p className="text-gray-600">
              {WORDS.preparing}
              {zip.files !== undefined && ` ${zip.files} files, ${formatBytes(zip.bytes ?? 0)}.`}
            </p>
          ) : zip?.state === "ready" ? (
            <div className="flex flex-wrap items-center gap-2">
              <a href={ATTACHMENTS_ZIP_URL} download className={strongButton}>
                <Download className="h-4 w-4" /> Download ({formatBytes(zip.bytes ?? 0)})
              </a>
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => void run(async () => setZip(await deleteAttachments()))}
              >
                {WORDS.deleteZipButton}
              </button>
              {zip.expiresAt && <span className="text-gray-500">Available until {when(zip.expiresAt)}.</span>}
            </div>
          ) : (
            <>
              {zip?.state === "failed" && <p className="text-red-700">{zip.error ?? "The zip could not be made."}</p>}
              <button
                type="button"
                className={button}
                disabled={busy || zip === null}
                onClick={() => void run(async () => setZip(await startAttachments()))}
              >
                {WORDS.prepareButton}
              </button>
            </>
          )}
        </section>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
