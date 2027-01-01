import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Eye, Flag, Pencil } from "lucide-react";
import { addDays } from "../../shared/dates.ts";
import type { Journal, PageNeighbours, Template } from "../../shared/protocol.ts";
import { SMART_TAGS, smartTagsOf } from "../../shared/smart.ts";
import { tagsOf } from "../../shared/tags.ts";
import { countWords } from "../../shared/words.ts";
import { api, query } from "../api.ts";
import { MiniCalendar } from "../calendar/MiniCalendar.tsx";
import { JOURNAL_COLORS } from "../colors.ts";
import { longDate, nearDay, savedAt } from "../format.ts";
import { go } from "../nav.ts";
import { pageKey, type DayState, type PageSync } from "../pages/sync.ts";
import { iconButton, secondaryButton } from "../ui/buttons.ts";
import { MoodExplained } from "./MoodFace.tsx";
import { MoodPicker } from "./MoodPicker.tsx";
import { OnThisDay } from "./OnThisDay.tsx";
import { PageText } from "./PageText.tsx";
import { PageTurner } from "./PageTurner.tsx";
import { PromptCard } from "./PromptCard.tsx";

interface DayViewProps {
  sync: PageSync;
  journal: Journal;
  journals: Journal[];
  date: string;
  /** reading the page, its Markdown shown, rather than writing it */
  view: boolean;
  today: string;
  templates: Template[];
  prompts: readonly string[];
  revision: number;
  onError: (err: unknown) => void;
}

