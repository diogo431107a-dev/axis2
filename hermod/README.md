# Hermod

Letters to your future self. Write a letter, pick the day, and Hermod emails it to you then, from `hermod@gansoazul.com.br`. Until then it is sealed, like a message in a bottle: not even you can read it. It is in **Tier 2** and up.

Hermóðr rode nine nights to carry a message; Hermod waits from a month to ten years.

| Layer    | Technology                                                                           |
| -------- | ------------------------------------------------------------------------------------ |
| Frontend | React 19, Vite 8, Tailwind CSS 4                                                     |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`, `nodemailer` for sending    |
| Database | `/var/lib/axis2-hermod/hermod.db` on a server, `data/hermod.db` in development       |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`, which also gives the address on the day  |
| Mail     | The mail server's submission port (127.0.0.1:587, STARTTLS), as the mailbox `hermod` |

```
shared/
  dates.ts        ISO dates and weeks (from Chronos), used by the server and the page
  rules.ts        the delivery window (a month to ten years), the send time and the limits
server/
  app.ts          routes, /healthz
  index.ts        start-up: the API, the sender, and forgetting users deleted in Heimdall
  letters.ts      every query of letters: each one is limited to its owner; Your data
  sender.ts       sends the letters whose moment has come, and retries
  mail.ts         SMTP, or the log (from Heimdall's)
  db.ts           SQLite schema and migrations (PRAGMA user_version)
web/
  App.tsx         the whole UI
  inputs/         the date field and its Monday-first month (from Chronos)
  About.tsx       the About box, opened from the name at the top left
  YourData.tsx    the "Your data" box: JSON export and import
deploy/
  axis2-hermod.service  systemd unit (sandboxed), with the mailbox password as a credential
  axis2-hermod.caddy    Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Writing.** A letter has a subject, a plain-text body (up to 100,000 characters) and a delivery date. The date is 6 months from today unless you pick another, with shortcuts from 1 month to 10 years. The earliest is the same day next month (from the 31st, the last day of the next month) and the latest is ten years from today. "Today" is always the server's, in its time zone, so the page and the server agree. Each user can have 100 letters waiting.

**Delivery.** Letters go out at **09:00, server time** (America/Sao_Paulo on gansoazul.com.br), on their day. Every minute the sender looks for letters whose moment has come. For each it asks Heimdall for the owner's **current** confirmed email address and name (`GET /internal/email`, only reachable from this machine), sends, and marks the letter sent. Hermod never stores an address, so a letter follows its owner's email changes. A letter whose day passed while the server was down goes out when it is back.

The email is plain text, `To: <name> <address>`, with your subject (or "A letter from 2026-12-15" without one) and a closing line saying when you wrote it and for which day. It carries `Auto-Submitted: auto-generated`, so out-of-office replies stay quiet. Replies go to the hermod@ mailbox.

**Retries.** When Heimdall can't be reached or sending fails, the letter waits 5 minutes, then 15, an hour, three hours, then every six hours, for as long as it takes. The page shows it as **Retrying** with the time of the next attempt. A letter is marked sent only after the mail server took it; shutting down waits for a letter being sent. Without a mailbox password Hermod sends nothing and letters wait: unlike Heimdall it never writes letters to the log on a server, since that would count as delivered.

**Sealed.** Hermod is for the moment you are about to give up, or might forget: a letter read early loses that. So once scheduled (after a confirmation), a letter is sealed until it has been sent. Nobody can read, change, re-date or cancel it, and the server enforces this: the list, `GET /api/letters/:id` and the answer to scheduling carry only its id, dates and status. Its subject can be peeked at, after a warning on the page, through its own endpoint; the body never leaves the server before the email does. The letter stays sealed while it is **Sending** (or **Retrying**), and opens under **Sent**, as your copy, once the mail server took it. A sent copy can be deleted; the email stays in your inbox. Only deleting the account in Heimdall removes a sealed letter.

**Plans.** A letter is sent even if its owner's plan no longer includes Hermod by then: it was written while it did. Opening Hermod to read the copies still needs Tier 2.

**Owners.** A letter belongs to Heimdall's **id** for its user, never the username or email. Every query is limited to the signed-in user's own letters; someone else's answers `404`, the same as one that doesn't exist.

**Deleted users.** When a user is deleted in Heimdall, Hermod hears of it within the hour (and at start-up) and deletes their letters for good, waiting or sent. A letter due in between isn't sent: Heimdall no longer knows the account.

## Development

```bash
pnpm --filter heimdall dev    # Heimdall on http://127.0.0.1:4000
pnpm --filter hermod dev      # Hermod at http://127.0.0.1:5190, the API on 127.0.0.1:4017
```

Hermod needs Heimdall running to sign in, and Heimdall learns of it from `heimdall/dev-modules/hermod.json`. Open it at `127.0.0.1`, not `localhost`. `dev.env` sets `MAIL_MODE=log`, so letters are written to the console instead of being sent. Data goes in `data/hermod.db`.

`pnpm --filter hermod test` runs the API and the sender against a stand-in Heimdall, on a clock the tests move.

## API

Every endpoint requires a Heimdall session on a plan that includes Hermod (`401 { error, loginUrl }` otherwise). Writes must be `application/json` and come from Hermod's own origin (`403` otherwise).

| Method | Path                     | Description                                                                           |
| ------ | ------------------------ | ------------------------------------------------------------------------------------- |
| GET    | /api/me                  | `{ id, username, name, tier, tierLabel, accountUrl }`                                 |
| GET    | /api/rules               | `{ today, earliest, suggested, latest, sendTime, timeZone, limits }`, by the server   |
| GET    | /api/letters             | Your letters, by delivery date: sealed ones without content, sent ones with a preview |
| GET    | /api/letters/:id         | A sealed letter's dates, or a whole sent letter                                       |
| GET    | /api/letters/:id/subject | `{ subject }`: only the subject, for peeking at a sealed letter                       |
| POST   | /api/letters             | Schedule (and seal) a letter: `{ subject, body, deliverOn }`                          |
| DELETE | /api/letters/:id         | Delete the copy of a sent letter (`409` for a sealed one)                             |
| GET    | /api/data                | Your data: every letter as one JSON file                                              |
| PUT    | /api/data                | Replace your letters with such a file (`?preview=1`: only count)                      |
| GET    | /healthz                 | `ok` while the service runs                                                           |

A sealed letter is `{ id, sealed: true, deliverOn, createdAt, status, retryAt }`, with `status` `scheduled` or `sending`, and `retryAt` set after a failed attempt. A sent letter is `{ id, sealed: false, subject, body, preview, deliverOn, createdAt, updatedAt, sentAt, status: "sent", retryAt: null }` (the list leaves out `body`).

`/api/data` follows the contract of [`@axis2/data-exchange`](../packages/data-exchange/README.md). The file is `{ "format": "hermod", "version": 2, "exportedAt", "letters": [{ id, subject, body, deliverOn, createdAt, updatedAt, sentAt }] }`. The file holds sealed letters in full, so it is a whole backup, and opening it breaks their seal. On import a letter without an `id` is added (and sealed); a sealed letter can't be changed, and stays even when the file leaves it out; a sent copy can only be kept as it is or left out (deleted). `sentAt`, `createdAt` and `updatedAt` are only there to read, so an old file never sends a letter twice: a sent letter that was deleted comes back as a new one, and its past date is refused.

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/suite.env` and `/etc/axis2/hermod.env`:

