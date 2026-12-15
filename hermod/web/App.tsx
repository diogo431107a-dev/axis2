import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Clock, Mail, Menu, Plus, RotateCcw, Send, Trash2, TriangleAlert, UserRound, X } from "lucide-react";
import { SignedOutError, apiFetch, fetchMe, goToSignIn, signInUrl, type Me } from "@axis2/heimdall-client/browser";
import { addMonthsToDate, dayLabel, daysBetween, isDate, localDateTime } from "../shared/dates.ts";
import { AboutButton } from "./About.tsx";
import { YourDataButton } from "./YourData.tsx";
import { DateField } from "./inputs/DateField.tsx";
import { dangerButton, primaryButton, secondaryButton } from "./ui.ts";

type Status = "scheduled" | "sending" | "sent";

/** A letter as the list shows it (GET /api/letters). */
interface LetterSummary {
  id: string;
  subject: string;
  /** The start of the body. The list doesn't get all of it. */
  preview: string;
  deliverOn: string;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  status: Status;
  /** Sending failed; Hermod tries again then. */
  retryAt: string | null;
}

/** A whole letter, as GET /api/letters/:id, POST and PUT answer. */
interface Letter extends LetterSummary {
  body: string;
}

/** Today's delivery window, by the server's clock (GET /api/rules). */
interface Rules {
  today: string;
  earliest: string;
  suggested: string;
  latest: string;
  sendTime: string;
  timeZone: string;
  limits: { subjectChars: number; bodyChars: number; scheduled: number };
}

/** What the editor holds: a new letter (id null) or a waiting one. */
interface Draft {
  id: string | null;
  subject: string;
  body: string;
  deliverOn: string;
  /** The delivery date it was saved with; it may stay even once it is less than a month away. */
  savedDeliverOn: string | null;
  /** The saved version this draft started from; the server refuses to save over a newer one. */
  updatedAt: string | null;
  dirty: boolean;
}

const API = "/api/letters";

const newDraft = (rules: Rules): Draft => ({
  id: null,
  subject: "",
  body: "",
  deliverOn: rules.suggested,
  savedDeliverOn: null,
  updatedAt: null,
  dirty: false,
});

const draftOf = (letter: Letter): Draft => ({
  id: letter.id,
  subject: letter.subject,
  body: letter.body,
  deliverOn: letter.deliverOn,
  savedDeliverOn: letter.deliverOn,
  updatedAt: letter.updatedAt,
  dirty: false,
});

function summaryOf({ body: _body, ...summary }: Letter): LetterSummary {
  return summary;
}

// apiFetch throws an Error holding the response body, which is JSON for the API's own errors.
function errorBody(e: unknown): { error?: string; letter?: Letter } | null {
  if (!(e instanceof Error)) return null;
  try {
    return JSON.parse(e.message) as { error?: string; letter?: Letter };
  } catch {
    return null;
  }
}

/** A time saved by the server, on this device's clock: "2027-06-15 09:00". */
const fmt = (iso: string) => localDateTime(new Date(iso));

/** "in 182 days", "tomorrow", "today". */
function fromToday(today: string, date: string): string {
  const days = daysBetween(today, date);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1) return `in ${days.toLocaleString("en-US")} days`;
  return days === -1 ? "yesterday" : `${(-days).toLocaleString("en-US")} days ago`;
}

/** The shortcuts beside the date: months from today. */
const SHORTCUTS: { label: string; months: number }[] = [
  { label: "1 month", months: 1 },
  { label: "6 months", months: 6 },
  { label: "1 year", months: 12 },
  { label: "2 years", months: 24 },
  { label: "5 years", months: 60 },
  { label: "10 years", months: 120 },
];

const byDate = (a: LetterSummary, b: LetterSummary) =>
  a.deliverOn.localeCompare(b.deliverOn) || a.createdAt.localeCompare(b.createdAt);
const bySentDesc = (a: LetterSummary, b: LetterSummary) => (b.sentAt ?? "").localeCompare(a.sentAt ?? "");

