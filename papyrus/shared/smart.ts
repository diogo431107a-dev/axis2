// Smart tags: what Papyrus itself notices is missing from a page. Nobody types them and they aren't
// stored: they follow from the page's mood and #tags. A page with any of them is incomplete.
import type { Mood } from "./protocol.ts";

/** A complete page has at least this many #tags. */
export const ENOUGH_TAGS = 3;

export type SmartTag = "no-mood" | "no-tags" | "few-tags";

/** What each is called, and the search that finds its pages. */
export const SMART_TAGS: Record<SmartTag, { name: string; query: string; hint: string }> = {
  "no-mood": { name: "No mood", query: "mood:none", hint: "No mood was chosen" },
  "no-tags": { name: "No tags", query: "tags:0", hint: "There is no #tag in the text" },
  "few-tags": {
    name: `Under ${ENOUGH_TAGS} tags`,
    query: `tags:<${ENOUGH_TAGS}`,
    hint: `Fewer than ${ENOUGH_TAGS} #tags in the text`,
  },
};

/** The search for every incomplete page. */
export const INCOMPLETE_QUERY = "is:incomplete";

/** A written page's smart tags. One without any #tag says "No tags" only, not "Under 3 tags" as well. */
export function smartTagsOf(page: { mood: Mood | null; tags: readonly string[] }): SmartTag[] {
  const smart: SmartTag[] = [];
  if (page.mood === null) smart.push("no-mood");
  if (page.tags.length === 0) smart.push("no-tags");
  else if (page.tags.length < ENOUGH_TAGS) smart.push("few-tags");
  return smart;
}
