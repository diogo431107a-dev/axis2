# Yggdrasil

An outliner in the style of Workflowy and Dynalist. Each signed-in user has one tree of bullets, and any bullet can be zoomed into. Yggdrasil has no login of its own: it uses the sessions of [Heimdall](../heimdall/README.md), and whoever is signed in there sees their own tree and nobody else's. It is in the **Tier 1** plan: Heimdall lets in only users on Tier 1 or above.

| Layer    | Technology                                                                               |
| -------- | ---------------------------------------------------------------------------------------- |
| Frontend | React 19, Vite 8, Tailwind CSS 4                                                         |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                                  |
| Data     | `/var/lib/axis2-yggdrasil/` on a server (`tree.db` and `files/`), `data/` in development |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                               |

```
shared/protocol.ts   nodes, ops and limits: the wire format, used by the server and the page
server/
  index.ts           routes, /healthz, removed users' trees, purge timer, graceful shutdown
  db.ts              SQLite schema and migrations (PRAGMA user_version)
  tree.ts            the only place nodes are read and written, so the one place that decides who may
                     see or change them: load, changes, ops, sharing, purge, deleted users
  events.ts          server-sent events, one stream per open tab
  files.ts           uploaded files on disk: streaming them in, telling their type, sweeping leftovers
web/
  model/             the tree in the browser (store), editing commands, undo, sync, UI state
  files/             uploading files and images into a bullet, with progress and image previews
  outline/           bullets, the editor, keyboard, drag and drop, sidebar, search box, export
  text/              inline markup: tokenizer, renderer, dates, Ctrl+B/I/K
  search/            query language and matching
  io/                OPML, CherryTree, plain text and Markdown; paste, import and export
deploy/
  yggdrasil.service  systemd unit (sandboxed)
  yggdrasil.caddy    Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Data.** Every bullet is a row in one `nodes` table: its owner (a Heimdall user id), its parent, a fractional `rank` among its siblings, its text (one line of inline markdown), a note, and completed, collapsed and starred flags. Siblings are ordered by `(rank, id)`. Ids are UUIDs made by the browser, so a new bullet exists the moment it is typed.

**Changes are ops.** The page never sends whole documents. Each edit becomes one or more ops (`create`, `update`, `move`, `delete`, `restore`) that are applied to the page's own copy of the tree at once, queued, and sent in batches. The server applies a batch in one transaction as one new revision and refuses ops it shouldn't apply: a node or parent the user can't see or may not change (see [Sharing](#sharing)), a move of a bullet into itself, fields over 100,000 characters, batches over 5,000 ops. Every op can be applied twice with the same result, so a batch whose answer got lost is simply sent again.

**Sync.** The queue goes out 300 ms after typing stops (1 s at most). While the server can't be reached it is retried with back-off (1 s up to 30 s) and the status line says "Offline — N changes waiting". The queue is kept in `localStorage`, so a tab closed while offline sends it on the next load, and leaving the page with unsent changes asks first. Each tab keeps an event stream (`GET /api/events`); when another tab or device saves something, its tabs fetch what changed. A field with a local change that hasn't been saved yet keeps the local value until it has.

**Drawing.** The outline is drawn as a flat list of rows (one per visible bullet), and only the rows near the window are mounted, so a tree of any size opens quickly: with 20,000 bullets all expanded, the page draws in under a second and a search answers in under 100 ms. The bullet being edited stays mounted even when scrolled away.

**Deleting.** A delete marks only the bullet itself; everything under it disappears with it and comes back with it, so undoing a delete is one op. Deleted bullets are purged for good after 30 days (at start-up and daily).

**Signing out.** If the session ends while someone is writing, a banner asks them to sign in again in a new tab; their changes wait and go out when they come back. If a different user signs in (in another tab), the page starts over with that user's tree: every request names the user the page belongs to, and the API refuses it (409) if someone else is signed in.

## Using it

Click any text to edit it; the caret lands on the character you clicked. A bullet's dot zooms into it (drag the dot to move the bullet; right-click it for its menu). The menu is also the ⋯ at the row's right, which appears on hover, and is always shown on a phone: its **Zoom in** is the easy way there, **Collapse all** / **Expand all** fold or unfold the bullet with everything under it, **Duplicate** copies the bullet with everything under it (Alt+M), and **Move to…** (Alt+Shift+M) asks where to move it: type part of a bullet's name, pick it with ↑/↓ and Enter, and the bullet goes first inside it, with everything under it. The URL of a zoomed-in bullet is `/n/<id>`, so Back and Forward work and links to bullets can be shared with yourself.

| Keys                                | Action                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| Enter                               | New bullet below, splitting at the caret; at the start of a bullet, a new one above |
| Shift+Enter                         | Edit the note (and back)                                                            |
| Tab / Shift+Tab                     | Indent / outdent                                                                    |
| Backspace at the start              | Delete an empty bullet, or join it to the one above                                 |
| Delete at the end                   | Join the bullet below to this one                                                   |
| ↑ / ↓                               | Previous / next bullet, from the first / last line                                  |
| Ctrl+Shift+↑ / ↓                    | Move the bullet up / down, out of its parent at either end                          |
| Ctrl+↑ / Ctrl+↓                     | Collapse / expand                                                                   |
| Alt+Shift+↑ / ↓                     | Collapse / expand every bullet inside the zoomed-in one (or the whole tree)         |
| Alt+→ / Alt+←, also Ctrl+] / Ctrl+[ | Zoom in / out                                                                       |
| Ctrl+Enter                          | Complete / uncomplete                                                               |
| Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y     | Undo / redo                                                                         |
| Esc                                 | Select bullets as blocks (Shift+↑/↓ to extend; Tab, Delete, Ctrl+C work on them)    |
| Ctrl+F                              | Search                                                                              |
| Ctrl+B / Ctrl+I / Ctrl+K            | Bold / italic / link around the selection                                           |
| Alt+D                               | Insert today's date                                                                 |
| Alt+S                               | Star / unstar (also on bullets selected with Esc)                                   |
| Alt+M                               | Duplicate, with everything under it (also on bullets selected with Esc)             |
| Alt+Shift+M                         | Move to…, with everything under it (also on bullets selected with Esc)              |
| Ctrl+/                              | Show these keys (also the ? at the top right)                                       |

**Text.** The syntax is Dynalist's: `**bold**`, `__italic__`, `~~strike~~`, `` `code` ``, `[text](url)` and bare URLs, `#tags`, `@mentions`, and dates as `!(2026-10-11)` or `!(2026-10-11 14:30)`. Dates show as chips (Today, Tomorrow, Yesterday, within the coming week its ISO week and day of the week with Monday as 1 and the day's name (`W42-3 Wed`), else `2026-10-11`; red when overdue). A click opens a small month, Monday first with ISO week numbers, to pick another date. Links only ever point to `http(s):` or `mailto:` addresses, or to a file uploaded to Yggdrasil.