export default function Hermod() {
  const [me, setMe] = useState<Me | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const [letters, setLetters] = useState<LetterSummary[]>([]);
  // The letter open on the right: a draft to edit, or a sent (or sending) letter to read.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reading, setReading] = useState<Letter | null>(null);
  const [loadError, setLoadError] = useState("");
  // Set when the session ends mid-use. Holds the sign-in URL; the draft is kept.
  const [signedOut, setSignedOut] = useState<string | null>(null);
  // Set when saving finds a newer version, saved from another tab; holds that version.
  const [conflict, setConflict] = useState<Letter | null>(null);
  // The last thing that went wrong, shown until the next action succeeds.
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  // On narrow screens the sidebar is a drawer over the editor.
  const [navOpen, setNavOpen] = useState(false);
  // The letter being opened. A later click makes its answer stale.
  const opening = useRef<string | null>(null);

  const handleError = useCallback((e: unknown) => {
    if (e instanceof SignedOutError) return setSignedOut(signInUrl(e.loginUrl));
    console.error(e);
    setProblem(errorBody(e)?.error ?? "Something went wrong. Try again in a moment.");
  }, []);

  useEffect(() => {
    Promise.all([fetchMe(), apiFetch<Rules>("/api/rules"), apiFetch<LetterSummary[]>(API)])
      .then(([user, r, list]) => {
        setRules(r);
        setLetters(list ?? []);
        setDraft(newDraft(r!));
        setMe(user);
      })
      .catch((e) => {
        if (e instanceof SignedOutError) goToSignIn(e);
        else setLoadError("Could not load your letters. Try again in a moment.");
      });
  }, []);

  // Letters go out while the page is open: the list and today's window are fetched again every
  // few minutes and whenever the page comes back into view.
  useEffect(() => {
    if (!me) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      Promise.all([apiFetch<Rules>("/api/rules"), apiFetch<LetterSummary[]>(API)])
        .then(([r, list]) => {
          if (r) setRules(r);
          setLetters(list ?? []);
        })
        .catch((e) => {
          if (e instanceof SignedOutError) setSignedOut(signInUrl(e.loginUrl));
        });
    };
    const timer = setInterval(refresh, 3 * 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [me]);

  // Unsaved changes: the browser asks before the page closes.
  const dirty = draft?.dirty ?? false;
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", onLeave);
    return () => removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  /** False if the editor has unsaved changes and the user wants to keep them. */
  function mayLeave(): boolean {
    return !draft?.dirty || confirm("Leave this letter? Your unsaved changes will be lost.");
  }

  function listSaved(letter: Letter) {
    const summary = summaryOf(letter);
    setLetters((prev) =>
      prev.some((l) => l.id === letter.id) ? prev.map((l) => (l.id === letter.id ? summary : l)) : [...prev, summary],
    );
  }

  /** Shows a letter: in the editor while it waits, read-only once its day has come. */
  function show(letter: Letter) {
    if (letter.status === "scheduled") {
      setDraft(draftOf(letter));
      setReading(null);
    } else {
      setReading(letter);
      setDraft(null);
    }
  }

  async function openLetter(id: string) {
    if (!mayLeave()) return;
    setNavOpen(false);
    setConflict(null);
    setProblem("");
    opening.current = id;
    try {
      const letter = await apiFetch<Letter>(`${API}/${id}`);
      if (opening.current !== id || !letter) return;
      listSaved(letter);
      show(letter);
    } catch (e) {
      if (opening.current === id) handleError(e);
    }
  }

  function newLetter() {
    if (!rules || !mayLeave()) return;
    opening.current = null;
    setNavOpen(false);
    setReading(null);
    setDraft(newDraft(rules));
    setConflict(null);
    setProblem("");
  }

  function patch(fields: Partial<Pick<Draft, "subject" | "body" | "deliverOn">>) {
    setDraft((d) => (d ? { ...d, ...fields, dirty: true } : d));
  }

  async function save(overwrite = false) {
    if (!draft) return;
    setSaving(true);
    try {
      const payload = { subject: draft.subject, body: draft.body, deliverOn: draft.deliverOn };
      const letter = draft.id
        ? await apiFetch<Letter>(`${API}/${draft.id}`, {
            method: "PUT",
            body: JSON.stringify(overwrite ? payload : { ...payload, baseUpdatedAt: draft.updatedAt }),
          })
        : await apiFetch<Letter>(API, { method: "POST", body: JSON.stringify(payload) });
      if (letter) {
        listSaved(letter);
        setDraft(draftOf(letter));
      }
      setConflict(null);
      setProblem("");
      setSignedOut(null);
    } catch (e) {
      const body = errorBody(e);
      if (body?.letter) {
        listSaved(body.letter);
        if (body.letter.status === "scheduled") {
          setConflict(body.letter); // saved in another tab since this one opened it
        } else {
          // Its day came while it was open: it can only be read now.
          show(body.letter);
          setProblem(body.error ?? "This letter can't be changed any more.");
        }
      } else {
        handleError(e);
      }
    } finally {
      setSaving(false);
    }
  }

  async function remove(letter: { id: string; status: Status }) {
    const question =
      letter.status === "sent"
        ? "Delete your copy of this letter? The email you received stays in your inbox."
        : letter.status === "sending"
          ? "Cancel this letter? Its day has come, so it may already be on its way."
          : "Cancel this letter? It won't be sent, and can't be brought back.";
    if (!confirm(question)) return;
    try {
      await apiFetch(`${API}/${letter.id}`, { method: "DELETE" });
      setLetters((prev) => prev.filter((l) => l.id !== letter.id));
      if (draft?.id === letter.id || reading?.id === letter.id) {
        setReading(null);
        setDraft(rules ? newDraft(rules) : null);
      }
      setConflict(null);
      setProblem("");
    } catch (e) {
      handleError(e);
    }
  }

  async function revert() {
    if (!draft || !rules) return;
    if (!confirm(draft.id ? "Go back to the saved letter?" : "Throw away this letter?")) return;
    if (!draft.id) return setDraft(newDraft(rules));
    const id = draft.id;
    try {
      const letter = await apiFetch<Letter>(`${API}/${id}`);
      if (letter) {
        listSaved(letter);
        show(letter);
      }
      setConflict(null);
      setProblem("");
    } catch (e) {
      handleError(e);
    }
  }

  if (!me || !rules) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50 text-sm text-gray-400">
        {loadError || "Loading…"}
      </div>
    );
  }

  const waiting = letters.filter((l) => l.status !== "sent").sort(byDate);
  const sent = letters.filter((l) => l.status === "sent").sort(bySentDesc);
  const selectedId = draft?.id ?? reading?.id ?? null;
  const logo = "📯 Hermod";

  return (
    <div className="flex h-screen bg-gray-50">
      {navOpen && (
        <div className="fixed inset-0 z-30 bg-gray-900/30 md:hidden" onClick={() => setNavOpen(false)} aria-hidden />
      )}
      {/* ── Sidebar: a drawer on narrow screens ── */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-gray-200 bg-white transition-transform
          md:static md:z-auto md:shrink-0 md:translate-x-0 ${navOpen ? "translate-x-0 shadow-xl" : "-translate-x-full"}`}
      >
        <div className="border-b border-gray-200 p-4">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h1 className="text-xl font-bold tracking-tight text-gray-800">
              <AboutButton className="-mx-1 px-1">{logo}</AboutButton>
            </h1>
            <div className="flex min-w-0 items-center gap-2">
              <a
                href={me.accountUrl}
                title={`Signed in as ${me.username}${me.tierLabel ? `, ${me.tierLabel}` : ""}. Manage your account.`}
                className="flex items-center gap-1 truncate text-xs text-gray-400 transition-colors hover:text-teal-700"
              >
                <UserRound className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{me.name}</span>
                {me.tierLabel && <span className="shrink-0 text-gray-300">· {me.tierLabel}</span>}
              </a>
              <button
                type="button"
                aria-label="Close the menu"
                onClick={() => setNavOpen(false)}
                className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 md:hidden"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <button type="button" onClick={newLetter} className={`${primaryButton} w-full`}>
            <Plus className="h-4 w-4" />
            New letter
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <SectionHeading>Waiting</SectionHeading>
          {waiting.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-gray-400">No letters waiting.</p>
          ) : (
            waiting.map((l) => (
              <LetterItem key={l.id} letter={l} selected={l.id === selectedId} onOpen={openLetter}>
                <Clock className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {dayLabel(l.deliverOn)}
                  {l.status === "scheduled" && (
                    <span className="text-gray-300"> · {fromToday(rules.today, l.deliverOn)}</span>
                  )}
                </span>
                {l.status === "sending" && (
                  <span className={`ml-auto shrink-0 ${l.retryAt ? "text-amber-600" : "text-teal-700"}`}>
                    {l.retryAt ? "Retrying" : "Sending"}
                  </span>
                )}
              </LetterItem>
            ))
          )}
          <SectionHeading>Sent</SectionHeading>
          {sent.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-gray-400">No letters sent yet.</p>
          ) : (
            sent.map((l) => (
              <LetterItem key={l.id} letter={l} selected={l.id === selectedId} onOpen={openLetter}>
                <Send className="h-3 w-3 shrink-0" />
                <span className="truncate">Sent {fmt(l.sentAt!)}</span>
              </LetterItem>
            ))
          )}
        </div>
        <div className="border-t border-gray-200 p-2">
          <YourDataButton />
        </div>
      </aside>

      {/* ── The letter ── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-2 md:hidden">
          <button
            type="button"
            aria-label="Menu"
            onClick={() => setNavOpen(true)}
            className="rounded-lg p-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700"
          >
            <Menu className="h-5 w-5" />
          </button>
          <AboutButton className="px-1 font-bold tracking-tight text-gray-800">{logo}</AboutButton>
        </div>
        {signedOut && (
          <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 md:px-10">
            Your session has ended, so nothing can be saved right now. Your letter is still here.{" "}
            <a href={signedOut} target="_blank" rel="noopener" className="font-medium underline">
              Sign in again
            </a>{" "}
            (opens a new tab), then come back here and save.
          </div>
        )}
        {conflict && (
          <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 md:px-10">
            This letter was changed in another tab or on another device after you opened it.{" "}
            <button
              type="button"
              onClick={() => {
                show(conflict);
                setConflict(null);
              }}
              className="font-medium underline"
            >
              Load that version
            </button>{" "}
            (drops your changes) or{" "}
            <button type="button" onClick={() => void save(true)} className="font-medium underline">
              keep yours
            </button>{" "}
            (replaces it).
          </div>
        )}
        {problem && (
          <div role="alert" className="border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 md:px-10">
            {problem}
          </div>
        )}

        {reading ? (
          <ReadLetter letter={reading} onRemove={() => void remove(reading)} />
        ) : draft ? (
          <Editor
            draft={draft}
            rules={rules}
            accountUrl={me.accountUrl}
            saving={saving}
            onPatch={patch}
            onSave={() => void save()}
            onRevert={() => void revert()}
            onRemove={() => draft.id && void remove({ id: draft.id, status: "scheduled" })}
          />
        ) : null}
      </div>
    </div>
  );
}

function SectionHeading({ children }: { children: string }) {
  return <h2 className="px-4 pt-4 pb-2 text-xs font-semibold tracking-wide text-gray-400 uppercase">{children}</h2>;
}

function LetterItem({
  letter,
  selected,
  onOpen,
  children,
}: {
  letter: LetterSummary;
  selected: boolean;
  onOpen: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(letter.id)}
      className={`block w-full border-b border-gray-100 px-4 py-3 text-left transition-colors ${
        selected ? "border-l-2 border-l-teal-600 bg-teal-50" : "hover:bg-gray-50"
      }`}
    >
      <span className="block truncate text-sm font-medium text-gray-800">{letter.subject.trim() || "Untitled"}</span>
      <span className="mb-1 block truncate text-xs text-gray-400">{letter.preview || "No text"}</span>
      <span className="flex items-center gap-1 text-xs text-gray-400 tabular-nums">{children}</span>
    </button>
  );
}

interface EditorProps {
  draft: Draft;
  rules: Rules;
  accountUrl: string;
  saving: boolean;
  onPatch: (fields: Partial<Pick<Draft, "subject" | "body" | "deliverOn">>) => void;
  onSave: () => void;
  onRevert: () => void;
  onRemove: () => void;
}

function Editor({ draft, rules, accountUrl, saving, onPatch, onSave, onRevert, onRemove }: EditorProps) {
  // The date it already has may stay; a new one must be within today's window.
  const keepsDate = draft.savedDeliverOn !== null && draft.deliverOn === draft.savedDeliverOn;
  const dateProblem =
    !isDate(draft.deliverOn) || keepsDate
      ? null
      : draft.deliverOn < rules.earliest
        ? `The earliest delivery date is ${rules.earliest}, a month from today.`
        : draft.deliverOn > rules.latest
          ? `The latest delivery date is ${rules.latest}, ten years from today.`
          : null;
  const empty = !draft.subject.trim() && !draft.body.trim();
  const tooLong = draft.body.length > rules.limits.bodyChars;

  return (
    <>
      <div className="border-b border-gray-200 bg-white px-4 pt-6 pb-4 md:px-10">
        <p className="mb-3 flex items-center gap-1.5 text-xs text-gray-400">
          <Mail className="h-3.5 w-3.5" />
          To the email address of{" "}
          <a href={accountUrl} className="underline hover:text-teal-700">
            your account
          </a>
          , as it is on the day it goes out.
        </p>
        <input
          type="text"
          placeholder="Subject"
          aria-label="Subject"
          maxLength={rules.limits.subjectChars}
          value={draft.subject}
          onChange={(e) => onPatch({ subject: e.target.value })}
          className="w-full border-none bg-transparent text-3xl font-bold text-gray-800 placeholder-gray-200 outline-none"
        />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label htmlFor="deliver-on" className="text-sm text-gray-600">
            Deliver on
          </label>
          <DateField
            id="deliver-on"
            label="Delivery date"
            value={draft.deliverOn}
            onChange={(deliverOn) => onPatch({ deliverOn })}
            today={rules.today}
            min={rules.earliest}
            max={rules.latest}
          />
          <div className="flex flex-wrap gap-1">
            {SHORTCUTS.map((s) => {
              const date = addMonthsToDate(rules.today, s.months);
              return (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => onPatch({ deliverOn: date })}
                  className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                    draft.deliverOn === date
                      ? "border-teal-600 bg-teal-50 text-teal-800"
                      : "border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-700"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className={`mt-2 text-xs ${dateProblem ? "text-red-600" : "text-gray-400"}`}>
          {dateProblem ??
            (isDate(draft.deliverOn)
              ? `Hermod emails it at ${rules.sendTime} (${rules.timeZone}) on ${dayLabel(draft.deliverOn)}, ${fromToday(rules.today, draft.deliverOn)}.`
              : "Type the date as YYYY-MM-DD, or pick it.")}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto bg-white px-4 py-6 md:px-10">
        <textarea
          placeholder="Dear future me…"
          aria-label="Letter"
          value={draft.body}
          onChange={(e) => onPatch({ body: e.target.value })}
          className="h-full w-full resize-none border-none bg-transparent text-base leading-relaxed text-gray-700 placeholder-gray-200 outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-white px-4 py-3 md:px-6">
        <span className={`text-xs ${tooLong ? "text-red-600" : "text-gray-400"}`}>
          {tooLong
            ? `Too long: at most ${rules.limits.bodyChars.toLocaleString("en-US")} characters.`
            : draft.dirty
              ? draft.id
                ? "Unsaved changes"
                : "Not scheduled yet"
              : draft.id
                ? `Waiting. Saved ${fmt(draft.updatedAt!)}`
                : "New letter"}
        </span>
        <div className="flex items-center gap-2">
          {draft.id && !draft.dirty && (
            <button type="button" onClick={onRemove} className={dangerButton}>
              <Trash2 className="h-4 w-4" />
              Cancel letter
            </button>
          )}
          {draft.dirty && (
            <button type="button" onClick={onRevert} className={secondaryButton}>
              <RotateCcw className="h-4 w-4" />
              {draft.id ? "Revert" : "Discard"}
            </button>
          )}
          <button
            type="button"
            onClick={onSave}
            disabled={
              saving || empty || tooLong || !!dateProblem || !isDate(draft.deliverOn) || (!draft.dirty && !!draft.id)
            }
            className={primaryButton}
          >
            <Send className="h-4 w-4" />
            {draft.id ? "Save changes" : "Schedule letter"}
          </button>
        </div>
      </div>
    </>
  );
}

/** A letter whose day has come: sent, or on its way. Read-only. */
function ReadLetter({ letter, onRemove }: { letter: Letter; onRemove: () => void }) {
  return (
    <>
      <div className="border-b border-gray-200 bg-white px-4 pt-6 pb-4 md:px-10">
        <h2 className="text-3xl font-bold break-words text-gray-800">{letter.subject.trim() || "Untitled"}</h2>
        <p className="mt-3 text-sm text-gray-500 tabular-nums">
          Written {fmt(letter.createdAt)} for {dayLabel(letter.deliverOn)}.
        </p>
        {letter.status === "sent" ? (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-teal-700 tabular-nums">
            <Send className="h-4 w-4" />
            Sent {fmt(letter.sentAt!)}. This is your copy.
          </p>
        ) : letter.retryAt ? (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-amber-700 tabular-nums">
            <TriangleAlert className="h-4 w-4" />
            It couldn&apos;t be sent yet. Hermod tries again at {fmt(letter.retryAt)}, and keeps trying.
          </p>
        ) : (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-teal-700">
            <Send className="h-4 w-4" />
            Its day has come: it is being sent.
          </p>
        )}
      </div>
      <div className="flex-1 overflow-y-auto bg-white px-4 py-6 md:px-10">
        <p className="text-base leading-relaxed whitespace-pre-wrap text-gray-700">{letter.body}</p>
      </div>
      <div className="flex justify-end border-t border-gray-200 bg-white px-4 py-3 md:px-6">
        <button type="button" onClick={onRemove} className={dangerButton}>
          <Trash2 className="h-4 w-4" />
          {letter.status === "sent" ? "Delete this copy" : "Cancel letter"}
        </button>
      </div>
    </>
  );
}
