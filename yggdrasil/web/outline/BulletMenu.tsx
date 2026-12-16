// The menu of a bullet's dot (right-click the dot, or the ⋯ button on the row). It offers only
// what the user may do: a bullet shared with them to read can only be zoomed into, starred, exported or linked,
// and only the user's own bullets can be shared.
// Starring is also Alt+S, duplicating Alt+M, moving Alt+Shift+M. Zoom in is here for phones, where
// the dot is hard to tap. Collapse all / Expand all fold the bullet and everything under it (Alt+Shift+Up
// / Down do the whole page). Move to…, Duplicate and the folding act on the selected bullets when
// this is one of them.
// (The top of a bullet shared with them is never a row: it is taken off their list in the sidebar.)
import { useEffect, useRef, type ReactNode } from "react";
import {
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  CornerDownRight,
  Download,
  Link,
  Paperclip,
  Share2,
  Star,
  Trash2,
  ZoomIn,
} from "lucide-react";
import { attachFiles, pickFiles } from "../files/upload.ts";
import * as cmd from "../model/commands.ts";
import { foldAll } from "./fold.ts";
import { useNode, useOutliner } from "./hooks.ts";
import { askWhereToMove } from "./move.ts";
import { pathOf, zoomTo } from "./nav.ts";

interface Props {
  id: string;
  onClose: () => void;
}

export function BulletMenu({ id, onClose }: Props) {
  const o = useOutliner();
  const node = useNode(id);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [onClose]);

  if (!node) return null;
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const role = o.store.roleOf(id);
  // The selected bullets, when this is one of them.
  const targets = o.ui.isSelected(id) && o.ui.selection ? o.ui.selection.ids : [id];
  const hasKids = targets.some((t) => o.store.children(t).some((k) => o.store.get(k)?.deletedAt === null));

  return (
    <div
      ref={ref}
      role="menu"
      className="absolute left-0 top-[1.6em] z-30 w-56 rounded-md border border-gray-200 bg-white py-1 text-sm shadow-lg"
    >
      <Item
        icon={<ZoomIn className="h-4 w-4" />}
        onClick={act(() => {
          zoomTo(o, id);
          o.ui.clearCaret();
        })}
      >
        Zoom in
      </Item>
      {hasKids && (
        <>
          <Item icon={<ChevronsDownUp className="h-4 w-4" />} onClick={act(() => foldAll(o, true, targets))}>
            Collapse all
          </Item>
          <Item icon={<ChevronsUpDown className="h-4 w-4" />} onClick={act(() => foldAll(o, false, targets))}>
            Expand all
          </Item>
        </>
      )}
      <Item icon={<Star className="h-4 w-4" />} onClick={act(() => o.run((ctx) => cmd.toggleStar(ctx, [id])))}>
        {node.starred ? "Remove star" : "Star"}
      </Item>
      {role !== "viewer" && (
        <Item
          icon={<Paperclip className="h-4 w-4" />}
          onClick={act(() => pickFiles((files) => void attachFiles(o, id, "content", files)))}
        >
          Attach files…
        </Item>
      )}
      {role !== "viewer" && (
        <Item icon={<Check className="h-4 w-4" />} onClick={act(() => o.run((ctx) => cmd.toggleComplete(ctx, [id])))}>
          {node.completedAt ? "Mark as not completed" : "Complete"}
        </Item>
      )}
      {role !== "viewer" && (
        <Item icon={<Copy className="h-4 w-4" />} onClick={act(() => o.run((ctx) => cmd.duplicate(ctx, targets)))}>
          Duplicate
        </Item>
      )}
      {role !== "viewer" && (
        <Item icon={<CornerDownRight className="h-4 w-4" />} onClick={act(() => askWhereToMove(o, targets))}>
          Move to…
        </Item>
      )}
      {role === "owner" && (
        <Item icon={<Share2 className="h-4 w-4" />} onClick={act(() => o.ui.setDialog({ kind: "share", id }))}>
          Share…
        </Item>
      )}
      <Item icon={<Download className="h-4 w-4" />} onClick={act(() => o.ui.setDialog({ kind: "export", root: id }))}>
        Export…
      </Item>
      <Item
        icon={<Link className="h-4 w-4" />}
        onClick={act(() => void navigator.clipboard?.writeText(new URL(pathOf(id), location.origin).href))}
      >
        Copy link
      </Item>
      {role !== "viewer" && (
        <>
          <div className="my-1 border-t border-gray-100" />
          <Item icon={<Trash2 className="h-4 w-4" />} danger onClick={act(() => o.run((ctx) => cmd.remove(ctx, [id])))}>
            Delete
          </Item>
        </>
      )}
    </div>
  );
}

export function Item({
  icon,
  danger,
  onClick,
  children,
}: {
  icon: ReactNode;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-50 ${
        danger ? "text-red-700" : "text-gray-700"
      }`}
    >
      <span className="text-gray-400">{icon}</span>
      {children}
    </button>
  );
}
