import { createECDH, createPublicKey, verify } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "./db.ts";
import { createPush, type Push } from "./push.ts";
import { StoreError, createStore, type Store } from "./store.ts";
import { encrypt, fromB64url, isPushEndpoint, vapidAuthorization } from "./webpush.ts";

describe("encryption (RFC 8291)", () => {
  // Fixed keys and salt. The result was checked by decrypting it with http_ece 1.2.1, the
  // independent implementation the web-push package uses.
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(Buffer.alloc(32, 7));
  const device = { p256dh: ua.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 9).toString("base64url") };

  it("gives the known result for known keys", () => {
    const out = encrypt(Buffer.from("When I grow up, I want to be a watermelon"), device, {
      salt: Buffer.alloc(16, 5),
      senderPrivateKey: Buffer.alloc(32, 3),
    });
    expect(out.toString("base64url")).toBe(
      "BQUFBQUFBQUFBQUFBQUFBQAAEABBBFkat3HrvP1tnLkJTRBlKK3Rpp1EwsH2J_CJ7Fi5xhrfn05qvw0EXAxpOjxorXyXynK-ZN70om_s0mPdmKkngPD6BUP_rATUR9BJ3I3Hyl8mTem0vcyZV0wqJh0yN8JDO0DSWL3dwnP_Y6tFDduOPRMHjT_Pl1JiqLU0",
    );
  });

  it("uses a fresh key and salt for every message", () => {
    const a = encrypt(Buffer.from("x"), device);
    const b = encrypt(Buffer.from("x"), device);
    expect(a.subarray(0, 16).equals(b.subarray(0, 16))).toBe(false);
    expect(a.readUInt32BE(16)).toBe(4096);
    expect(a[20]).toBe(65);
  });
});

describe("VAPID (RFC 8292)", () => {
  it("signs a JWT for the push service's origin that the public key verifies", () => {
    const db = openDatabase(":memory:");
    const push = createPush(db, { subject: "https://chronos.example.com" });
    const keys = db.prepare("SELECT public_key, private_key FROM push_keys").get() as {
      public_key: string;
      private_key: string;
    };
    expect(push.publicKey).toBe(keys.public_key);
    const header = vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      { publicKey: keys.public_key, privateKey: keys.private_key },
      "https://chronos.example.com",
      Date.UTC(2026, 11, 16, 12),
    );
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(m[4]).toBe(keys.public_key);
    expect(JSON.parse(fromB64url(m[2]!).toString())).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: Date.UTC(2026, 11, 16, 12) / 1000 + 12 * 3600,
      sub: "https://chronos.example.com",
    });
    const point = fromB64url(keys.public_key);
    const key = createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: point.subarray(1, 33).toString("base64url"),
        y: point.subarray(33).toString("base64url"),
      },
      format: "jwk",
    });
    expect(
      verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: "ieee-p1363" }, fromB64url(m[3]!)),
    ).toBe(true);
    // Made once, then kept.
    expect(createPush(db, { subject: "x" }).publicKey).toBe(push.publicKey);
  });

  it("sends only to the browsers' push services", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://wns2-db5p.notify.windows.com/w/?token=abc")).toBe(true);
    expect(isPushEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
    expect(isPushEndpoint("https://localhost/x")).toBe(false);
    expect(isPushEndpoint("https://evil.example/googleapis.com")).toBe(false);
    expect(isPushEndpoint("https://googleapis.com.evil.example/x")).toBe(false);
  });
});

// ── Devices and the timer ─────────────────────────────────────────────────────────────────────

let db: DatabaseSync;
let store: Store;
let push: Push;
let clock: number;
let sent: { endpoint: string; ttl: string }[];
let answer: number;
let cal: string;