| Variable                 | What it is                                                           |
| ------------------------ | -------------------------------------------------------------------- |
| `HOST`, `PORT`           | Where the API listens (127.0.0.1:4017)                               |
| `AXIS_MODULE`            | `hermod`, the name Heimdall checks plans by                          |
| `PUBLIC_URL`             | Hermod's address, for the closing line of each letter                |
| `HEIMDALL_INTERNAL_URL`  | Where the server reaches Heimdall (also for the address on the day)  |
| `HEIMDALL_PUBLIC_URL`    | Where the browser signs in                                           |
| `MAIL_MODE`              | `log` on localhost or an IP address (WSL): letters go to the journal |
| `STATE_DIRECTORY`        | The database's folder, set by systemd                                |
| `SMTP_HOST`, `SMTP_PORT` | Default `127.0.0.1`, `587`                                           |
| `SMTP_USER`, `MAIL_FROM` | Default `hermod`, `Hermod <hermod@gansoazul.com.br>`                 |

The time zone is the server's (systemd passes on `/etc/localtime`).

### Turning on sending

The mailbox `hermod@gansoazul.com.br` is the Linux user `hermod` on the mail server, which signs mailboxes in by their user name. Its password goes in a root-only file, never in the repository:

```bash
sudo vim /etc/axis2/hermod-smtp.password    # one line: the mailbox's password
sudo chmod 600 /etc/axis2/hermod-smtp.password
sudo systemctl restart axis2-hermod
journalctl -u axis2-hermod -n 20            # no "No SMTP password" line
```

The installer makes the file empty if it is missing and never replaces it. While it is empty, letters wait.

## Installing and data

```bash
sudo bash deploy/install.sh hermod localhost           # WSL: https://localhost:9460
sudo bash deploy/install.sh hermod gansoazul.com.br    # https://hermod.gansoazul.com.br
```

With a real domain, `hermod.<domain>` needs a DNS record first, unless there is a wildcard. Heimdall must be from the same Axis 2 release or later, since Hermod uses its `/internal/email`. Every user's letters are in `/var/lib/axis2-hermod/hermod.db`, one SQLite file. It holds everyone's private letters, so keep backups where only you can read them, and make them with the service stopped.
