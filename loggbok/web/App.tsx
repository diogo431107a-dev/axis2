import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trash2, Plus, Search, Clock, Eye, UserRound, X, Menu, Download, RotateCcw, Share2, Users } from "lucide-react";
import {
  SignedOutError,
  apiFetch,
  fetchMe,
  goToSignIn,
  signInUrl,
  watchForSignIn,
  type Me,
} from "@axis2/heimdall-client/browser";
import { AboutButton } from "./About.tsx";
import { YourDataButton } from "./YourData.tsx";
import { Reading } from "./Reading.tsx";
import { ReloadDialog } from "./ReloadDialog.tsx";
import { ShareDialog, who, type Person } from "./Share.tsx";

/** The signed-in user's access to a note: theirs, shared with them to change, or to read. */
type Role = "owner" | "editor" | "viewer";

/** A note as the list shows it (GET /api/notes). */
interface NoteSummary {
  id: string;
  title: string;
  /** The start of the content. The list doesn't get all of it. */
  preview: string;
  createdAt: string;
  updatedAt: string;
  /** Heimdall's id for its owner. */
  owner: string;
  role: Role;
  /** One of the user's own notes that is shared with someone. */
  shared: boolean;
  /** The owner's current names, for a note shared with the user; null when Heimdall doesn't know them. */
  ownerPerson?: Person | null;
}

/** A whole note, as GET /api/notes/:id, POST and PUT answer. */
interface Note extends NoteSummary {
  content: string;
}

interface Draft {
  /** The note's id, or a made-up one for a new entry that hasn't been saved yet. */
  key: string;
  id: string | null;
  title: string;
  content: string;
  createdAt?: string;
  /** The saved version this draft started from; the server refuses to save over a newer one. */
  updatedAt?: string;
  /** Changed since it was opened or last saved. */
  dirty: boolean;
  /** For a note shared with the user: what they may do, and whose it is. A new entry is theirs. */
  role?: Role;
  ownerPerson?: Person | null;
}

const API = "/api/notes";
const newDraft = (): Draft => ({ key: `new-${crypto.randomUUID()}`, id: null, title: "", content: "", dirty: false });

const draftOf = (note: Note): Draft => ({
  key: note.id,
  id: note.id,
  title: note.title,
  content: note.content,
  createdAt: note.createdAt,
  updatedAt: note.updatedAt,
  dirty: false,
  role: note.role,
  ownerPerson: note.ownerPerson,
});

// apiFetch throws an Error holding the response body, which is JSON for the API's own errors.
function errorBody(e: unknown): { error?: string; note?: Note } | null {
  if (!(e instanceof Error)) return null;
  try {
    return JSON.parse(e.message) as { error?: string; note?: Note };
  } catch {
    return null;
  }
}

// Dates the suite's way: YYYY-MM-DD HH:MM on a 24-hour clock, in this device's time zone, never in
// the browser's language.
const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Unsaved changes, by draft key. Kept while other notes are open, and on this device across reloads. */
type Kept = Record<string, Draft>;

// A draft worth keeping: changed, and for a new entry, not empty.
const worthKeeping = (d: Draft) => d.dirty && (d.id !== null || d.title.trim() !== "" || d.content.trim() !== "");

const keptStorage = (userId: string) => `loggbok.unsaved.${userId}`;

function readKept(userId: string): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(keptStorage(userId)) ?? "{}") as Kept;
    return kept && typeof kept === "object" ? kept : {};
  } catch {
    return {};
  }
}

function writeKept(userId: string, kept: Kept) {
  try {
    if (Object.keys(kept).length > 0) localStorage.setItem(keptStorage(userId), JSON.stringify(kept));
    else localStorage.removeItem(keptStorage(userId));
  } catch (e) {
    console.error("Could not keep unsaved changes on this device", e); // full: they stay until the tab closes
  }
}

// The entry on screen, for this tab only: a reload opens it again.
const openStorage = (userId: string) => `loggbok.open.${userId}`;

function without(kept: Kept, key: string): Kept {
  if (!(key in kept)) return kept;
  const { [key]: _gone, ...rest } = kept;
  return rest;
}

// What the list keeps of a note it just saved.
function summaryOf({ content: _content, ...summary }: Note): NoteSummary {
  return summary;
}