const ua = createECDH("prime256v1");
ua.generateKeys();
const keys = { p256dh: ua.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") };
const endpoint = (n: number) => `https://fcm.googleapis.com/fcm/send/device-${n}`;

const at = (iso: string) => Date.parse(iso);
/** Moves the clock, the store's (which stamps events) and the timer's together. */
function setClock(time: string | number) {
  clock = typeof time === "number" ? time : at(time);
  vi.setSystemTime(clock);
}

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  db = openDatabase(":memory:");
  store = createStore(db);
  setClock("2026-12-16T12:00:00Z");
  sent = [];
  answer = 201;
  push = createPush(db, {
    subject: "https://chronos.example.com",
    now: () => clock,
    fetcher: (async (url: string, init: RequestInit) => {
      sent.push({ endpoint: url, ttl: (init.headers as Record<string, string>).TTL! });
      return new Response(null, { status: answer });
    }) as typeof fetch,
  });
  cal = store.createCalendar("odin", { name: "Personal" }).id;
  store.putSettings("odin", { homeZone: "Europe/Lisbon" });
});

function event(start: string, end = start, over: Record<string, unknown> = {}) {
  return store.createEvent("odin", {
    calendarId: cal,
    title: "Dentist",
    allDay: false,
    start,
    end,
    location: "",
    description: "",
    url: "",
    ...over,
  }).id;
}

function refusal(fn: () => unknown): StoreError {
  try {
    fn();
  } catch (err) {
    if (err instanceof StoreError) return err;
    throw err;
  }
  throw new Error("expected a StoreError");
}

describe("devices", () => {
  it("adds, lists, takes over and removes devices", () => {
    const d = push.addDevice("odin", { endpoint: endpoint(1), keys, label: "Chrome on Windows" });
    expect(push.devices("odin")).toEqual([expect.objectContaining({ id: d.id, label: "Chrome on Windows" })]);
    // Someone else signs in on the same browser and turns notifications on: it becomes theirs.
    push.addDevice("freya", { endpoint: endpoint(1), keys, label: "" });
    expect(push.devices("odin")).toEqual([]);
    expect(push.devices("freya")).toEqual([expect.objectContaining({ id: d.id, label: "Chrome on Windows" })]);
    expect(refusal(() => push.removeDevice("odin", d.id)).status).toBe(404);
    push.removeDevice("freya", d.id);
    expect(push.devices("freya")).toEqual([]);
  });

  it("refuses addresses that aren't push services and keys of the wrong size", () => {
    expect(refusal(() => push.addDevice("odin", { endpoint: "https://127.0.0.1/x", keys })).code).toBe("invalid");
    expect(refusal(() => push.addDevice("odin", { endpoint: endpoint(1), keys: { ...keys, auth: "AAAA" } })).code).toBe(
      "invalid",
    );
  });

  it("goes with the user's other data when Heimdall deletes them", () => {
    push.addDevice("odin", { endpoint: endpoint(1), keys });
    store.forgetOwners(["odin"], 1);
    expect(push.devices("odin")).toEqual([]);
  });
});

