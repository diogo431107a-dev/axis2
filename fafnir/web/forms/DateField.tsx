import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { localDate } from "../format.ts";

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

function addDays(date: string, n: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function addMonths(month: string, n: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${pad(Math.floor(total / 12), 4)}-${pad((total % 12) + 1)}`;
}

/** The weeks a month shows, 7 dates each, Monday first. */
export function monthWeeks(month: string): string[][] {
  const first = `${month}-01`;
  const weeks: string[][] = [];
  for (let monday = addDays(first, -((utc(first).getUTCDay() + 6) % 7)); monday.slice(0, 7) <= month;) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
    monday = addDays(monday, 7);
  }
  return weeks;
}

/** "2026-10-13", "20261013" or "2026-1-3" → "2026-10-13"; null if it isn't a real day. */
export function parseDate(text: string): string | null {
  const m = /^(\d{4})-?(\d{1,2})-?(\d{1,2})$/.exec(text.trim());
  if (!m) return null;
  const date = `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
  const d = utc(date);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date ? date : null;
}

const HEAD = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

interface DateFieldProps {
  value: string;
  onChange: (date: string) => void;
  /** For screen readers, when no <label> around the field names it. */
  label?: string;
}

/**
 * A date as YYYY-MM-DD: typed (20261013 works too), or picked from a small month, Monday first. Not
 * <input type="date">, which shows dates the way the browser's language writes them.
 */
export function DateField({ value, onChange, label }: DateFieldProps) {
  const [text, setText] = useState(value);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [month, setMonth] = useState(value.slice(0, 7));
  const box = useRef<HTMLSpanElement>(null);
  const bad = parseDate(text) === null;
  const today = localDate();

  useEffect(() => setText(value), [value]);

  // A click elsewhere, Escape or scrolling closes the month. Escape doesn't reach the dialog.
  useEffect(() => {
    if (!at) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setAt(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setAt(null);
    };
    const onScroll = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setAt(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [at]);

  const open = () => {
    if (at) return setAt(null);
    const r = box.current!.getBoundingClientRect();
    setMonth((parseDate(text) ?? value).slice(0, 7));
    // The month is 252 px wide and about 240 px tall: keep it on the screen.
    setAt({
      left: Math.max(8, Math.min(r.left, window.innerWidth - 260)),
      top: r.bottom + 248 > window.innerHeight ? Math.max(8, r.top - 248) : r.bottom + 4,
    });
  };

  const pick = (date: string) => {
    onChange(date);
    setText(date);
    setAt(null);
  };

  return (
    <span ref={box} className="date-field">
      <input
        aria-label={label}
        aria-invalid={bad}
        inputMode="numeric"
        placeholder="YYYY-MM-DD"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          // Taken at once only when complete; anything else on leaving the field.
          if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value.trim())) {
            const date = parseDate(e.target.value);
            if (date) onChange(date);
          }
        }}
        onBlur={() => {
          const date = parseDate(text);
          if (date) onChange(date);
          setText(date ?? value);
        }}
      />
      <button
        type="button"
        className="icon-btn"
        aria-label={`Pick the ${label?.toLowerCase() ?? "date"}`}
        aria-expanded={at !== null}
        onClick={(e) => {
          e.preventDefault();
          open();
        }}
      >
        <CalendarDays aria-hidden size={18} />
      </button>
      {at && (
        <span className="mini-month" role="group" aria-label={`Pick the ${label?.toLowerCase() ?? "date"}`} style={at}>
          <span className="mm-head">
            <button
              type="button"
              className="icon-btn"
              aria-label="Previous month"
              onClick={(e) => {
                e.preventDefault();
                setMonth(addMonths(month, -1));
              }}
            >
              <ChevronLeft aria-hidden size={16} />
            </button>
            <b>{month}</b>
            <button
              type="button"
              className="icon-btn"
              aria-label="Next month"
              onClick={(e) => {
                e.preventDefault();
                setMonth(addMonths(month, 1));
              }}
            >
              <ChevronRight aria-hidden size={16} />
            </button>
          </span>
          <span className="mm-grid">
            {HEAD.map((d) => (
              <span key={d} className="mm-day-name">
                {d}
              </span>
            ))}
            {monthWeeks(month)
              .flat()
              .map((date) => (
                <button
                  key={date}
                  type="button"
                  title={date}
                  className={`mm-day${date.slice(0, 7) !== month ? " outside" : ""}${date === today ? " today" : ""}${
                    date === value ? " picked" : ""
                  }`}
                  onClick={(e) => {
                    e.preventDefault();
                    pick(date);
                  }}
                >
                  {Number(date.slice(8))}
                </button>
              ))}
          </span>
        </span>
      )}
    </span>
  );
}
