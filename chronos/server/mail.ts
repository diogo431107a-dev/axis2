// Outgoing email: plain text, from chronos@gansoazul.com.br (the daily summary). On a server it goes through the mail
// server's submission port; in development and on WSL (MAIL_MODE=log) it is written to the log.
// Copied from Hermod's server/mail.ts, with Chronos's mailbox.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import nodemailer from "nodemailer";

export interface Mail {
  to: { name: string; address: string };
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Writes every mail to the console (the journal on a server). */
export const logMailer: Mailer = {
  async send({ to, subject, text }) {
    console.log(`Mail to ${to.address}: ${subject}\n${text.replace(/^/gm, "  | ")}`);
  },
};

/** Keeps every mail in memory, for tests. Set `failWith` to make sending fail. */
export class MemoryMailer implements Mailer {
  readonly sent: Mail[] = [];
  failWith: Error | null = null;
  async send(mail: Mail): Promise<void> {
    if (this.failWith) throw this.failWith;
    this.sent.push(mail);
  }
}

export interface SmtpSettings {
  host: string;
  port: number;
  /** The name on the mail server's certificate, when connecting by IP address. */
  servername: string;
  user: string;
  password: string;
  from: string;
}

export function smtpMailer(s: SmtpSettings): Mailer {
  const transport = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.port === 465,
    requireTLS: s.port !== 465,
    auth: { user: s.user, pass: s.password },
    tls: { servername: s.servername },
  });
  return {
    async send({ to, subject, text }) {
      await transport.sendMail({
        from: s.from,
        to,
        subject,
        text,
        // Asked for by the user, but sent by a machine: out-of-office replies stay quiet.
        headers: { "Auto-Submitted": "auto-generated" },
      });
    },
  };
}

/**
 * The SMTP settings in the environment, without the password: SMTP_HOST, SMTP_PORT,
 * SMTP_SERVERNAME, SMTP_USER and MAIL_FROM. The mail server signs mailboxes in by their Linux
 * user name, so the user is "chronos", while the mail says it is from chronos@gansoazul.com.br.
 */
export function smtpSettingsFromEnv(env: NodeJS.ProcessEnv): Omit<SmtpSettings, "password"> {
  return {
    host: env.SMTP_HOST ?? "127.0.0.1",
    port: Number(env.SMTP_PORT ?? 587),
    servername: env.SMTP_SERVERNAME ?? "mail.gansoazul.com.br",
    user: env.SMTP_USER ?? "chronos",
    from: env.MAIL_FROM ?? "Chronos <chronos@gansoazul.com.br>",
  };
}

/**
 * The mailer the environment asks for, or null when there is none to send with yet. MAIL_MODE=log
 * logs; otherwise SMTP with smtpSettingsFromEnv and the password in the systemd credential
 * "smtp-password" (from /etc/axis2/chronos-smtp.password), or SMTP_PASSWORD in development.
 * Without a password Chronos sends nothing, rather than write people's days to the log, and the
 * day's email goes out once the password is there (after a restart), if that day isn't over.
 */
export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer | null {
  if (env.MAIL_MODE === "log") return logMailer;
  let password = env.SMTP_PASSWORD ?? "";
  if (!password && env.CREDENTIALS_DIRECTORY) {
    try {
      password = readFileSync(join(env.CREDENTIALS_DIRECTORY, "smtp-password"), "utf8").trim();
    } catch {
      // reported below
    }
  }
  if (!password) {
    console.error("No SMTP password (/etc/axis2/chronos-smtp.password): no daily emails are sent until it is there.");
    return null;
  }
  return smtpMailer({ ...smtpSettingsFromEnv(env), password });
}
