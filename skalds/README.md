# Skalds

Ganso Azul's public blog, at `https://www.gansoazul.com.br/blog/`. Anyone can read it, without an account. Heimdall users on **Tier 2**, Tier 3 and admins publish. There are no comments.

It is the first Axis 2 module in a **folder of the public site** rather than on a subdomain: public areas are folders under `www`, intranet things are subdomains. Its look comes from a prototype the owner chose: a coral masthead, serif headlines, a featured post and a grid, and a geometric cover for each post drawn from six palettes and a number.

| Layer    | Technology                                                                         |
| -------- | ---------------------------------------------------------------------------------- |
| Pages    | Rendered on the server (HTML templates), readable without JavaScript               |
| Scripts  | Plain TypeScript built with Vite 8, no framework: the editor and a few page extras |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                            |
| Database | `/var/lib/axis2-skalds/skalds.db` on a server, `data/skalds.db` in development     |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                         |
| Fonts    | Fraunces and Inter, bundled (`@fontsource`, OFL): the pages load nothing elsewhere |

```
server/
  app.ts          every route, all under /blog
  pages.ts        the public pages, the editor's and "Your data"'s shells, the 404 page
  posts.ts        every query: posts, authors, search, export and import
  db.ts           SQLite schema and migrations (PRAGMA user_version)
  index.ts        start-up, forgetting users deleted in Heimdall, the hourly purge
  assets.ts       finds the built scripts and styles in Vite's manifest
  html.ts         the escaping html`` template (a copy of Heimdall's)
shared/
  markdown.ts     the Markdown of posts, escaped first; excerpts and reading time
  cover.ts        the six palettes and the cover generator
  protocol.ts     limits and types shared by the server and the browser
web/
  public.ts       on public pages: the Write link, Edit and Delete for those who may, Undo
  editor.ts       /blog/write and /blog/edit/<id>: form, live preview, draft in the browser
  data.ts         /blog/your-data
  style.css       the look, light and dark
deploy/
  axis2-skalds.service  systemd unit (sandboxed)
  axis2-skalds.caddy    a snippet for the www site: /blog and /blog/* to the service
```

## How it works

**Reading.** `GET /blog/` is the front page: the newest post large, the rest in a grid, 24 to a page (`?page=`). Chips filter by tag (`?tag=`), a byline filters by author (`?by=<key>`), and the masthead searches titles, text, tags and names (`?q=`). `GET /blog/<address>` is a post, with "Read next" by the same author when there is one. Pages are the same for everyone, cached for a minute, and need no script.

