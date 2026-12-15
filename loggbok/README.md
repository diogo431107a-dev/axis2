# Loggbok

A notes manager. Each user's notes are theirs alone, and they can search all of them. It is in the **Free** plan, so everyone who registers with Heimdall 2 has it.

Loggbok began in Axis 1 (0.0.18). It came to Axis 2 without its sharing and started with no notes: Heimdall 1 and Heimdall 2 accounts are separate.

| Layer    | Technology                                                                    |
| -------- | ----------------------------------------------------------------------------- |
| Frontend | React 19, Vite 8, Tailwind CSS 4                                              |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                       |
| Database | `/var/lib/axis2-loggbok/notes.db` on a server, `data/notes.db` in development |
| Sign-in  | Heimdall 2, through `@axis2/heimdall2-client`                                 |

```
server/
  app.ts          routes, /healthz
  index.ts        start-up, and forgetting users deleted in Heimdall 2
  notes.ts        every query of notes: each one is limited to its owner
  db.ts           SQLite schema and migrations (PRAGMA user_version)
web/
  App.tsx         the whole UI
  About.tsx       the About box, opened from the name at the top left
deploy/
  axis2-loggbok.service  systemd unit (sandboxed)
  axis2-loggbok.caddy    Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Sign-in.** Every `/api` request goes through `requireUser` from `@axis2/heimdall2-client/server`, which asks Heimdall 2's `/whoami` about the browser's cookie. Nobody signed in gets `401 { loginUrl }`, and the page sends the browser to Heimdall 2's sign-in page, which sends it back. If the session ends while someone is writing, a banner asks them to sign in again in a new tab and the draft stays. If a _different_ user signs in, the page reloads with that user's notes.

**Owners.** A note belongs to Heimdall 2's **id** for its user, never the username or email, which can change. Every query is limited to the signed-in user's own notes. Someone else's note answers `404`, the same as a note that doesn't exist.

**Plans.** Loggbok is in the Free plan, which every plan includes. If someone's plan changes, nothing of theirs is deleted.

**Deleted users.** When a user is deleted in Heimdall 2, Loggbok hears of it within the hour (and at start-up) and deletes their notes for good.

**Two tabs or devices.** Each save names the version it was edited from (`baseUpdatedAt`). If the note was saved elsewhere since, the page offers to load that version (dropping the changes on screen) or keep its own (replacing the other).

## Development

```bash
pnpm --filter heimdall2 dev    # Heimdall 2 on http://127.0.0.1:4000
pnpm --filter loggbok dev      # Loggbok at http://127.0.0.1:5173, the API on 127.0.0.1:4003
```

Loggbok needs Heimdall 2 running to sign in, and Heimdall 2 learns of it from `heimdall2/dev-modules/loggbok.json`. Open it at `127.0.0.1`, not `localhost`: the cookie is set for the address Heimdall 2 is on. Data goes in `data/notes.db`.

`pnpm --filter loggbok test` runs the API's tests against a stand-in Heimdall 2.

## API

Every endpoint requires a Heimdall 2 session on a plan that includes Loggbok (`401 { error, loginUrl }` otherwise). Writes must be `application/json` and come from Loggbok's own origin (`403` otherwise).

| Method | Path           | Description                                                    |
| ------ | -------------- | -------------------------------------------------------------- |
| GET    | /api/me        | `{ id, username, name, tier, tierLabel, accountUrl }`          |
| GET    | /api/notes     | Your notes, newest change first, each with a preview           |
| GET    | /api/notes?q=  | Search them (title and content)                                |
| GET    | /api/notes/:id | Read a whole note                                              |
| POST   | /api/notes     | Create a note: `{ title, content }`                            |
| PUT    | /api/notes/:id | Update a note: `{ title, content, baseUpdatedAt? }`            |
| DELETE | /api/notes/:id | Delete a note                                                  |
| GET    | /api/data      | Your data: every note as one JSON file                         |
| PUT    | /api/data      | Replace your notes with such a file (`?preview=1`: only count) |
| GET    | /healthz       | `ok` while the service runs                                    |

The server assigns note ids and timestamps. Lists give `preview`, the first 160 characters of the content, instead of all of it, so they stay small however long the notes are. If the note was saved since `baseUpdatedAt`, the update answers `409 { error, note }` with that newer version. Leave `baseUpdatedAt` out to save regardless.

`/api/data` follows the contract of [`@axis2/data-exchange`](../packages/data-exchange/README.md). The file is `{ "format": "loggbok", "version": 2, "exportedAt", "notes": [{ id, title, content, createdAt, updatedAt }] }`, oldest note first. On import a note with one of your ids is overwritten, a note without an `id` is added, and your notes the file leaves out are deleted; `createdAt` and `updatedAt` are only there to read.

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/suite.env` and `/etc/axis2/loggbok.env`:

| Variable                 | What it is                                     |
| ------------------------ | ---------------------------------------------- |
| `HOST`, `PORT`           | Where the API listens (127.0.0.1:4003)         |
| `AXIS_MODULE`            | `loggbok`, the name Heimdall 2 checks plans by |
| `HEIMDALL2_INTERNAL_URL` | Where the server reaches Heimdall 2            |
| `HEIMDALL2_PUBLIC_URL`   | Where the browser signs in                     |
| `STATE_DIRECTORY`        | The database's folder, set by systemd          |

## Installing and data

```bash
sudo bash deploy/install.sh loggbok localhost           # WSL: https://localhost:9446
sudo bash deploy/install.sh loggbok gansoazul.com.br    # https://loggbok.gansoazul.com.br
```

With a real domain, `loggbok.<domain>` needs a DNS record first, unless there is a wildcard. Every user's notes are in `/var/lib/axis2-loggbok/notes.db`, one SQLite file. It holds everyone's private notes, so keep backups where only you can read them, and make them with the service stopped.
