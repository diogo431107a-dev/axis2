// Asked when F5 or Ctrl+R would reload the page over unsaved changes. The browser's own reload
// button and closing the tab get the browser's question instead: a page can't put a Save in that.
import { useEffect, useRef } from "react";

interface ReloadDialogProps {
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
  onReload: () => void;
  onClose: () => void;
}

const plain = "rounded-lg px-4 py-2 text-sm text-gray-600 transition-colors hover:bg-gray-100";

export function ReloadDialog({ saving, canSave, onSave, onReload, onClose }: ReloadDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    save.current?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="reload-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      className="m-auto w-full max-w-md rounded-xl bg-white p-6 shadow-xl backdrop:bg-gray-900/30"
    >
      <h2 id="reload-title" className="text-lg font-semibold text-gray-800">
        Save your changes first?
      </h2>
      <p className="mt-2 text-sm text-gray-500">Without saving, they stay as unsaved changes on this device.</p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} disabled={saving} className={plain}>
          Cancel
        </button>
        <button type="button" onClick={onReload} disabled={saving} className={plain}>
          Reload without saving
        </button>
        <button
          type="button"
          ref={save}
          onClick={onSave}
          disabled={saving || !canSave}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white transition-colors hover:bg-indigo-700
                     disabled:bg-gray-200 disabled:text-gray-400"
        >
          {saving ? "Saving…" : "Save and reload"}
        </button>
      </div>
    </dialog>
  );
}
