// Hermod's API and sender end to end, through HTTP, against a stand-in for Heimdall, on a clock
// the tests move. Letters go out at 09:00 in the server's time zone, so the tests fix that zone.
process.env.TZ = "America/Sao_Paulo";

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { addMonthsToDate, dayLabel } from "../shared/dates.ts";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import type { Letters } from "./letters.ts";
import { MemoryMailer } from "./mail.ts";
import { composeMail, startSender, type FindRecipient } from "./sender.ts";

// The stand-in Heimdall: the cookie heimdall2_sid=<username> signs that user in. "fay" is on a
// plan without Hermod. "bob" has been deleted.
const USERS: Record<string, { id: string; tier: string }> = {
  ana: { id: "id-ana", tier: "2" },
  bob: { id: "id-bob", tier: "2" },
  cyd: { id: "id-cyd", tier: "3" },
  fay: { id: "id-fay", tier: "none" },
};
const DELETED = [{ seq: 1, id: "id-bob" }];
const asked: string[] = [];

function listen(server: Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
}

const heimdall = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/whoami") {
    asked.push(url.searchParams.get("module") ?? "");
    const name = /heimdall2_sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const u = USERS[name];
    if (!u) return res.writeHead(401).end();
    if (u.tier === "none") return res.writeHead(403).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ id: u.id, username: name, name: name.toUpperCase(), tier: u.tier }));
  }
  if (url.pathname === "/internal/deleted") {
    const afterSeq = Number(url.searchParams.get("after"));
    const deleted = DELETED.filter((d) => d.seq > afterSeq);
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ deleted, last: deleted.at(-1)?.seq ?? afterSeq }));
  }
  res.writeHead(404).end();
});

// 2026-12-15 12:00 in São Paulo: "today" is 2026-12-15.
let now = new Date("2026-12-15T12:00:00-03:00");
const setNow = (iso: string) => {
  now = new Date(iso);
};

let base: string;
let db: DatabaseSync;
let letters: Letters;
let hermod: Server;
let h2Url: string;

before(async () => {
  h2Url = await listen(heimdall);
  db = openDatabase(":memory:");
  const made = createApp({
    db,
    heimdall: { internalUrl: h2Url, publicUrl: "https://heimdall.test" },
    clock: () => now,
  });
  letters = made.letters;
  hermod = createServer(made.app);
  base = await listen(hermod);
});

after(() => {
  hermod.close();
  heimdall.close();
  db.close();
});

beforeEach(() => {
  setNow("2026-12-15T12:00:00-03:00");
  db.exec("DELETE FROM letters");
});

