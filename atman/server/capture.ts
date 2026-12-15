// Capture by email: what a mail sent to gtd@ becomes (an Inbox item's title and note), and whether
// it really comes from the address in its From line.
//
// The mail server here doesn't check senders (no SPF, DKIM or DMARC in Postfix), so Atman does,
// with mailauth: the From domain's DMARC has to pass or, for a domain that publishes no DMARC
// record, a DKIM signature of that domain has to. Gmail and the other big providers pass. Mail
// from this server's own mailboxes passes when it was handed in logged in (localSubmission).
import { createHash } from "node:crypto";
import { authenticate } from "mailauth";
import { simpleParser } from "mailparser";

/** The longest title an emailed item gets; the subject's rest goes into the note. */
export const MAX_TITLE = 200;
/** The longest note an emailed item gets. */
export const MAX_NOTE = 20_000;
/** The host that received the mail, as its Received: lines name it. */
export const MTA = "mail.gansoazul.com.br";

/** The domain of this server's own mailboxes. */
export const LOCAL_DOMAIN = "gansoazul.com.br";

/** A DNS lookup, as dns.promises.resolve does it; replaced in tests. */
export type Resolver = (name: string, rrtype: string) => Promise<unknown>;

export type SenderCheck =
  /** The From address is genuine: `from` is it, in lower case. */
  | { result: "pass"; from: string }
  /** Not genuine, or not a mail one sender sent: dropped. */
  | { result: "fail"; reason: string }
  /** A DNS lookup failed: try again later. */
  | { result: "retry"; reason: string };

const lower = (s: string) => s.trim().toLowerCase();

/** Whether `domain` is `of` or one of its subdomains, or `of` one of `domain`'s (relaxed alignment). */
function aligned(domain: string, of: string): boolean {
  const a = lower(domain);
  const b = lower(of);
  return a === b || a.endsWith("." + b) || b.endsWith("." + a);
}

/**
 * The sender of a mail handed in on this server's port 587 by someone logged in, as a
 * @gansoazul.com.br address: such mail stays here, so no one signs it and DMARC can't pass. null
 * for any other mail.
 *
 * It holds when the newest Received: line, which this server's Postfix wrote (a sender's own
 * Received: lines sit below it), says "with ESMTPSA" (logged in, over TLS), and the envelope sender
 * (Return-Path, written on delivery; Postfix drops any the sender sent) is the From address. Postfix
 * lets a login use only the addresses it owns (smtpd_sender_login_maps with
 * reject_known_sender_login_mismatch on submission), so no one can send as someone else.
 */
export async function localSubmission(source: Buffer): Promise<string | null> {
  const mail = await simpleParser(source, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true });
  const lines = mail.headerLines;
  const received = lines.find((l) => l.key === "received")?.line.replace(/\r?\n[ \t]+/g, " ") ?? "";
  const by = new RegExp(`\\sby ${MTA.replaceAll(".", "\\.")} \\(Postfix\\) with ESMTPSA\\s`, "i");
  if (!by.test(received + " ")) return null;
  const froms = mail.from?.value ?? [];
  if (lines.filter((l) => l.key === "from").length !== 1 || froms.length !== 1 || !froms[0]!.address) return null;
  const from = lower(froms[0]!.address);
  if (from.slice(from.lastIndexOf("@") + 1) !== LOCAL_DOMAIN) return null;
  const paths = lines.filter((l) => l.key === "return-path");
  if (paths.length !== 1) return null;
  const envelope = /<([^<>\s]+)>/.exec(paths[0]!.line)?.[1];
  return envelope && lower(envelope) === from ? from : null;
}

/**
 * Checks that the mail comes from the one address in its From line. The connecting address and
 * HELO come from the newest Received: line, which is the one this server's Postfix wrote (the
 * sender's own Received: lines sit below it), and the envelope sender from Return-Path.
 */
export async function checkSender(source: Buffer, options: { resolver?: Resolver } = {}): Promise<SenderCheck> {
  const local = await localSubmission(source);
  if (local) return { result: "pass", from: local };
  const res = await authenticate(source, {
    trustReceived: true,
    mta: MTA,
    disableArc: true,
    disableBimi: true,
    ...(options.resolver ? { resolver: options.resolver as never } : {}),
  });
  const { dkim } = res;
  if (dkim.fromFields !== 1 || dkim.fromSyntax !== "valid" || dkim.headerFrom.length !== 1)
    return { result: "fail", reason: "not one From address" };
  const from = lower(dkim.headerFrom[0]!);
  const domain = from.slice(from.lastIndexOf("@") + 1);
  const dmarc = res.dmarc ? res.dmarc.status.result : "none";
  if (dmarc === "pass") return { result: "pass", from };
  if (dmarc === "temperror") return { result: "retry", reason: "DMARC lookup failed" };
  if (dmarc === "none") {
    const signed = dkim.results.some(
      (r) => r.status.result === "pass" && typeof r.signingDomain === "string" && aligned(r.signingDomain, domain),
    );
    if (signed) return { result: "pass", from };
    if (dkim.results.some((r) => r.status.result === "temperror"))
      return { result: "retry", reason: "DKIM lookup failed" };
    return { result: "fail", reason: "no DMARC record and no DKIM signature of the From domain" };
  }
  return { result: "fail", reason: `DMARC ${dmarc}` };
}

export interface Captured {
  /** The mail's own id (Message-ID), or a hash of it when it has none: the same mail twice is one item. */
  key: string;
  /** The subject (or the body's first line), #tags still in it. */
  title: string;
  /** The body as plain text, without the signature, and a line naming attachments not kept. */
  note: string;
}

/** The body's text: line breaks made \n, the signature (after a "-- " line) cut, blank runs shortened. */
export function cleanBody(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const sig = lines.findIndex((l) => l === "-- " || l === "--");
  const kept = (sig >= 0 ? lines.slice(0, sig) : lines).map((l) => l.trimEnd());
  return kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cut(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/** What a mail becomes: its title and note. */
export async function parseMail(source: Buffer): Promise<Captured> {
  const mail = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true });
  const key = mail.messageId?.trim() || createHash("sha256").update(source).digest("hex");
  let body = cleanBody(mail.text ?? "");
  let title = (mail.subject ?? "").replace(/\s+/g, " ").trim();
  if (!title) {
    // No subject: the body's first line is the title, and leaves the note.
    const lines = body.split("\n");
    const first = lines.findIndex((l) => l.trim());
    if (first >= 0) {
      title = lines[first]!.replace(/\s+/g, " ").trim();
      body = lines
        .slice(first + 1)
        .join("\n")
        .trim();
    }
  }
  if (!title) title = "(No subject)";
  if (title.length > MAX_TITLE) {
    body = (title + (body ? "\n\n" + body : "")).trim();
    title = cut(title, MAX_TITLE);
  }
  const files = mail.attachments
    .filter((a) => !(a.related && !a.filename))
    .map((a) => a.filename?.replace(/\s+/g, " ").trim() || "unnamed");
  const extra = files.length ? `Attachments not kept: ${files.join(", ")}` : "";
  const note = cut(body, MAX_NOTE - (extra ? extra.length + 2 : 0));
  return { key, title, note: [note, extra].filter(Boolean).join("\n\n") };
}

/** The Inbox item's id for a mail: the same for the same mail to the same user, so it is added once. */
export function itemId(userId: string, key: string): string {
  return (
    "m-" +
    createHash("sha256")
      .update(userId + "\n" + key)
      .digest("hex")
      .slice(0, 32)
  );
}
