// Collapse all / Expand all: Alt+Shift+Up / Down for everything inside the zoomed-in bullet, or
// the bullet menu's items for some bullets and everything under them.
import * as cmd from "../model/commands.ts";
import type { Outliner } from "../model/outliner.ts";

/**
 * Collapses or expands everything inside the zoomed-in bullet, or `ids` and everything under
 * them, as one undo step. A caret or selection that would be folded out of sight moves to the
 * bullet that hides it.
 */
export function foldAll(o: Outliner, collapsed: boolean, ids?: readonly string[]): void {
  const ctx = o.ctx();
  const result = cmd.setAllCollapsed(ctx, collapsed, ids);
  if (!result) return;
  const { caret, selection } = o.ui;
  const focusId = caret?.id ?? selection?.head;
  // Worked out before the change, so that redo puts the focus there too. An open search shows
  // all its bullets, collapsed or not, so then nothing disappears.
  const folded = new Set(result.ops.map((op) => op.id));
  const target =
    focusId !== undefined && collapsed && o.ui.view.filter === null
      ? cmd.outermostHidden({ ...ctx, expanded: (id) => ctx.expanded(id) && !folded.has(id) }, focusId)
      : focusId;
  if (target === focusId) {
    o.commit(result);
  } else if (caret) {
    o.commit({ ...result, caret: { id: target!, offset: o.store.get(target!)?.content.length ?? 0 } });
  } else if (o.commit(result, { after: { kind: "blocks", ids: [target!] } })) {
    o.ui.select({ parentId: o.store.get(target!)!.parentId, anchor: target!, head: target! }, [target!]);
  }
}