/** One journal's page for one day: the date, the mood, the text, and earlier years' pages. */
export function DayView({
  sync,
  journal,
  journals,
  date,
  view,
  today,
  templates,
  prompts,
  revision,
  onError,
}: DayViewProps) {
  const key = pageKey(journal.id, date);
  const editor = useRef<HTMLTextAreaElement>(null);
  const pickerBox = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState(false);

  // The day picker closes on a click anywhere else, and when the day changes.
  useEffect(() => {
    if (!picking) return;
    const onDown = (e: MouseEvent) => {
      if (!pickerBox.current?.contains(e.target as Node)) setPicking(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [picking]);
  useEffect(() => setPicking(false), [date, journal.id]);

  useEffect(() => {
    const opened = sync.open(journal.id, date);
    return () => sync.close(opened);
  }, [sync, journal.id, date]);

  const state = useSyncExternalStore(sync.subscribe, () => sync.day(key));
  const text = state?.text ?? "";
  const loaded = state?.loaded ?? false;

  // The textarea grows with the text, so the page scrolls as one.
  useLayoutEffect(() => {
    const el = editor.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text, loaded, view]);

  // On a wide screen the caret waits in the text, at its end. (On a phone it would open the keyboard.)
  useEffect(() => {
    if (!loaded || !window.matchMedia("(min-width: 768px)").matches) return;
    const el = editor.current;
    if (!el || document.activeElement?.closest("dialog, input, textarea, select")) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [loaded, key, view]);

  // What was typed is saved before it is read.
  useEffect(() => {
    if (view) sync.flush(key);
  }, [view, sync, key]);

  const words = useMemo(() => countWords(text), [text]);
  const tags = useMemo(() => tagsOf(text), [text]);
  // In the view mode, pages turn to the nearest written day: blank ones are skipped.
  const [around, setAround] = useState<(PageNeighbours & { key: string }) | null>(null);
  useEffect(() => {
    if (!view) return;
    let stale = false;
    api<PageNeighbours>(`/api/pages/${journal.id}/${date}/neighbours${query({ today })}`).then(
      (found) => !stale && setAround({ ...found, key }),
      (err: unknown) => !stale && onError(err),
    );
    return () => {
      stale = true;
    };
  }, [view, key, journal.id, date, today, revision, onError]);
  const neighbours = view && around?.key === key ? around : null;
  const earlier = view ? neighbours?.previous?.date : addDays(date, -1);
  const later = view ? neighbours?.next?.date : date < today ? addDays(date, 1) : undefined;

  useEffect(() => {
    if (!view) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog, [contenteditable]")) return;
      const day = e.key === "ArrowLeft" ? earlier : e.key === "ArrowRight" ? later : undefined;
      if (day) go({ kind: "day", journalId: journal.id, date: day, view });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, earlier, later, journal.id]);

  // A turned page is read from its top.
  const article = useRef<HTMLElement>(null);
  useEffect(() => {
    if (view) article.current?.closest("main")?.scrollTo(0, 0);
  }, [view, key]);

  const mood = state?.mood ?? null;
  const written = loaded && (text.trim() !== "" || mood !== null);
  const missing = written ? smartTagsOf({ mood, tags }) : [];
  const near = nearDay(date, today);
  const own = templates.filter((t) => t.id === journal.templateId);
  const offered = [...own, ...templates.filter((t) => t.id !== journal.templateId)];

  // A prompt or template, into a page that is still empty.
  const insert = (start: string, caret = start.length) => {
    sync.edit(key, { text: start });
    requestAnimationFrame(() => {
      const el = editor.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const goTo = (day: string) => go({ kind: "day", journalId: journal.id, date: day, view });

  return (
    <article ref={article} className="mx-auto w-full max-w-3xl px-4 pt-6 pb-24 sm:px-8 sm:pt-10">
      <header className="mb-5">
        <div className="mb-1 flex items-center gap-1">
          <span className="flex min-w-0 flex-1 items-center gap-2 text-xs text-stone-500">
            <span className={`h-2 w-2 shrink-0 rounded-full ${JOURNAL_COLORS[journal.color].dot}`} aria-hidden />
            <span className="truncate">{journal.name}</span>
            {neighbours && written && (
              <span className="shrink-0 text-stone-400">
                <span className="hidden sm:inline">entry </span>
                {neighbours.before + 1} of {Math.max(neighbours.total, neighbours.before + 1)}
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={() => go({ kind: "day", journalId: journal.id, date, view: !view })}
            title={view ? "Write on this page (V)" : "Read this page (V)"}
            className="mr-1 inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs text-stone-700 hover:border-stone-300 hover:bg-stone-50"
          >
            {view ? <Pencil className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}
            {view ? "Write" : "View"}
          </button>
          {date !== today && (
            <button
              type="button"
              onClick={() => go({ kind: "day", journalId: journal.id, date: today })}
              title={view ? "Write today's page (T)" : "Today (T)"}
              className="mr-1 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs text-stone-700 hover:border-stone-300 hover:bg-stone-50"
            >
              Today
            </button>
          )}
          <button
            type="button"
            className={iconButton}
            aria-label={view ? "Previous entry (←)" : "Previous day (←)"}
            title={view ? "Previous entry (←)" : "Previous day (←)"}
            disabled={!earlier}
            onClick={() => earlier && goTo(earlier)}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label={view ? "Next entry (→)" : "Next day (→)"}
            title={view ? "Next entry (→)" : "Next day (→)"}
            disabled={!later}
            onClick={() => later && goTo(later)}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <div ref={pickerBox} className="relative">
            <button
              type="button"
              className={iconButton}
              aria-label="Choose a day"
              aria-expanded={picking}
              title="Choose a day"
              onClick={() => setPicking((p) => !p)}
            >
              <CalendarDays className="h-5 w-5" />
            </button>
            {picking && (
              <div
                className="absolute top-full right-0 z-20 mt-1 w-64 rounded-lg border border-stone-200 bg-white py-2 shadow-lg"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setPicking(false);
                  }
                }}
              >
                <MiniCalendar
                  journalId={journal.id}
                  date={date}
                  view={view}
                  today={today}
                  revision={revision}
                  onPick={() => setPicking(false)}
                  onError={onError}
                />
              </div>
            )}
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-x-3">
          <h1 className="font-serif text-2xl text-stone-900 sm:text-3xl">
            {longDate(date)}
            {near && <span className="ml-3 align-middle text-sm font-normal text-amber-700">{near}</span>}
          </h1>
          {view && mood && <MoodExplained mood={mood} />}
        </div>
      </header>

      {!view && (
        <div className="mb-5">
          <MoodPicker mood={mood} disabled={!loaded} onChange={(m) => sync.edit(key, { mood: m })} />
        </div>
      )}

      {state?.theirs && <ConflictBanner state={state} onResolve={(choice) => sync.resolve(key, choice)} />}
      {state?.problem && (
        <p
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          This page can't be saved: {state.problem} Your text is kept in this browser.
        </p>
      )}

      {!view && loaded && text.trim() === "" && (
        <PromptCard key={date} date={date} prompts={prompts} templates={offered} onInsert={insert} />
      )}

      {view && text.trim() !== "" && <PageText text={text} />}
      {view && text.trim() === "" && (
        <p className="font-serif text-lg text-stone-400">
          {loaded ? (mood ? "No text, only a mood." : "Nothing written on this day.") : "Opening…"}
        </p>
      )}
      {!view && (
        <textarea
          ref={editor}
          value={text}
          readOnly={!loaded}
          onChange={(e) => sync.edit(key, { text: e.target.value })}
          onBlur={() => sync.flush(key)}
          placeholder={loaded ? "Write about your day…" : "Opening…"}
          aria-label={`Page for ${longDate(date)}`}
          rows={12}
          spellCheck
          className="block min-h-[50vh] w-full resize-none overflow-hidden border-0 bg-transparent p-0 font-serif text-lg
          leading-relaxed text-stone-800 placeholder-stone-300 focus:ring-0 focus:outline-none"
        />
      )}

      <footer className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-stone-200 pt-3 text-xs text-stone-500">
        <span>{words === 1 ? "1 word" : `${words} words`}</span>
        {tags.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => go({ kind: "search", q: `#${tag}`, journalId: null })}
                className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600 hover:bg-amber-100 hover:text-amber-900"
              >
                #{tag}
              </button>
            ))}
          </span>
        )}
        {missing.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-medium text-amber-800">
              <Flag className="h-3 w-3" aria-hidden /> Incomplete
            </span>
            {missing.map((s) => (
              <button
                key={s}
                type="button"
                title={`${SMART_TAGS[s].hint}. Click to find every page like this.`}
                onClick={() => go({ kind: "search", q: SMART_TAGS[s].query, journalId: null })}
                className="rounded-full border border-dashed border-amber-600/60 px-2 py-0.5 text-stone-600 hover:bg-amber-100 hover:text-amber-900"
              >
                {SMART_TAGS[s].name}
              </button>
            ))}
          </span>
        )}
        <span className="ml-auto">
          <PageStatus state={state} />
        </span>
      </footer>

      {neighbours && <PageTurner neighbours={neighbours} />}
      <OnThisDay date={date} journals={journals} revision={revision} onError={onError} />
    </article>
  );
}

