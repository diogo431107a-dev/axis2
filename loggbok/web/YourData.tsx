import { useEffect, useRef, useState } from "react";
import { Database, Download, FileText, Upload, X } from "lucide-react";
import { SignedOutError, apiFetch, goToSignIn } from "@axis2/heimdall-client/browser";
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
const KINDS: Record<string, string> = { notes: "Notes" };

/** A note as POST /api/notes answers it. */
export interface AddedNote {
  id: string;
  title: string;
  preview: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  /** Heimdall's id for its owner: the user who imported it. */
  owner: string;
  role: "owner";
  shared: boolean;
}

/** A text file read for import: its name without the extension becomes the title. */
interface TextFile {
  name: string;
  title: string;
  content: string;
  /** Why it can't be imported, if it can't. */
  problem?: string;
}

// The API takes notes of up to 1 MB of JSON; leave room for escaping and the title.
const MAX_TEXT_CHARS = 900_000;

// UTF-8 if the file is valid UTF-8 (a BOM is dropped), otherwise Windows-1252, which older
// Windows editors used for Portuguese and other Western languages. Line ends become \n.
async function readTextFile(file: File): Promise<TextFile> {
  const title = file.name.replace(/\.[^.]*$/, "").trim() || "Untitled";
  const bytes = await file.arrayBuffer();
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    content = new TextDecoder("windows-1252").decode(bytes);
  }
  content = content.replace(/\r\n?/g, "\n");
  if (content.includes("\0")) return { name: file.name, title, content: "", problem: "not a text file" };
  if (content.length > MAX_TEXT_CHARS) return { name: file.name, title, content: "", problem: "too long" };
  return { name: file.name, title, content };
}

/** "Your data…" at the foot of the sidebar: the same in every module of Axis 2. */
export function YourDataButton({ onNotesAdded }: { onNotesAdded: (notes: AddedNote[]) => void }) {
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
      {open && <YourDataDialog onClose={() => setOpen(false)} onNotesAdded={onNotesAdded} />}
    </>
  );
}

interface Chosen {
  name: string;
  text: string;
  result: ImportResult;
}

function YourDataDialog({
  onClose,
  onNotesAdded,
}: {
  onClose: () => void;
  onNotesAdded: (notes: AddedNote[]) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textInput = useRef<HTMLInputElement>(null);
  const [texts, setTexts] = useState<TextFile[] | null>(null);
  const [textsDone, setTextsDone] = useState("");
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

  const onTextFiles = (files: FileList | null) =>
    files &&
    files.length > 0 &&
    run(async () => {
      setTextsDone("");
      setTexts(await Promise.all([...files].map(readTextFile)));
    });

  // One note per file, in the order chosen. If one fails, those before it stay added.
  const onAddTexts = () =>
    texts &&
    run(async () => {
      const added: AddedNote[] = [];
      try {
        for (const t of texts.filter((t) => !t.problem)) {
          const note = await apiFetch<AddedNote>("/api/notes", {
            method: "POST",
            body: JSON.stringify({ title: t.title, content: t.content }),
          });
          if (note) added.push(note);
        }
      } finally {
        if (added.length > 0) onNotesAdded(added);
        setTexts(null);
        setTextsDone(added.length === 1 ? "1 entry added." : `${added.length} entries added.`);
      }
    });

  const importable = texts?.filter((t) => !t.problem).length ?? 0;

  const onApply = () =>
    chosen &&
    run(async () => {
      await applyImport(chosen.text);
      location.reload(); // the notes on the page are the file's now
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
          <p className="mt-1 text-gray-500">{WORDS.jsonText("Loggbok")}</p>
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

        <section>
          <h3 className="font-medium text-gray-800">Text files</h3>
          <p className="mt-1 text-gray-500">
            Each text file you choose becomes a new entry, titled with the file&apos;s name. Your other entries stay as
            they are. To save one entry as a text file, use the download button next to Update.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              ref={textInput}
              type="file"
              multiple
              accept=".txt,.md,.markdown,.text,.log,.csv,text/plain,text/markdown"
              className="hidden"
              onChange={(e) => {
                void onTextFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => textInput.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5
                       text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              Import text files…
            </button>
          </div>

          {texts && (
            <div className="mt-3 rounded-lg border border-gray-200 p-3">
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {texts.map((t, i) => (
                  <li key={i} className="flex items-center gap-2 text-gray-700" title={t.name}>
                    <FileText className="h-4 w-4 shrink-0 text-gray-400" />
                    <span className="truncate">{t.title}</span>
                    {t.problem && <span className="ml-auto shrink-0 text-red-600">{t.problem}, skipped</span>}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTexts(null)}
                  className="rounded-lg px-3 py-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                {importable > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onAddTexts()}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {importable === 1 ? "Add 1 entry" : `Add ${importable} entries`}
                  </button>
                )}
              </div>
            </div>
          )}
          {textsDone && <p className="mt-2 text-gray-500">{textsDone}</p>}
        </section>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}
      </div>
    </dialog>
  );
}
