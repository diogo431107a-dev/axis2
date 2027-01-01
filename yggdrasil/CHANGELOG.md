# Changelog

What changed in Yggdrasil, newest first. Each version is tagged in git as `yggdrasil-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.23 — 2027-01-01

- **A memory limit.** Yggdrasil can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.21 — 2027-01-01

- **Strangers can't slow Yggdrasil down.** Yggdrasil read what it was sent before checking who sent it, so large requests from anyone could make it stop answering. It checks the sign-in first now.

## 0.0.19 — 2026-12-31

- Nothing changes in the app: one of its automatic tests, which always failed on Windows, now passes there too.

## 0.0.17 — 2026-12-20

- Nothing changes on screen. Inside the database, the lists of who a bullet is shared with, of their own collapsed and starred bullets, and of whose pages must reload, now call their column `person` instead of `username`. It always held the person's Heimdall id, never their username; the old name could have led a future change to store usernames, which can change. Yggdrasil renames it by itself the first time it starts; shares, stars and collapsed bullets stay as they are.

## 0.0.15 — 2026-12-17

- **Import from CherryTree.** In **Your data…**, **Import CherryTree…** takes a `.ctb` or `.ctd` document, or drop one on the outline. Everything lands under one new bullet, replacing nothing, and one undo takes it out again. Each node becomes a bullet with the lines of its page inside it, lists nested, followed by its subnodes. Bold, italic, strikethrough and monospace text, links (also between nodes), checked boxes, tags and bookmarks come along; code boxes and tables go into a bullet's note. Images and attached files are uploaded and appear where they were; until then their names stand there. Colours, underlining and text sizes are left out, as Yggdrasil has none. A password-protected document (`.ctz`, `.ctx`) has to be saved without a password in CherryTree first.
- **Export to CherryTree.** **Export…**, in Your data or a bullet's menu, has a fourth format: a `.ctd` document with its images and files inside, which CherryTree opens and can save as `.ctb`. Bullets with others inside become nodes, and those with none become lines on their node's page.

## 0.0.13 — 2026-12-16

- **Sharing is back.** A bullet's menu → **Share…** shares it, with everything under it, with other people, each **Read only** or **Read & write**. Type their exact username or email address: Yggdrasil can't list who has an account, so a part of a name finds nobody. It shows up in their sidebar under **Shared with me** right away, with nothing to accept. If their plan doesn't include Yggdrasil yet, the dialog says so, and they see it once it does. Shared bullets show who shares them by name, and the ✕ next to one in **Shared with me** takes it off your list.

## 0.0.11 — 2026-12-15

- **Dates the suite's way.** A date chip further away than a week reads `2026-10-30`, and a day in the coming week reads the ISO way, its week and day of the week with Monday as 1, then its name in English (`W42-3 Wed`), whatever language your browser is set to. Clicking a chip opens a small month, Monday first with ISO week numbers, instead of the browser's own date picker. When a download stays available reads like `2026-12-15 14:30`.

## 0.0.8 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data**, in the sidebar, is now the one place to get your outline in and out, each format's export and import side by side: JSON, OPML (plus text and Markdown, export only), and a zip of your files. The sidebar's **Import OPML…** and **Export…** have moved there; a bullet's own **Export…** stays in its menu.
- **Edit your outline with any tool.** In Your data, **Download** saves your whole outline as one JSON file in which every bullet has its id, along with the list of your uploaded files. You can change that file with any tool and **import** it back: you first see how many bullets and files would be added, changed and deleted, then **Replace my data** makes your outline exactly what the file says. Changed bullets are overwritten and moved where the file puts them, bullets without an id are added, and bullets the file leaves out go to the recycle bin. Files can be renamed or deleted from the file, but not added. Open tabs show the result straight away.
- **Your files as a zip.** The same dialog prepares a zip of every file you uploaded, to download within 48 hours; then the server deletes it. A zip, like an upload, is refused when the disk would be left with less than 2 GB free.

## 0.0.3 — 2026-12-14

- **Yggdrasil joins Axis 2.** It is Yggdrasil from Axis 1 (1.3.0), the same outliner, with files and images. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no bullets; an OPML file exported from Yggdrasil in Axis 1 (a bullet's menu → Export…, or the sidebar's export) can be imported, but without its uploaded files and images. Yggdrasil in Axis 1 is switched off when this one is installed.
- **No sharing for now.** Every tree is private to its owner. The **Share…** menu item, and the **Shared with me** and **Shared by me** lists, are gone.
- **Your plan** is shown next to your name at the top right, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their bullets and files are deleted.
- **By hand**, before the first install: switch off Yggdrasil in Axis 1, because both answer at `yggdrasil.gansoazul.com.br`: `sudo systemctl disable --now yggdrasil`, then rename `/etc/caddy/sites.d/yggdrasil.caddy` to `yggdrasil.caddy.disabled`.
