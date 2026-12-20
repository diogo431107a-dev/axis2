# Chronos

A calendar. Each user has any number of calendars (Personal, Harvest, Moon phases, Formula 1…), each with a colour, which can be shown or hidden; events are made here or imported from iCalendar (`.ics`) files. Chronos has no login of its own: it uses the sessions of [Heimdall](../heimdall/README.md), and whoever is signed in there sees their own calendars and nobody else's. It is in the **Free** plan, so everyone who registers has it.

Chronos began in Axis 1 (0.0.9). It came to Axis 2 with no calendars (Axis 1 and Axis 2 accounts are separate) and got its sharing back later.

| Layer    | Technology                                                                        |
| -------- | --------------------------------------------------------------------------------- |
| Frontend | React 19, Vite 8, Tailwind CSS 4                                                  |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                           |
| Database | `/var/lib/axis2-chronos/chronos.db` on a server, `data/chronos.db` in development |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                        |

```
shared/
  protocol.ts        API types and limits: the wire format, used by the server and the page
  dates.ts           days as YYYY-MM-DD, months, ISO 8601 weeks (Monday first)
  zones.ts           time zones: instants to wall clocks and back, with only Intl
  ics/               reading and writing iCalendar (.ics) files; repeating events unrolled (rrule)
server/
  index.ts           routes, /healthz, deleted users' calendars, graceful shutdown
  db.ts              SQLite schema and migrations (PRAGMA user_version)
  store.ts           the only place calendars and events are read and written, and who may; import, sharing
  push.ts            push notifications: the devices, and the once-a-minute check that sends them
  webpush.ts         Web Push with only node:crypto: encryption (RFC 8291) and VAPID signing (RFC 8292)
  summary.ts         the daily email: who is due, their day's events, the email, and the sender
  mail.ts            SMTP, or the log (from Hermod's)
web/
  month/             the month view and how a week is laid out
  agenda/            the days from today on, with their events
  event/             an event, and the form that edits it
  inputs/            date and time fields that write YYYY-MM-DD and HH:MM, and the small month
  dialogs/           calendars, import, settings, your data, a day's events
  format.ts          every date and time the page shows is written here
  push.ts            the service worker's registration, and turning notifications on and off here
public/
  sw.js              the service worker: shows the notifications the server pushes; caches nothing
  manifest.json      the web app manifest and its icons, for the Home Screen (needed on iPhone)
deploy/
  axis2-chronos.service  systemd unit (sandboxed), with the mailbox password as a credential
  axis2-chronos.caddy    Caddy site: /api to the service, everything else from dist/web
```

## How it works

**ISO 8601, never the browser's language.** Dates are `2026-10-13`, times `14:00` on a 24-hour clock, weeks start on Monday and are numbered the ISO way (`2026-W42`; the week with the year's first Thursday is week 1, so 2027-01-01 is in 2026-W53). A day's heading gives its week and day of the week the ISO way, Monday being 1, followed by the English name: `2026-10-13 W42-2 Tue`. The date and time fields are plain text fields with a small month to pick from, not the browser's own pickers, which would show `13/10/2026` or `2:00 PM` in some languages.

