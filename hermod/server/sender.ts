// Sends letters whose moment has come: every minute it asks the store for due letters, looks up
// each owner's email in Heimdall right then (Hermod never stores it), and sends. A failure is
// tried again later, with growing pauses, for as long as it takes.
import { dayLabel, localDate } from "../shared/dates.ts";
import type { DueLetter, Letters } from "./letters.ts";
import type { Mail, Mailer } from "./mail.ts";

/** Who a letter goes to now, or null if the account is gone. Throws when it can't be told. */
export type FindRecipient = (owner: string) => Promise<{ email: string; name: string } | null>;

export interface SenderOptions {
  letters: Letters;
  /** null while there is no SMTP password: letters wait. */
  mailer: Mailer | null;
  findRecipient: FindRecipient;
  /** Where the letters are, for the line at the foot of each one. */
  publicUrl?: string;
  /** How often to look. Default: every minute. */
  intervalMs?: number;
}

/** The email a letter becomes. */
export function composeMail(letter: DueLetter, to: { email: string; name: string }, publicUrl?: string): Mail {
  const written = localDate(new Date(letter.createdAt));
  const subject = letter.subject.trim() || `A letter from ${written}`;
  const foot = [
    "-- ",
    `You wrote this on ${dayLabel(written)} and asked Hermod to deliver it on ${dayLabel(letter.deliverOn)}.`,
  ];
  if (publicUrl) foot.push(`Your letters: ${publicUrl}`);
  const body = letter.body.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  return { to: { name: to.name, address: to.email }, subject, text: `${body}\n\n${foot.join("\n")}\n` };
}

export function startSender(options: SenderOptions): { stop: () => Promise<void>; runOnce: () => Promise<number> } {
  const { letters, mailer, findRecipient, publicUrl } = options;
  let running: Promise<number> | null = null;

  async function sendDue(): Promise<number> {
    if (!mailer) return 0;
    let sent = 0;
    // Batches of 20, until nothing is due (letters that just failed wait for their retry time).
    for (;;) {
      const due = letters.dueLetters(20);
      if (due.length === 0) return sent;
      for (const letter of due) {
        try {
          const to = await findRecipient(letter.owner);
          if (!to) {
            // Deleted in Heimdall: the deleted-users watch removes its letters soon.
            letters.markFailed(letter, "The account is gone");
            continue;
          }
          await mailer.send(composeMail(letter, to, publicUrl));
          letters.markSent(letter.id);
          sent++;
          console.log(`Sent letter ${letter.id} of user ${letter.owner}, due ${letter.deliverOn}`);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          letters.markFailed(letter, message);
          console.error(`Could not send letter ${letter.id} (attempt ${letter.attempts + 1}): ${message}`);
        }
      }
    }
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
      console.error("Sending letters failed:", err instanceof Error ? err.message : err),
    );
  tick();
  const timer = setInterval(tick, options.intervalMs ?? 60_000);
  timer.unref();
  /** Stops looking, and waits for a run in progress, so a letter sent is also marked sent. */
  async function stop(): Promise<void> {
    clearInterval(timer);
    await running?.catch(() => undefined);
  }
  return { stop, runOnce };
}
