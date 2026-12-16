import { useRef } from "react";
import { Database, Keyboard, Plus, Share2, User } from "lucide-react";
import type { Me } from "@axis2/heimdall-client/browser";
import type { MapSummary } from "../shared/protocol.ts";
import { AboutButton } from "./ui/About.tsx";
import { who } from "./format.ts";
import { primaryButton } from "./ui/buttons.ts";
import { Link } from "./ui/Link.tsx";
import { startSort } from "./ui/sort.ts";

export type SidebarDialog = "data" | "keys";

interface SidebarProps {
  me: Me;
  maps: MapSummary[];
  activeId: string | null;
  busy: boolean;
  onNewMap: () => void;
  /** an OPML file to make a map of */
  /** a map dragged (or moved with Ctrl+Shift+↑/↓) to an index among the others */
  onMoveMap: (map: MapSummary, index: number) => void;
  onDialog: (dialog: SidebarDialog) => void;
  /** a link was followed: on a phone, the menu closes */
  onNavigate: () => void;
}

const navItem = (active: boolean) =>
  `flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors ${
    active
      ? "bg-fuchsia-100/80 font-medium text-fuchsia-950"
      : "text-stone-600 hover:bg-stone-200/60 hover:text-stone-900"
  }`;

export function Sidebar({ me, maps: all, activeId, busy, onNewMap, onMoveMap, onDialog, onNavigate }: SidebarProps) {
  const maps = all.filter((m) => m.role === "owner");
  const withMe = all.filter((m) => m.role !== "owner");
  const list = useRef<HTMLUListElement>(null);
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>("[data-map-row]") ?? [])];

  return (
    <nav className="flex h-full flex-col gap-4 overflow-y-auto py-4" aria-label="Maps">
      <div className="flex px-3">
        <AboutButton className="flex items-center gap-2 px-1">
          <img src="/favicon.svg" alt="" className="h-6 w-6" />
          <span className="text-lg font-semibold text-stone-800">Mimir</span>
        </AboutButton>
      </div>

      <div className="px-3">
        <button type="button" className={`${primaryButton} w-full`} disabled={busy} onClick={onNewMap}>
          <Plus className="h-4 w-4" aria-hidden /> New map
        </button>
      </div>

      <div>
        <h2 className="mb-1 px-4 text-xs font-semibold tracking-wide text-stone-400 uppercase">Maps</h2>
        {maps.length === 0 && <p className="px-4 text-xs text-stone-400">None yet. Make one with New map.</p>}
        <ul ref={list} className="space-y-0.5 px-2">
          {maps.map((m, i) => (
            <li
              key={m.id}
              data-map-row
              onPointerDown={(e) =>
                startSort(e, e.currentTarget, rows, (index) => onMoveMap(m, index), { ignore: "button, input" })
              }
              onKeyDown={(e) => {
                if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                e.preventDefault();
                const to = i + (e.key === "ArrowUp" ? -1 : 1);
                if (to < 0 || to >= maps.length) return;
                onMoveMap(m, to);
                // The row is redrawn in its new place: keep the focus on it.
                requestAnimationFrame(() => document.getElementById(`map-link-${m.id}`)?.focus());
              }}
            >
              <Link
                to={{ mapId: m.id, nodeId: null }}
                onClick={onNavigate}
                className={`${navItem(m.id === activeId)} select-none [-webkit-touch-callout:none]`}
                title="Drag, or Ctrl+Shift+↑/↓, to reorder"
                id={`map-link-${m.id}`}
              >
                <span className="truncate">{m.name}</span>
                {m.shared && <Share2 className="ml-auto h-3 w-3 shrink-0 text-stone-400" aria-label="Shared" />}
              </Link>
            </li>
          ))}
        </ul>
      </div>

      {withMe.length > 0 && (
        <div>
          <h2 className="mb-1 px-4 text-xs font-semibold tracking-wide text-stone-400 uppercase">Shared with me</h2>
          <ul className="space-y-0.5 px-2">
            {withMe.map((m) => (
              <li key={m.id}>
                <Link
                  to={{ mapId: m.id, nodeId: null }}
                  onClick={onNavigate}
                  className={navItem(m.id === activeId)}
                  title={`Shared by ${who(m.ownerPerson)}${m.role === "viewer" ? ", to read only" : ""}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{m.name}</span>
                    <span className="block truncate text-xs font-normal text-stone-400">
                      {m.ownerPerson?.name || m.ownerPerson?.username || "someone"}
                      {m.role === "viewer" && " · read only"}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="mt-auto space-y-0.5 px-2">
        <li>
          <button type="button" className={navItem(false)} onClick={() => onDialog("keys")}>
            <Keyboard className="h-4 w-4" aria-hidden /> Keyboard
          </button>
        </li>
        <li>
          <button type="button" className={navItem(false)} onClick={() => onDialog("data")}>
            <Database className="h-4 w-4" aria-hidden /> Your data…
          </button>
        </li>
        <li>
          <a
            href={me.accountUrl}
            className={navItem(false)}
            title={`Your Heimdall account${me.tierLabel ? ` (${me.tierLabel})` : ""}, where you sign out`}
          >
            <User className="h-4 w-4" aria-hidden />
            <span className="truncate">{me.name}</span>
            {me.tierLabel && <span className="ml-auto shrink-0 text-xs text-stone-400">{me.tierLabel}</span>}
          </a>
        </li>
      </ul>
    </nav>
  );
}
