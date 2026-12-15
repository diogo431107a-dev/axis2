// Your data: every companion, chat and memory file as one JSON file, and such a file imported back
// in their place; and the pictures as a zip the server keeps for a while.
import { useEffect, useState } from "react";
import { Download, Upload } from "lucide-react";
import { SignedOutError, goToSignIn } from "@axis2/heimdall2-client/browser";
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
import { Button, Dialog, Notice } from "../ui/bits.tsx";

/** What each kind in the import's counts is called here. */
const KINDS: Record<string, string> = {
  companions: "Companions",
  chats: "Chats",
  messages: "Messages",
  memoryFiles: "Memory files",
  quiet: "Topics left alone",
  pins: "Pinned moments",
  pictures: "Pictures",
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const linkButton =
  "inline-flex items-center gap-2 rounded px-3 py-1.5 text-sm transition-colors border border-rule bg-sheet hover:border-accent";

export function YourDataDialog({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<{ name: string; text: string; result: ImportResult } | null>(null);
  const [zip, setZip] = useState<ArchiveStatus | null>(null);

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

  const apply = () =>
    run(async () => {
      if (!chosen) return;
      await applyImport(chosen.text);
      location.reload(); // the companions and chats on the page are the file's now
    });

  return (
    <Dialog open onClose={onClose} title={WORDS.title}>
      <div className="space-y-6 text-sm">
        <section className="space-y-2">
          <h3 className="font-medium">{WORDS.jsonHeading}</h3>
          <p className="text-faint">
            {WORDS.jsonText("Valhalla 2")} Each companion carries its chats (every message, as a tree of replies), its
            memory files, its pinned moments, the topics it leaves alone and its pictures. A message is edited and
            deleted the way the chat does it, a memory file is saved as your own edit, and a picture can be renamed or
            deleted but not added.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button kind="strong" disabled={busy} onClick={() => void run(downloadData)}>
              <Download size={16} /> Download
            </Button>
            <label className={`${linkButton} cursor-pointer`}>
              <Upload size={16} /> {WORDS.importButton}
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
            <div className="space-y-3 rounded border border-rule p-3">
              <p className="truncate text-faint" title={chosen.name}>
                {chosen.name}
              </p>
              <table className="w-full text-right tabular-nums">
                <thead className="text-xs text-faint">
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
                    <tr key={kind}>
                      <th scope="row" className="text-left font-normal">
                        {KINDS[kind] ?? kind}
                      </th>
                      <td>{c.added}</td>
                      <td>{c.changed}</td>
                      <td className={c.deleted > 0 ? "font-semibold text-warn" : undefined}>{c.deleted}</td>
                      <td className="text-faint">{c.unchanged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {changesAnything(chosen.result.summary) ? (
                <div className="flex justify-end gap-2">
                  <Button kind="quiet" disabled={busy} onClick={() => setChosen(null)}>
                    Cancel
                  </Button>
                  <Button kind="danger" disabled={busy} onClick={() => void apply()}>
                    {WORDS.applyButton}
                  </Button>
                </div>
              ) : (
                <p className="text-faint">{WORDS.nothingToChange}</p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Pictures</h3>
          <p className="text-faint">
            Every picture as one zip, each in a folder named by the id the JSON file gives it. The server keeps it for
            48 hours, then deletes it. Replies read aloud aren't in it: they can be read again.
          </p>
          {zip?.state === "working" ? (
            <p>
              {WORDS.preparing}
              {zip.files !== undefined && ` ${zip.files} pictures, ${formatBytes(zip.bytes ?? 0)}.`}
            </p>
          ) : zip?.state === "ready" ? (
            <div className="flex flex-wrap items-center gap-2">
              <a href={ATTACHMENTS_ZIP_URL} download className={linkButton}>
                <Download size={16} /> Download ({formatBytes(zip.bytes ?? 0)})
              </a>
              <Button disabled={busy} onClick={() => void run(async () => setZip(await deleteAttachments()))}>
                {WORDS.deleteZipButton}
              </Button>
              {zip.expiresAt && <span className="text-faint">Available until {when(zip.expiresAt)}.</span>}
            </div>
          ) : (
            <>
              {zip?.state === "failed" && <Notice>{zip.error ?? "The zip could not be made."}</Notice>}
              <Button
                disabled={busy || zip === null}
                onClick={() => void run(async () => setZip(await startAttachments()))}
              >
                {WORDS.prepareButton}
              </Button>
            </>
          )}
        </section>

        {error && (
          <p role="alert">
            <Notice>{error}</Notice>
          </p>
        )}
      </div>
    </Dialog>
  );
}
