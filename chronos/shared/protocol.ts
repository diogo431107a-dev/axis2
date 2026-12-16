// The API's wire format: what the server sends and accepts, and the limits it enforces.
// Uses no Node or DOM APIs, so both the server and the page import it.
//
// Times: a timed event starts and ends at instants, written in UTC as YYYY-MM-DDTHH:MM:SSZ. An
// all-day event starts and ends on dates, YYYY-MM-DD, with the end exclusive as in iCalendar (a
// one-day event on 2026-11-08 ends 2026-11-09); dates have no time zone, so they never move.

/** Sent with every request: the user the page belongs to. The API answers 409 if someone else is signed in. */
export const USER_HEADER = "X-Chronos-User";

export const LIMITS = {
  calendars: 50,
  calendarNameChars: 100,
  titleChars: 500,
  locationChars: 500,
  urlChars: 2000,
  descriptionChars: 20_000,
  /** events per user, every calendar together */
  events: 100_000,
  /** events in one import */
  importEvents: 30_000,
  /** days one GET /api/events may span */
  rangeDays: 800,
  /** people one calendar can be shared with */
  sharesPerCalendar: 50,
} as const;

/** Repeating events in an imported file become plain events from this many years back to this many ahead. */
export const EXPAND = { yearsBack: 2, yearsAhead: 5, perEvent: 500 } as const;

/** The colours a calendar can have. The page maps each to fixed Tailwind classes. */
export const COLORS = [
  "indigo",
  "sky",
  "teal",
  "emerald",
  "lime",
  "amber",
  "orange",
  "rose",
  "fuchsia",
  "stone",
] as const;
export type Color = (typeof COLORS)[number];

/** The signed-in user's access to a calendar: theirs, shared with them to edit, or to read. */
export type Role = "owner" | "editor" | "viewer";

/** What someone a calendar is shared with may do: read its events, or also change them. */
export type Permission = "read" | "write";

/** Someone's username and display name as Heimdall has them now. */
export interface Person {
  username: string;
  name: string;
}

/** Someone a calendar is shared with. */
export interface Share {
  /** Heimdall's id for them (the field keeps its Axis 1 name) */
  username: string;
  permission: Permission;
  /** their current names, added by the server; null when Heimdall doesn't know them (any more) */
  person?: Person | null;
}

/** POST /api/calendars/:id/shares: someone to share with, by exact username or email address. */
export interface ShareRequest {
  q: string;
  permission: Permission;
}

/** What POST /api/calendars/:id/shares answers. */
export interface ShareResult {
  shares: Share[];
  /** the person just added or changed, and whether their plan includes Chronos */
  added: Person & { id: string; allowed: boolean };
}

export interface Calendar {
  id: string;
  /** Heimdall's id for the calendar's owner */
  owner: string;
  /** the owner's current names, for a calendar shared with the user; null when Heimdall doesn't know them */
  ownerPerson?: Person | null;
  role: Role;
  /** shared with anyone at all */
  shared: boolean;
  /** who it is shared with; only its owner gets this */
  shares?: Share[];
  name: string;
  /** for someone it is shared with, their own colour for it */
  color: Color;
  /** hidden calendars keep their events, the page just doesn't show them; for someone it is shared with, their own choice */
  visible: boolean;
  position: number;
  /** the file it was last imported from, or null */
  sourceName: string | null;
  importedAt: string | null;
  /** how many events it has */
  events: number;
}

/** POST /api/calendars; PATCH takes any of them (someone it is shared with: only color and visible). */
export interface CalendarFields {
  name: string;
  color: Color;
  visible?: boolean;
}

/** What an event holds, as the editor sends it (POST, and PUT with rev). */
export interface EventFields {
  calendarId: string;
  title: string;
  allDay: boolean;
  /** an instant (YYYY-MM-DDTHH:MM:SSZ), or a date when allDay */
  start: string;
  /** an instant at or after start, or a date after start (exclusive) when allDay */
  end: string;
  location: string;
  description: string;
  /** http:// or https:// only, or "" */
  url: string;
}

