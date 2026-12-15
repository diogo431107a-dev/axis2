import { useState } from "react";
import type { Settings } from "../../shared/protocol.ts";
import { BUILTIN_PROMPTS } from "../prompts/builtin.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { label, primaryButton, secondaryButton, textInput } from "../ui/buttons.ts";

interface SettingsDialogProps {
  settings: Settings;
  onSave: (settings: Settings) => Promise<boolean>;
  onClose: () => void;
}

/** Writing prompts. */
export function SettingsDialog({ settings, onSave, onClose }: SettingsDialogProps) {
  const [prompts, setPrompts] = useState(settings.prompts?.join("\n") ?? "");
  const [busy, setBusy] = useState(false);
  const own = prompts
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <Dialog title="Settings" onClose={onClose} wide>
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setBusy(true);
          const saved = await onSave({ prompts: own.length > 0 ? own : null });
          setBusy(false);
          if (saved) closeDialog(form);
        }}
      >
        <div>
          <label htmlFor="prompts" className={label}>
            My writing prompts, one per line
          </label>
          <textarea
            id="prompts"
            data-autofocus
            rows={10}
            value={prompts}
            onChange={(e) => setPrompts(e.target.value)}
            placeholder={`Empty: Papyrus's own ${BUILTIN_PROMPTS.length} prompts, such as\n${BUILTIN_PROMPTS.slice(0, 3).join("\n")}`}
            className={`${textInput} font-serif`}
          />
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500">
            <span>
              {own.length > 0
                ? `${own.length} of your own`
                : `Empty pages offer one of Papyrus's ${BUILTIN_PROMPTS.length} prompts a day.`}
            </span>
            {own.length === 0 && (
              <button
                type="button"
                className="text-amber-800 hover:underline"
                onClick={() => setPrompts(BUILTIN_PROMPTS.join("\n"))}
              >
                Start from Papyrus's prompts
              </button>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