**Search** (Ctrl+F) looks inside the zoomed-in bullet and combines: words (all must match, ignoring case and accents), `"exact phrases"`, `-word` to exclude, `#tag`, `@who`, `is:completed`, `has:note`, `has:date`, `has:image`, `has:file`, `date:today`, `date:tomorrow`, `date:overdue`, `before:YYYY-MM-DD` and `after:YYYY-MM-DD`.

The sidebar's **Tags** list follows the same scope: it shows the tags inside the zoomed-in bullet (collapsed bullets included, completed ones only while they are shown), with how many bullets carry each, and clicking one searches for it. Zoom out to Home for every tag in the tree.

The sidebar's **Outline** is the whole tree, starting at Home: the arrow beside a bullet unfolds or folds it there, without collapsing or expanding it in the outline. What is unfolded is remembered in this browser, and the bullets above the zoomed-in one are unfolded to show where it is. Completed bullets are listed only while they are shown; a search doesn't change the list. Drag a bullet's dot onto any bullet in the sidebar (or onto Home) to move it there, first inside it; hold it over a folded one to unfold it. Starred bullets are always listed above.

**OPML.** Import an OPML file from **Your data…** in the sidebar, or drop it on the outline. Everything lands under a new bullet "Imported <file> <date>" in the zoomed-in bullet, as one undo step. Dynalist exports keep their markdown; Workflowy's HTML formatting becomes markdown. Export (Your data…, or a bullet's menu) writes a bullet or the whole tree as OPML 2.0, plain indented text or Markdown.

