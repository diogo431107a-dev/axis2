// The daily email: for each user who turned it on in Settings, once a day at the time they chose
// (in their home zone), a plain-text list of that day's events, from the calendars they have
// shown. Days without events send nothing. The address is asked of Heimdall right before sending
// and never stored.
import type { DatabaseSync } from "node:sqlite";
import { addDays, dayHeading } from "../shared/dates.ts";
import { DEFAULT_SETTINGS, type Settings } from "../shared/protocol.ts";
import { dayStart, instantOf, msOf, toWall } from "../shared/zones.ts";
import type { Mail, Mailer } from "./mail.ts";

/** An event on the day, as the email lists it. */
export interface SummaryEvent {
  title: string;
  calendar: string;
  allDay: boolean;
  /** instants in UTC, or dates (the end exclusive) when allDay */
  start: string;
  end: string;
  location: string;
}

/** A user whose email is due now. */
export interface DueSummary {
  owner: string;
  /** their today, YYYY-MM-DD in their home zone */
  day: string;
  zone: string;
  /** their send time, HH:MM */
  time: string;
  /** failed attempts on this day so far */
  attempts: number;
}

/** Who the email goes to now, or null if the account is gone. Throws when it can't be told. */
export type FindRecipient = (owner: string) => Promise<{ email: string; name: string } | null>;

/** Pauses after a failed attempt: 5 minutes, 15, an hour, then every three hours, until the day is over. */
const RETRY_MINUTES = [5, 15, 60, 180];

export function createSummaries(db: DatabaseSync) {
  const selectOn = db.prepare(
    `SELECT s.owner, s.data, d.last_day, d.failed_day, d.attempts, d.retry_at
       FROM settings s LEFT JOIN daily_emails d ON d.owner = s.owner
      WHERE json_extract(s.data, '$.dailyEmail') = 1`,
  );
  // The events of the calendars the user has shown, their own and those shared with them, that
  // touch the day: [$from, $to) as instants for timed ones, [$fromDate, $toDate) for all-day ones.
  const selectDay = db.prepare(
    `SELECT e.title, c.name AS calendar, e.all_day, e.start_at, e.end_at, e.start_date, e.end_date, e.location
       FROM events e
       JOIN calendars c ON c.id = e.calendar_id
       LEFT JOIN calendar_shares s ON s.calendar_id = c.id AND s.username = $user
      WHERE ((c.owner = $user AND c.visible = 1) OR (s.username IS NOT NULL AND s.visible = 1))
        AND ((e.all_day = 0 AND e.start_at < $to AND (e.end_at > $from OR e.start_at >= $from))
          OR (e.all_day = 1 AND e.start_date < $toDate AND e.end_date > $fromDate))
      ORDER BY e.all_day DESC, coalesce(e.start_date, e.start_at), e.title, e.id`,
  );
  const saveDone = db.prepare(
    `INSERT INTO daily_emails (owner, last_day, failed_day, attempts, retry_at) VALUES (?, ?, NULL, 0, NULL)
     ON CONFLICT (owner) DO UPDATE SET last_day = excluded.last_day, failed_day = NULL, attempts = 0, retry_at = NULL`,
  );
  const saveFailed = db.prepare(
    `INSERT INTO daily_emails (owner, last_day, failed_day, attempts, retry_at) VALUES ($owner, NULL, $day, $attempts, $retry)
     ON CONFLICT (owner) DO UPDATE SET failed_day = $day, attempts = $attempts, retry_at = $retry`,
  );

  return {
    /** The users whose email for today is due at `now`: past their time, not done today, not waiting to retry. */
    due(now: number): DueSummary[] {
      const rows = selectOn.all() as {
        owner: string;
        data: string;
        last_day: string | null;
        failed_day: string | null;
        attempts: number | null;
        retry_at: string | null;
      }[];
      const due: DueSummary[] = [];
      for (const row of rows) {
        const settings: Settings = { ...DEFAULT_SETTINGS, ...(JSON.parse(row.data) as Partial<Settings>) };
        const zone = settings.homeZone || "UTC";
        const wall = toWall(now, zone);
        if (wall.time < settings.dailyEmailTime) continue;
        if (row.last_day !== null && row.last_day >= wall.date) continue;
        const retrying = row.failed_day === wall.date;
        if (retrying && row.retry_at !== null && msOf(row.retry_at) > now) continue;
        due.push({
          owner: row.owner,
          day: wall.date,
          zone,
          time: settings.dailyEmailTime,
          attempts: retrying ? (row.attempts ?? 0) : 0,
        });
      }
      return due;
    },

    /** The events of a user's day, in their home zone. */
    events(owner: string, day: string, zone: string): SummaryEvent[] {
      const rows = selectDay.all({
        $user: owner,
        $from: dayStart(day, zone),
        $to: dayStart(addDays(day, 1), zone),
        $fromDate: day,
        $toDate: addDays(day, 1),
      }) as {
        title: string;
        calendar: string;
        all_day: number;
        start_at: string | null;
        end_at: string | null;
        start_date: string | null;
        end_date: string | null;
        location: string;
      }[];
      return rows.map((r) => ({
        title: r.title,
        calendar: r.calendar,
        allDay: r.all_day === 1,
        start: (r.all_day === 1 ? r.start_date : r.start_at)!,
        end: (r.all_day === 1 ? r.end_date : r.end_at)!,
        location: r.location,
      }));
    },

    /** The day is done for this user: sent, or nothing to send. */
    markDone(owner: string, day: string): void {
      saveDone.run(owner, day);
    },

    /** An attempt failed: try again after a pause that grows with each attempt. */
    markFailed(due: DueSummary, now: number): void {
      const attempts = due.attempts + 1;
      const minutes = RETRY_MINUTES[Math.min(attempts, RETRY_MINUTES.length) - 1]!;
      saveFailed.run({
        $owner: due.owner,
        $day: due.day,
        $attempts: attempts,
        $retry: instantOf(now + minutes * 60_000),
      });
    },
  };
}

