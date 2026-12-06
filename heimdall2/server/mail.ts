// Outgoing email: plain text, from axis@gansoazul.com.br. On a server it goes through the mail
// server's submission port; in development and on WSL (MAIL_MODE=log) it is written to the log.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import nodemailer from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Writes every mail to the console (the journal on a server), links included. */
export const logMailer: Mailer = {
  async send({ to, subject, text }) {
    console.log(`Mail to ${to}: ${subject}\n${text.replace(/^/gm, "  | ")}`);
  },
};

/** Keeps every mail in memory, for tests. */
export class MemoryMailer implements Mailer {
  readonly sent: Mail[] = [];
  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }
  /** The last mail sent to this address. */
  last(to: string): Mail | undefined {
    return this.sent.findLast((m) => m.to === to);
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
      await transport.sendMail({ from: s.from, to, subject, text });
    },
  };
}

/**
 * The mailer the environment asks for. MAIL_MODE=log logs; otherwise SMTP_HOST, SMTP_PORT,
 * SMTP_SERVERNAME and SMTP_USER, with the password in the systemd credential "smtp-password"
 * (from /etc/axis2/heimdall2-smtp.password), or SMTP_PASSWORD in development.
 */
export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer {
  if (env.MAIL_MODE === "log") return logMailer;
  const user = env.SMTP_USER ?? "axis@gansoazul.com.br";
  let password = env.SMTP_PASSWORD ?? "";
  if (!password && env.CREDENTIALS_DIRECTORY) {
    try {
      password = readFileSync(join(env.CREDENTIALS_DIRECTORY, "smtp-password"), "utf8").trim();
    } catch {
      // reported below
    }
  }
  if (!password) {
    console.error("No SMTP password (/etc/axis2/heimdall2-smtp.password). Mail is written to the log instead.");
    return logMailer;
  }
  return smtpMailer({
    host: env.SMTP_HOST ?? "127.0.0.1",
    port: Number(env.SMTP_PORT ?? 587),
    servername: env.SMTP_SERVERNAME ?? "mail.gansoazul.com.br",
    user,
    password,
    from: env.MAIL_FROM ?? `Axis <${user}>`,
  });
}