**CherryTree.** Import a CherryTree document (`.ctb` or `.ctd`) from **Your data…**, or drop it on the outline; like OPML, it lands under one new bullet as one undo step. The browser reads both formats itself (`web/io/cherrytree.ts`, with a small read-only SQLite reader for `.ctb` in `web/io/sqlite.ts`), so the server never opens the file.

- **In:** a node becomes a collapsed bullet: first the lines of its page, nested by their lists and indentation, then its subnodes. Formatting Yggdrasil has becomes markup, links between nodes become links between bullets, ☑ and ☒ complete a bullet, node tags become `#tags` and bookmarks stars. Code boxes, tables and formulas go into the note of the line they are in, the code of a code node into its own note. A shared node becomes a copy. Images and files are uploaded after the bullets are saved, each taking the place of its name in the text; the name stays if that fails. Colours, underlining, sizes, alignment, icons, anchors and creation dates are left out. Password-protected documents (`.ctz`, `.ctx`) and CherryTree's multiple-files folders can't be read.
- **Out:** **Export…** writes a `.ctd` (`web/io/cherrytreeExport.ts`). Bullets at the top, and those with bullets inside, become nodes; the others become lines on their parent's page, before its subnodes. Files are put in, images as PNG, the only kind CherryTree shows. A completed node's title is struck through, and a note that is only code becomes a code box. Importing the result again gives the same text, but not always the same shape: a list item with items under it comes back as a node.

**Your data.** The sidebar's **Your data…** is the one place to get data in and out: the JSON file below, OPML, CherryTree, text and Markdown (above), and a zip of your files, each format's export and import side by side. Its JSON export downloads the whole outline as one JSON file, `{ "format": "yggdrasil", "version": 2, "exportedAt", "bullets": [ … ], "files": [ … ] }`, as described by [`@axis2/data-exchange`](../packages/data-exchange/README.md). Each bullet has its `id`, `content`, `note`, `completedAt`, `collapsed`, `starred` and `children`, in the order shown; `createdAt` and `updatedAt` are there to read. Importing such a file makes the outline exactly what it says: a bullet with one of your ids is overwritten and moved where the file puts it (one from the recycle bin comes back), a bullet without an `id` is added, and bullets the file leaves out go to the recycle bin. `files` lists each uploaded file (`id`, `name`, `type`, `size`): renaming one there renames it, leaving one out deletes it, but files can't be added this way. Every open tab loads the outline again afterwards. The same dialog makes a zip of all your files, each as `<id>/<name>`; the server deletes it after 48 hours.

## Images and files

Paste an image (a screenshot, say) or files into a bullet, drop files on a bullet, or use its menu → **Attach files…**. Each file is uploaded (at most 200 MB; a bar shows how far along it is) and goes into the text at the caret, or in the note if that is where you are typing:

- `![photo.jpg](/api/files/<id>)` shows an image. The outline shows a smaller copy (the browser makes one, about 1,200 px, when it uploads a large photo); clicking it opens the original in a new tab.
- `[report.pdf](/api/files/<id>)` shows a chip that downloads the file.

The markup is ordinary text, so undo, copy and paste, moving bullets, search (by file name) and export all treat it as text. Exports turn the addresses into full links back to Yggdrasil. Undoing an insert takes out the markup; the file itself stays for 30 days, so redo still works. A file nothing refers to for 30 days is deleted, as are files in a bullet deleted (and purged) for good.