export type Summaries = ReturnType<typeof createSummaries>;

/** When an event is on the day, for the email's left column, and a note when it runs past the day. */
function when(e: SummaryEvent, day: string, zone: string): { time: string; note: string } {
  if (e.allDay) {
    const last = addDays(e.end, -1);
    if (e.start === last) return { time: "All day", note: "" };
    const days = Math.round((msOf(`${e.end}T00:00:00Z`) - msOf(`${e.start}T00:00:00Z`)) / 86_400_000);
    const nth = Math.round((msOf(`${day}T00:00:00Z`) - msOf(`${e.start}T00:00:00Z`)) / 86_400_000) + 1;
    return { time: "All day", note: `day ${nth}/${days}, ${e.start} to ${last}` };
  }
  const s = toWall(e.start, zone);
  const end = toWall(e.end, zone);
  const from = s.date === day ? s.time : "";
  // An event ending at midnight ends with the day.
  const endsToday = end.date === day || (end.date === addDays(day, 1) && end.time === "00:00");
  const to = endsToday ? (end.date === day ? end.time : "24:00") : "";
  const notes: string[] = [];
  if (s.date !== day) notes.push(`since ${s.date} ${s.time}`);
  if (!endsToday) notes.push(`until ${end.date} ${end.time}`);
  const note = notes.join(", ");
  if (e.start === e.end) return { time: from, note };
  if (!from && !to) return { time: "All day", note };
  return { time: `${from || "00:00"}–${to || "24:00"}`, note };
}

/** The email a day's events become. */
export function composeSummary(
  day: string,
  zone: string,
  events: SummaryEvent[],
  to: { email: string; name: string },
  sendTime: string,
  publicUrl?: string,
): Mail {
  const heading = dayHeading(day);
  const lines = [`${heading}, on the clock of ${zone}`, ""];
  for (const e of events) {
    const { time, note } = when(e, day, zone);
    const title = e.title.trim() || "(no title)";
    lines.push(`${time.padEnd(11)}  ${title} (${e.calendar}${note ? `; ${note}` : ""})`);
    const location = e.location.trim().replace(/\s+/g, " ");
    if (location) lines.push(`${"".padEnd(11)}  ${location}`);
  }
  lines.push("", "-- ", `Chronos sends this at ${sendTime} on days with events. Turn it off in Settings.`);
  if (publicUrl) lines.push(publicUrl);
  const n = events.length;
  return {
    to: { name: to.name, address: to.email },
    subject: `Your day: ${heading}, ${n} ${n === 1 ? "event" : "events"}`,
    text: `${lines.join("\n")}\n`,
  };
}

export interface SummarySenderOptions {
  summaries: Summaries;
  /** null while there is no SMTP password: nothing is sent. */
  mailer: Mailer | null;
  findRecipient: FindRecipient;
  /** Chronos's address, for the foot of each email. */
  publicUrl?: string;
  /** How often to look. Default: every minute. */
  intervalMs?: number;
  now?: () => number;
}

export function startSummarySender(options: SummarySenderOptions): {
  stop: () => Promise<void>;
  runOnce: () => Promise<number>;
} {
  const { summaries, mailer, findRecipient, publicUrl } = options;
  const now = options.now ?? Date.now;
  let running: Promise<number> | null = null;

  async function sendDue(): Promise<number> {
    if (!mailer) return 0;
    let sent = 0;
    for (const due of summaries.due(now())) {
      const events = summaries.events(due.owner, due.day, due.zone);
      if (events.length === 0) {
        summaries.markDone(due.owner, due.day);
        continue;
      }
      try {
        const to = await findRecipient(due.owner);
        if (!to) {
          // Gone in Heimdall, or no confirmed address: nothing to send to today.
          summaries.markDone(due.owner, due.day);
          continue;
        }
        await mailer.send(composeSummary(due.day, due.zone, events, to, due.time, publicUrl));
        summaries.markDone(due.owner, due.day);
        sent++;
        console.log(`Sent the daily email of user ${due.owner} for ${due.day} (${events.length} events)`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        summaries.markFailed(due, now());
        console.error(`Could not send the daily email of user ${due.owner} (attempt ${due.attempts + 1}): ${message}`);
      }
    }
    return sent;
  }

  /** Sends what is due now. One run at a time: a call during a run waits for it. */
  function runOnce(): Promise<number> {
    running ??= sendDue().finally(() => {
      running = null;
    });
    return running;
  }

  const tick = () =>
    void runOnce().catch((err: unknown) =>
      console.error("Sending daily emails failed:", err instanceof Error ? err.message : err),
    );
  tick();
  const timer = setInterval(tick, options.intervalMs ?? 60_000);
  timer.unref();
  /** Stops looking, and waits for a run in progress, so an email sent is also marked sent. */
  async function stop(): Promise<void> {
    clearInterval(timer);
    await running?.catch(() => undefined);
  }
  return { stop, runOnce };
}
