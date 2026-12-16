import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "./db.ts";
import { MemoryMailer } from "./mail.ts";
import { createStore, type Store } from "./store.ts";
import { composeSummary, createSummaries, startSummarySender, type Summaries } from "./summary.ts";

let db: DatabaseSync;
let store: Store;
let summaries: Summaries;
let cal: string;

const at = (instant: string) => Date.parse(instant);

const timed = (calendarId: string, title: string, start: string, end: string, location = "") => ({
  calendarId,
  title,
  allDay: false,
  start,
  end,
  location,
  description: "",
  url: "",
});
const allDay = (calendarId: string, title: string, start: string, end: string) => ({
  ...timed(calendarId, title, start, end),
  allDay: true,
});

beforeEach(() => {
  db = openDatabase(":memory:");
  store = createStore(db);
  summaries = createSummaries(db);
  cal = store.createCalendar("odin", { name: "Personal" }).id;
  store.putSettings("odin", { homeZone: "America/Sao_Paulo", dailyEmail: true, dailyEmailTime: "07:00" });
});

describe("who is due", () => {
  it("is due from the chosen time in the home zone, once a day", () => {
    // 09:59 UTC is 06:59 in São Paulo.
    expect(summaries.due(at("2026-12-16T09:59:00Z"))).toEqual([]);
    const [due] = summaries.due(at("2026-12-16T10:00:00Z"));
    expect(due).toEqual({ owner: "odin", day: "2026-12-16", zone: "America/Sao_Paulo", time: "07:00", attempts: 0 });
    summaries.markDone("odin", "2026-12-16");
    expect(summaries.due(at("2026-12-16T20:00:00Z"))).toEqual([]);
    expect(summaries.due(at("2026-12-17T10:00:00Z"))).toHaveLength(1);
  });

  it("is never due while it is off, nor for users without settings", () => {
    store.putSettings("odin", { homeZone: "America/Sao_Paulo", dailyEmail: false });
    store.createCalendar("thor", { name: "Personal" });
    expect(summaries.due(at("2026-12-16T12:00:00Z"))).toEqual([]);
  });

  it("waits after a failure, longer each time, and starts afresh the next day", () => {
    const now = at("2026-12-16T10:00:00Z");
    summaries.markFailed(summaries.due(now)[0]!, now);
    expect(summaries.due(now + 4 * 60_000)).toEqual([]);
    const again = summaries.due(now + 5 * 60_000)[0]!;
    expect(again.attempts).toBe(1);
    summaries.markFailed(again, now + 5 * 60_000);
    expect(summaries.due(now + 19 * 60_000)).toEqual([]);
    expect(summaries.due(now + 20 * 60_000)[0]!.attempts).toBe(2);
    expect(summaries.due(at("2026-12-17T10:00:00Z"))[0]!.attempts).toBe(0);
  });
});

describe("the day's events", () => {
  it("lists the day in the home zone, from shown calendars, own and shared", () => {
    const hidden = store.createCalendar("odin", { name: "Moon", visible: false }).id;
    const freya = store.createCalendar("freya", { name: "Freya's" }).id;
    store.putShare("freya", freya, "odin", "read");
    store.createEvent("odin", timed(cal, "Dentist", "2026-12-16T12:00:00Z", "2026-12-16T13:00:00Z"));
    store.createEvent("odin", allDay(cal, "Holiday", "2026-12-16", "2026-12-17"));
    store.createEvent("odin", allDay(hidden, "Full moon", "2026-12-16", "2026-12-17"));
    store.createEvent("freya", timed(freya, "Dinner", "2026-12-16T22:00:00Z", "2026-12-16T23:00:00Z"));
    // 01:00 UTC on the 17th is still the 16th in São Paulo; 03:00 UTC is the 17th.
    store.createEvent("odin", timed(cal, "Late", "2026-12-17T01:00:00Z", "2026-12-17T01:30:00Z"));
    store.createEvent("odin", timed(cal, "Tomorrow", "2026-12-17T03:00:00Z", "2026-12-17T04:00:00Z"));
    const titles = summaries.events("odin", "2026-12-16", "America/Sao_Paulo").map((e) => e.title);
    expect(titles).toEqual(["Holiday", "Dentist", "Dinner", "Late"]);
  });
});

