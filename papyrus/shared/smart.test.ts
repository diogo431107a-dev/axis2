import { expect, it } from "vitest";
import { parseQuery } from "./query.ts";
import { INCOMPLETE_QUERY, SMART_TAGS, smartTagsOf } from "./smart.ts";

it("says what a page lacks: a mood, any tag, or a third one", () => {
  expect(smartTagsOf({ mood: null, tags: [] })).toEqual(["no-mood", "no-tags"]);
  expect(smartTagsOf({ mood: 3, tags: ["a", "b"] })).toEqual(["few-tags"]);
  expect(smartTagsOf({ mood: 3, tags: ["a", "b", "c"] })).toEqual([]);
});

it("has a search for each that the search language knows", () => {
  for (const q of [INCOMPLETE_QUERY, ...Object.values(SMART_TAGS).map((s) => s.query)]) {
    expect(parseQuery(q)[0]!.kind).not.toBe("word");
  }
});
