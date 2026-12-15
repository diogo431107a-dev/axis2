# Atman

Getting Things Done, for **Tier 2** and above. It started as the Atman GTD artifact. The method is David Allen's, kept orthodox:

- **Workspaces** (Work, Personal, any you add) are fully separate drawers: each has its own lists, contexts, projects, agendas, reference and horizons. Alt + 1, 2, 3 switches between them.
- **Capture** anything to the Inbox (press C). **Clarify** it one item at a time (press P in the Inbox): actionable or not, project or single action, then do it (two-minute rule), delegate it, defer it to Next actions or Scheduled, or put it on an agenda.
- **Project pages** follow the Natural Planning Model: purpose and principles, outcome vision, brainstorming, organizing into components, next actions, plus the project's own support material.
- **Horizons of focus** from purpose (50,000 ft) down to next actions (runway), and a guided **Weekly review**: get clear, get current, get creative.

## How it works

The page (`public/`) is the artifact's own HTML, CSS and JavaScript. Its data no longer lives in the browser: the server keeps **one JSON document per user** in `atman.db` and the page saves the whole system 400 ms after each change, with the revision it last saw. A save from an outdated tab is refused (`409`) and that tab shows the newer copy instead. Coming back to a tab fetches the latest copy.

| Route            | What it is                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| `GET /`          | The page, its `app.js`, `app.css`, the Archivo font (`/fonts/…`) and Heimdall's client             |
| `GET /api/me`    | The signed-in user                                                                                 |
| `GET /api/state` | `{ rev, data }`: the user's system, `data: null` before their first save                           |
| `PUT /api/state` | `{ rev, data }` → `{ rev }`, or `409 { rev, data }` if `rev` is not the stored one. 5 MB max.      |
| `GET /api/mail`  | `{ mail: [{ id, title, note, receivedAt }] }`: mail sent to `gtd@` that waits for the page (below) |
| `GET /api/data`  | Your data: the system as one JSON file                                                             |
| `PUT /api/data`  | Put such a file's system in place of the stored one (`?preview=1`: only count)                     |
| `GET /healthz`   | `ok`, for the installer                                                                            |

`/api` needs a Heimdall session whose plan includes Atman (`@axis2/heimdall-client`). The data is stored by the user's id, and deleted only when Heimdall lists that id as deleted.

The page has a strict Content-Security-Policy: no inline scripts or styles, nothing loaded from another site (the font is served by Atman, from `@fontsource/archivo`).

## Capture by email

Mail sent to **gtd@gansoazul.com.br** becomes an Inbox item: the subject is its title and the body its note (without the signature; attachments are not kept, only named). A `#tag` in the subject that names a workspace sends it there and is taken out of the title: `#work`, `#personal`, or any workspace's name in lower case without spaces or with dashes (`#side-project` for "Side project"). Otherwise it goes to the first workspace, and a tag that names no workspace stays in the title.

- **Who:** only mail from the email address of a Heimdall account whose plan includes Atman. Other mail is deleted and gets no reply.
- **Genuine senders only:** the mail server doesn't check senders, so Atman does (with [mailauth](https://github.com/postalsys/mailauth)): the From domain's DMARC has to pass, or, for a domain without DMARC, a DKIM signature of that domain. Gmail and the other big providers pass. Mail from a `@gansoazul.com.br` address never leaves this server, so nothing signs it; it counts when it was handed in on port 587 by someone logged in (Roundcube, or a mail app), and its envelope sender (`Return-Path`) is its From address. That relies on Postfix letting each login send only as its own addresses: on the submission service, `smtpd_sender_login_maps = hash:/etc/postfix/sender_login` with `reject_known_sender_login_mismatch` (set up by `~/postfix-sender-login.sh` on the server).
- **How:** Atman reads the mailbox `gtd` (the Linux user of that name) over IMAP every minute, at `127.0.0.1:993` (`IMAP_HOST`, `IMAP_PORT`, `IMAP_SERVERNAME`, `IMAP_USER` change that). Each mail is deleted from the mailbox once it is handled; it stays only when Heimdall or DNS can't be asked, for the next round. The log says what happened to each mail (captured, dropped and why), never what it says or who sent it.
- **Until the page takes it,** a mail waits in the `mail` table (200 per user at most; more are dropped). The page fetches `/api/mail` when it opens, when you come back to it and every minute, adds what it hasn't got yet (by id, so a mail never becomes two items), and saves. A save whose items hold a waiting mail's id ends its wait.

**Turning it on** (root): put the `gtd` mailbox password in `/etc/axis2/atman-imap.password`, one line, then `systemctl restart axis2-atman`. The installer makes that file empty, root only, and never replaces it; while it is empty, Atman doesn't read the mailbox and mail waits there. Mail already in the mailbox is handled on the first round.

```bash
sudo vim /etc/axis2/atman-imap.password
sudo systemctl restart axis2-atman
journalctl -u axis2-atman -f   # "Mail 12: captured for user …"
```

In development set `IMAP_PASSWORD` (and the other `IMAP_*`) in the environment to read a mailbox; without it, capture by email is off.

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/atman.env` and `/etc/axis2/suite.env`:

| Variable                                       | What it is                                                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `HOST`, `PORT`                                 | Where the service listens (127.0.0.1:4001)                                                      |
| `PUBLIC_URL`                                   | Its address: `https://atman.<domain>`, or `https://localhost:9444` on WSL                       |
| `HEIMDALL_INTERNAL_URL`, `HEIMDALL_PUBLIC_URL` | Heimdall, for checking sessions and for sending people to sign in                               |
| `CREDENTIALS_DIRECTORY`                        | Set by systemd: holds `imap-password`, from `/etc/axis2/atman-imap.password` (Capture by email) |
| `STATE_DIRECTORY`                              | Set by systemd: `/var/lib/axis2-atman`, which holds `atman.db`                                  |

The data is one SQLite file, `/var/lib/axis2-atman/atman.db`. Copy that file to back it up. Each user can also download their own system from **Your data** (in the menu) and import it back.

**Your data** writes `{ "format": "atman", "version": 2, "exportedAt", "system": { … } }`, described by [`@axis2/data-exchange`](../packages/data-exchange/README.md): `system` is exactly what the page saves (`ws`, `items`, `projects`, `agendas`, `refs`, `hz`, `review`, …). Importing a file puts its system in place of the stored one, in one step, after showing how many workspaces, items, projects, agendas and reference entries would be added, changed and deleted (matched by `id`; anything without an `id` is given one). Every `id` must be letters, digits, `-` and `_`, and each item, project, agenda and reference entry must name a workspace of the file in `ws`. Files saved by the old Export, and by the Atman GTD artifact (`{ "data": { … } }`), still import.

## Development

```bash
pnpm --filter @axis2/heimdall-client build   # once: the page loads the compiled browser client
pnpm dev                                      # Heimdall on :4000, Atman on http://127.0.0.1:4001
```

Sign in at http://127.0.0.1:4000 with a user on Tier 2 or above, then open http://127.0.0.1:4001. Heimdall knows about Atman in development from `heimdall/dev-modules/atman.json`.
