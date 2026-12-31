import { memo, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Folder,
  FolderOpen,
  FolderPlus,
  KeyRound,
  Layers,
  Pencil,
  Share2,
  ShieldAlert,
  Trash2,
  UserRound,
  WandSparkles,
  X,
} from "lucide-react";
import type { Me } from "@axis2/heimdall-client/browser";
import type { EntrySummary, Group } from "../../shared/protocol.ts";
import { ENTRY_DRAG_TYPE, compareText, ownersOf, who } from "../util.ts";
import { iconButton } from "../ui/buttons.ts";
import { AboutButton } from "../ui/About.tsx";

/** What the entry list shows. */
export type View = { kind: "all" } | { kind: "group"; id: string } | { kind: "bin" } | { kind: "security" };

interface SidebarProps {
  me: Me;
  groups: Group[];
  entries: EntrySummary[];
  view: View;
  /** how many entries have a weak or reused password; null while that isn't known */
  atRisk: number | null;
  onView: (view: View) => void;
  onNewGroup: (parentId: string | null) => void;
  onEditGroup: (group: Group) => void;
  onDeleteGroup: (group: Group) => void;
  onShareGroup: (group: Group) => void;
  /** takes a group shared with the user off their list */
  onLeaveGroup: (group: Group) => void;
  /** an entry was dragged onto a group, and dropped at this point of the window */
  onDropEntry: (entryId: string, group: Group, x: number, y: number) => void;
  onGenerator: () => void;
  onYourData: () => void;
}

const itemClass = (selected: boolean) =>
  `w-full min-w-0 flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left transition-colors ${
    selected ? "bg-blue-50 text-blue-800 font-medium" : "text-gray-700 hover:bg-gray-100"
  }`;

/** A group of someone else's that the user may rename, move and delete. */
const isEditable = (g: Group) => g.role === "editor" && !g.shared;

