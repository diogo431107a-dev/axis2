import { Flag } from "lucide-react";
import type { Mood } from "../../shared/protocol.ts";
import { SMART_TAGS, smartTagsOf } from "../../shared/smart.ts";

/** A small flag on an entry in a list or calendar, saying what it lacks. Nothing if it is complete. */
export function IncompleteFlag({ page }: { page: { mood: Mood | null; tags: readonly string[] } }) {
  const missing = smartTagsOf(page);
  if (missing.length === 0) return null;
  const label = `Incomplete: ${missing.map((s) => SMART_TAGS[s].name.toLowerCase()).join(", ")}`;
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex text-amber-700">
      <Flag className="h-3 w-3" aria-hidden />
    </span>
  );
}
