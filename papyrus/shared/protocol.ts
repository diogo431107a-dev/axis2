// The API's wire format: what the server sends and accepts, and the limits it enforces.
// Uses no Node or DOM APIs, so both the server and the page import it.

import type { SmartTag } from "./smart.ts";

/** Sent with every request: the user the page belongs to. The API answers 409 if someone else is signed in. */
export const USER_HEADER = "X-Papyrus-User";

export const LIMITS = {
  pageChars: 200_000,
  journalNameChars: 100,
  /** journals per user, recycle bin included */
  journals: 100,
  templateNameChars: 100,
  templateChars: 20_000,
  templates: 200,
  prompts: 1000,
  promptChars: 500,
  tagChars: 100,
  tagsPerPage: 200,
  queryChars: 500,
  /** results of one search; the answer says if there were more */
  searchResults: 200,
  /** days in one GET /api/days */
  dayRange: 400,
  /** pages in one import */
  importPages: 100_000,
} as const;

/** How long a deleted journal stays in the recycle bin. */
export const BIN_DAYS = 30;

/** The colours a journal can have. The page maps each to fixed Tailwind classes. */
export const COLORS = ["amber", "rose", "emerald", "sky", "violet", "teal", "orange", "stone"] as const;
export type Color = (typeof COLORS)[number];

export type Mood = 1 | 2 | 3 | 4 | 5;
export const MOOD_NAMES: Record<Mood, string> = { 1: "Awful", 2: "Bad", 3: "Okay", 4: "Good", 5: "Great" };
export const MOOD_EMOJI: Record<Mood, string> = { 1: "😢", 2: "🙁", 3: "😐", 4: "🙂", 5: "😄" };
/** What each mood means, for the tooltip on its emoji. */
export const MOOD_HINTS: Record<Mood, string> = {
  1: "A really hard day.",
  2: "More went wrong than right.",
  3: "An ordinary day, neither good nor bad.",
  4: "More went right than wrong.",
  5: "One of the best days.",
};

export interface Journal {
  id: string;
  name: string;
  color: Color;
  /** the template offered first on an empty page */
  templateId: string | null;
  /** pages written in it */
  pages: number;
  createdAt: string;
  updatedAt: string;
  /** set while the journal is in the recycle bin */
  deletedAt: string | null;
}

/** POST /api/journals */
export interface JournalCreate {
  name: string;
  color?: Color;
}

/** PATCH /api/journals/:id: only the fields present change. */
export interface JournalPatch {
  name?: string;
  color?: Color;
  templateId?: string | null;
}

/**
 * One day's page. A day nobody wrote in has rev 0, empty text and no mood; a page is never stored
 * empty (no text and no mood), so emptying one deletes it.
 */
export interface Page {
  journalId: string;
  date: string;
  text: string;
  mood: Mood | null;
  tags: string[];
  words: number;
  /** changes with every save (from one counter for the whole database); 0 = no page */
  rev: number;
  updatedAt: string | null;
}

/** PUT /api/pages/:journalId/:date */
export interface PageWrite {
  text: string;
  mood: Mood | null;
  /** the rev the page edited (0: no page yet). 409 { code: "conflict", page } if it changed since. */
  rev: number;
}

/** PUT /api/pages/:journalId/:date answers this, without the text. rev 0: the page is empty now, so it isn't stored. */
export interface PageSaved {
  rev: number;
  words: number;
  tags: string[];
  updatedAt: string | null;
}

/** A page as calendars list it (GET /api/days), and "On this day" (GET /api/on-this-day). */
export interface DaySummary {
  journalId: string;
  date: string;
  mood: Mood | null;
  words: number;
  tags: string[];
  /** the start of the text, on one line */
  preview: string;
}

/** GET /api/pages/:journalId/:date/neighbours: the written days around one, for turning pages. */
export interface PageNeighbours {
  previous: DaySummary | null;
  next: DaySummary | null;
  /** how many of the journal's pages come before this day, and how many it has */
  before: number;
  total: number;
}

/** GET /api/streak */
export interface Streak {
  /** days in a row with a page, ending today or yesterday; 0 if neither has one */
  days: number;
}

export interface TagCount {
  tag: string;
  count: number;
}

/** GET /api/smart-tags: how many pages have each smart tag (see smart.ts). "few-tags" counts pages without any too. */
export type SmartCounts = Record<SmartTag, number> & { incomplete: number };

/** GET /api/search */
export interface SearchAnswer {
  hits: SearchHit[];
  /** there were more than LIMITS.searchResults */
  more: boolean;
}

export interface SearchHit {
  journalId: string;
  date: string;
  mood: Mood | null;
  tags: string[];
  /** part of the text around the first match, on one line */
  snippet: string;
  /** [start, end) of each match in the snippet */
  marks: [number, number][];
}

export interface Template {
  id: string;
  name: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

/** POST /api/templates; PATCH takes any of the two. */
export interface TemplateFields {
  name: string;
  text: string;
}

export interface Settings {
  /** the user's own writing prompts; null = the built-in ones */
  prompts: string[] | null;
}

export type ErrorCode = "invalid" | "not-found" | "conflict" | "exists" | "too-many" | "not-in-bin" | "other-user";

/** Every error answer: a sentence for people and, for the ones a page reacts to, a code. */
export interface ApiError {
  error: string;
  code?: ErrorCode;
  /** with "conflict": the page as it is now */
  page?: Page;
}

/** GET /api/data (Your data): every journal (recycle bin left out), the templates and settings. */
export interface DataFile {
  format: string;
  version: number;
  exportedAt: string;
  settings: Settings;
  templates: DataTemplate[];
  journals: DataJournal[];
}

export interface DataTemplate extends TemplateFields {
  id: string;
}

export interface DataJournal {
  id: string;
  name: string;
  color: Color;
  /** id of its default template (a script may give its name), or null */
  template: string | null;
  pages: DataPage[];
}

/** A day's page: the date is what identifies it in its journal. */
export interface DataPage {
  date: string;
  text: string;
  mood: Mood | null;
  createdAt: string;
  updatedAt: string;
}