describe("the timer", () => {
  beforeEach(() => {
    push.addDevice("odin", { endpoint: endpoint(1), keys, label: "Phone" });
    push.addDevice("odin", { endpoint: endpoint(2), keys, label: "Laptop" });
  });

  it("notifies every device at an event's start, once", async () => {
    setClock("2026-12-16T11:00:00Z"); // made an hour before
    const id = event("2026-12-16T14:30:00Z", "2026-12-16T15:15:00Z", { location: "Rua Augusta 12" });
    setClock("2026-12-16T14:29:30Z");
    expect(await push.tick()).toBe(0);
    setClock("2026-12-16T14:30:20Z");
    const due = push.due();
    expect(due).toEqual([
      {
        owner: "odin",
        eventId: id,
        at: "2026-12-16T14:30:00Z",
        message: {
          title: "Dentist",
          body: "14:30–15:15 · Personal · Rua Augusta 12",
          tag: `chronos-${id}-2026-12-16T14:30:00Z`,
          url: `/month/2026-12?event=${id}`,
        },
      },
    ]);
    expect(await push.tick()).toBe(1);
    expect(sent.map((s) => s.endpoint).sort()).toEqual([endpoint(1), endpoint(2)]);
    expect(sent[0]!.ttl).toBe("900");
    setClock(clock + 60_000);
    expect(await push.tick()).toBe(0);
    expect(push.devices("odin")[1]!.lastSentAt).toBe(new Date(at("2026-12-16T14:30:20Z")).toISOString());
  });

  it("notifies the chosen minutes before, on the home zone's clock", async () => {
    store.putSettings("odin", { homeZone: "America/Sao_Paulo", notifyBefore: 10 });
    setClock("2026-12-16T11:00:00Z");
    event("2026-12-16T17:00:00Z", "2026-12-16T19:00:00Z");
    setClock("2026-12-16T16:50:05Z");
    expect(push.due().map((d) => [d.at, d.message.body])).toEqual([["2026-12-16T16:50:00Z", "14:00–16:00 · Personal"]]);
  });

  it("follows an event that moved, and forgets one deleted", async () => {
    setClock("2026-12-16T11:00:00Z");
    const id = event("2026-12-16T14:00:00Z");
    const e = store.event("odin", id);
    store.putEvent("odin", id, { ...e, start: "2026-12-16T16:00:00Z", end: "2026-12-16T16:00:00Z" });
    setClock("2026-12-16T14:00:30Z");
    expect(push.due()).toEqual([]);
    setClock("2026-12-16T16:00:30Z");
    expect(push.due()).toHaveLength(1);
    store.deleteEvent("odin", id);
    expect(push.due()).toEqual([]);
  });

  it("sends what is up to 15 minutes late, skips older, and skips events made after their time", async () => {
    setClock("2026-12-16T11:00:00Z");
    event("2026-12-16T13:40:00Z", "2026-12-16T13:40:00Z", { title: "Missed" });
    event("2026-12-16T13:50:00Z", "2026-12-16T13:50:00Z", { title: "Late" });
    setClock("2026-12-16T14:00:00Z");
    event("2026-12-16T13:55:00Z", "2026-12-16T13:55:00Z", { title: "Written down afterwards" });
    expect(push.due().map((d) => d.message.title)).toEqual(["Late"]);
  });

  it("notifies all-day events at allDayAt on their first day, or never", async () => {
    setClock("2026-12-15T11:00:00Z");
    event("2026-12-16", "2026-12-18", { allDay: true, title: "Trip" });
    setClock("2026-12-16T08:00:10Z"); // 08:00 in Lisbon
    expect(push.due().map((d) => [d.message.title, d.message.body, d.message.url])).toEqual([
      ["Trip", "2026-12-16 – 2026-12-17 · Personal", expect.stringMatching(/^\/month\/2026-12\?event=/)],
    ]);
    setClock("2026-12-17T08:00:10Z");
    expect(push.due()).toEqual([]);
    store.putSettings("odin", { homeZone: "Europe/Lisbon", allDayAt: null });
    setClock("2026-12-16T08:00:10Z");
    expect(push.due()).toEqual([]);
  });

  it("stays quiet for hidden calendars, and notifies people a calendar is shared with", async () => {
    setClock("2026-12-16T11:00:00Z");
    event("2026-12-16T14:00:00Z");
    store.putShare("odin", cal, "freya", "read");
    push.addDevice("freya", { endpoint: endpoint(3), keys });
    store.updateCalendar("odin", cal, { visible: false });
    setClock("2026-12-16T14:00:30Z");
    expect(push.due().map((d) => d.owner)).toEqual(["freya"]);
  });

  it("groups more than three at once into one", async () => {
    setClock("2026-12-16T11:00:00Z");
    for (const t of ["A", "B", "C", "D"]) event("2026-12-16T14:00:00Z", "2026-12-16T14:00:00Z", { title: t });
    setClock("2026-12-16T14:00:30Z");
    expect(await push.tick()).toBe(1);
    expect(sent).toHaveLength(2);
  });

  it("forgets a device its push service says is gone, and keeps the error of other failures", async () => {
    answer = 410;
    expect(await push.test("odin")).toEqual({ sent: 0, failed: 2 });
    expect(push.devices("odin")).toEqual([]);
    push.addDevice("odin", { endpoint: endpoint(1), keys });
    answer = 500;
    expect(await push.test("odin")).toEqual({ sent: 0, failed: 1 });
    expect(push.devices("odin")[0]!.lastError).toBe("500");
  });
});
