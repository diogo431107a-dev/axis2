// Capture by email: what the mailbox round does with each mail, with a stand-in mailbox, sender
// check and Heimdall.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { itemId } from "./capture.ts";
import { handleMail, MAX_MAIL_BYTES, pollOnce, type CaptureDeps, type Mailbox } from "./mailbox.ts";
import { openDb, Store } from "./store.ts";

const mail = (from: string, subject: string) =>
  Buffer.from(`From: ${from}\r\nSubject: ${subject}\r\nMessage-ID: <${subject}@x>\r\n\r\nBody\r\n`);

/** The sender check passes for anyone whose subject doesn't say "forged" or "dns". */
function deps(store: Store, lines: string[] = []): CaptureDeps {
  return {
    store,
    log: (l) => lines.push(l),
    check: async (src) => {
      const text = src.toString();
      if (text.includes("forged")) return { result: "fail", reason: "DMARC fail" };
      if (text.includes("dns")) return { result: "retry", reason: "DMARC lookup failed" };
      return { result: "pass", from: /^From: (.*)$/m.exec(text)![1]!.trim().toLowerCase() };
    },
    lookup: async (email) => {
      if (email === "down@example.com") throw new Error("Heimdall /internal/user-by-email answered 503");
      if (email === "ana@example.com") return { id: "id-ana", allowed: true };
      if (email === "fay@example.com") return { id: "id-fay", allowed: false };
      return null;
    },
  };
}

/** A mailbox holding these mails; `deleted` lists the uids the round deleted. */
function fakeMailbox(mails: { size?: number; source: Buffer }[]) {
  const deleted: number[] = [];
  const box: Mailbox = {
    async read(handle) {
      for (const [i, m] of mails.entries()) {
        const uid = i + 1;
        const answer = await handle({ uid, size: m.size ?? m.source.length, source: async () => m.source });
        if (answer === "delete") deleted.push(uid);
      }
    },
  };
  return { box, deleted };
}

describe("handleMail", () => {
  test("a genuine mail from an Atman user waits for their page", async () => {
    const store = new Store(openDb(":memory:"));
    assert.deepEqual(await handleMail(mail("ana@example.com", "Buy milk #personal"), deps(store)), {
      action: "captured",
      userId: "id-ana",
    });
    const [m] = store.pendingMail("id-ana");
    assert.equal(m?.title, "Buy milk #personal");
    assert.equal(m?.note, "Body");
    assert.equal(m?.id, itemId("id-ana", "<Buy milk #personal@x>"));
    assert.equal((await handleMail(mail("ana@example.com", "Buy milk #personal"), deps(store))).action, "known");
    assert.equal(store.pendingMail("id-ana").length, 1);
  });

  test("forged mail, strangers and plans without Atman are dropped; DNS trouble is retried", async () => {
    const store = new Store(openDb(":memory:"));
    assert.equal((await handleMail(mail("ana@example.com", "forged"), deps(store))).action, "dropped");
    assert.equal((await handleMail(mail("who@example.com", "Hi"), deps(store))).action, "dropped");
    assert.deepEqual(await handleMail(mail("fay@example.com", "Hi"), deps(store)), {
      action: "dropped",
      reason: "plan without Atman",
      userId: "id-fay",
    });
    assert.equal((await handleMail(mail("ana@example.com", "dns"), deps(store))).action, "retry");
    assert.deepEqual(store.pendingMail("id-ana"), []);
    assert.deepEqual(store.pendingMail("id-fay"), []);
  });
});

describe("pollOnce", () => {
  test("handled mail is deleted from the mailbox; mail that can't be handled yet stays", async () => {
    const store = new Store(openDb(":memory:"));
    const lines: string[] = [];
    const { box, deleted } = fakeMailbox([
      { source: mail("ana@example.com", "One") },
      { source: mail("ana@example.com", "forged") },
      { source: mail("ana@example.com", "dns") },
      { source: mail("down@example.com", "Two") },
      { source: mail("ana@example.com", "Huge"), size: MAX_MAIL_BYTES + 1 },
    ]);
    await pollOnce(box, deps(store, lines));
    assert.deepEqual(deleted, [1, 2, 5]);
    assert.deepEqual(
      store.pendingMail("id-ana").map((m) => m.title),
      ["One"],
    );
    assert.equal(lines.length, 5);
    assert.match(lines[0]!, /^Mail 1: captured for user id-ana$/);
    for (const l of lines) assert.doesNotMatch(l, /example\.com|One|Two|Huge/, "no addresses or content in the log");
  });
});
