// Your data: every calendar with its events, and the settings, as one JSON file; and such a file
// imported back in their place (see packages/data-exchange). The file is the truth: calendars and
// events with one of the user's ids are overwritten (an event moves to the calendar the file puts
// it in), those without an id are added, and those the file leaves out are deleted.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readBoolean,
  readChoice,
  readDataFile,
  readId,
  readList,
  readObject,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { COLORS, DEFAULT_SETTINGS, LIMITS, type Color, type Settings } from "../shared/protocol.ts";
import {
  StoreError,
  calendarName,
  importEventOf,
  nameKey,
  sameContent,
  settingsValue,
  type Content,
  type EventRow,
} from "./store.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (id: string) => UUID.test(id);

export interface DataEvent extends Content {
  id: string;
  uid: string;
  recurrenceId: string;
  origin: "user" | "import";
  createdAt: string;
  updatedAt: string;
}

export interface DataCalendar {
  id: string;
  name: string;
  color: Color;
  visible: boolean;
  events: DataEvent[];
}

export interface ChronosFile {
  format: string;
  version: number;
  exportedAt: string;
  settings: Settings;
  calendars: DataCalendar[];
}

interface CalendarRow {
  id: string;
  name: string;
  color: Color;
  visible: number;
  position: number;
}

interface InCalendar extends Incoming {
  key: string;
  name: string;
  color: Color;
  visible: boolean;
  index: number;
}

interface InEvent extends Incoming {
  calendar: string;
  uid: string;
  recurrenceId: string;
  origin: "user" | "import";
  content: Content;
}

/** Runs a store check, saying where in the file it failed. */
function at<T>(where: string, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof StoreError) throw new DataFileError(where, err.message);
    throw err;
  }
}

const contentOfRow = (r: EventRow): Content => ({
  title: r.title,
  allDay: r.all_day === 1,
  start: (r.all_day === 1 ? r.start_date : r.start_at)!,
  end: (r.all_day === 1 ? r.end_date : r.end_at)!,
  sourceZone: r.source_zone,
  location: r.location,
  description: r.description,
  url: r.url,
});

const sameSettings = (a: Settings, b: Settings) =>
  a.homeZone === b.homeZone &&
  a.defaultCalendarId === b.defaultCalendarId &&
  a.defaultDuration === b.defaultDuration &&
  a.dailyEmail === b.dailyEmail &&
  a.dailyEmailTime === b.dailyEmailTime &&
  a.notifyBefore === b.notifyBefore &&
  a.allDayAt === b.allDayAt;

