// Capture by email: the sender check (with a key and DNS made up for the test) and what a mail
// becomes.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, test } from "node:test";
import { dkimSign } from "mailauth/lib/dkim/sign";
import {
  checkSender,
  cleanBody,
  itemId,
  localSubmission,
  MAX_NOTE,
  MAX_TITLE,
  parseMail,
  type Resolver,
} from "./capture.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PUBLIC = publicKey.export({ type: "spki", format: "der" }).toString("base64");
const PRIVATE = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const RECEIVED =
  "Received: from mail.example.com (mail.example.com [192.0.2.10])\r\n" +
  "\tby mail.gansoazul.com.br (Postfix) with ESMTPS id 4AbCdE\r\n" +
  "\tfor <gtd@gansoazul.com.br>; Tue, 15 Dec 2026 10:00:00 -0300\r\n";

function message(from: string, subject: string, body = "Body text\r\n", extra = ""): string {
  return (
    `From: ${from}\r\nTo: gtd@gansoazul.com.br\r\nSubject: ${subject}\r\n` +
    `Message-ID: <abc123@example.com>\r\nDate: Tue, 15 Dec 2026 10:00:00 -0300\r\n` +
    `MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n${extra}\r\n${body}`
  );
}

/** As Postfix leaves it: Return-Path and its own Received: line on top. */
async function delivered(msg: string, domain = "example.com"): Promise<Buffer> {
  const signed = await dkimSign(msg, {
    signatureData: [{ signingDomain: domain, selector: "s1", privateKey: PRIVATE }],
  });
  assert.deepEqual(signed.errors, []);
  return Buffer.from(`Return-Path: <bounce@${domain}>\r\n` + RECEIVED + signed.signatures + msg);
}

function noData(): never {
  throw Object.assign(new Error("no data"), { code: "ENODATA" });
}

/** DNS for example.com: the DKIM key, and a DMARC record unless `dmarc` is null. */
function dns(dmarc: string | null = "v=DMARC1; p=reject", fail?: string): Resolver {
  return async (name, rr) => {
    if (fail && name === fail) throw Object.assign(new Error("timeout"), { code: "ETIMEOUT" });
    if (rr === "TXT" && name === "s1._domainkey.example.com") return [[`v=DKIM1; k=rsa; p=${PUBLIC}`]];
    if (rr === "TXT" && name === "_dmarc.example.com" && dmarc) return [[dmarc]];
    return noData();
  };
}

describe("checkSender", () => {
  test("a mail signed by the From domain, which publishes DMARC, passes", async () => {
    const src = await delivered(message("Ana <Ana@Example.com>", "Hello"));
    assert.deepEqual(await checkSender(src, { resolver: dns() }), { result: "pass", from: "ana@example.com" });
  });

  test("a mail changed after it was signed fails", async () => {
    const src = (await delivered(message("ana@example.com", "Hello"))).toString().replace("Hello", "Hacked");
    const r = await checkSender(Buffer.from(src), { resolver: dns() });
    assert.equal(r.result, "fail");
  });

  test("an unsigned mail fails where the domain has DMARC", async () => {
    const src = Buffer.from("Return-Path: <x@example.com>\r\n" + RECEIVED + message("ana@example.com", "Hi"));
    assert.equal((await checkSender(src, { resolver: dns() })).result, "fail");
  });

  test("without a DMARC record, a DKIM signature of the From domain is enough, and none is not", async () => {
    const signed = await delivered(message("ana@example.com", "Hello"));
    assert.equal((await checkSender(signed, { resolver: dns(null) })).result, "pass");
    const unsigned = Buffer.from("Return-Path: <x@example.com>\r\n" + RECEIVED + message("ana@example.com", "Hi"));
    assert.equal((await checkSender(unsigned, { resolver: dns(null) })).result, "fail");
  });

  test("a DNS failure means try again later", async () => {
    const src = await delivered(message("ana@example.com", "Hello"));
    assert.equal((await checkSender(src, { resolver: dns(undefined, "_dmarc.example.com") })).result, "retry");
  });

  test("a mail from two addresses fails", async () => {
    const src = await delivered(message("ana@example.com, bo@example.com", "Hello"));
    assert.equal((await checkSender(src, { resolver: dns() })).result, "fail");
  });
});

