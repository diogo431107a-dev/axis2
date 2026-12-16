// Push notifications: the devices each user turned them on for, and the once-a-minute check that
// sends one when an event is due. The check reads the events table each time, so an event that is
// moved, deleted or imported again notifies at its new time without anything to reschedule.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { addDays } from "../shared/dates.ts";
import {
  DEFAULT_SETTINGS,
  PUSH_LIMITS,
  type PushDevice,
  type PushMessage,
  type PushTestResult,
  type Settings,
} from "../shared/protocol.ts";
import { instantOf, msOf, toInstantMs, toWall, todayIn } from "../shared/zones.ts";
import { StoreError } from "./store.ts";
import {
  generateVapidKeys,
  isPushEndpoint,
  sendPush,
  validDeviceKeys,
  type SendResult,
  type VapidKeys,
} from "./webpush.ts";

/** A notification more than this late (the server was down at the time) is skipped, not sent. */
export const GRACE_MS = 15 * 60_000;
/** More notifications than this at once, for one user, become one that lists them. */
const GROUP_ABOVE = 3;

export interface PushOptions {
  /** the VAPID contact: Chronos's https:// address, or a mailto: */
  subject: string;
  /** only tests replace these */
  fetcher?: typeof fetch;
  now?: () => number;
}

interface SubscriptionRow {
  id: string;
  owner: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  created_at: string;
  last_sent_at: string | null;
  last_error: string | null;
}

interface DueRow {
  id: string;
  title: string;
  all_day: number;
  start_at: string | null;
  end_at: string | null;
  start_date: string | null;
  end_date: string | null;
  location: string;
  created_at: string;
  calendar: string;
}

/** A notification that is due: one event, at one instant. */
export interface Due {
  owner: string;
  eventId: string;
  at: string;
  message: PushMessage;
}