export function createDataExchange(db: DatabaseSync) {
  const selectCalendars = db.prepare(
    "SELECT id, name, color, visible, position FROM calendars WHERE owner = ? ORDER BY position, created_at, id",
  );
  const selectEvents = db.prepare(
    `SELECT e.* FROM events e JOIN calendars c ON c.id = e.calendar_id
     WHERE c.owner = ? ORDER BY c.position, coalesce(e.start_date, e.start_at), e.id`,
  );
  const calendarOwner = db.prepare("SELECT owner FROM calendars WHERE id = ?");
  const eventOwner = db.prepare("SELECT owner FROM events WHERE id = ?");
  const insertCalendar = db.prepare(
    `INSERT INTO calendars (id, owner, name, color, visible, position, created_at, updated_at)
     VALUES ($id, $owner, $name, $color, $visible, $position, $now, $now)`,
  );
  const updateCalendar = db.prepare(
    "UPDATE calendars SET name = $name, color = $color, visible = $visible, position = $position, updated_at = $now WHERE id = $id",
  );
  const deleteCalendar = db.prepare("DELETE FROM calendars WHERE id = ?");
  const setPosition = db.prepare("UPDATE calendars SET position = ? WHERE id = ?");
  const insertEvent = db.prepare(
    `INSERT INTO events (id, owner, calendar_id, uid, recurrence_id, origin, title, all_day, start_at, end_at,
       start_date, end_date, source_zone, location, description, url, rev, created_at, updated_at)
     VALUES ($id, $owner, $calendar, $uid, $recurrence_id, $origin, $title, $all_day, $start_at, $end_at,
       $start_date, $end_date, $source_zone, $location, $description, $url, $rev, $now, $now)`,
  );
  const updateEvent = db.prepare(
    `UPDATE events SET calendar_id = $calendar, uid = $uid, recurrence_id = $recurrence_id, origin = $origin,
       title = $title, all_day = $all_day, start_at = $start_at, end_at = $end_at, start_date = $start_date,
       end_date = $end_date, source_zone = $source_zone, location = $location, description = $description,
       url = $url, rev = $rev, updated_at = $now
     WHERE id = $id`,
  );
  const parkEvent = db.prepare("UPDATE events SET uid = id, recurrence_id = 'moving' WHERE id = ?");
  const deleteEvent = db.prepare("DELETE FROM events WHERE id = ?");
  const nextRev = db.prepare("UPDATE meta SET value = value + 1 WHERE key = 'rev' RETURNING value");
  const selectSettings = db.prepare("SELECT data FROM settings WHERE owner = ?");
  const upsertSettings = db.prepare(
    "INSERT INTO settings (owner, data) VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET data = excluded.data",
  );

  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  function settingsOf(owner: string): Settings {
    const row = selectSettings.get(owner) as { data: string } | undefined;
    return row ? { ...DEFAULT_SETTINGS, ...(JSON.parse(row.data) as Partial<Settings>) } : DEFAULT_SETTINGS;
  }

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "chronos");
    const calendars: InCalendar[] = [];
    const events: InEvent[] = [];
    const names = new Map<string, string>();
    let eventCount = 0;
    readList(body.calendars, "calendars", { max: LIMITS.calendars }).forEach((value, c) => {
      const where = `calendars[${c}]`;
      const o = readObject(value, where);
      const id = readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null;
      const calendar: InCalendar = {
        id,
        where,
        key: id ?? randomUUID(),
        name: at(`${where}.name`, () => calendarName(o.name)),
        color: readChoice(o.color, `${where}.color`, COLORS),
        visible: readBoolean(o.visible, `${where}.visible`, true),
        index: c,
      };
      const clash = names.get(nameKey(calendar.name));
      if (clash) {
        throw new DataFileError(
          `${where}.name`,
          `${clash} is also called ${calendar.name}; calendar names must differ`,
        );
      }
      names.set(nameKey(calendar.name), where);
      calendars.push(calendar);
      const keys = new Map<string, string>();
      for (const [e, item] of readList(o.events, `${where}.events`, { optional: true }).entries()) {
        const at_ = `${where}.events[${e}]`;
        if (++eventCount > LIMITS.events) throw new DataFileError(at_, `at most ${LIMITS.events} events in all`);
        const ev = readObject(item, at_);
        const read = at(at_, () => importEventOf({ ...ev, uid: ev.uid ?? `${randomUUID()}@chronos` }));
        const key = `${read.uid}\n${read.recurrenceId}`;
        const twin = keys.get(key);
        if (twin) throw new DataFileError(`${at_}.uid`, `${twin} has the same UID and recurrence id in this calendar`);
        keys.set(key, at_);
        const { uid, recurrenceId, ...content } = read;
        events.push({
          id: readId(ev.id, `${at_}.id`, isUuid)?.toLowerCase() ?? null,
          where: at_,
          calendar: calendar.key,
          uid,
          recurrenceId,
          origin: readChoice(ev.origin, `${at_}.origin`, ["user", "import"] as const, "user"),
          content,
        });
      }
    });
    let settings: Settings | null = null;
    if (body.settings !== undefined) {
      settings = at("settings", () => settingsValue(body.settings));
      const target = settings.defaultCalendarId;
      if (target !== null && !calendars.some((c) => c.id === target.toLowerCase())) {
        throw new DataFileError("settings.defaultCalendarId", "isn't one of the file's calendars");
      }
    }
    return { calendars, events, settings };
  }

  return {
    exportData(owner: string): ChronosFile {
      const rows = selectCalendars.all(owner) as unknown as CalendarRow[];
      const byCalendar = new Map<string, DataEvent[]>(rows.map((c) => [c.id, []]));
      for (const r of selectEvents.all(owner) as unknown as EventRow[]) {
        byCalendar.get(r.calendar_id)?.push({
          id: r.id,
          uid: r.uid,
          recurrenceId: r.recurrence_id,
          origin: r.origin,
          ...contentOfRow(r),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        });
      }
      return dataFile("chronos", {
        settings: settingsOf(owner),
        calendars: rows.map((c) => ({
          id: c.id,
          name: c.name,
          color: c.color,
          visible: c.visible === 1,
          events: byCalendar.get(c.id)!,
        })),
      });
    },

    /** Makes the owner's calendars, events and settings what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const file = readFile(input);
      return previewOrApply(transaction, preview, () => {
        const savedCalendars = selectCalendars.all(owner) as unknown as CalendarRow[];
        const inFile = new Set(file.calendars.map((c) => c.id));
        // A calendar's place counts against the calendars kept on both sides.
        const savedPlace = new Map(savedCalendars.filter((c) => inFile.has(c.id)).map((c, i) => [c.id, i]));
        const filePlace = new Map(
          file.calendars.filter((c) => c.id !== null && savedPlace.has(c.id)).map((c, i) => [c, i]),
        );
        const usedBy = (stmt: typeof calendarOwner) => (id: string) => {
          const row = stmt.get(id) as { owner: string } | undefined;
          return row !== undefined && row.owner !== owner;
        };
        const calendars = mirror<CalendarRow, InCalendar>({
          existing: new Map(savedCalendars.map((c) => [c.id, c])),
          incoming: file.calendars,
          same: (s, c) =>
            s.name === c.name &&
            s.color === c.color &&
            (s.visible === 1) === c.visible &&
            savedPlace.get(s.id) === filePlace.get(c),
          usedElsewhere: usedBy(calendarOwner),
        });
        const savedEvents = selectEvents.all(owner) as unknown as EventRow[];
        const events = mirror<EventRow, InEvent>({
          existing: new Map(savedEvents.map((e) => [e.id, e])),
          incoming: file.events,
          same: (s, e) =>
            s.calendar_id === e.calendar &&
            s.uid === e.uid &&
            s.recurrence_id === e.recurrenceId &&
            s.origin === e.origin &&
            sameContent(contentOfRow(s), e.content),
          usedElsewhere: usedBy(eventOwner),
        });
        const before = settingsOf(owner);
        const settingsChanged = file.settings !== null && !sameSettings(before, file.settings);
        const summary = {
          calendars: calendars.counts,
          events: events.counts,
          settings: { added: 0, changed: settingsChanged ? 1 : 0, deleted: 0, unchanged: settingsChanged ? 0 : 1 },
        };
        if (!changesAnything(summary)) return summary;

        const now = new Date().toISOString();
        // Calendars first, so events can move into new ones; those that go, last, once the
        // events the file moves out of them have moved.
        const calendarValues = (c: InCalendar) => ({
          $id: c.key,
          $name: c.name,
          $color: c.color,
          $visible: c.visible ? 1 : 0,
          $position: c.index + 1,
          $now: now,
        });
        for (const { item } of calendars.change) updateCalendar.run(calendarValues(item));
        for (const c of calendars.add) insertCalendar.run({ ...calendarValues(c), $owner: owner });
        file.calendars.forEach((c, i) => setPosition.run(i + 1, c.key));

        // Events: moved aside (two could briefly share a UID in one calendar), written, added.
        for (const { item } of events.change) parkEvent.run(item.id);
        const values = (e: InEvent) => ({
          $calendar: e.calendar,
          $uid: e.uid,
          $recurrence_id: e.recurrenceId,
          $origin: e.origin,
          $title: e.content.title,
          $all_day: e.content.allDay ? 1 : 0,
          $start_at: e.content.allDay ? null : e.content.start,
          $end_at: e.content.allDay ? null : e.content.end,
          $start_date: e.content.allDay ? e.content.start : null,
          $end_date: e.content.allDay ? e.content.end : null,
          $source_zone: e.content.allDay ? null : e.content.sourceZone,
          $location: e.content.location,
          $description: e.content.description,
          $url: e.content.url,
          $rev: (nextRev.get() as { value: number }).value,
          $now: now,
        });
        for (const id of events.remove) deleteEvent.run(id);
        for (const { item } of events.change) updateEvent.run({ ...values(item), $id: item.id });
        for (const e of events.add) insertEvent.run({ ...values(e), $id: e.id ?? randomUUID(), $owner: owner });
        for (const id of calendars.remove) deleteCalendar.run(id);

        if (settingsChanged) {
          const s = file.settings!;
          upsertSettings.run(
            owner,
            JSON.stringify({ ...s, defaultCalendarId: s.defaultCalendarId?.toLowerCase() ?? null }),
          );
        }
        return summary;
      });
    },
  };
}