A file belongs to the tree it was uploaded into, and only that tree's owner can open it; anyone else gets 404.

Only PNG, JPEG, GIF, WebP and AVIF images are shown in the page; every other file (SVG and HTML included) is only ever downloaded, never opened as a page of Yggdrasil's. A file's type is read from its first bytes, not taken from the browser.

## Sharing

The owner of a bullet shares it, with everything under it, from its menu → **Share…**, with up to 50 people, each **Read only** or **Read & write**.

- **Who:** you type the person's exact username or email address. Yggdrasil asks Heimdall for that one account (`findUser`); there is no list or search of the people who have accounts, and a part of a name finds nobody. The share keeps their Heimdall id; `shares.people` carries everyone's current names (`userNames`, kept five minutes).
- **At once:** the bullet appears in their sidebar under **Shared with me**, live, with nothing to accept. Collapsing and starring are each person's own.
- **Plans:** someone whose plan doesn't include Yggdrasil can be added. The dialog says so, and they see the bullet once their plan includes it.
- **Read & write** lets them edit, add, complete, move and delete inside the bullet. What they add belongs to the owner's outline, and nothing moves between two people's outlines. The shared bullet itself, and who it is shared with, are the owner's alone.
- **Leaving:** the ✕ on a bullet in **Shared with me** takes it off their list. The owner can share it again.
- **Your data** holds only your own outline, without the people it is shared with. A bullet that is deleted for good takes its shares with it, and a user deleted in Heimdall drops out of every share within the hour.

## Local development

From Axis 2's root, `pnpm dev` starts every module. Open **http://127.0.0.1:5174**, not `localhost`: the cookie is set for the address Heimdall is on. Heimdall learns of Yggdrasil from `heimdall/dev-modules/yggdrasil.json`.

`pnpm --filter yggdrasil dev` starts only Yggdrasil: the frontend on 127.0.0.1:5174 and the API on 127.0.0.1:4006. It still needs Heimdall on 127.0.0.1:4000.

```bash
pnpm --filter yggdrasil test    # the server and browser tests (Vitest)
```

The database is created at `data/tree.db` on first run. If `STATE_DIRECTORY` is set (systemd does), it lives there instead; the log's first line names the file in use.

## API

Every endpoint but `/healthz` requires a Heimdall session on Tier 1 or above (`401 { error, loginUrl }` without one). Writes must be `application/json` and come from Yggdrasil's own origin (`403` otherwise), except uploads: they send the file as it is, so they must carry `X-Yggdrasil-User` instead, a header another site's page can't send without asking first. Responses are never cached, except files, which never change.