function PageStatus({ state }: { state: DayState | undefined }) {
  if (!state?.loaded) return null;
  if (state.theirs || state.problem) return <span className="text-amber-700">Not saved yet</span>;
  if (state.saving || state.dirty) return <>Saving…</>;
  if (state.updatedAt) return <>Saved {savedAt(state.updatedAt)}</>;
  return null;
}

interface ConflictBannerProps {
  state: DayState;
  onResolve: (choice: "mine" | "theirs" | "both") => void;
}

/** The page was saved somewhere else while it was being written here. */
function ConflictBanner({ state, onResolve }: ConflictBannerProps) {
  return (
    <div role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        This page was changed in another tab or on another device while you were writing. Your text is safe; choose what
        to keep.
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-amber-800">See the other version</summary>
        <p className="mt-2 max-h-48 overflow-y-auto rounded border border-amber-200 bg-white p-3 font-serif whitespace-pre-wrap text-stone-700">
          {state.theirs?.text || <em className="text-stone-400">Empty</em>}
        </p>
      </details>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={secondaryButton} onClick={() => onResolve("mine")}>
          Keep mine
        </button>
        <button type="button" className={secondaryButton} onClick={() => onResolve("theirs")}>
          Use the other version
        </button>
        <button type="button" className={secondaryButton} onClick={() => onResolve("both")}>
          Keep both
        </button>
      </div>
    </div>
  );
}