/** The vault's views: all entries, the tree of groups, the recycle bin; and the tools. */
export const Sidebar = memo(function Sidebar(props: SidebarProps) {
  const { me, groups, entries, view, onView } = props;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const children = useMemo(() => {
    // Groups by the one they are in; the top ones under "mine" and "withMe".
    const map = new Map<string, Group[]>();
    for (const g of groups) {
      const parent = g.parentId ?? (g.role === "owner" ? "mine" : "withMe");
      map.set(parent, [...(map.get(parent) ?? []), g]);
    }
    for (const list of map.values()) list.sort((a, b) => compareText(a.name, b.name));
    return map;
  }, [groups]);
  const owners = useMemo(() => ownersOf(groups), [groups]);

  const counts = useMemo(() => {
    const map = new Map<string | null, number>();
    let bin = 0;
    let all = 0;
    for (const e of entries) {
      if (e.deletedAt) bin++;
      else {
        map.set(e.groupId, (map.get(e.groupId) ?? 0) + 1);
        if (e.role === "owner") all++;
      }
    }
    return { map, bin, all };
  }, [entries]);

  const selectedGroup = view.kind === "group" ? groups.find((g) => g.id === view.id) : undefined;
  // A group that is shared itself is its owner's to rename, move and delete.
  const canChange = selectedGroup && (selectedGroup.role === "owner" || isEditable(selectedGroup));
  const newGroupIn = selectedGroup?.role === "viewer" ? undefined : selectedGroup;

  // The group an entry is being dragged over. Staying over a closed one opens it.
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => {
      setCollapsed((prev) => (prev.has(over) ? new Set([...prev].filter((id) => id !== over)) : prev));
    }, 700);
    return () => clearTimeout(timer);
  }, [over]);

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const renderGroups = (parentId: string, depth: number) =>
    children.get(parentId)?.map((g) => {
      const hasChildren = children.has(g.id);
      const open = !collapsed.has(g.id);
      const selected = view.kind === "group" && view.id === g.id;
      return (
        <li key={g.id}>
          <div
            className={`flex items-center rounded-md ${over === g.id ? "bg-blue-100 ring-2 ring-blue-400" : ""}`}
            style={{ paddingLeft: depth * 14 }}
            onDragOver={(e) => {
              if (g.role === "viewer" || !e.dataTransfer.types.includes(ENTRY_DRAG_TYPE)) return;
              e.preventDefault(); // it may be dropped here
              setOver(g.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === g.id ? null : o));
            }}
            onDrop={(e) => {
              const id = e.dataTransfer.getData(ENTRY_DRAG_TYPE);
              setOver(null);
              if (!id || g.role === "viewer") return;
              e.preventDefault();
              props.onDropEntry(id, g, e.clientX, e.clientY);
            }}
          >
            <button
              type="button"
              onClick={() => toggle(g.id)}
              className={`p-0.5 text-gray-400 hover:text-gray-700 ${hasChildren ? "" : "invisible"}`}
              aria-label={open ? `Collapse ${g.name}` : `Expand ${g.name}`}
            >
              {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            <button type="button" className={itemClass(selected)} onClick={() => onView({ kind: "group", id: g.id })}>
              {selected ? (
                <FolderOpen className="w-4 h-4 shrink-0 text-blue-700" />
              ) : (
                <Folder className="w-4 h-4 shrink-0 text-gray-400" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{g.name}</span>
                {parentId === "withMe" && (
                  <span className="block truncate text-xs font-normal text-gray-400">
                    {who(owners.get(g.owner))}
                    {g.role === "viewer" && " · read only"}
                  </span>
                )}
              </span>
              {g.role === "owner" && g.shared && (
                <Share2 className="w-3 h-3 shrink-0 text-gray-400" aria-label="Shared" />
              )}
              <span className="text-xs text-gray-400 tabular-nums">{counts.map.get(g.id) || ""}</span>
            </button>
            {parentId === "withMe" && (
              <button
                type="button"
                className={iconButton}
                onClick={() => props.onLeaveGroup(g)}
                aria-label={`Take ${g.name} off my list`}
                title="Take it off my list"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {hasChildren && open && <ul>{renderGroups(g.id, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <nav className="flex flex-col h-full" aria-label="Vault">
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-gray-800 tracking-tight">
          <AboutButton className="-mx-1 flex items-center gap-2 px-1">
            <KeyRound className="w-5 h-5 text-blue-700" /> Janus
          </AboutButton>
        </h1>
        <a
          href={me.accountUrl}
          title={`Signed in as ${me.username}${me.tierLabel ? `, ${me.tierLabel}` : ""}. Manage your account.`}
          className="flex items-center gap-1 text-xs text-gray-400 hover:text-blue-700 transition-colors truncate"
        >
          <UserRound className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{me.name}</span>
          {me.tierLabel && <span className="shrink-0 text-gray-300">· {me.tierLabel}</span>}
        </a>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2">
        <button type="button" className={itemClass(view.kind === "all")} onClick={() => onView({ kind: "all" })}>
          <Layers className="w-4 h-4 shrink-0 text-gray-400" />
          <span className="flex-1">All entries</span>
          <span className="text-xs text-gray-400 tabular-nums">{counts.all || ""}</span>
        </button>

        <div className="mt-4 mb-1 flex items-center justify-between pl-2">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-400">Groups</span>
          <button
            type="button"
            className={iconButton}
            onClick={() => props.onNewGroup(newGroupIn?.id ?? null)}
            aria-label={newGroupIn ? `New group in ${newGroupIn.name}` : "New group"}
            title={newGroupIn ? `New group in ${newGroupIn.name}` : "New group"}
          >
            <FolderPlus className="w-4 h-4" />
          </button>
        </div>
        {!children.has("mine") ? (
          <p className="px-2 py-1 text-xs text-gray-400">No groups yet.</p>
        ) : (
          <ul>{renderGroups("mine", 0)}</ul>
        )}
        {children.has("withMe") && (
          <>
            <h2 className="mt-4 mb-1 pl-2 text-xs font-medium uppercase tracking-wide text-gray-400">Shared with me</h2>
            <ul>{renderGroups("withMe", 0)}</ul>
          </>
        )}

        {selectedGroup && canChange && (
          <div className="mt-2 flex gap-1 pl-2">
            {selectedGroup.role === "owner" && (
              <button
                type="button"
                className={iconButton}
                onClick={() => props.onShareGroup(selectedGroup)}
                aria-label={`Share ${selectedGroup.name}`}
                title="Share"
              >
                <Share2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              className={iconButton}
              onClick={() => props.onEditGroup(selectedGroup)}
              aria-label={`Rename or move ${selectedGroup.name}`}
              title="Rename or move"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              className={`${iconButton} hover:text-red-600`}
              onClick={() => props.onDeleteGroup(selectedGroup)}
              aria-label={`Delete ${selectedGroup.name}`}
              title="Delete (only when empty)"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="mt-4">
          <button
            type="button"
            className={itemClass(view.kind === "security")}
            onClick={() => onView({ kind: "security" })}
            title="Weak and reused passwords"
          >
            <ShieldAlert className={`w-4 h-4 shrink-0 ${props.atRisk ? "text-amber-600" : "text-gray-400"}`} />
            <span className="flex-1">Security</span>
            <span className={`text-xs tabular-nums ${props.atRisk ? "font-medium text-amber-700" : "text-gray-400"}`}>
              {props.atRisk || ""}
            </span>
          </button>
          <button type="button" className={itemClass(view.kind === "bin")} onClick={() => onView({ kind: "bin" })}>
            <Trash2 className="w-4 h-4 shrink-0 text-gray-400" />
            <span className="flex-1">Recycle bin</span>
            <span className="text-xs text-gray-400 tabular-nums">{counts.bin || ""}</span>
          </button>
        </div>
      </div>

      <div className="border-t border-gray-200 p-2 space-y-0.5">
        <button type="button" className={itemClass(false)} onClick={props.onGenerator}>
          <WandSparkles className="w-4 h-4 shrink-0 text-gray-400" /> Password generator
        </button>
        <button type="button" className={itemClass(false)} onClick={props.onYourData}>
          <Database className="w-4 h-4 shrink-0 text-gray-400" /> Your data…
        </button>
      </div>
    </nav>
  );
});