**Writing.** The Write link in the masthead reads **+ New post** for someone who may publish, **Sign in to write** for a visitor, and **Writing needs Tier 2** for someone signed in on Free or Tier 1 (it leads to Heimdall's plans page). The editor shows the post as it will look while it is written; the cover is chosen from six swatches and **Shuffle shapes**. A post is published at once: there are no drafts on the server. A new post's draft is kept in the browser (`localStorage`, `skalds.draft.v1.<user id>`) until it is published, so a reload or a closed tab doesn't lose it. If the session ends while someone writes, a banner says so and the words stay; signing in again in another tab lets them save.

**Addresses.** A post's address is its title made URL-safe plus five random characters (`the-long-road-k3x9a`). It stays when the title changes, so links keep working.

**Who changes what.** The author edits and deletes their own posts; admins may delete or edit any. Anyone else asking for a post through the API gets `404`, the same as a post that doesn't exist. Delete offers **Undo** for 10 minutes; a deleted post is gone for good after a day.

**Bylines.** The name under a post is the author's Heimdall **display name** at their first post, kept after later changes, so old posts don't change their byline. The login username never appears. Authors appear publicly under a random key (`?by=`), never their Heimdall id. The CLAUDE.md rule that modules keep only the id has this one exception, which the owner made.

**Deleted users.** When a user is deleted in Heimdall, Skalds hears of it within the hour (and at start-up) and forgets their id. Their posts stay up under the kept name; nobody can edit them any more except an admin.

**Markdown.** Posts take `##` and `###` headings, `**bold**`, `*italic*`, `` `code` ``, fenced code blocks, `- ` lists, `> ` quotes and `[text](https://…)` links (opened in a new tab, `rel="nofollow ugc noopener"`). Everything is escaped first, so no HTML a writer types reaches the page. No images in this version.

**Limits.** A title holds 140 characters, a tag 30, a post 100,000. Each writer makes at most 20 posts or changes an hour.

**Security.** Every page has a strict Content-Security-Policy (`default-src 'self'`, no inline scripts or styles, no frames). Writes must be `application/json` from the site's own origin.

## Development

```bash
pnpm --filter heimdall dev    # Heimdall on http://127.0.0.1:4000
pnpm --filter skalds dev      # Skalds at http://127.0.0.1:4020/blog/
```

`pnpm dev` rebuilds the scripts on change (`vite build --watch`) and restarts the server; the server serves everything, as in production. Heimdall learns of Skalds from `heimdall/dev-modules/skalds.json`. Open it at `127.0.0.1`, not `localhost`: the cookie is set for the address Heimdall is on. Data goes in `data/skalds.db`.

`pnpm --filter skalds test` runs the server's tests against a stand-in Heimdall, and the Markdown's own tests.

## API

Under `/blog/api`. Every endpoint needs a Heimdall session on Tier 2 or up (`401 { error, loginUrl }` otherwise, with `noAccess: true` for someone signed in whose plan doesn't include Skalds).

| Method | Path                   | Description                                                                                    |
| ------ | ---------------------- | ---------------------------------------------------------------------------------------------- |
| GET    | /api/me                | `{ id, name, tierLabel, accountUrl, admin, authorKey }`; `authorKey` null until the first post |
| GET    | /api/tags              | Tags in use, most used first, for the editor's suggestions                                     |
| GET    | /api/posts/:id         | A post you may change, with its text                                                           |
| POST   | /api/posts             | Publish `{ title, tag, body, pal, seed }` → `201 { id, slug, url }`                            |
| PUT    | /api/posts/:id         | Change it (the same fields); the address stays                                                 |
| DELETE | /api/posts/:id         | Delete it → `{ id, title, undoUntil }`                                                         |
| POST   | /api/posts/:id/restore | Undo a delete, within 10 minutes (`410` after)                                                 |
| GET    | /api/data              | Your data: your own posts as one JSON file                                                     |
| PUT    | /api/data              | Replace your posts with such a file (`?preview=1`: only count)                                 |
| GET    | /blog/healthz          | `ok` while the service runs (also at `/healthz`)                                               |

`/api/data` follows the contract of [`@axis2/data-exchange`](../packages/data-exchange/README.md). The file is `{ "format": "skalds", "version", "exportedAt", "posts": [{ id, title, tag, body, palette, seed, address, createdAt, updatedAt }] }`. On import a post with one of your ids is overwritten, a post without an `id` is published, and your posts the file leaves out are deleted. `address`, `createdAt` and `updatedAt` are only there to read.

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/suite.env` and `/etc/axis2/skalds.env`:

| Variable                | What it is                                            |
| ----------------------- | ----------------------------------------------------- |
| `HOST`, `PORT`          | Where the server listens (127.0.0.1:4020)             |
| `PUBLIC_URL`            | `https://www.<domain>/blog`; its path must be `/blog` |
| `AXIS_MODULE`           | `skalds`, the name Heimdall checks plans by           |
| `HEIMDALL_INTERNAL_URL` | Where the server reaches Heimdall                     |
| `HEIMDALL_PUBLIC_URL`   | Where the browser signs in                            |
| `STATE_DIRECTORY`       | The database's folder, set by systemd                 |

## Installing and data

```bash
sudo bash deploy/install.sh skalds localhost           # WSL: https://localhost:9463/blog/
sudo bash deploy/install.sh skalds gansoazul.com.br    # https://www.gansoazul.com.br/blog/
```

`modules.conf` gives Skalds the host `www/blog`: the installer writes its Caddy snippet to `/etc/caddy/sites.d/www.d/axis2-skalds.caddy`, which the `www` site must import (`~/gansoazul-www`'s site file does). On localhost it also writes a small site of its own that imports the snippet. Install Heimdall first if it doesn't yet know modules in folders.

Every post is in `/var/lib/axis2-skalds/skalds.db`, one SQLite file. The posts are public, but the file also links authors to Heimdall ids, so keep backups where only you can read them.
