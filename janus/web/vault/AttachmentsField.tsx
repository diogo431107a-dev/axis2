import { useState } from "react";
import { ClipboardPaste, Paperclip, RotateCcw, X } from "lucide-react";
import { formatBytes } from "@axis2/data-exchange/browser";
import { LIMITS } from "../../shared/protocol.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { iconButton, label, primaryButton, secondaryButton, textInput } from "../ui/buttons.ts";
import { closeDialog } from "../ui/closeDialog.ts";
import type { Draft, NewFile } from "./draft.ts";
import { pastedKey, readFile, whyNot } from "./files.ts";

interface AttachmentsFieldProps {
  draft: Draft;
  onChange: (draft: Draft) => void;
  onAdd: (files: NewFile[]) => void;
}

/** An entry's files in the editor. Adding and removing take effect when the entry is saved. */
export function AttachmentsField({ draft, onChange, onAdd }: AttachmentsFieldProps) {
  const [error, setError] = useState("");
  const [pasting, setPasting] = useState(false);

  async function choose(chosen: File[]) {
    // Sizes are checked before anything is read.
    const why = whyNot(draft, chosen);
    setError(why ?? "");
    if (why || chosen.length === 0) return;
    try {
      onAdd(await Promise.all(chosen.map(readFile)));
    } catch {
      setError("That file couldn't be read.");
    }
  }

  const row = "flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5";
  return (
    <div>
      <span className={label}>Attachments</span>
      <div className="space-y-1.5">
        {draft.files.map((f) => {
          const removed = draft.removeFiles.includes(f.id);
          return (
            <div key={f.id} className={row}>
              <Paperclip className="w-4 h-4 text-gray-400 shrink-0" />
              <span className="flex-1 min-w-0 text-sm text-gray-700 truncate">
                <span className={removed ? "line-through text-gray-400" : ""}>{f.name}</span>{" "}
                <span className="text-gray-400">({formatBytes(f.size)})</span>
                {removed && <span className="ml-1 text-xs text-red-700">removed when you save</span>}
              </span>
              {/* A removed file is gone for good, so only the entry's owner removes any. */}
              {draft.role === "owner" && (
                <button
                  type="button"
                  className={iconButton}
                  onClick={() =>
                    onChange({
                      ...draft,
                      removeFiles: removed
                        ? draft.removeFiles.filter((id) => id !== f.id)
                        : [...draft.removeFiles, f.id],
                    })
                  }
                  aria-label={removed ? `Keep ${f.name}` : `Remove ${f.name}`}
                  title={removed ? "Keep" : "Remove"}
                >
                  {removed ? <RotateCcw className="w-4 h-4" /> : <X className="w-4 h-4" />}
                </button>
              )}
            </div>
          );
        })}
        {draft.role !== "owner" && draft.files.length > 0 && (
          <p className="text-xs text-gray-400">Only the entry's owner can remove these.</p>
        )}
        {draft.addFiles.map((f) => (
          <div key={f.key} className={row}>
            <Paperclip className="w-4 h-4 text-gray-400 shrink-0" />
            <span className="flex-1 min-w-0 text-sm text-gray-700 truncate">
              {f.name} <span className="text-gray-400">({formatBytes(f.size)})</span>
              <span className="ml-1 text-xs text-blue-700">new, saved with the entry</span>
            </span>
            <button
              type="button"
              className={iconButton}
              onClick={() => onChange({ ...draft, addFiles: draft.addFiles.filter((x) => x !== f) })}
              aria-label={`Remove ${f.name}`}
              title="Remove"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <label
            className={`${secondaryButton} cursor-pointer focus-within:ring-2 focus-within:ring-blue-400`}
            title={`Up to ${formatBytes(LIMITS.fileBytes)} each`}
          >
            <Paperclip className="w-4 h-4" aria-hidden /> Attach files…
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => {
                const chosen = [...(e.target.files ?? [])];
                e.target.value = "";
                void choose(chosen);
              }}
            />
          </label>
          <button type="button" className={secondaryButton} onClick={() => setPasting(true)}>
            <ClipboardPaste className="w-4 h-4" /> Paste a key
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>

      {pasting && <PasteKey draft={draft} onAdd={(file) => onAdd([file])} onClose={() => setPasting(false)} />}
    </div>
  );
}

interface PasteKeyProps {
  draft: Draft;
  onAdd: (file: NewFile) => void;
  onClose: () => void;
}

/** A key as text, kept as a file. */
function PasteKey({ draft, onAdd, onClose }: PasteKeyProps) {
  const [name, setName] = useState("id_ed25519");
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  return (
    <Dialog title="Paste a key" onClose={onClose} wide>
      <div className="space-y-4">
        <p className="text-sm text-gray-500">
          Paste the whole key, its first and last lines included. It is kept as a file. If it has a passphrase, put that
          in the entry's Password.
        </p>
        <div>
          <label htmlFor="key-text" className={label}>
            Key
          </label>
          <textarea
            id="key-text"
            data-autofocus
            rows={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
            className={`${textInput} font-mono text-xs resize-y`}
          />
        </div>
        <div>
          <label htmlFor="key-name" className={label}>
            File name
          </label>
          <input
            id="key-name"
            value={name}
            maxLength={LIMITS.fileNameChars}
            onChange={(e) => setName(e.target.value)}
            // Enter would send the entry's form, which this dialog is in.
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            autoComplete="off"
            spellCheck={false}
            className={textInput}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButton}
            disabled={!text.trim() || !name.trim()}
            onClick={(e) => {
              const file = pastedKey(name, text);
              const why = whyNot(draft, [file]);
              if (why) return setError(why);
              onAdd(file);
              closeDialog(e.currentTarget);
            }}
          >
            Attach
          </button>
        </div>
      </div>
    </Dialog>
  );
}