describe("the email", () => {
  const to = { email: "odin@example.com", name: "Odin" };

  it("lists times on the home zone's clock, with calendars and places", () => {
    const mail = composeSummary(
      "2026-12-16",
      "America/Sao_Paulo",
      [
        { title: "Trip", calendar: "Travel", allDay: true, start: "2026-12-15", end: "2026-12-18", location: "" },
        {
          title: "Dentist",
          calendar: "Personal",
          allDay: false,
          start: "2026-12-16T12:00:00Z",
          end: "2026-12-16T13:00:00Z",
          location: "Rua X, 123",
        },
        {
          title: "Flight",
          calendar: "Travel",
          allDay: false,
          start: "2026-12-17T01:00:00Z",
          end: "2026-12-17T09:00:00Z",
          location: "",
        },
      ],
      to,
      "07:00",
      "https://chronos.example.com",
    );
    expect(mail.to).toEqual({ name: "Odin", address: "odin@example.com" });
    expect(mail.subject).toBe("Your day: 2026-12-16 W51-3 Wed, 3 events");
    expect(mail.text).toBe(
      [
        "2026-12-16 W51-3 Wed, on the clock of America/Sao_Paulo",
        "",
        "All day      Trip (Travel; day 2/3, 2026-12-15 to 2026-12-17)",
        "09:00–10:00  Dentist (Personal)",
        "             Rua X, 123",
        "22:00–24:00  Flight (Travel; until 2026-12-17 06:00)",
        "",
        "-- ",
        "Chronos sends this at 07:00 on days with events. Turn it off in Settings.",
        "https://chronos.example.com",
        "",
      ].join("\n"),
    );
  });
});

describe("the sender", () => {
  it("sends on days with events, skips the rest, and retries when sending fails", async () => {
    const mailer = new MemoryMailer();
    let now = at("2026-12-16T10:00:00Z");
    const sender = startSummarySender({
      summaries,
      mailer,
      findRecipient: async () => ({ email: "odin@example.com", name: "Odin" }),
      now: () => now,
      intervalMs: 3_600_000,
    });
    await sender.runOnce();
    expect(mailer.sent).toHaveLength(0); // no events today: nothing, and done for the day

    store.createEvent("odin", timed(cal, "Lunch", "2026-12-17T15:00:00Z", "2026-12-17T16:00:00Z"));
    now = at("2026-12-17T10:00:00Z");
    mailer.failWith = new Error("connection refused");
    await sender.runOnce();
    expect(mailer.sent).toHaveLength(0);
    mailer.failWith = null;
    await sender.runOnce();
    expect(mailer.sent).toHaveLength(0); // waiting to retry
    now += 5 * 60_000;
    await sender.runOnce();
    expect(mailer.sent.map((m) => m.subject)).toEqual(["Your day: 2026-12-17 W51-4 Thu, 1 event"]);
    await sender.runOnce();
    expect(mailer.sent).toHaveLength(1);
    await sender.stop();
  });

  it("sends nothing without a mailer", async () => {
    store.createEvent("odin", timed(cal, "Lunch", "2026-12-16T15:00:00Z", "2026-12-16T16:00:00Z"));
    const sender = startSummarySender({
      summaries,
      mailer: null,
      findRecipient: async () => ({ email: "odin@example.com", name: "Odin" }),
      now: () => at("2026-12-16T10:00:00Z"),
    });
    expect(await sender.runOnce()).toBe(0);
    await sender.stop();
    expect(summaries.due(at("2026-12-16T10:00:00Z"))).toHaveLength(1);
  });

  it("forgets the state of users deleted in Heimdall", () => {
    summaries.markDone("odin", "2026-12-16");
    store.forgetOwners(["odin"], 1);
    expect(db.prepare("SELECT count(*) AS n FROM daily_emails").get()).toEqual({ n: 0 });
  });
});
