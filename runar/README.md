# Runar

Ganso Azul's public wiki, at `https://www.gansoazul.com.br/wiki/`. Anyone can read it, without an account. Heimdall users on **Tier 2**, Tier 3 and admins write; only admins delete pages.

Like Skalds, it lives in a **folder of the public site** rather than on a subdomain: public areas are folders under `www`, intranet things are subdomains. Its look comes from a prototype the owner chose: a black header with a vermilion name, the list of pages at the side, condensed headings, light and dark.

| Layer    | Technology                                                                         |
| -------- | ---------------------------------------------------------------------------------- |
| Pages    | Rendered on the server (HTML templates), readable without JavaScript               |
| Markdown | `marked` (GitHub's flavour) with wiki links, no raw HTML, the same in the editor   |
| Scripts  | Plain TypeScript built with Vite 8, no framework: the editor and a few page extras |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                            |
| Database | `/var/lib/axis2-runar/runar.db` on a server, `data/runar.db` in development        |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                         |
| Fonts    | Instrument Sans and Sofia Sans Condensed, bundled (`@fontsource`, OFL)             |

```
server/
  app.ts          every route, all under /wiki
  pages.ts        the public pages, the shells of the editor and the admin pages, the 404 page
  wiki.ts         every query: pages, revisions, authors, links, search, delete, export
  db.ts           SQLite schema and migrations (PRAGMA user_version)
  index.ts        start-up, forgetting users deleted in Heimdall, the hourly purge
  assets.ts       finds the built scripts and styles in Vite's manifest
  html.ts         the escaping html`` template (a copy of Heimdall's)
shared/
  markdown.ts     the Markdown of pages, with [[wiki links]] and nothing raw
  slug.ts         a page's address from its title
  diff.ts         the line-by-line changes between two versions
  protocol.ts     the address, limits and API shapes shared by the server and the browser
web/
  public.ts       on public pages: Edit, Restore, Delete (admins), Undo, the / and E keys
  editor.ts       /wiki/new and /wiki/<page>/edit: toolbar, live preview, draft in the browser
  data.ts         /wiki/your-data, and /wiki/deleted for admins
  style.css       the look, light and dark
deploy/
  axis2-runar.service  systemd unit (sandboxed)
  axis2-runar.caddy    a snippet for the www site: /wiki and /wiki/* to the service
```

## How it works

**Pages.** A page has a title and Markdown text. Its address is made from the title when it is created (`Runes of power` → `/wiki/runes-of-power`: accents dropped, lower case, at most 60 characters) and never changes, so renaming a page breaks no links. The page called **Home** is the front page, `/wiki/`. A few words are Runar's own (`search`, `pages`, `recent`, `new`, `deleted`, `your-data`, `api`, `assets`, `healthz`): a page titled so gets `p-` in front of its address.

**Wiki links.** `[[Page name]]` links a page and `[[Page name|text]]` shows other text. A link finds the page whose address the title makes, or else the page whose current title makes it, so links written with a page's old title still work. A link to a page that doesn't exist yet is vermilion and leads to the editor for it. Under each page, **Linked from** lists the pages that link to it.

**Reading.** Every page, its history (`/wiki/<page>/history`), an old version (`…/rev/<n>`), the changes a version made (`…/diff/<n>`), search (`/wiki/search?q=`), all pages (`/wiki/pages`) and recent changes (`/wiki/recent`) are public and the same for everyone. Browsers keep them but check each time (`no-cache` and an ETag), so a saved change shows at once.

**Writing.** Edit and **New page** read **Sign in to edit** for a visitor and **Editing needs Tier 2** for someone signed in on Free or Tier 1 (it leads to Heimdall's plans page). The editor previews the page while it is written; unsaved words are kept in the browser (`localStorage`, `runar.draft.v1.<user id>.<page>`) until they are saved. Each save is a new version, with an optional "What changed". If someone else saved since the editor opened, the server answers `409` and the editor asks before saving over their version, which stays in the history. If the session ends while someone writes, a banner says so and the words stay.

**History.** Every version is kept. Anyone who may edit can restore an old one: it becomes a new version, with the summary "Restored version n". The names in the history are the author's Heimdall **display name** at their first edit, kept after later changes; the login username never appears. The CLAUDE.md rule that modules keep only the id has this one exception, which the owner made (as for Skalds).

**Deleting.** Only admins delete pages. A delete has **Undo**; a deleted page and its history can be brought back from **Deleted pages** (`/wiki/deleted`) for 30 days, then they are gone for good. Creating a page with a deleted page's title brings that page back with the new text, its history continued.

**Deleted users.** When a user is deleted in Heimdall, Runar hears of it within the hour (and at start-up) and forgets their id. Their versions stay, under the kept name.

**Markdown.** GitHub's flavour through `marked`: headings, emphasis, lists and task lists (read-only), tables, quotes, code, rules and links. No HTML a writer types reaches a page: raw HTML is shown as text. Links go only to `http(s)` addresses, opened in a new tab with `rel="nofollow ugc noopener"`. No images in this version: an image shows its description.

**Limits.** A title holds 120 characters and no `[`, `]` or `|`; a page holds 200,000 characters; a summary 200. Each person makes at most 60 changes an hour.

**Security.** Every page has a strict Content-Security-Policy (`default-src 'self'`, no inline scripts or styles, no frames). Writes must be `application/json` from the site's own origin.

## Development

```bash
pnpm --filter heimdall dev    # Heimdall on http://127.0.0.1:4000
pnpm --filter runar dev       # Runar at http://127.0.0.1:4021/wiki/
```

`pnpm dev` rebuilds the scripts on change (`vite build --watch`) and restarts the server; the server serves everything, as in production. Heimdall learns of Runar from `heimdall/dev-modules/runar.json`. Open it at `127.0.0.1`, not `localhost`: the cookie is set for the address Heimdall is on. Data goes in `data/runar.db`.

`pnpm --filter runar test` runs the server's tests against a stand-in Heimdall, and the Markdown, slug and diff tests.

## API

Under `/wiki/api`. Every endpoint needs a Heimdall session on Tier 2 or up (`401 { error, loginUrl }` otherwise, with `noAccess: true` for someone signed in whose plan doesn't include Runar).

| Method | Path                         | Description                                                                                     |
| ------ | ---------------------------- | ----------------------------------------------------------------------------------------------- |
| GET    | /api/me                      | `{ id, name, tierLabel, accountUrl, admin }`                                                    |
| GET    | /api/titles                  | Every page's `{ slug, title }`, for the preview's links                                         |
| GET    | /api/pages/:slug             | `{ slug, title, body, rev }`, for the editor                                                    |
| POST   | /api/pages                   | Create `{ title, body, summary }` → `201 { slug, rev, url }`; `409 { slug, title }` if taken    |
| PUT    | /api/pages/:slug             | Save `{ title, body, summary, baseRev, force? }`; `409 { conflict }` if `baseRev` isn't current |
| POST   | /api/pages/:slug/restore-rev | `{ n }`: make version n the page's text again, as a new version                                 |
| DELETE | /api/pages/:slug             | Admins: delete → `{ slug, title, undoUntil }`                                                   |
| GET    | /api/deleted                 | Admins: pages deleted in the last 30 days                                                       |
| POST   | /api/pages/:slug/undelete    | Admins: bring a deleted page back (`410` after 30 days)                                         |
| GET    | /api/data                    | Your data: every version you wrote, as one JSON file (no import: `405`)                         |
| GET    | /wiki/healthz                | `ok` while the service runs (also at `/healthz`)                                                |

`/api/data` follows the contract of [`@axis2/data-exchange`](../packages/data-exchange/README.md), export only. The file is `{ "format": "runar", "version", "exportedAt", "revisions": [{ page, n, title, body, summary, createdAt }] }`.

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/suite.env` and `/etc/axis2/runar.env`:

| Variable                | What it is                                            |
| ----------------------- | ----------------------------------------------------- |
| `HOST`, `PORT`          | Where the server listens (127.0.0.1:4021)             |
| `PUBLIC_URL`            | `https://www.<domain>/wiki`; its path must be `/wiki` |
| `AXIS_MODULE`           | `runar`, the name Heimdall checks plans by            |
| `HEIMDALL_INTERNAL_URL` | Where the server reaches Heimdall                     |
| `HEIMDALL_PUBLIC_URL`   | Where the browser signs in                            |
| `STATE_DIRECTORY`       | The database's folder, set by systemd                 |

## Installing and data

```bash
sudo bash deploy/install.sh runar localhost           # WSL: https://localhost:9464/wiki/
sudo bash deploy/install.sh runar gansoazul.com.br    # https://www.gansoazul.com.br/wiki/
```

`modules.conf` gives Runar the host `www/wiki`: the installer writes its Caddy snippet to `/etc/caddy/sites.d/www.d/axis2-runar.caddy`, which the `www` site imports (`~/gansoazul-www`'s site file does). On localhost it also writes a small site of its own that imports the snippet.

Every page and version is in `/var/lib/axis2-runar/runar.db`, one SQLite file. The pages are public, but the file also links authors to Heimdall ids, so keep backups where only you can read them.