| Method | Path                          | Description                                                                                                                                                                      |
| ------ | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /api/me                       | The signed-in user: `{ id, username, name, tier, tierLabel, accountUrl }`                                                                                                        |
| GET    | /api/tree                     | `{ rev, nodes, shares }`: every bullet the user can see, and the bullets they share and those shared with them                                                                   |
| GET    | /api/changes?since=N          | `{ rev, nodes, shares }`: bullets changed after revision N, deleted ones included; `{ reset: true }` if N is older than the last purge, or what the user may see changed since   |
| POST   | /api/ops                      | `{ clientId, ops }` → `{ rev, rejected: [{ index, reason }] }`: one transaction, one revision (`rev` is null if nothing changed)                                                 |
| GET    | /api/nodes/:id/shares         | Who a bullet of yours is shared with: `[{ id, permission, person }]`, `id` being Heimdall's                                                                                      |
| POST   | /api/nodes/:id/shares         | `{ q, permission }`: share with the account whose username or email is exactly `q` → `{ shares, added: { id, username, name, allowed } }`; `404` when there is none              |
| PUT    | /api/nodes/:id/shares/:person | `{ permission }` for someone it is already shared with                                                                                                                           |
| DELETE | /api/nodes/:id/shares/:person | Stop sharing with them (owner); `me` takes it off your own list                                                                                                                  |
| POST   | /api/files?node=ID&name=NAME  | Upload a file (the raw bytes, `application/octet-stream`, at most 200 MB) into a bullet the user may change → `201 { id, name, type, size }`; `507` when the disk is nearly full |
| PUT    | /api/files/:id/preview        | An image's smaller copy (WebP or JPEG, at most 1 MB), once, from whoever uploaded it                                                                                             |
| GET    | /api/files/:id                | The file; images inline, anything else as a download                                                                                                                             |
| GET    | /api/files/:id/preview        | The image's preview, or the file itself if it has none                                                                                                                           |
| GET    | /api/data                     | Your data: the whole outline and the list of files, as one JSON file                                                                                                             |
| PUT    | /api/data                     | Replace the outline with such a file (`?preview=1`: only count)                                                                                                                  |
| POST   | /api/data/attachments         | Start making a zip of the user's files (`409` if there are none, `507` if the disk is too full)                                                                                  |
| GET    | /api/data/attachments         | The zip's state: `none`, `working`, `ready` (with `bytes`, `expiresAt`) or `failed`                                                                                              |
| GET    | /api/data/attachments.zip     | The zip, whole or one byte range (downloads can resume)                                                                                                                          |
| DELETE | /api/data/attachments         | Delete the zip now                                                                                                                                                               |
| GET    | /api/events                   | Server-sent events: `rev` events `{ rev, clientId }`, a heartbeat every 25 s; closed after 10 minutes so the reconnect asks Heimdall again                                       |
| GET    | /healthz                      | `ok` while the service runs (not served through Caddy)                                                                                                                           |

The page sends `X-Yggdrasil-User: <user id>` with every request (`?user=` for the event stream); the API answers `409` if someone else is signed in. The op format is in [`shared/protocol.ts`](shared/protocol.ts).

`shares` is `{ byMe, withMe, people }`: the user's bullets they share, with whom; the bullets shared with them, with their owner and permission; and the current `{ username, name }` of everyone in either, by Heimdall id.

## Installing and data

```bash
sudo bash deploy/install.sh yggdrasil localhost           # WSL: https://localhost:9449
sudo bash deploy/install.sh yggdrasil gansoazul.com.br    # https://yggdrasil.gansoazul.com.br
```

With a real domain, `yggdrasil.<domain>` needs a DNS record first, unless there is a wildcard.

All users' trees are in one file, `/var/lib/axis2-yggdrasil/tree.db` (no write-ahead log), and their uploaded files in `/var/lib/axis2-yggdrasil/files/`, one file each, named by id. The two go together: back up the whole folder. It holds everyone's private outlines, so keep backups where only you can read them, with the service stopped:

```bash
sudo systemctl stop axis2-yggdrasil
sudo tar -czf ~/yggdrasil-backup-$(date +%Y%m%d).tar.gz -C /var/lib axis2-yggdrasil
sudo systemctl start axis2-yggdrasil
sudo chown "$USER": ~/yggdrasil-backup-*.tar.gz && chmod 600 ~/yggdrasil-backup-*.tar.gz
```

Uploads, and zips of a user's files (Your data), are refused while they would leave less than 2 GB free on the disk (the mail server needs it too). Zips are made in `/var/lib/axis2-yggdrasil/exports/` and deleted after 48 hours. To change that, set `YGGDRASIL_MIN_FREE_MB` in a drop-in, which the installer leaves alone: `sudo SYSTEMD_EDITOR=vim systemctl edit axis2-yggdrasil`, add `[Service]` and `Environment=YGGDRASIL_MIN_FREE_MB=4096`, then `sudo systemctl restart axis2-yggdrasil`.

Bullets belong to a Heimdall user **id**, so a user can change their username or email and keep their tree. When a user is deleted in Heimdall, Yggdrasil deletes their tree and its files within the hour (it asks Heimdall at start-up and then every hour).