export interface CalEvent extends EventFields {
  id: string;
  /** iCalendar's UID; with recurrenceId, what a re-import matches on */
  uid: string;
  /** "" for a single event; for one occurrence of a repeating event in an imported file, its original start */
  recurrenceId: string;
  /** made here, or imported from a file */
  origin: "user" | "import";
  /** the time zone the file gave it (IANA, or UTC+HH:MM), or null */
  sourceZone: string | null;
  /** changes with every save (from one counter for the whole database) */
  rev: number;
  createdAt: string;
  updatedAt: string;
}

/** PUT /api/events/:id */
export interface EventWrite extends EventFields {
  /** the rev the editor started from. 409 { code: "conflict", event } if it changed since. */
  rev: number;
}

/** POST and PUT /api/events answer this. */
export interface EventSaved {
  id: string;
  rev: number;
  updatedAt: string;
}

export interface Settings {
  /** IANA time zone every time is shown in; "" until the page first sets it (from the browser's) */
  homeZone: string;
  /** where new events go; null: the first calendar */
  defaultCalendarId: string | null;
  /** minutes a new timed event lasts */
  defaultDuration: number;
  /** a summary of the day's events by email, on days that have any */
  dailyEmail: boolean;
  /** when it goes out, HH:MM in the home zone */
  dailyEmailTime: string;
  /** push notifications: minutes before a timed event starts (0: at its start), one of NOTIFY_BEFORE */
  notifyBefore: number;
  /** push notifications: the HH:MM, on the home zone's clock, on an all-day event's first day; null: none */
  allDayAt: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  homeZone: "",
  defaultCalendarId: null,
  defaultDuration: 60,
  dailyEmail: false,
  dailyEmailTime: "07:00",
  notifyBefore: 0,
  allDayAt: "08:00",
};

/** The choices for Settings.notifyBefore, in minutes. */
export const NOTIFY_BEFORE = [0, 5, 10, 15, 30, 60] as const;

// ── Push notifications ────────────────────────────────────────────────────────────────────────

export const PUSH_LIMITS = {
  /** devices one user can turn notifications on for */
  subscriptions: 20,
  endpointChars: 1000,
  labelChars: 100,
} as const;

/** POST /api/push/subscriptions: what the browser's PushSubscription.toJSON() gives, and a name for the device. */
export interface PushSubscriptionFields {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  /** "Chrome on Windows" */
  label: string;
}

/** A device notifications go to, as GET /api/push/subscriptions lists them. */
export interface PushDevice {
  id: string;
  endpoint: string;
  label: string;
  createdAt: string;
  lastSentAt: string | null;
  /** why the last try failed, or null */
  lastError: string | null;
}

/** What the service worker shows: the payload of every push. */
export interface PushMessage {
  title: string;
  body: string;
  /** the same tag replaces an earlier notification instead of adding one */
  tag: string;
  /** the page to open on a click, a path on Chronos */
  url: string;
}

/** POST /api/push/test answers how many devices it reached. */
export interface PushTestResult {
  sent: number;
  failed: number;
}

/** An event as an import sends it: read from an .ics file by the page, or from a backup. */
export interface ImportEvent {
  uid: string;
  recurrenceId: string;
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  sourceZone: string | null;
  location: string;
  description: string;
  url: string;
}

/** POST /api/import: the events of one file, into one calendar (an existing one, or a new one). */
export interface ImportRequest {
  calendarId?: string;
  newCalendar?: { name: string; color?: Color };
  /** the file's name, remembered on the calendar */
  sourceName: string;
  /** also delete the calendar's imported events that aren't in the file (events made here stay) */
  removeMissing: boolean;
  events: ImportEvent[];
}

/** POST /api/import answers what it did. */
export interface ImportResult {
  calendarId: string;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
}

export type ErrorCode = "invalid" | "not-found" | "forbidden" | "conflict" | "exists" | "too-many" | "other-user";

/** Every error answer: a sentence for people and, for the ones a page reacts to, a code. */
export interface ApiError {
  error: string;
  code?: ErrorCode;
  /** with "conflict": the event as it is now */
  event?: CalEvent;
}