export default function Loggbok() {
  const [me, setMe] = useState<Me | null>(null);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [kept, setKept] = useState<Kept>({});
  // The same, for callbacks that shouldn't change on every keystroke.
  const keptRef = useRef(kept);
  keptRef.current = kept;
  const [search, setSearch] = useState("");
  const [loadError, setLoadError] = useState("");
  // Set when the session ends mid-use. Holds the sign-in URL; the draft is kept.
  const [signedOut, setSignedOut] = useState<string | null>(null);
  // Set when saving finds a newer version, saved from another tab or device; holds that version.
  const [conflict, setConflict] = useState<Note | null>(null);
  // The last thing that went wrong, shown until the next action succeeds.
  const [problem, setProblem] = useState("");
  // On narrow screens the sidebar is a drawer over the editor.
  const [navOpen, setNavOpen] = useState(false);
  // The share dialog, open for the note on screen.
  const [sharing, setSharing] = useState(false);
  // The entry on screen shown as formatted text instead of in the editor.
  const [viewing, setViewing] = useState(false);
  const stopViewing = useCallback(() => setViewing(false), []);
  // F5 with unsaved changes: "ask" shows the question, "saving" reloads once they are saved.
  const [reload, setReload] = useState<"ask" | "saving" | null>(null);
  // The user chose to reload over their unsaved changes, so the browser needn't ask again.
  const leaving = useRef(false);
  // The search the list shows, so the same one isn't fetched again.
  const listedQuery = useRef("");
  // The note being opened. A later click, or New Entry, makes its answer stale.
  const opening = useRef<string | null>(null);

  const handleError = useCallback((e: unknown) => {
    if (e instanceof SignedOutError) return setSignedOut(signInUrl(e.loginUrl));
    console.error(e);
    setProblem(errorBody(e)?.error ?? "Something went wrong. Try again in a moment.");
  }, []);

  // openNote, which is made further down, for the first load.
  const openNoteRef = useRef<((noteId: string) => Promise<void>) | null>(null);

  useEffect(() => {
    // Both at once. If nobody is signed in, either one fails with SignedOutError.
    Promise.all([fetchMe(), apiFetch<NoteSummary[]>(API)])
      .then(([user, list]) => {
        const ids = new Set((list ?? []).map((n) => n.id));
        const restored = Object.fromEntries(
          Object.entries(readKept(user.id)).filter(([, d]) => d.id === null || ids.has(d.id)),
        );
        setNotes(list ?? []);
        setKept(restored);
        setMe(user);
        keptRef.current = restored; // openNote looks there, before the next render
        const last = sessionStorage.getItem(openStorage(user.id));
        if (last && restored[last]) setDraft(restored[last]);
        if (last && ids.has(last)) void openNoteRef.current?.(last);
      })
      .catch((e) => {
        if (e instanceof SignedOutError) goToSignIn(e);
        else setLoadError("Could not load your notes. Try again in a moment.");
      });
  }, []);

  // Whatever is on screen joins the kept drafts as soon as it's changed, and leaves them once
  // it's saved or discarded.
  useEffect(() => {
    setKept((prev) => {
      if (!worthKeeping(draft)) return without(prev, draft.key);
      return prev[draft.key] === draft ? prev : { ...prev, [draft.key]: draft };
    });
  }, [draft]);

  // Kept drafts go to this device's storage a moment after typing stops, and when the page closes.
  useEffect(() => {
    if (!me) return;
    const save = () => writeKept(me.id, kept);
    const t = setTimeout(save, 400);
    addEventListener("pagehide", save);
    return () => {
      clearTimeout(t);
      removeEventListener("pagehide", save);
    };
  }, [kept, me]);
  useEffect(() => {
    if (!me) return;
    return () => writeKept(me.id, keptRef.current);
  }, [me]);

  const unsaved = worthKeeping(draft);
  const openKey = draft.id !== null || unsaved ? draft.key : null;
  useEffect(() => {
    if (!me) return;
    if (openKey) sessionStorage.setItem(openStorage(me.id), openKey);
    else sessionStorage.removeItem(openStorage(me.id));
  }, [openKey, me]);

  // Leaving over unsaved changes asks first. F5 and Ctrl+R get a question with a Save in it; for
  // the browser's own buttons only the browser's question is possible. While signed out nothing
  // can be saved, and the page may reload itself for another user, so the browser doesn't ask.
  useEffect(() => {
    if (!unsaved) return;
    const onKey = (e: KeyboardEvent) => {
      const f5 = e.key === "F5" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey;
      const ctrlR = e.key.toLowerCase() === "r" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
      if (!f5 && !ctrlR) return;
      e.preventDefault();
      if (!document.querySelector("dialog[open]")) setReload("ask");
    };
    const warn = (e: BeforeUnloadEvent) => {
      if (!leaving.current && !signedOut) e.preventDefault();
    };
    addEventListener("keydown", onKey);
    addEventListener("beforeunload", warn);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("beforeunload", warn);
    };
  }, [unsaved, signedOut]);

  // Reloads only once the page has taken in that everything is saved.
  useEffect(() => {
    if (reload === "saving" && !unsaved) location.reload();
  }, [reload, unsaved]);

  // Debounced search — re-queries the server
  useEffect(() => {
    const q = search.trim();
    if (!me || q === listedQuery.current) return;
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const list = await apiFetch<NoteSummary[]>(q ? `${API}?q=${encodeURIComponent(q)}` : API);
        if (stale) return; // the search changed while this one was on its way
        setNotes(list ?? []);
        listedQuery.current = q;
      } catch (e) {
        handleError(e); // otherwise leave notes as-is on network error
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [search, me, handleError]);

  // While signed out, check again whenever the user comes back to this tab (e.g. after
  // signing in from the banner's link). Someone else signing in gets a fresh page.
  useEffect(() => {
    if (!signedOut || !me) return;
    return watchForSignIn(me.id, () => setSignedOut(null));
  }, [signedOut, me]);

  // Puts a just-saved note at the top of the list: it's now the most recently updated one.
  const listSaved = (note: Note) => setNotes((prev) => [summaryOf(note), ...prev.filter((n) => n.id !== note.id)]);

  // overwrite: save even if the note has been saved elsewhere since this draft started.
  // Returns whether it was saved.
  const saveNote = async (overwrite = false): Promise<boolean> => {
    if (!draft.title.trim() && !draft.content.trim()) return false;
    const title = draft.title.trim() || "Untitled";
    const sent = draft;
    // The save's result goes to this note's draft wherever it is by then: on screen, or kept
    // because another note was opened meanwhile. Anything typed since it was sent stays unsaved.
    const settle = (changes: Partial<Draft>) => {
      const apply = (d: Draft): Draft => ({
        ...d,
        ...changes,
        dirty: d.title !== sent.title || d.content !== sent.content,
      });
      setDraft((d) => (d.key === sent.key ? apply(d) : d));
      setKept((prev) => {
        const k = prev[sent.key];
        if (!k) return prev;
        const next = apply(k);
        const rest = without(prev, sent.key);
        return worthKeeping(next) ? { ...rest, [next.key]: next } : rest;
      });
    };
    try {
      if (draft.id) {
        const updated = await apiFetch<Note>(`${API}/${draft.id}`, {
          method: "PUT",
          body: JSON.stringify({
            title,
            content: draft.content,
            ...(!overwrite && { baseUpdatedAt: draft.updatedAt }),
          }),
        });
        if (updated) {
          listSaved(updated);
          settle({ updatedAt: updated.updatedAt });
        }
      } else {
        const created = await apiFetch<Note>(API, {
          method: "POST",
          body: JSON.stringify({ title, content: draft.content }),
        });
        if (created) {
          setNotes((prev) => [summaryOf(created), ...prev]);
          settle({
            key: created.id,
            id: created.id,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
          });
        }
      }
      setSignedOut(null);
      setConflict(null);
      setProblem("");
      return true;
    } catch (e) {
      const newer = errorBody(e)?.note;
      if (newer) setConflict(newer);
      else handleError(e);
      return false;
    }
  };

  // Not saved (signed out, changed elsewhere…): stay, in the editor, where the banner says why.
  async function saveAndReload() {
    setReload("saving");
    if (await saveNote()) return;
    setReload(null);
    setViewing(false);
  }

  // After a conflict: drop this draft's changes for the version saved elsewhere.
  function loadTheirs(note: Note) {
    listSaved(note);
    setDraft(draftOf(note));
    setConflict(null);
  }

  // The list only has a preview of each note, so opening one fetches all of it. A note with
  // unsaved changes opens with them at once; if it has been saved elsewhere since they began,
  // the conflict banner offers that version.
  const openNote = useCallback(
    async (noteId: string) => {
      opening.current = noteId;
      const unsaved = keptRef.current[noteId];
      if (unsaved) setDraft(unsaved);
      setConflict(null);
      setProblem("");
      try {
        const note = await apiFetch<Note>(`${API}/${noteId}`);
        if (!note || opening.current !== noteId) return;
        if (!unsaved) setDraft(draftOf(note));
        else if (note.updatedAt !== unsaved.updatedAt) setConflict(note);
      } catch (e) {
        handleError(e);
      }
    },
    [handleError],
  );

  openNoteRef.current = openNote;

  // A new entry that hasn't been saved yet, listed above the saved ones.
  const openUnsavedNew = useCallback((key: string) => {
    const unsaved = keptRef.current[key];
    if (!unsaved) return;
    opening.current = null;
    setNavOpen(false);
    setDraft(unsaved);
    setConflict(null);
    setProblem("");
  }, []);

  const removeNote = useCallback(
    async (note: NoteSummary) => {
      const mine = note.role === "owner";
      if (!mine && !confirm(`Take “${note.title}” off your list? ${who(note.ownerPerson)} can share it again.`)) return;
      try {
        // A note shared with the user only leaves their list; their own is deleted.
        await apiFetch(mine ? `${API}/${note.id}` : `${API}/${note.id}/shares/me`, { method: "DELETE" });
        setNotes((prev) => prev.filter((n) => n.id !== note.id));
        setKept((prev) => without(prev, note.id));
        setDraft((d) => (d.id === note.id ? newDraft() : d));
      } catch (e) {
        handleError(e);
      }
    },
    [handleError],
  );

  const pickNote = useCallback(
    (noteId: string) => {
      setNavOpen(false);
      openNote(noteId);
    },
    [openNote],
  );

  // Throws away a new entry that was never saved.
  const dropUnsavedNew = useCallback((key: string) => {
    setKept((prev) => without(prev, key));
    setDraft((d) => (d.key === key ? newDraft() : d));
  }, []);

  const savedVersion = draft.id ? notes.find((n) => n.id === draft.id) : null;

  // Which notes have unsaved changes. Rebuilt only when that set changes, not on every keystroke.
  const unsavedKeys = Object.keys(kept).sort().join("\n");
  const unsavedIds = useMemo(() => new Set(unsavedKeys.split("\n")), [unsavedKeys]);
  const unsavedNew = Object.values(kept).filter((d) => d.id === null);

  function newNote() {
    opening.current = null;
    setNavOpen(false);
    setDraft(newDraft());
    setConflict(null);
    setProblem("");
  }

  // Drops the changes on screen: a saved note goes back to how it was saved, a new entry goes away.
  async function discardChanges() {
    const what = draft.id ? "Go back to the saved version of this entry?" : "Throw away this new entry?";
    if (!confirm(`${what} Your unsaved changes will be lost.`)) return;
    if (!draft.id) return dropUnsavedNew(draft.key);
    const noteId = draft.id;
    try {
      const note = await apiFetch<Note>(`${API}/${noteId}`);
      if (note) {
        listSaved(note);
        setDraft((d) => (d.id === noteId ? draftOf(note) : d));
        setConflict(null);
        setProblem("");
      }
    } catch (e) {
      handleError(e);
    }
  }

  // The list again, as searched: after sharing changes which notes are marked shared.
  const reloadList = useCallback(async () => {
    try {
      const q = listedQuery.current;
      const list = await apiFetch<NoteSummary[]>(q ? `${API}?q=${encodeURIComponent(q)}` : API);
      setNotes(list ?? []);
    } catch (e) {
      handleError(e);
    }
  }, [handleError]);

  const role: Role = draft.role ?? "owner";
  const readOnly = role === "viewer";

  // Notes made by importing text files, in "Your data".
  const listAdded = useCallback((added: Note[]) => {
    setNotes((prev) => [...added.map(summaryOf).reverse(), ...prev]);
  }, []);
  function patch(field: "title" | "content", value: string) {
    setDraft((d) => ({ ...d, [field]: value, dirty: true }));
  }
  // Saves the note as on screen, unsaved edits included, to a text file named after its title.
  function downloadNote() {
    const name = draft.title.replace(/[\\/:*?"<>|]/g, "").trim() || "Untitled";
    const url = URL.createObjectURL(new Blob([draft.content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url));
  }

  if (!me) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50 text-gray-400 text-sm">
        {loadError || "Loading…"}
      </div>
    );
  }

  const reloadDialog = reload && (
    <ReloadDialog
      saving={reload === "saving"}
      canSave={draft.title.trim() !== "" || draft.content.trim() !== ""}
      onSave={() => void saveAndReload()}
      onReload={() => {
        leaving.current = true;
        location.reload();
      }}
      onClose={() => setReload(null)}
    />
  );

  if (viewing) {
    return (
      <>
        <Reading title={draft.title} content={draft.content} readOnly={readOnly} onClose={stopViewing} />
        {reloadDialog}
      </>
    );
  }

  return (
    <div className="flex h-screen bg-gray-50">
      {navOpen && (
        <div className="fixed inset-0 z-30 bg-gray-900/30 md:hidden" onClick={() => setNavOpen(false)} aria-hidden />
      )}
      {/* ── Sidebar: a drawer on narrow screens ── */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 bg-white border-r border-gray-200 flex flex-col
          transition-transform md:static md:z-auto md:translate-x-0 md:shrink-0
          ${navOpen ? "translate-x-0 shadow-xl" : "-translate-x-full"}`}
      >
        <div className="p-4 border-b border-gray-200">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h1 className="text-xl font-bold text-gray-800 tracking-tight">
              <AboutButton className="px-1 -mx-1">📒 Loggbok</AboutButton>
            </h1>
            <div className="flex items-center gap-2 min-w-0">
              <a
                href={me.accountUrl}
                title={`Signed in as ${me.username}${me.tierLabel ? `, ${me.tierLabel}` : ""}. Manage your account.`}
                className="flex items-center gap-1 text-xs text-gray-400 hover:text-indigo-600
                           transition-colors truncate"
              >
                <UserRound className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{me.name}</span>
                {me.tierLabel && <span className="shrink-0 text-gray-300">· {me.tierLabel}</span>}
              </a>
              <button
                type="button"
                aria-label="Close the menu"
                onClick={() => setNavOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600
                           transition-colors md:hidden"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300 w-4 h-4" />
            <input
              type="text"
              placeholder="Search entries…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg
                         focus:outline-none focus:ring-2 focus:ring-indigo-400
                         placeholder-gray-300 text-gray-700"
            />
          </div>

          <button
            onClick={newNote}
            className="w-full bg-indigo-600 text-white text-sm py-2 rounded-lg
                       hover:bg-indigo-700 active:bg-indigo-800 transition-colors
                       flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            New Entry
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {unsavedNew.length > 0 && (
            <UnsavedNewList
              drafts={unsavedNew}
              selectedKey={draft.key}
              onOpen={openUnsavedNew}
              onRemove={dropUnsavedNew}
            />
          )}
          <NoteList
            notes={notes}
            userId={me.id}
            selectedId={draft.id}
            unsavedIds={unsavedIds}
            searching={search !== ""}
            onOpen={pickNote}
            onRemove={removeNote}
          />
        </div>
        <div className="p-2 border-t border-gray-200">
          <YourDataButton onNotesAdded={listAdded} />
        </div>
      </aside>

      {/* ── Editor ── */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200 bg-white md:hidden">
          <button
            type="button"
            aria-label="Menu"
            onClick={() => setNavOpen(true)}
            className="p-1 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <AboutButton className="px-1 font-bold text-gray-800 tracking-tight">📒 Loggbok</AboutButton>
        </div>
        {signedOut && (
          <div role="alert" className="px-4 md:px-10 py-3 bg-amber-50 border-b border-amber-200 text-sm text-amber-800">
            Your session has ended, so nothing can be saved right now. Your draft is kept.{" "}
            <a href={signedOut} target="_blank" rel="noopener" className="font-medium underline">
              Sign in again
            </a>{" "}
            (opens a new tab), then come back here and save.
          </div>
        )}
        {conflict && (
          <div role="alert" className="px-4 md:px-10 py-3 bg-amber-50 border-b border-amber-200 text-sm text-amber-800">
            This note was changed in another tab or on another device after you opened it.{" "}
            <button onClick={() => loadTheirs(conflict)} className="font-medium underline">
              Load that version
            </button>{" "}
            (drops your changes) or{" "}
            <button onClick={() => saveNote(true)} className="font-medium underline">
              keep yours
            </button>{" "}
            (replaces it).
          </div>
        )}
        {problem && (
          <div role="alert" className="px-4 md:px-10 py-3 bg-red-50 border-b border-red-200 text-sm text-red-700">
            {problem}
          </div>
        )}

        {role !== "owner" && (
          <div className="flex items-center gap-2 px-4 md:px-10 py-2 bg-sky-50 border-b border-sky-100 text-sm text-sky-800">
            <Users className="w-4 h-4 shrink-0" />
            <span className="truncate">
              Shared by {who(draft.ownerPerson)} ·{" "}
              {readOnly ? "read only" : "you can change it; only its owner can delete or share it"}
            </span>
          </div>
        )}

        <div className="px-4 md:px-10 py-6 border-b border-gray-200 bg-white">
          <input
            type="text"
            placeholder="Entry title"
            value={draft.title}
            readOnly={readOnly}
            onChange={(e) => patch("title", e.target.value)}
            className="w-full text-3xl font-bold text-gray-800 bg-transparent
                       border-none outline-none placeholder-gray-200"
          />
        </div>

        <div className="flex-1 px-4 md:px-10 py-6 overflow-y-auto bg-white">
          <textarea
            placeholder="Start writing…"
            value={draft.content}
            readOnly={readOnly}
            onChange={(e) => patch("content", e.target.value)}
            className="w-full h-full text-gray-700 text-base leading-relaxed
                       bg-transparent resize-none border-none outline-none
                       placeholder-gray-200"
          />
        </div>

        <div className="px-4 md:px-6 py-3 border-t border-gray-200 bg-white flex justify-between items-center">
          <span className="text-xs text-gray-400">
            {draft.dirty
              ? "Unsaved changes, kept on this device"
              : savedVersion
                ? `Saved ${fmt(savedVersion.updatedAt)}`
                : "New entry — not yet saved"}
          </span>
          <div className="flex items-center gap-2">
            {draft.dirty && (
              <button
                onClick={() => void discardChanges()}
                title={draft.id ? "Go back to the saved version" : "Throw away this new entry"}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-gray-500
                           hover:text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                {draft.id ? "Revert" : "Discard"}
              </button>
            )}
            {draft.id && role === "owner" && (
              <button
                onClick={() => setSharing(true)}
                title={savedVersion?.shared ? "Shared: see or change with whom" : "Share with other people"}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-gray-500
                           hover:text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <Share2 className="w-4 h-4" />
                {savedVersion?.shared ? "Shared" : "Share"}
              </button>
            )}
            {(draft.title.trim() || draft.content.trim()) && (
              <button
                onClick={() => setViewing(true)}
                title="Show as formatted text, which the browser can read aloud"
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-gray-500
                           hover:text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <Eye className="w-4 h-4" />
                View
              </button>
            )}
            {(draft.title.trim() || draft.content.trim()) && (
              <button
                onClick={downloadNote}
                title="Download as a text file"
                aria-label="Download as a text file"
                className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-colors"
              >
                <Download className="w-4 h-4" />
              </button>
            )}
            {!readOnly && (
              <button
                onClick={() => saveNote()}
                disabled={!draft.title.trim() && !draft.content.trim()}
                className="bg-indigo-600 text-white text-sm px-5 py-2 rounded-lg
                         hover:bg-indigo-700 active:bg-indigo-800 transition-colors
                         disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
              >
                {draft.id ? "Update" : "Save Entry"}
              </button>
            )}
          </div>
        </div>
      </div>
      {sharing && draft.id && (
        <ShareDialog
          noteId={draft.id}
          title={savedVersion?.title ?? draft.title}
          onChanged={() => void reloadList()}
          onClose={() => setSharing(false)}
        />
      )}
      {reloadDialog}
    </div>
  );
}

interface NoteListProps {
  notes: NoteSummary[];
  /** The signed-in user, whose own notes come first; those shared with them follow. */
  userId: string;
  selectedId: string | null;
  /** Notes with unsaved changes. */
  unsavedIds: Set<string>;
  searching: boolean;
  onOpen: (noteId: string) => void;
  onRemove: (note: NoteSummary) => void;
}

// Memoized, so typing in the editor doesn't redraw every note in the list.
const NoteList = memo(function NoteList({
  notes,
  userId,
  selectedId,
  unsavedIds,
  searching,
  onOpen,
  onRemove,
}: NoteListProps) {
  if (notes.length === 0) {
    return (
      <p className="p-6 text-center text-sm text-gray-400">{searching ? "No matching entries." : "No entries yet."}</p>
    );
  }
  const own = notes.filter((n) => n.owner === userId);
  const withMe = notes.filter((n) => n.owner !== userId);
  const rows = (list: NoteSummary[]) =>
    list.map((note) => (
      <div
        key={note.id}
        onClick={() => onOpen(note.id)}
        className={`group p-4 border-b border-gray-100 cursor-pointer transition-colors
      ${selectedId === note.id ? "bg-indigo-50 border-l-2 border-l-indigo-500" : "hover:bg-gray-50"}`}
      >
        <div className="flex justify-between items-start gap-2 mb-1">
          <h3 className="font-medium text-sm text-gray-800 truncate leading-snug">{note.title}</h3>
          <span className="flex items-center gap-1 shrink-0">
            {note.shared && <Users className="w-3.5 h-3.5 text-sky-500" aria-label="Shared" />}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove(note);
              }}
              title={note.role === "owner" ? "Delete entry" : "Remove from my list"}
              aria-label={note.role === "owner" ? "Delete entry" : "Remove from my list"}
              className="text-gray-200 hover:text-red-400 transition-colors
                     md:opacity-0 md:group-hover:opacity-100"
            >
              {note.role === "owner" ? <Trash2 className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
            </button>
          </span>
        </div>
        <p className="text-xs text-gray-400 truncate mb-2 leading-snug">{note.preview || "No content"}</p>
        <div className="flex items-center gap-1 text-xs text-gray-300">
          <Clock className="w-3 h-3" />
          {fmt(note.updatedAt)}
          {note.role !== "owner" && (
            <span className="truncate text-sky-600">
              · {note.ownerPerson?.name || note.ownerPerson?.username || "someone"}
              {note.role === "viewer" && ", read only"}
            </span>
          )}
          {unsavedIds.has(note.id) && <span className="ml-auto text-amber-600">Unsaved changes</span>}
        </div>
      </div>
    ));
  return (
    <>
      {rows(own)}
      {withMe.length > 0 && (
        <>
          <h2 className="px-4 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Shared with me</h2>
          {rows(withMe)}
        </>
      )}
    </>
  );
});

interface UnsavedNewListProps {
  drafts: Draft[];
  selectedKey: string;
  onOpen: (key: string) => void;
  onRemove: (key: string) => void;
}

// New entries with something written in them that haven't been saved yet, above the notes.
function UnsavedNewList({ drafts, selectedKey, onOpen, onRemove }: UnsavedNewListProps) {
  return drafts.map((d) => (
    <div
      key={d.key}
      onClick={() => onOpen(d.key)}
      className={`group p-4 border-b border-gray-100 cursor-pointer transition-colors
      ${selectedKey === d.key ? "bg-indigo-50 border-l-2 border-l-indigo-500" : "hover:bg-gray-50"}`}
    >
      <div className="flex justify-between items-start gap-2 mb-1">
        <h3 className="font-medium text-sm text-gray-800 truncate leading-snug">{d.title.trim() || "Untitled"}</h3>
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirm("Throw away this new entry? It has never been saved.")) onRemove(d.key);
          }}
          title="Throw away this new entry"
          className="text-gray-200 hover:text-red-400 transition-colors shrink-0
                   md:opacity-0 md:group-hover:opacity-100"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <p className="text-xs text-gray-400 truncate mb-2 leading-snug">{d.content.slice(0, 160) || "No content"}</p>
      <div className="text-xs text-amber-600">New entry, not saved yet</div>
    </div>
  ));
}
