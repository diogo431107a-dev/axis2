import type { DaySummary, PageNeighbours } from "../../shared/protocol.ts";
import { MOOD_EMOJI, MOOD_NAMES } from "../../shared/protocol.ts";
import { longDate } from "../format.ts";
import { Link } from "../ui/Link.tsx";

/** The end of a page in the view mode: the entries before and after it, with how each starts. */
export function PageTurner({ neighbours }: { neighbours: PageNeighbours }) {
  const { previous, next } = neighbours;
  if (!previous && !next) return null;
  return (
    <nav aria-label="Other entries" className="mt-10 grid gap-2 sm:grid-cols-2">
      {previous && <Card page={previous} label="Previous" />}
      {next && <Card page={next} label="Next" />}
    </nav>
  );
}

function Card({ page, label }: { page: DaySummary; label: "Previous" | "Next" }) {
  return (
    <Link
      to={{ kind: "day", journalId: page.journalId, date: page.date, view: true }}
      className={`block min-w-0 rounded-lg border border-stone-200 bg-white px-4 py-3 hover:border-stone-300 hover:shadow-sm ${
        label === "Next" ? "sm:col-start-2 sm:text-right" : ""
      }`}
    >
      <span className="block text-xs text-stone-500">{label}</span>
      <span className="block text-sm font-medium text-stone-700">
        {page.mood && (
          <span role="img" aria-label={MOOD_NAMES[page.mood]}>
            {MOOD_EMOJI[page.mood]}{" "}
          </span>
        )}
        {longDate(page.date)}
      </span>
      <span className="block truncate font-serif text-sm text-stone-500">{page.preview || "No text"}</span>
    </Link>
  );
}