/** A request to Hermod as `user`, from Hermod's own origin. */
async function api(user: string, method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: {
      cookie: `heimdall2_sid=${user}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

const write = (user: string, fields: Record<string, unknown>) =>
  api(user, "POST", "/api/letters", { subject: "Hello", body: "Dear me", deliverOn: "2027-06-15", ...fields });

/** Sends every letter whose moment has come, once. */
async function sendDue() {
  const { s } = sender();
  try {
    await s.runOnce();
  } finally {
    await s.stop();
  }
}

/** A sender with a mailer in memory, and a Heimdall that knows ana's and cyd's addresses. */
function sender(options: { findRecipient?: FindRecipient; noMailer?: boolean } = {}) {
  const mailer = new MemoryMailer();
  const found: string[] = [];
  const s = startSender({
    letters,
    mailer: options.noMailer ? null : mailer,
    findRecipient:
      options.findRecipient ??
      (async (owner) => {
        found.push(owner);
        return owner === "id-ana" ? { email: "ana@example.com", name: "Ana" } : null;
      }),
    publicUrl: "https://hermod.test",
    intervalMs: 3_600_000,
  });
  return { mailer, found, s };
}

describe("access", () => {
  test("only signed-in users on a plan with Hermod get in, and Heimdall is asked about Hermod", async () => {
    assert.equal((await api("nobody", "GET", "/api/letters")).status, 401);
    const fay = await api("fay", "GET", "/api/letters");
    assert.equal(fay.status, 401);
    assert.equal(fay.body?.noAccess, true);
    assert.equal((await api("ana", "GET", "/api/letters")).status, 200);
    assert.equal(asked.at(-1), "hermod");
  });

  test("writes from another origin are refused", async () => {
    const res = await fetch(base + "/api/letters", {
      method: "POST",
      headers: { cookie: "heimdall2_sid=ana", origin: "https://evil.test", "Content-Type": "application/json" },
      body: JSON.stringify({ subject: "x", body: "y", deliverOn: "2027-06-15" }),
    });
    assert.equal(res.status, 403);
  });

  test("/healthz answers ok", async () => {
    assert.equal(await (await fetch(base + "/healthz")).text(), "ok");
  });
});

describe("writing letters", () => {
  test("the rules give today's window by the server's clock", async () => {
    const { body } = await api("ana", "GET", "/api/rules");
    assert.equal(body?.today, "2026-12-15");
    assert.equal(body?.earliest, "2027-01-15");
    assert.equal(body?.suggested, "2027-06-15");
    assert.equal(body?.latest, "2036-12-15");
    assert.equal(body?.sendTime, "09:00");
    assert.equal(body?.timeZone, "America/Sao_Paulo");
  });

  test("a letter can be scheduled from a month to ten years ahead", async () => {
    const made = await write("ana", {});
    assert.equal(made.status, 201);
    assert.equal(made.body?.status, "scheduled");
    assert.equal(made.body?.deliverOn, "2027-06-15");
    assert.equal((await write("ana", { deliverOn: "2027-01-15" })).status, 201);
    assert.equal((await write("ana", { deliverOn: "2036-12-15" })).status, 201);
    const early = await write("ana", { deliverOn: "2027-01-14" });
    assert.equal(early.status, 400);
    assert.match(String(early.body?.error), /earliest delivery date is 2027-01-15/);
    assert.equal((await write("ana", { deliverOn: "2036-12-16" })).status, 400);
    assert.equal((await write("ana", { deliverOn: "2027-02-30" })).status, 400);
    assert.equal((await write("ana", { subject: " ", body: "" })).status, 400);
    assert.equal((await write("ana", { subject: "x".repeat(201) })).status, 400);
    assert.equal((await write("ana", { body: "x".repeat(100_001) })).status, 400);
    assert.equal((await write("ana", { deliverOn: 20270615 })).status, 400);
  });

  test("a month from the 31st is the end of the next month", () => {
    assert.equal(addMonthsToDate("2027-01-31", 1), "2027-02-28");
    assert.equal(addMonthsToDate("2028-01-31", 1), "2028-02-29");
    assert.equal(addMonthsToDate("2026-12-15", 120), "2036-12-15");
  });

  test("letters are the owner's alone", async () => {
    const id = String((await write("ana", {})).body?.id);
    assert.equal((await api("cyd", "GET", `/api/letters/${id}`)).status, 404);
    assert.equal((await api("cyd", "GET", `/api/letters/${id}/subject`)).status, 404);
    assert.equal((await api("cyd", "DELETE", `/api/letters/${id}`)).status, 404);
    assert.deepEqual((await api("cyd", "GET", "/api/letters")).body, []);
    assert.equal((await api("ana", "GET", `/api/letters/${id}/subject`)).body?.subject, "Hello");
  });

  test("a waiting letter is sealed: nothing of what it says reaches the page", async () => {
    const made = await write("ana", { subject: "Secret subject", body: "Secret body" });
    const id = String(made.body?.id);
    const list = await api("ana", "GET", "/api/letters");
    const one = await api("ana", "GET", `/api/letters/${id}`);
    for (const res of [made, list, one]) {
      assert.doesNotMatch(res.text, /Secret/);
    }
    assert.deepEqual(one.body, {
      id,
      sealed: true,
      deliverOn: "2027-06-15",
      createdAt: new Date("2026-12-15T12:00:00-03:00").toISOString(),
      status: "scheduled",
      retryAt: null,
    });
    // Only the subject, and only when asked for on its own.
    assert.deepEqual((await api("ana", "GET", `/api/letters/${id}/subject`)).body, { subject: "Secret subject" });
  });

  test("a sealed letter can't be changed, moved or cancelled", async () => {
    const id = String((await write("ana", {})).body?.id);
    const put = await api("ana", "PUT", `/api/letters/${id}`, { subject: "x", body: "y", deliverOn: "2027-07-01" });
    assert.equal(put.status, 404);
    const cancel = await api("ana", "DELETE", `/api/letters/${id}`);
    assert.equal(cancel.status, 409);
    assert.match(String(cancel.body?.error), /sealed/);
    assert.equal((await api("ana", "GET", `/api/letters/${id}`)).status, 200);
    assert.equal(letters.findSubject(id, "id-ana"), "Hello");
  });

  test("at most 100 letters wait per user", async () => {
    for (let i = 0; i < 100; i++)
      letters.createLetter("id-cyd", { subject: `L${i}`, body: "", deliverOn: "2027-06-15" });
    const refused = await write("cyd", {});
    assert.equal(refused.status, 409);
    assert.match(String(refused.body?.error), /100 letters waiting/);
    assert.equal((await write("ana", {})).status, 201);
  });
});

describe("sending", () => {
  test("a letter goes out at 09:00 on its day, to the address Heimdall gives then, and only once", async () => {
    const made = (await write("ana", { deliverOn: "2027-06-15", body: "Dear me,\r\nhello.  \n\n" })).body!;
    const { mailer, found, s } = sender();
    try {
      setNow("2027-06-15T08:59:00-03:00");
      assert.equal(await s.runOnce(), 0);
      assert.equal((await api("ana", "GET", `/api/letters/${made.id}`)).body?.status, "scheduled");
      setNow("2027-06-15T09:00:00-03:00");
      assert.equal((await api("ana", "GET", `/api/letters/${made.id}`)).body?.status, "sending");
      assert.equal(await s.runOnce(), 1);
      assert.deepEqual(found, ["id-ana"]);
      assert.equal(mailer.sent.length, 1);
      const mail = mailer.sent[0]!;
      assert.deepEqual(mail.to, { name: "Ana", address: "ana@example.com" });
      assert.equal(mail.subject, "Hello");
      assert.equal(
        mail.text,
        "Dear me,\nhello.\n\n-- \nYou wrote this on 2026-12-15 W51-2 Tue and asked Hermod to deliver it on 2027-06-15 W24-2 Tue.\nYour letters: https://hermod.test\n",
      );
      const sentLetter = (await api("ana", "GET", `/api/letters/${made.id}`)).body!;
      assert.equal(sentLetter.status, "sent");
      assert.equal(sentLetter.sealed, false);
      assert.equal(sentLetter.body, "Dear me,\r\nhello.  \n\n");
      assert.equal(sentLetter.sentAt, new Date("2027-06-15T09:00:00-03:00").toISOString());
      assert.equal(await s.runOnce(), 0);
      assert.equal(mailer.sent.length, 1);
    } finally {
      await s.stop();
    }
  });

  test("a letter stays sealed while it is being sent, and opens once sent; then its copy can be deleted", async () => {
    const made = (await write("ana", { deliverOn: "2027-06-15", body: "Secret body" })).body!;
    setNow("2027-06-15T10:00:00-03:00");
    const sending = await api("ana", "GET", `/api/letters/${made.id}`);
    assert.equal(sending.body?.status, "sending");
    assert.equal(sending.body?.sealed, true);
    assert.doesNotMatch(sending.text, /Secret/);
    assert.equal((await api("ana", "DELETE", `/api/letters/${made.id}`)).status, 409);
    await sendDue();
    const list = (await api("ana", "GET", "/api/letters")).body as unknown as { preview: string; body?: string }[];
    assert.equal(list[0]!.preview, "Secret body");
    assert.equal(list[0]!.body, undefined);
    assert.equal((await api("ana", "DELETE", `/api/letters/${made.id}`)).status, 204);
    assert.equal((await api("ana", "GET", `/api/letters/${made.id}`)).status, 404);
  });

  test("a sent letter's list entry has a preview, not the whole letter", async () => {
    await write("ana", { body: "x".repeat(500), deliverOn: "2027-01-20" });
    setNow("2027-01-20T10:00:00-03:00");
    await sendDue();
    const list = (await api("ana", "GET", "/api/letters")).body as unknown as { preview: string; body?: string }[];
    assert.equal(list[0]!.preview.length, 160);
    assert.equal(list[0]!.body, undefined);
  });

  test("a letter missed while the server was down goes out when it comes back", async () => {
    await write("ana", { deliverOn: "2027-01-20" });
    await write("ana", { deliverOn: "2027-06-15" });
    setNow("2027-01-25T03:00:00-03:00");
    const { mailer, s } = sender();
    try {
      assert.equal(await s.runOnce(), 1);
      assert.equal(mailer.sent.length, 1);
    } finally {
      await s.stop();
    }
  });

  test("a failed attempt is tried again later, and the page is told when", async () => {
    const made = (await write("ana", { deliverOn: "2027-06-15" })).body!;
    setNow("2027-06-15T09:00:00-03:00");
    const { mailer, s } = sender();
    try {
      mailer.failWith = new Error("Connection refused");
      assert.equal(await s.runOnce(), 0);
      const failing = (await api("ana", "GET", `/api/letters/${made.id}`)).body!;
      assert.equal(failing.status, "sending");
      assert.equal(failing.retryAt, new Date("2027-06-15T09:05:00-03:00").toISOString());
      mailer.failWith = null;
      setNow("2027-06-15T09:04:00-03:00");
      assert.equal(await s.runOnce(), 0);
      setNow("2027-06-15T09:05:00-03:00");
      assert.equal(await s.runOnce(), 1);
      const sent = (await api("ana", "GET", `/api/letters/${made.id}`)).body!;
      assert.equal(sent.status, "sent");
      assert.equal(sent.retryAt, null);
    } finally {
      await s.stop();
    }
  });

  test("when Heimdall can't be reached, or the account is gone, nothing is sent and it waits", async () => {
    await write("ana", { deliverOn: "2027-06-15" });
    await write("cyd", { deliverOn: "2027-06-15" });
    setNow("2027-06-15T09:00:00-03:00");
    const { mailer, s } = sender({
      findRecipient: async (owner) => {
        if (owner === "id-ana") throw new Error("Heimdall unreachable");
        return null;
      },
    });
    try {
      assert.equal(await s.runOnce(), 0);
      assert.equal(mailer.sent.length, 0);
      const list = (await api("ana", "GET", "/api/letters")).body as unknown as { retryAt: string | null }[];
      assert.ok(list[0]!.retryAt);
    } finally {
      await s.stop();
    }
  });

  test("without a mailer (no SMTP password yet) letters wait", async () => {
    const made = (await write("ana", { deliverOn: "2027-06-15" })).body!;
    setNow("2027-06-16T09:00:00-03:00");
    const { s } = sender({ noMailer: true });
    try {
      assert.equal(await s.runOnce(), 0);
      assert.equal((await api("ana", "GET", `/api/letters/${made.id}`)).body?.retryAt, null);
    } finally {
      await s.stop();
    }
  });

  test("an empty subject becomes the day it was written", () => {
    const mail = composeMail(
      {
        id: "x",
        owner: "id-ana",
        subject: " ",
        body: "Hi",
        deliverOn: "2028-01-01",
        createdAt: "2026-12-15T15:00:00.000Z",
        attempts: 0,
      },
      { email: "ana@example.com", name: "Ana" },
    );
    assert.equal(mail.subject, "A letter from 2026-12-15");
    assert.match(mail.text, /deliver it on 2028-01-01 2027-W52-6 Sat\.\n$/);
  });

  test("days are written the suite's way", () => {
    assert.equal(dayLabel("2026-12-15"), "2026-12-15 W51-2 Tue");
    assert.equal(dayLabel("2027-01-01"), "2027-01-01 2026-W53-5 Fri");
    assert.equal(dayLabel("2029-12-31"), "2029-12-31 2030-W01-1 Mon");
  });
});

describe("your data", () => {
  test("the file round-trips with nothing changed", async () => {
    await write("ana", {});
    const file = (await api("ana", "GET", "/api/data")).body!;
    assert.equal(file.format, "hermod");
    const result = await api("ana", "PUT", "/api/data", file);
    assert.equal(result.status, 200);
    assert.deepEqual((result.body!.summary as Record<string, unknown>).letters, {
      added: 0,
      changed: 0,
      deleted: 0,
      unchanged: 1,
    });
  });

  test("an import adds letters; a sealed one can't be changed and stays; a sent one is kept or left out", async () => {
    const waiting = (await write("ana", { deliverOn: "2027-06-15" })).body!;
    const early = (await write("ana", { deliverOn: "2027-01-20" })).body!;
    setNow("2027-01-20T10:00:00-03:00");
    await sendDue();
    const file = (await api("ana", "GET", "/api/data")).body! as { letters: Record<string, unknown>[] };
    const sentItem = file.letters.find((l) => l.id === early.id)!;
    assert.ok(sentItem.sentAt);
    // The file is a whole backup: it holds sealed letters as they were written.
    assert.equal(file.letters.find((l) => l.id === waiting.id)!.body, "Dear me");

    // Changing the sent letter is refused, and the error says where.
    const changedSent = structuredClone(file);
    changedSent.letters.find((l) => l.id === early.id)!.body = "Rewritten";
    const refused = await api("ana", "PUT", "/api/data", changedSent);
    assert.equal(refused.status, 400);
    assert.match(String(refused.body?.error), /letters\[\d\].*been sent/);

    // So is changing or moving a sealed one.
    for (const field of ["subject", "deliverOn"] as const) {
      const changedSealed = structuredClone(file);
      changedSealed.letters.find((l) => l.id === waiting.id)![field] = field === "subject" ? "Renamed" : "2027-07-01";
      const sealed = await api("ana", "PUT", "/api/data", changedSealed);
      assert.equal(sealed.status, 400);
      assert.match(String(sealed.body?.error), /sealed/);
    }

    // A new letter needs a date at least a month away.
    const tooSoon = structuredClone(file);
    tooSoon.letters.push({ subject: "New", body: "x", deliverOn: "2027-02-01" });
    assert.equal((await api("ana", "PUT", "/api/data", tooSoon)).status, 400);

    // A sent letter brought back by an old file is a new one with a past date: refused, never resent.
    const back = structuredClone(file);
    await api("ana", "DELETE", `/api/letters/${early.id}`);
    assert.equal((await api("ana", "PUT", "/api/data", back)).status, 400);
    await sendDue(); // nothing is due: the copy stays deleted
    assert.equal((await api("ana", "GET", "/api/letters")).body?.length, 1);

    // Leaving the sealed letter out doesn't cancel it.
    const empty = structuredClone(file);
    empty.letters = [{ subject: "Added", body: "x", deliverOn: "2027-03-01" }];
    const applied = await api("ana", "PUT", "/api/data", empty);
    assert.equal(applied.status, 200);
    assert.deepEqual((applied.body!.summary as Record<string, unknown>).letters, {
      added: 1,
      changed: 0,
      deleted: 0,
      unchanged: 1,
    });
    const list = await api("ana", "GET", "/api/letters");
    assert.equal(list.body?.length, 2);
    assert.ok((list.body as unknown as { sealed: boolean }[]).every((l) => l.sealed));
    assert.doesNotMatch(list.text, /Added/);
  });

  test("an import deletes a sent copy the file leaves out", async () => {
    await write("ana", { deliverOn: "2027-01-20" });
    setNow("2027-01-20T10:00:00-03:00");
    await sendDue();
    const file = (await api("ana", "GET", "/api/data")).body! as { letters: unknown[] };
    file.letters = [];
    const applied = await api("ana", "PUT", "/api/data", file);
    assert.equal((applied.body!.summary as { letters: { deleted: number } }).letters.deleted, 1);
    assert.deepEqual((await api("ana", "GET", "/api/letters")).body, []);
  });

  test("an import can't leave more than 100 letters waiting", async () => {
    const file = (await api("ana", "GET", "/api/data")).body! as { letters: unknown[] };
    for (let i = 0; i < 101; i++) file.letters.push({ subject: `L${i}`, body: "", deliverOn: "2027-06-15" });
    const res = await api("ana", "PUT", "/api/data", file);
    assert.equal(res.status, 400);
    assert.deepEqual((await api("ana", "GET", "/api/letters")).body, []);
  });
});

test("the letters of users deleted in Heimdall go", async () => {
  letters.createLetter("id-bob", { subject: "Bob's", body: "", deliverOn: "2027-06-15" });
  await write("ana", {});
  const watch = watchDeletedUsers({
    internalUrl: h2Url,
    lastSeq: () => letters.lastDeletedSeq(),
    onDeleted: (ids, seq) => void letters.forgetOwners(ids, seq),
    intervalMs: 3_600_000,
  });
  await watch.check();
  watch.stop();
  assert.equal(letters.lastDeletedSeq(), 1);
  assert.equal((db.prepare("SELECT count(*) AS n FROM letters WHERE owner = 'id-bob'").get() as { n: number }).n, 0);
  assert.equal((await api("ana", "GET", "/api/letters")).body?.length, 1);
});