function invalid(message: string): never {
  throw new StoreError(400, message, "invalid");
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** "14:30–15:15", "14:30 – 2026-12-17 09:00", "All day", "2026-12-16 – 2026-12-18". */
export function whenLine(row: DueRow, zone: string): string {
  if (row.all_day === 1) {
    const last = addDays(row.end_date!, -1);
    return last === row.start_date ? "All day" : `${row.start_date} – ${last}`;
  }
  const s = toWall(row.start_at!, zone);
  if (row.end_at === row.start_at) return s.time;
  const e = toWall(row.end_at!, zone);
  return e.date === s.date ? `${s.time}–${e.time}` : `${s.time} – ${e.date} ${e.time}`;
}

export function createPush(db: DatabaseSync, options: PushOptions) {
  const now = options.now ?? Date.now;

  // ── The VAPID keys, made once ───────────────────────────────────────────────────────────────
  let row = db.prepare("SELECT public_key, private_key FROM push_keys WHERE id = 1").get() as
    { public_key: string; private_key: string } | undefined;
  if (!row) {
    const made = generateVapidKeys();
    db.prepare("INSERT INTO push_keys (id, public_key, private_key) VALUES (1, ?, ?)").run(
      made.publicKey,
      made.privateKey,
    );
    row = { public_key: made.publicKey, private_key: made.privateKey };
  }
  const keys: VapidKeys = { publicKey: row.public_key, privateKey: row.private_key };

  // ── Statements ──────────────────────────────────────────────────────────────────────────────
  const selectByOwner = db.prepare("SELECT * FROM push_subscriptions WHERE owner = ? ORDER BY created_at, id");
  const selectByEndpoint = db.prepare("SELECT * FROM push_subscriptions WHERE endpoint = ?");
  const countByOwner = db.prepare("SELECT count(*) AS n FROM push_subscriptions WHERE owner = ?");
  const insertSub = db.prepare(
    `INSERT INTO push_subscriptions (id, owner, endpoint, p256dh, auth, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  // The same browser turned on again, maybe by someone else signed in on it now: it becomes theirs.
  const updateSub = db.prepare(
    "UPDATE push_subscriptions SET owner = ?, p256dh = ?, auth = ?, label = ?, last_error = NULL WHERE id = ?",
  );
  const deleteSub = db.prepare("DELETE FROM push_subscriptions WHERE id = ?");
  const deleteOwnSub = db.prepare("DELETE FROM push_subscriptions WHERE id = ? AND owner = ?");
  const markSent = db.prepare("UPDATE push_subscriptions SET last_sent_at = ?, last_error = NULL WHERE id = ?");
  const markFailed = db.prepare("UPDATE push_subscriptions SET last_error = ? WHERE id = ?");
  const selectOwners = db.prepare("SELECT DISTINCT owner FROM push_subscriptions ORDER BY owner");
  const selectSettings = db.prepare("SELECT data FROM settings WHERE owner = ?");

  // The events of the calendars a user sees and shows (their own, and those shared with them).
  const VISIBLE = `FROM events e JOIN calendars c ON c.id = e.calendar_id
     LEFT JOIN calendar_shares s ON s.calendar_id = c.id AND s.username = $user
     WHERE (c.owner = $user OR s.permission IS NOT NULL) AND coalesce(s.visible, c.visible) = 1`;
  const COLUMNS = `e.id, e.title, e.all_day, e.start_at, e.end_at, e.start_date, e.end_date, e.location,
     e.created_at, c.name AS calendar`;
  const selectTimed = db.prepare(
    `SELECT ${COLUMNS} ${VISIBLE} AND e.all_day = 0 AND e.start_at > $from AND e.start_at <= $to
     ORDER BY e.start_at, e.id`,
  );
  const selectAllDay = db.prepare(
    `SELECT ${COLUMNS} ${VISIBLE} AND e.all_day = 1 AND e.start_date = $date ORDER BY e.title, e.id`,
  );
  const wasSent = db.prepare("SELECT 1 FROM push_sent WHERE owner = ? AND event_id = ? AND at = ?");
  const insertSent = db.prepare("INSERT OR IGNORE INTO push_sent (owner, event_id, at, sent_at) VALUES (?, ?, ?, ?)");
  const pruneSent = db.prepare("DELETE FROM push_sent WHERE at < ?");

  const settingsOf = (owner: string): Settings => {
    const r = selectSettings.get(owner) as { data: string } | undefined;
    return r ? { ...DEFAULT_SETTINGS, ...(JSON.parse(r.data) as Partial<Settings>) } : DEFAULT_SETTINGS;
  };

  const device = (r: SubscriptionRow): PushDevice => ({
    id: r.id,
    endpoint: r.endpoint,
    label: r.label,
    createdAt: r.created_at,
    lastSentAt: r.last_sent_at,
    lastError: r.last_error,
  });

  const messageOf = (r: DueRow, zone: string, at: string): PushMessage => ({
    title: cut(r.title || "(no title)", 200),
    body: cut([whenLine(r, zone), r.calendar, r.location].filter(Boolean).join(" · "), 300),
    tag: `chronos-${r.id}-${at}`,
    url: `/month/${(r.all_day === 1 ? r.start_date! : toWall(r.start_at!, zone).date).slice(0, 7)}?event=${r.id}`,
  });

  /** Sends one message to each of the owner's devices; forgets those the push service says are gone. */
  async function deliver(owner: string, message: PushMessage, ttl: number): Promise<PushTestResult> {
    const subs = selectByOwner.all(owner) as unknown as SubscriptionRow[];
    const payload = JSON.stringify(message);
    const results = await Promise.all(
      subs.map((s): Promise<SendResult> =>
        sendPush(s, payload, { keys, subject: options.subject, ttl, fetcher: options.fetcher }),
      ),
    );
    let sent = 0;
    results.forEach((r, i) => {
      const s = subs[i]!;
      if (r.ok) {
        sent++;
        markSent.run(new Date(now()).toISOString(), s.id);
      } else if (r.gone) {
        deleteSub.run(s.id);
        console.log(`Push: forgot a device of user ${owner} (${s.label}); its browser dropped it`);
      } else {
        markFailed.run(r.error.slice(0, 300), s.id);
        console.error(`Push to a device of user ${owner} (${s.label}) failed: ${r.error}`);
      }
    });
    return { sent, failed: subs.length - sent };
  }

  return {
    publicKey: keys.publicKey,

    devices(owner: string): PushDevice[] {
      return (selectByOwner.all(owner) as unknown as SubscriptionRow[]).map(device);
    },

    /** Adds this browser, or takes it over if it was someone else's (another user signed in on it). */
    addDevice(owner: string, input: unknown): PushDevice {
      if (typeof input !== "object" || input === null || Array.isArray(input))
        invalid("The request body must be an object");
      const b = input as Record<string, unknown>;
      const endpoint = b.endpoint;
      if (typeof endpoint !== "string" || endpoint.length > PUSH_LIMITS.endpointChars || !isPushEndpoint(endpoint)) {
        invalid("That isn't the address of a browser's push service");
      }
      const k = b.keys as Record<string, unknown> | undefined;
      const p256dh = k?.p256dh;
      const auth = k?.auth;
      if (typeof p256dh !== "string" || typeof auth !== "string" || !validDeviceKeys({ p256dh, auth })) {
        invalid("The browser's keys are missing or the wrong size");
      }
      const label = typeof b.label === "string" ? b.label.trim().slice(0, PUSH_LIMITS.labelChars) : "";
      const existing = selectByEndpoint.get(endpoint) as SubscriptionRow | undefined;
      if (existing) {
        updateSub.run(owner, p256dh, auth, label || existing.label, existing.id);
        return device(selectByEndpoint.get(endpoint) as unknown as SubscriptionRow);
      }
      if ((countByOwner.get(owner) as { n: number }).n >= PUSH_LIMITS.subscriptions) {
        throw new StoreError(
          409,
          `Notifications can be on for at most ${PUSH_LIMITS.subscriptions} devices`,
          "too-many",
        );
      }
      const id = randomUUID();
      insertSub.run(id, owner, endpoint, p256dh, auth, label || "A browser", new Date(now()).toISOString());
      return device(selectByEndpoint.get(endpoint) as unknown as SubscriptionRow);
    },

    removeDevice(owner: string, id: string): void {
      if (deleteOwnSub.run(id, owner).changes === 0) throw new StoreError(404, "No such device", "not-found");
    },

    /** A notification now, to every device of the owner's. */
    test(owner: string): Promise<PushTestResult> {
      const zone = settingsOf(owner).homeZone || "UTC";
      const w = toWall(now(), zone);
      return deliver(
        owner,
        { title: "Chronos notifications work", body: `Sent ${w.date} ${w.time}`, tag: "chronos-test", url: "/" },
        60,
      );
    },

    /**
     * What is due for each user with a device: events whose notification time (their start, less
     * the user's notifyBefore; an all-day event's first day at allDayAt) has come in the last
     * GRACE_MS, that weren't sent yet, and that existed by then (an event made after its time
     * doesn't notify).
     */
    due(): Due[] {
      const t = now();
      const out: Due[] = [];
      for (const { owner } of selectOwners.all() as { owner: string }[]) {
        const settings = settingsOf(owner);
        const zone = settings.homeZone || "UTC";
        const $user = owner;
        const rows: { r: DueRow; atMs: number }[] = [];
        const before = settings.notifyBefore * 60_000;
        for (const r of selectTimed.all({
          $user,
          $from: instantOf(t - GRACE_MS + before),
          $to: instantOf(t + before),
        }) as unknown as DueRow[]) {
          rows.push({ r, atMs: msOf(r.start_at!) - before });
        }
        if (settings.allDayAt !== null) {
          const today = todayIn(zone, t);
          for (const date of [addDays(today, -1), today]) {
            const atMs = toInstantMs(`${date}T${settings.allDayAt}`, zone);
            if (atMs > t - GRACE_MS && atMs <= t) {
              for (const r of selectAllDay.all({ $user, $date: date }) as unknown as DueRow[]) rows.push({ r, atMs });
            }
          }
        }
        for (const { r, atMs } of rows) {
          const at = instantOf(atMs);
          if (Date.parse(r.created_at) > atMs) continue;
          if (wasSent.get(owner, r.id, at)) continue;
          out.push({ owner, eventId: r.id, at, message: messageOf(r, zone, at) });
        }
      }
      return out;
    },

    /**
     * Sends what is due, once: each is written down as sent before it goes, so a crash or a
     * restart never sends it twice. Answers how many notifications went out.
     */
    async tick(): Promise<number> {
      const due = this.due();
      const t = now();
      pruneSent.run(instantOf(t - 2 * 86_400_000));
      const byOwner = new Map<string, Due[]>();
      for (const d of due) {
        insertSent.run(d.owner, d.eventId, d.at, new Date(t).toISOString());
        byOwner.set(d.owner, [...(byOwner.get(d.owner) ?? []), d]);
      }
      let count = 0;
      for (const [owner, list] of byOwner) {
        const messages =
          list.length > GROUP_ABOVE
            ? [
                {
                  title: `${list.length} events`,
                  body: cut(list.map((d) => d.message.title).join(", "), 300),
                  tag: `chronos-group-${list[0]!.at}`,
                  url: "/agenda",
                },
              ]
            : list.map((d) => d.message);
        for (const m of messages) {
          await deliver(owner, m, GRACE_MS / 1000);
          count++;
        }
      }
      return count;
    },

    /** Runs tick() at the start of every minute until stop() is called. */
    start(): { stop: () => void } {
      let timer: NodeJS.Timeout | undefined;
      let running = false;
      const schedule = () => {
        timer = setTimeout(run, 60_000 - (Date.now() % 60_000) + 500);
      };
      const run = () => {
        if (!running) {
          running = true;
          this.tick()
            .catch((err: unknown) => console.error("Push notifications:", err))
            .finally(() => (running = false));
        }
        schedule();
      };
      run();
      return { stop: () => clearTimeout(timer) };
    },
  };
}

export type Push = ReturnType<typeof createPush>;