describe("mail from this server's own mailboxes", () => {
  /** As Postfix leaves a mail handed in on 587: Return-Path and its own Received: line on top. */
  const local = (returnPath: string, from: string, how = "ESMTPSA", extra = "") =>
    Buffer.from(
      `Return-Path: <${returnPath}>\r\n` +
        "Received: from localhost (localhost [127.0.0.1])\r\n" +
        `\tby mail.gansoazul.com.br (Postfix) with ${how} id 4XyZ\r\n` +
        "\tfor <gtd@gansoazul.com.br>; Tue, 15 Dec 2026 10:00:00 -0300\r\n" +
        extra +
        message(from, "Call Ana #work"),
    );
  const noDns: Resolver = async () => {
    throw new Error("no DNS for local mail");
  };

  test("a logged-in sender whose envelope is the From address passes, without DNS", async () => {
    const src = local("Diogo@gansoazul.com.br", "Diogo <diogo@GansoAzul.com.br>");
    assert.equal(await localSubmission(src), "diogo@gansoazul.com.br");
    assert.deepEqual(await checkSender(src, { resolver: noDns }), { result: "pass", from: "diogo@gansoazul.com.br" });
  });

  test("an envelope that isn't the From address, or no login, doesn't count", async () => {
    assert.equal(await localSubmission(local("comercial@gansoazul.com.br", "diogo@gansoazul.com.br")), null);
    assert.equal(await localSubmission(local("diogo@gansoazul.com.br", "diogo@gansoazul.com.br", "ESMTPS")), null);
    assert.equal(await localSubmission(local("diogo@gansoazul.com.br", "diogo@gansoazul.com.br", "ESMTPSAX")), null);
  });

  test("only for the server's own domain, one From and one Return-Path", async () => {
    assert.equal(await localSubmission(local("ana@example.com", "ana@example.com")), null);
    assert.equal(
      await localSubmission(local("diogo@gansoazul.com.br", "diogo@gansoazul.com.br, ds@gansoazul.com.br")),
      null,
    );
    const twice = local("diogo@gansoazul.com.br", "diogo@gansoazul.com.br", "ESMTPSA", "Return-Path: <x@y.z>\r\n");
    assert.equal(await localSubmission(twice), null);
  });

  test("a forged logged-in Received: line below this server's own doesn't count", async () => {
    const forged = Buffer.from(
      "Return-Path: <diogo@gansoazul.com.br>\r\n" +
        RECEIVED +
        "Received: from localhost (localhost [127.0.0.1])\r\n" +
        "\tby mail.gansoazul.com.br (Postfix) with ESMTPSA id FAKE\r\n" +
        "\tfor <gtd@gansoazul.com.br>; Tue, 15 Dec 2026 09:00:00 -0300\r\n" +
        message("diogo@gansoazul.com.br", "Hi"),
    );
    assert.equal(await localSubmission(forged), null);
    const r = await checkSender(forged, {
      resolver: async (name, rr) =>
        rr === "TXT" && name === "_dmarc.gansoazul.com.br" ? [["v=DMARC1; p=quarantine"]] : noData(),
    });
    assert.equal(r.result, "fail");
  });
});

describe("parseMail", () => {
  test("the subject is the title, #tags and all, and the body the note, without its signature", async () => {
    const m = await parseMail(
      Buffer.from(
        message(
          "a@example.com",
          "  Call   the dentist #personal ",
          "Number is 555\r\n\r\n\r\n\r\nSoon\r\n-- \r\nAna\r\n",
        ),
      ),
    );
    assert.deepEqual(m, {
      key: "<abc123@example.com>",
      title: "Call the dentist #personal",
      note: "Number is 555\n\nSoon",
    });
  });

  test("with no subject, the body's first line is the title", async () => {
    const m = await parseMail(Buffer.from(message("a@example.com", "", "\r\nBuy milk\r\nand bread\r\n")));
    assert.equal(m.title, "Buy milk");
    assert.equal(m.note, "and bread");
    const empty = await parseMail(Buffer.from(message("a@example.com", "", "")));
    assert.equal(empty.title, "(No subject)");
  });

  test("an HTML-only mail gives its text", async () => {
    const m = await parseMail(
      Buffer.from(
        message("a@example.com", "Read", "<p>First <b>bold</b></p><p>Second</p>").replace("text/plain", "text/html"),
      ),
    );
    assert.match(m.note, /First bold/);
    assert.match(m.note, /Second/);
    assert.doesNotMatch(m.note, /</);
  });

  test("attachments are named, not kept", async () => {
    const src =
      "From: a@example.com\r\nSubject: Receipt\r\nMIME-Version: 1.0\r\n" +
      'Content-Type: multipart/mixed; boundary="b"\r\n\r\n' +
      "--b\r\nContent-Type: text/plain\r\n\r\nSee attached\r\n" +
      '--b\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="receipt.pdf"\r\n' +
      "Content-Transfer-Encoding: base64\r\n\r\nJVBERi0=\r\n--b--\r\n";
    const m = await parseMail(Buffer.from(src));
    assert.equal(m.note, "See attached\n\nAttachments not kept: receipt.pdf");
    assert.equal(m.key.length, 64);
  });

  test("a long subject is cut, and kept whole in the note; a long body is cut", async () => {
    const long = "word ".repeat(100).trim();
    const m = await parseMail(Buffer.from(message("a@example.com", long, "x".repeat(MAX_NOTE + 50))));
    assert.equal(m.title.length, MAX_TITLE);
    assert.ok(m.title.endsWith("…"));
    assert.ok(m.note.startsWith(long + "\n\n"));
    assert.equal(m.note.length, MAX_NOTE);
  });
});

test("cleanBody ends lines the same way and trims", () => {
  assert.equal(cleanBody("a  \r\nb\r\n\r\n\r\nc\n--\nsig"), "a\nb\n\nc");
});

test("itemId is the same for the same mail and user, and an id data-exchange accepts", () => {
  assert.equal(itemId("u1", "<k>"), itemId("u1", "<k>"));
  assert.notEqual(itemId("u1", "<k>"), itemId("u2", "<k>"));
  assert.match(itemId("u1", "<k>"), /^m-[0-9a-f]{32}$/);
});