**Time zones.** A timed event is kept as two instants in UTC. Everything is shown on the clock of one **home zone**, set in Settings (the first time, the device's own). Changing it moves timed events on the screen, not in time: a Formula 1 race at 17:00 UTC shows at 14:00 in America/Sao_Paulo and at 17:00 in Europe/London. **All-day events** are plain dates, with no zone at all, so a full moon or a holiday stays on its day whatever the home zone. An event read from a file remembers the zone the file gave it, and when that zone's clock differs from the home zone, the event shows that time too ("In UTC: 2026-11-08 17:00–19:00"). Changing an event's times here drops it.

**Calendars.** Each has a name (unique, ignoring case), a colour and a show/hide switch (click the calendar in the sidebar); hidden calendars keep their events. Deleting a calendar deletes its events, after asking. Up to 50 calendars and 100,000 events.

**Events** have a title, a start and an end (or a first and a last day, for all-day ones), a location, a link and a description. An event that crosses midnight, or lasts several days, is a bar across those days in the month view. Chronos has no repeating events of its own.

**Saving.** The form saves when you press Create/Save (or Ctrl+S). Closing it with unsaved changes asks first. Every save names the version of the event it was edited from; if the event was saved elsewhere since (another tab, another device), Chronos says so and offers to load that version or to save yours over it.

**Signing out.** If the session ends while someone is editing, a banner asks them to sign in again in a new tab; the form keeps what was typed, ready to save. If a different user signs in (in another tab), the page starts over with that user's calendars: every request names the user the page belongs to, and the API refuses it (409) if someone else is signed in.

## Daily email

**Settings → Daily email** sends you, on each day that has at least one event, a plain-text email listing that day's events, at the time you pick (07:00 unless you choose another) on your home zone's clock. It is off until you turn it on. Days without events send nothing.

- **Which events:** those of the calendars you have shown in the sidebar, your own and those shared with you, that touch the day in the home zone. All-day events come first, then the rest by start time. An event that began the day before or ends the day after says so ("since 2026-12-15 22:00", "until 2026-12-17 06:00"); one over several days says which day it is ("day 2/3").
- **When:** every minute Chronos looks for users whose time has come today and who haven't had today's yet. Turning it on after today's time sends today's at once. If the server was down at that time, the email goes out when it is back, as long as the day isn't over. Each user gets at most one a day; changing the time doesn't send a second.
- **Where:** to the account's **current** confirmed address, asked of Heimdall (`GET /internal/email`) right before sending, so Chronos never stores it. An account without a confirmed address gets nothing. The email comes from `chronos@gansoazul.com.br`, with `Auto-Submitted: auto-generated`.
- **Failures:** when Heimdall can't be reached or sending fails, Chronos tries again after 5 minutes, 15, an hour, then every three hours, until the day is over. That day's email is then dropped; the next day starts afresh.

### Turning on sending

The mailbox `chronos@gansoazul.com.br` is the Linux user `chronos` on the mail server, which signs mailboxes in by their user name (as `hermod@` is the user `hermod`). Make it once, then put its password in a root-only file, never in the repository:

```bash
sudo vim /etc/axis2/chronos-smtp.password    # one line: the mailbox's password
sudo chmod 600 /etc/axis2/chronos-smtp.password
sudo systemctl restart axis2-chronos
journalctl -u axis2-chronos -n 20            # no "No SMTP password" line
```

The installer makes the file empty if it is missing and never replaces it. While it is empty, no daily emails are sent. On WSL (`localhost`) and in development, `MAIL_MODE=log` writes them to the journal (the console) instead.

## Notifications

Chronos sends a notification to each device it is turned on for, at the time of an event, even with no Chronos tab open. It uses the browsers' own Web Push, with no outside service or account: each browser brings its push service (Google for Chrome, Mozilla for Firefox, Apple for Safari, Microsoft for Edge on Windows), and the Chronos server sends to it directly.

- **Turning them on** is per device: Settings → Notifications → **Notify me on this device**. The browser asks for permission (only after a click). The device's subscription is kept under the user's Heimdall id; if someone else signs in on that browser and turns them on, it becomes theirs. The list below the button shows every device, with when it last got one and the last error, and removes any of them. **Send a test** sends one now.
- **When** is a setting for every device: at an event's start, or 5, 10, 15, 30 or 60 minutes before; all-day events at a time on their first day (08:00 by default), or never. Times are on the home zone's clock.
- **Which events:** those of the calendars the user shows, their own and those shared with them. A hidden calendar is quiet. Each person a calendar is shared with gets their own notifications.
- **How:** once a minute the server looks for events whose time has come in the last 15 minutes and that weren't sent yet, writes each down as sent, then sends it to every device of that user (more than three at once become one). It reads the events each time, so an event that moved, was deleted or imported again notifies at its new time. One more than 15 minutes late (the server was down) is skipped, and an event made after its time doesn't notify. The message is encrypted for the device, and signed with Chronos's own VAPID key, made on first start and kept in the database (`push_keys`). A device whose push service answers that it is gone is forgotten.
- **Only to push services:** a subscription must be at `*.googleapis.com`, `*.mozilla.com`, `*.push.apple.com` or `*.notify.windows.com`, over `https`, so it can't make the server post anywhere else. The server must be able to reach them over HTTPS.
- **iPhone and iPad** (iOS 16.4 and later) give notifications only to a site added to the Home Screen from Safari (Share → Add to Home Screen), opened from there. In a Safari tab, Settings says so instead of showing the button. Apple's push service is strict about the VAPID contact, Chronos's `PUBLIC_URL`, so test iPhones on the real domain, not on localhost.
- **Developing:** `http://127.0.0.1` counts as secure, so notifications work with `pnpm dev` in a normal browser window (not a private one: Chrome has no push there).

## Importing .ics files

**Import .ics** (sidebar → **Your data…**, or a calendar's pencil → _Import .ics into it_) reads the file in the browser, shows how many events it has and the days they span, and imports them into a new calendar (named after the file's `X-WR-CALNAME`) or an existing one.

- **Importing again updates.** Events are matched by their `UID` (and `RECURRENCE-ID`): changed ones are updated, new ones added, nothing is added twice. Importing the same file twice changes nothing. Changes made here to an imported event are replaced by the file's version.
- **Remove events no longer in the file** (when importing into an existing calendar) deletes the calendar's imported events the file doesn't have; events made here stay.
- **Times.** `…Z` is UTC. `TZID=` names a zone: an IANA name (`America/Sao_Paulo`, also inside longer names like `/mozilla.org/…/America/Sao_Paulo`), a Windows name from Outlook (`E. South America Standard Time`), or else the fixed offset of the file's own `VTIMEZONE`. A time with no zone is read in the file's `X-WR-TIMEZONE`, or else the home zone of the day of the import. `DURATION` stands in for a missing end.
- **Repeating events** (`RRULE`, `RDATE`, with `EXDATE` and changed occurrences) are unrolled into separate events, from 2 years before the import to 5 years after, at most 500 per event. A rule is followed on the clock of its own zone, so a weekly 09:00 in London stays at 09:00 after the clocks change. Importing the file again later fills in the years that have come into the window.
- **Left out**, and counted in the dialog: cancelled events, to-dos, journal entries and alarms.

A calendar's pencil → **Export .ics**, or its line in **Your data…**, writes it as an iCalendar file for other apps: times in UTC, all-day events as dates. Each occurrence of an unrolled repeating event gets a UID of its own (other apps would merge events that share one); `X-CHRONOS-*` properties keep the originals, so importing the file into Chronos again matches the same events.

**Your data…** (sidebar) is the one place to get data in and out: the `.ics` import and exports above, and every calendar and event, with the settings, as one JSON file, `{ "format": "chronos", "version": 2, "exportedAt", "settings", "calendars": [ … ] }`, described by [`@axis2/data-exchange`](../packages/data-exchange/README.md). Each calendar has its `id`, `name`, `color`, `visible` and `events`, in the sidebar's order; each event its `id`, `uid`, `recurrenceId`, `origin`, `title`, `allDay`, `start`, `end` (as the API has them), `sourceZone`, `location`, `description` and `url`. Importing such a file makes your calendars exactly what it says: calendars and events with one of your ids are overwritten (an event moves to the calendar the file puts it in), those without an `id` are added (an event without a `uid` gets one), and whatever the file leaves out is deleted. Calendar names must differ, ignoring case; `settings.defaultCalendarId` must be one of the file's calendars, or null.

## Using it

The sidebar has **New event**, a small month (click a day to go to its month), **Month** and **Agenda**, the **calendars** (click one to show or hide it; the pencil renames, recolours, exports, imports into or deletes it; + makes one), and **Settings** and **Your data…**.

**Month** shows weeks with their ISO numbers. Clicking an empty part of a day makes an event on it; clicking the day's number, or "+N more", lists everything on it. **Agenda** lists the days with events from today on, 60 days at a time, up to two years ahead; events over several days show on each ("day 2/3").

| Keys   | Action                                    |
| ------ | ----------------------------------------- |
| N      | New event                                 |
| T      | Today's month                             |
| ← →    | Previous and next month                   |
| M, A   | Month, Agenda                             |
| Ctrl+S | Save (in the form)                        |
| Esc    | Close a dialog (asks if the form changed) |

## Sharing

A calendar's owner shares it from its pencil → **Share**, with up to 50 people, each **Read only** or **Read & write**. A single event can't be shared on its own.

- **Who:** you type the person's exact username or email address. Chronos asks Heimdall for that one account (`findUser`); there is no list or search of the people who have accounts, and a part of a name finds nobody. Chronos keeps their id, and asks Heimdall for their current name when it shows them (`userNames`, kept five minutes).
- **At once:** the calendar appears in their sidebar under **Shared with me**, with their own colour and their own choice of whether it is shown. There is nothing to accept.
- **Plans:** someone whose plan doesn't include Chronos can be added. The dialog says so, and they see the calendar once their plan includes it.
- **Read & write** lets them add, change and delete the calendar's events, import an `.ics` into it, and move events into and out of it. The events stay the owner's, and an event moved to someone else's calendar becomes theirs. Renaming, deleting and sharing the calendar are the owner's alone.
- **Leaving:** someone a calendar is shared with can take it off their list (its pencil → **Remove from my list**). The owner can share it again.
- **Your data** holds only your own calendars, without the people they are shared with. An import that deletes a calendar ends its shares too. A user deleted in Heimdall drops out of every share within the hour.

## Plans and users

Chronos is in the Free plan, which every plan includes. It keeps Heimdall's **id** for each user, never the username or email, which can change. When a user is deleted in Heimdall, Chronos hears of it within the hour (and at start-up) and deletes their calendars, events and settings for good.

## Development

```bash
pnpm --filter heimdall dev    # Heimdall on http://127.0.0.1:4000
pnpm --filter chronos dev      # Chronos at http://127.0.0.1:5178, the API on 127.0.0.1:4005
```

Chronos needs Heimdall running to sign in, and Heimdall learns of it from `heimdall/dev-modules/chronos.json`. Open it at `127.0.0.1`, not `localhost`: the cookie is set for the address Heimdall is on.

```bash
pnpm --filter chronos test    # the server, .ics, time zone and browser tests (Vitest)
```

The database is created at `data/chronos.db` on first run. If `STATE_DIRECTORY` is set (systemd does), it lives there instead; the log's first line names the file in use.

## API

Every endpoint but `/healthz` requires a Heimdall session on a plan that includes Chronos (`401 { error, loginUrl }` otherwise). Writes must be `application/json` and come from Chronos's own origin (`403` otherwise). Responses are never cached. Errors are `{ error, code? }`.

| Method | Path                              | Description                                                                                                                                                         |
| ------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /api/me                           | The signed-in user: `{ id, username, name, tier, tierLabel, accountUrl }`                                                                                           |
| GET    | /api/calendars                    | Your calendars, with how many events each has, its owner (`ownerPerson`: their current names) and your `role`; to its owner, `shares`                               |
| POST   | /api/calendars                    | `{ name, color?, visible? }` → the new calendar (`409 exists` if the name is taken, ignoring case)                                                                  |
| PATCH  | /api/calendars/:id                | `{ name?, color?, visible? }`                                                                                                                                       |
| DELETE | /api/calendars/:id                | Delete a calendar and its events (owner only)                                                                                                                       |
| GET    | /api/calendars/:id/events         | Every event of a calendar (for .ics export)                                                                                                                         |
| GET    | /api/calendars/:id/shares         | Who the calendar is shared with: `[{ id, permission, person }]`, `id` being Heimdall's (owner only)                                                                 |
| POST   | /api/calendars/:id/shares         | `{ q, permission }`: share with the account whose username or email is exactly `q` → `{ shares, added: { id, username, name, allowed } }`; `404` when there is none |
| PUT    | /api/calendars/:id/shares/:person | `{ permission }` for someone it is already shared with                                                                                                              |
| DELETE | /api/calendars/:id/shares/:person | Stop sharing with them (owner); `me` takes it off your own list                                                                                                     |
| GET    | /api/events?from&to               | The events on the days `from` up to, not including, `to` (`YYYY-MM-DD`, at most 800 days), the days as they are in the home zone                                    |
| POST   | /api/events                       | An event's fields → `{ id, rev, updatedAt }`                                                                                                                        |
| GET    | /api/events/:id                   | One event                                                                                                                                                           |
| PUT    | /api/events/:id                   | Its fields and the `rev` it was edited from → `{ id, rev, updatedAt }`; `409 conflict` with the current `event` if `rev` is old                                     |
| DELETE | /api/events/:id                   | Delete an event                                                                                                                                                     |
| GET    | /api/settings                     | `{ homeZone, defaultCalendarId, defaultDuration, dailyEmail, dailyEmailTime, notifyBefore, allDayAt }`                                                              |
| PUT    | /api/settings                     | The same                                                                                                                                                            |
| GET    | /api/push/key                     | Chronos's VAPID public key, for `pushManager.subscribe`: `{ publicKey }`                                                                                            |
| GET    | /api/push/subscriptions           | The devices notifications go to: `[{ id, endpoint, label, createdAt, lastSentAt, lastError }]`                                                                      |
| POST   | /api/push/subscriptions           | `{ endpoint, keys: { p256dh, auth }, label }`, as `PushSubscription.toJSON()` gives them → the device (an endpoint already known is taken over)                     |
| DELETE | /api/push/subscriptions/:id       | Stop notifications to that device                                                                                                                                   |
| POST   | /api/push/test                    | Send a notification to every device now → `{ sent, failed }`                                                                                                        |
| POST   | /api/import                       | `{ calendarId \| newCalendar, sourceName, removeMissing, events }` → `{ calendarId, added, updated, unchanged, removed }`                                           |
| GET    | /api/data                         | Your data: your calendars, their events and your settings, as one JSON file                                                                                         |
| PUT    | /api/data                         | Replace them with such a file (`?preview=1`: only count)                                                                                                            |
| GET    | /healthz                          | `ok` while the service runs (not served through Caddy)                                                                                                              |

An event's `start` and `end` are instants in UTC (`2026-11-08T17:00:00Z`), or dates when `allDay` is true, the end then being the day after the last (as in iCalendar). Links must be `http://` or `https://` (an address without a scheme gets `https://`). Revisions come from one counter for the whole database. A change to a calendar you may only read, or to what only its owner may change, answers `403 forbidden`; a calendar or event you can't see answers `404`. The page sends `X-Chronos-User: <Heimdall id>` with every request; the API answers `409 other-user` if someone else is signed in. The types are in [`shared/protocol.ts`](shared/protocol.ts).

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/suite.env` and `/etc/axis2/chronos.env`:

| Variable                 | What it is                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `HOST`, `PORT`           | Where the API listens (127.0.0.1:4005)                                                     |
| `AXIS_MODULE`            | `chronos`, the name Heimdall checks plans by                                               |
| `HEIMDALL_INTERNAL_URL`  | Where the server reaches Heimdall                                                          |
| `HEIMDALL_PUBLIC_URL`    | Where the browser signs in                                                                 |
| `STATE_DIRECTORY`        | The database's folder, set by systemd                                                      |
| `PUBLIC_URL`             | Chronos's address, for the foot of the daily email, and the VAPID contact of notifications |
| `MAIL_MODE`              | `log` on localhost or an IP address (WSL): the daily email goes to the journal             |
| `SMTP_HOST`, `SMTP_PORT` | Default `127.0.0.1`, `587`                                                                 |
| `SMTP_USER`, `MAIL_FROM` | Default `chronos`, `Chronos <chronos@gansoazul.com.br>`                                    |

## Installing and data

```bash
sudo bash deploy/install.sh chronos localhost           # WSL: https://localhost:9448
sudo bash deploy/install.sh chronos gansoazul.com.br    # https://chronos.gansoazul.com.br
```

With a real domain, `chronos.<domain>` needs a DNS record first, unless there is a wildcard. Time zones come from the ICU data in Node.js itself (NodeSource's builds have all of it), so the server needs nothing else.

All users' calendars are in one file, `/var/lib/axis2-chronos/chronos.db` (one file: no write-ahead log). It is not encrypted, so keep backups where only you can read them, with the service stopped:

```bash
sudo systemctl stop axis2-chronos
sudo install -m 600 -o "$USER" /var/lib/axis2-chronos/chronos.db ~/chronos-backup-$(date +%Y%m%d).db
sudo systemctl start axis2-chronos
```

Each user can also save their own calendars (sidebar → Your data…) and import them back.
