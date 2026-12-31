# Loggbok

A notes manager. Each user's notes are theirs alone, and they can search all of them. It is in the **Free** plan, so everyone who registers with Heimdall has it.

Loggbok began in Axis 1 (0.0.18). It came to Axis 2 with no notes (Axis 1 and Axis 2 accounts are separate) and got its sharing back later.

| Layer    | Technology                                                                    |
| -------- | ----------------------------------------------------------------------------- |
| Frontend | React 19, Vite 8, Tailwind CSS 4                                              |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                       |
| Database | `/var/lib/axis2-loggbok/notes.db` on a server, `data/notes.db` in development |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                    |

```
server/
  app.ts          routes, /healthz
  index.ts        start-up, and forgetting users deleted in Heimdall
  notes.ts        every query of notes: each one is limited to its owner
  db.ts           SQLite schema and migrations (PRAGMA user_version)
web/
  App.tsx         the whole UI
  Reading.tsx     the view mode; markdown.ts makes its HTML
  ReloadDialog.tsx  the question F5 asks over unsaved changes
  About.tsx       the About box, opened from the name at the top left
  YourData.tsx    the "Your data" box: JSON export and import, text-file import
deploy/
  axis2-loggbok.service  systemd unit (sandboxed)
  axis2-loggbok.caddy    Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Sign-in.** Every `/api` request goes through `requireUser` from `@axis2/heimdall-client/server`, which asks Heimdall's `/whoami` about the browser's cookie. Nobody signed in gets `401 { loginUrl }`, and the page sends the browser to Heimdall's sign-in page, which sends it back. If the session ends while someone is writing, a banner asks them to sign in again in a new tab and the draft stays. If a _different_ user signs in, the page reloads with that user's notes.

**Owners.** A note belongs to Heimdall's **id** for its user, never the username or email, which can change. Every query is limited to the signed-in user's own notes and those shared with them. Any other note answers `404`, the same as a note that doesn't exist.

**Sharing.** The owner of a saved note shares it from **Share** next to **Update**, with up to 50 people, each **Read only** or **Read & write**.

- **Who:** you type the person's exact username or email address. Loggbok asks Heimdall for that one account (`findUser`); there is no list or search of the people who have accounts, and a part of a name finds nobody. The note keeps their id, and Loggbok asks Heimdall for current names when it shows them (`userNames`, kept five minutes).
- **At once:** the note appears in their list under **Shared with me**, with nothing to accept. Someone whose plan doesn't include Loggbok can be added; the dialog says so, and they see it once their plan includes it.
- **Read & write** lets them change the title and text, with the same check as two tabs (below). Deleting and sharing the note stay the owner's. A reader sees the note but can't edit it.
- **Leaving:** the ✕ on a note in **Shared with me** takes it off their list. The owner can share it again.
- **Your data** holds only your own notes, without the people they are shared with. A deleted note takes its shares with it, and a user deleted in Heimdall drops out of every share within the hour.

**Plans.** Loggbok is in the Free plan, which every plan includes. If someone's plan changes, nothing of theirs is deleted.

**Deleted users.** When a user is deleted in Heimdall, Loggbok hears of it within the hour (and at start-up) and deletes their notes for good.

**Unsaved changes.** Only **Update** (or **Save Entry**) saves. Until then, a changed entry's draft is kept in the page and in the browser's `localStorage` (`loggbok.unsaved.<user id>`), so it survives opening another entry, a reload or a closed tab, on that device only. The list marks entries with unsaved changes and shows unsaved new entries at the top. **Revert** goes back to the saved version; for a new entry, **Discard** throws it away. A kept draft remembers the version it was edited from, so if the entry was saved elsewhere since, opening it shows the conflict banner below.

Leaving the page over unsaved changes asks first. F5 and Ctrl+R get Loggbok's own question, with **Save and reload**; the browser's reload button and closing the tab can only get the browser's. After a reload, the tab opens the entry it was on (`sessionStorage`, `loggbok.open.<user id>`).

**View mode.** **View** shows the entry on screen, unsaved changes included, as formatted Markdown (`marked`, GitHub's flavour, with line breaks kept). It replaces the whole page, list included, because browsers' read aloud reads a page's text from its start and skips edit fields. Raw HTML is shown as text, links go only to `http(s)` addresses and images show their description, because a shared note is someone else's text.

**Text files.** _Your data_ imports any number of text files, each as a new entry titled with the file name minus its extension. The page reads them (UTF-8, or Windows-1252 if a file isn't valid UTF-8) and creates each through `POST /api/notes`, so a file can hold up to 900,000 characters.

**Two tabs, devices or people.** Each save names the version it was edited from (`baseUpdatedAt`). If the note was saved elsewhere since, by you or by someone it is shared with, the page offers to load that version (dropping the changes on screen) or keep its own (replacing the other).

## Development

```bash
pnpm --filter heimdall dev    # Heimdall on http://127.0.0.1:4000
pnpm --filter loggbok dev      # Loggbok at http://127.0.0.1:5173, the API on 127.0.0.1:4003
```

Loggbok needs Heimdall running to sign in, and Heimdall learns of it from `heimdall/dev-modules/loggbok.json`. Open it at `127.0.0.1`, not `localhost`: the cookie is set for the address Heimdall is on. Data goes in `data/notes.db`.

`pnpm --filter loggbok test` runs the API's tests against a stand-in Heimdall, and those of the Markdown.

## API

Every endpoint requires a Heimdall session on a plan that includes Loggbok (`401 { error, loginUrl }` otherwise). Writes must be `application/json` and come from Loggbok's own origin (`403` otherwise).

| Method | Path                          | Description                                                                                                                                                         |
| ------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /api/me                       | `{ id, username, name, tier, tierLabel, accountUrl }`                                                                                                               |
| GET    | /api/notes                    | Your notes and those shared with you, newest change first, each with a preview, its `owner`, your `role` and, for a shared one, `ownerPerson`                       |
| GET    | /api/notes?q=                 | Search them (title and content)                                                                                                                                     |
| GET    | /api/notes/:id                | Read a whole note                                                                                                                                                   |
| POST   | /api/notes                    | Create a note: `{ title, content }`                                                                                                                                 |
| PUT    | /api/notes/:id                | Update a note: `{ title, content, baseUpdatedAt? }`                                                                                                                 |
| DELETE | /api/notes/:id                | Delete a note (owner only)                                                                                                                                          |
| GET    | /api/notes/:id/shares         | Who the note is shared with: `[{ id, permission, person }]`, `id` being Heimdall's (owner only)                                                                     |
| POST   | /api/notes/:id/shares         | `{ q, permission }`: share with the account whose username or email is exactly `q` → `{ shares, added: { id, username, name, allowed } }`; `404` when there is none |
| PUT    | /api/notes/:id/shares/:person | `{ permission }` for someone it is already shared with                                                                                                              |
| DELETE | /api/notes/:id/shares/:person | Stop sharing with them (owner); `me` takes it off your own list                                                                                                     |
| GET    | /api/data                     | Your data: every note as one JSON file                                                                                                                              |
| PUT    | /api/data                     | Replace your notes with such a file (`?preview=1`: only count)                                                                                                      |
| GET    | /healthz                      | `ok` while the service runs                                                                                                                                         |

The server assigns note ids and timestamps. Lists give `preview`, the first 160 characters of the content, instead of all of it, so they stay small however long the notes are. If the note was saved since `baseUpdatedAt`, the update answers `409 { error, note }` with that newer version. Leave `baseUpdatedAt` out to save regardless.

`/api/data` follows the contract of [`@axis2/data-exchange`](../packages/data-exchange/README.md). The file is `{ "format": "loggbok", "version": 2, "exportedAt", "notes": [{ id, title, content, createdAt, updatedAt }] }`, oldest note first. On import a note with one of your ids is overwritten, a note without an `id` is added, and your notes the file leaves out are deleted; `createdAt` and `updatedAt` are only there to read.

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/suite.env` and `/etc/axis2/loggbok.env`:

| Variable                | What it is                                   |
| ----------------------- | -------------------------------------------- |
| `HOST`, `PORT`          | Where the API listens (127.0.0.1:4003)       |
| `AXIS_MODULE`           | `loggbok`, the name Heimdall checks plans by |
| `HEIMDALL_INTERNAL_URL` | Where the server reaches Heimdall            |
| `HEIMDALL_PUBLIC_URL`   | Where the browser signs in                   |
| `STATE_DIRECTORY`       | The database's folder, set by systemd        |

## Installing and data

```bash
sudo bash deploy/install.sh loggbok localhost           # WSL: https://localhost:9446
sudo bash deploy/install.sh loggbok gansoazul.com.br    # https://loggbok.gansoazul.com.br
```

With a real domain, `loggbok.<domain>` needs a DNS record first, unless there is a wildcard. Every user's notes are in `/var/lib/axis2-loggbok/notes.db`, one SQLite file. It holds everyone's private notes, so keep backups where only you can read them, and make them with the service stopped.
