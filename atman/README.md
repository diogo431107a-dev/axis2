# Atman

Getting Things Done, for **Tier 2** and above. It started as the Atman GTD artifact. The method is David Allen's, kept orthodox:

- **Workspaces** (Work, Personal, any you add) are fully separate drawers: each has its own lists, contexts, projects, agendas, reference and horizons. Alt + 1, 2, 3 switches between them.
- **Capture** anything to the Inbox (press C). **Clarify** it one item at a time (press P in the Inbox): actionable or not, project or single action, then do it (two-minute rule), delegate it, defer it to Next actions or Scheduled, or put it on an agenda.
- **Project pages** follow the Natural Planning Model: purpose and principles, outcome vision, brainstorming, organizing into components, next actions, plus the project's own support material.
- **Horizons of focus** from purpose (50,000 ft) down to next actions (runway), and a guided **Weekly review**: get clear, get current, get creative.

## How it works

The page (`public/`) is the artifact's own HTML, CSS and JavaScript. Its data no longer lives in the browser: the server keeps **one JSON document per user** in `atman.db` and the page saves the whole system 400 ms after each change, with the revision it last saw. A save from an outdated tab is refused (`409`) and that tab shows the newer copy instead. Coming back to a tab fetches the latest copy.

| Route            | What it is                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `GET /`          | The page, its `app.js`, `app.css`, the Archivo font (`/fonts/…`) and Heimdall 2's client      |
| `GET /api/me`    | The signed-in user                                                                            |
| `GET /api/state` | `{ rev, data }`: the user's system, `data: null` before their first save                      |
| `PUT /api/state` | `{ rev, data }` → `{ rev }`, or `409 { rev, data }` if `rev` is not the stored one. 5 MB max. |
| `GET /healthz`   | `ok`, for the installer                                                                       |

`/api` needs a Heimdall 2 session whose plan includes Atman (`@axis2/heimdall2-client`). The data is stored by the user's id, and deleted only when Heimdall 2 lists that id as deleted.

The page has a strict Content-Security-Policy: no inline scripts or styles, nothing loaded from another site (the font is served by Atman, from `@fontsource/archivo`).

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/atman.env` and `/etc/axis2/suite.env`:

| Variable                                         | What it is                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| `HOST`, `PORT`                                   | Where the service listens (127.0.0.1:4001)                                |
| `PUBLIC_URL`                                     | Its address: `https://atman.<domain>`, or `https://localhost:9444` on WSL |
| `HEIMDALL2_INTERNAL_URL`, `HEIMDALL2_PUBLIC_URL` | Heimdall 2, for checking sessions and for sending people to sign in       |
| `STATE_DIRECTORY`                                | Set by systemd: `/var/lib/axis2-atman`, which holds `atman.db`            |

The data is one SQLite file, `/var/lib/axis2-atman/atman.db`. Copy that file to back it up. Each user can also **Export** their own system from the bottom of any page, and **Import** it back.

## Development

```bash
pnpm --filter @axis2/heimdall2-client build   # once: the page loads the compiled browser client
pnpm dev                                      # Heimdall 2 on :4000, Atman on http://127.0.0.1:4001
```

Sign in at http://127.0.0.1:4000 with a user on Tier 2 or above, then open http://127.0.0.1:4001. Heimdall 2 knows about Atman in development from `heimdall2/dev-modules/atman.json`.
