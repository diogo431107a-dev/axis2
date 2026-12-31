import { useEffect, useRef } from "react";
import { Copy, FolderInput } from "lucide-react";

interface DropMenuProps {
  /** where the entry was dropped, in the window */
  x: number;
  y: number;
  /** nothing moves between two people's vaults, nor by someone who may only read it */
  canMove: boolean;
  onCopy: () => void;
  onMove: () => void;
  onClose: () => void;
}

const item =
  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 focus:bg-gray-100 " +
  "focus:outline-none";

/** What to do with an entry just dropped on a group. */
export function DropMenu({ x, y, canMove, onCopy, onMove, onClose }: DropMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector("button")?.focus(), []);
  const choose = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Copy or move the entry"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const items = [...e.currentTarget.querySelectorAll("button")];
        items[(items.indexOf(e.target as HTMLButtonElement) + 1) % items.length]?.focus();
      }}
      style={{ left: Math.min(x, window.innerWidth - 170), top: Math.min(y, window.innerHeight - 90) }}
      className="fixed z-50 w-40 rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
    >
      <button type="button" role="menuitem" className={item} onClick={choose(onCopy)}>
        <Copy className="w-4 h-4 text-gray-400" /> Copy here
      </button>
      {canMove && (
        <button type="button" role="menuitem" className={item} onClick={choose(onMove)}>
          <FolderInput className="w-4 h-4 text-gray-400" /> Move here
        </button>
      )}
    </div>
  );
}
