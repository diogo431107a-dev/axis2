// Capture by email: reads the gtd@ mailbox and keeps each genuine mail from an Atman user for
// their page, which puts it in their Inbox (see the README's "Capture by email").
//
// Every mail is deleted from the mailbox once it is handled, captured or not. It stays there only
// when Heimdall or DNS can't be asked right now, to be tried again on the next round. The log
// says what happened to each mail, never what it says or who sent it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImapFlow } from "imapflow";
import { userByEmail } from "@axis2/heimdall-client/server";
import { checkSender, itemId, MTA, parseMail, type SenderCheck } from "./capture.ts";
import type { Store } from "./store.ts";

/** How often the mailbox is read. */
export const POLL_MS = 60_000;
/** Larger mail is deleted unread. The mail server itself takes 10 MB at most. */
export const MAX_MAIL_BYTES = 25 * 1024 * 1024;

/** One mail in the mailbox. */
export interface MailboxMessage {
  uid: number;
  size: number;
  source(): Promise<Buffer>;
}

/** The mailbox: hands each mail to `handle`, then deletes those it said to delete. */
export interface Mailbox {
  read(handle: (mail: MailboxMessage) => Promise<"delete" | "keep">): Promise<void>;
}

export interface CaptureDeps {
  store: Store;
  /** Whether the mail comes from its From address. Default: checkSender(). */
  check?: (source: Buffer) => Promise<SenderCheck>;
  /** The Heimdall account with that address, as userByEmail() answers. */
  lookup?: (email: string) => Promise<{ id: string; allowed: boolean } | null>;
  log?: (line: string) => void;
}

export type Outcome =
  | { action: "captured" | "known"; userId: string }
  | { action: "dropped"; reason: string; userId?: string }
  | { action: "retry"; reason: string };

/** What becomes of one mail. Throws (and the mail is kept) when Heimdall can't be reached. */
export async function handleMail(source: Buffer, deps: CaptureDeps): Promise<Outcome> {
  const check = deps.check ?? ((s: Buffer) => checkSender(s));
  const lookup = deps.lookup ?? ((email: string) => userByEmail(email, "atman"));
  const sender = await check(source);
  if (sender.result === "retry") return { action: "retry", reason: sender.reason };
  if (sender.result === "fail") return { action: "dropped", reason: sender.reason };
  const user = await lookup(sender.from);
  if (!user) return { action: "dropped", reason: "no Heimdall account with that address" };
  if (!user.allowed) return { action: "dropped", reason: "plan without Atman", userId: user.id };
  const mail = await parseMail(source);
  const added = deps.store.addMail(user.id, { id: itemId(user.id, mail.key), title: mail.title, note: mail.note });
  if (added === "full") return { action: "dropped", reason: "200 mails already waiting", userId: user.id };
  return { action: added === "added" ? "captured" : "known", userId: user.id };
}

/** One round: every mail in the mailbox is handled. */
export async function pollOnce(mailbox: Mailbox, deps: CaptureDeps): Promise<void> {
  const log = deps.log ?? console.log;
  await mailbox.read(async (m) => {
    if (m.size > MAX_MAIL_BYTES) {
      log(`Mail ${m.uid}: dropped, larger than ${MAX_MAIL_BYTES} bytes`);
      return "delete";
    }
    let outcome: Outcome;
    try {
      outcome = await handleMail(await m.source(), deps);
    } catch (err) {
      log(`Mail ${m.uid}: kept for later: ${err instanceof Error ? err.message : String(err)}`);
      return "keep";
    }
    if (outcome.action === "retry") {
      log(`Mail ${m.uid}: kept for later: ${outcome.reason}`);
      return "keep";
    }
    const who = "userId" in outcome && outcome.userId ? ` for user ${outcome.userId}` : "";
    if (outcome.action === "dropped") log(`Mail ${m.uid}: dropped${who}: ${outcome.reason}`);
    else log(`Mail ${m.uid}: ${outcome.action === "captured" ? "captured" : "already captured"}${who}`);
    return "delete";
  });
}

export interface ImapSettings {
  host: string;
  port: number;
  servername: string;
  user: string;
  password: string;
}

/**
 * IMAP_HOST, IMAP_PORT, IMAP_SERVERNAME and IMAP_USER, with the server's defaults: the mailbox
 * gtd on this machine's Dovecot, signed in by its Linux user name. The password is in the systemd
 * credential "imap-password" (from /etc/axis2/atman-imap.password), or IMAP_PASSWORD in
 * development. null when there is none: capture by email is off.
 */
export function imapSettingsFromEnv(env: NodeJS.ProcessEnv): ImapSettings | null {
  let password = env.IMAP_PASSWORD ?? "";
  if (!password && env.CREDENTIALS_DIRECTORY) {
    try {
      password = readFileSync(join(env.CREDENTIALS_DIRECTORY, "imap-password"), "utf8").trim();
    } catch {
      password = "";
    }
  }
  if (!password) return null;
  return {
    host: env.IMAP_HOST ?? "127.0.0.1",
    port: Number(env.IMAP_PORT ?? 993),
    servername: env.IMAP_SERVERNAME ?? MTA,
    user: env.IMAP_USER ?? "gtd",
    password,
  };
}

/** The mailbox's INBOX over IMAP, one connection per round. */
export function imapMailbox(s: ImapSettings): Mailbox {
  return {
    async read(handle) {
      const client = new ImapFlow({
        host: s.host,
        port: s.port,
        secure: s.port === 993,
        servername: s.servername,
        auth: { user: s.user, pass: s.password },
        logger: false,
        disableAutoIdle: true,
      });
      await client.connect();
      try {
        const lock = await client.getMailboxLock("INBOX");
        try {
          const list: { uid: number; size: number }[] = [];
          for await (const m of client.fetch("1:*", { uid: true, size: true }))
            list.push({ uid: m.uid, size: m.size ?? 0 });
          const done: number[] = [];
          for (const m of list) {
            const answer = await handle({
              uid: m.uid,
              size: m.size,
              source: async () => {
                const msg = await client.fetchOne(String(m.uid), { source: true }, { uid: true });
                if (!msg || !msg.source) throw new Error("the mail server didn't send the mail");
                return msg.source;
              },
            });
            if (answer === "delete") done.push(m.uid);
          }
          if (done.length) await client.messageDelete(done.join(","), { uid: true });
        } finally {
          lock.release();
        }
      } finally {
        await client.logout().catch(() => client.close());
      }
    },
  };
}

/** Reads the mailbox now and every POLL_MS, one round at a time. A mailbox it can't reach is logged once. */
export function watchMailbox(mailbox: Mailbox, deps: CaptureDeps, intervalMs = POLL_MS): { stop: () => void } {
  const log = deps.log ?? console.log;
  let running = false;
  let failing = false;
  const round = async () => {
    if (running) return;
    running = true;
    try {
      await pollOnce(mailbox, deps);
      if (failing) log("Capture by email: the mailbox can be read again.");
      failing = false;
    } catch (err) {
      if (!failing)
        log(`Capture by email: can't read the mailbox: ${err instanceof Error ? err.message : String(err)}`);
      failing = true;
    } finally {
      running = false;
    }
  };
  void round();
  const timer = setInterval(() => void round(), intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
