import { useMemo, useState } from "react";
import type { EntrySummary, Group } from "../../shared/protocol.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { closeDialog } from "../ui/closeDialog.ts";
import { label, primaryButton, secondaryButton, textInput } from "../ui/buttons.ts";
import { groupChoices } from "../util.ts";

interface CopyDialogProps {
  entry: EntrySummary;
  groups: Group[];
  onCopy: (groupId: string | null) => Promise<boolean>;
  onClose: () => void;
}

/** Copies an entry to a group: what dragging it there does, for phones and the keyboard. */
export function CopyDialog({ entry, groups, onCopy, onClose }: CopyDialogProps) {
  const choices = useMemo(() => groupChoices(groups, null).filter((g) => g.id !== entry.groupId), [groups, entry]);
  const [groupId, setGroupId] = useState(choices[0]?.id ?? "");
  const [copying, setCopying] = useState(false);
  return (
    <Dialog title={`Copy "${entry.title || "Untitled"}"`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setCopying(true);
          const copied = await onCopy(groupId || null);
          setCopying(false);
          if (copied) closeDialog(form);
        }}
      >
        <div>
          <label htmlFor="copy-group" className={label}>
            To the group
          </label>
          <select
            id="copy-group"
            data-autofocus
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            className={textInput}
          >
            {choices.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
            <option value="">No group</option>
          </select>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={(e) => closeDialog(e.currentTarget)}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={copying}>
            Copy
          </button>
        </div>
      </form>
    </Dialog>
  );
}
