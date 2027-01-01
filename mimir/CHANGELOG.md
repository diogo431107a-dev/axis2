# Changelog

What changed in Mimir, newest first. Each version is tagged in git as `mimir-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.11 — 2027-01-01

- **A memory limit.** Mimir can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.9 — 2026-12-20

- Nothing changes on screen. Inside the database, the list of who a map is shared with now calls its column `person` instead of `username`. It always held the person's Heimdall id, never their username; the old name could have led a future change to store usernames, which can change. Mimir renames it by itself the first time it starts; shares stay as they are.

## 0.0.7 — 2026-12-16

- **Share a map.** The map menu (⋯) → **Share…** shares a map with other people, each **Read only** or **Read & write**. Type their exact username or email address: Mimir can't list who has an account, so a part of a name finds nobody. The map shows up in their sidebar under **Shared with me** right away, with nothing to accept. If their plan doesn't include Mimir yet, the dialog says so, and they see it once it does. Someone who can write adds, changes and deletes nodes and arrows; only you delete, share or reorder your maps. You see each other's changes when you come back to the window. ⋯ → **Remove from my list** takes a shared map off the other person's list.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data replaces Backup.** The sidebar's **Backup** is now **Your data…**, the one place to get your maps in and out. **Download** saves every map as one JSON file in which maps, nodes and arrows have their ids. You can change that file with any tool and **import** it back: you first see how many maps, nodes and arrows would be added, changed and deleted, then **Replace my data** makes your maps exactly what the file says. Nodes the file leaves out are deleted as when you delete them in a map; maps it leaves out are deleted.
- **Importing OPML as a new map** moved from the button next to **Maps** into Your data. Saving a map as OPML or as a picture stays in the map's menu.
- **Gone:** restoring an old backup (a JSON file saved by the old Backup, here or in Axis 1). **By hand:** if you still have such a backup to bring in, restore it **before** installing this update.

## 0.0.2 — 2026-12-14

- **Mimir joins Axis 2.** It is Mimir from Axis 1 (0.0.8), the same mind maps. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no maps; a backup saved from Mimir in Axis 1 (sidebar → Backup) can be restored. Mimir in Axis 1 is switched off when this one is installed, so save a backup there first.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their maps are deleted.
- **By hand**, before the first install: switch off Mimir in Axis 1, because both answer at `mimir.gansoazul.com.br`: `sudo systemctl disable --now mimir`, then rename `/etc/caddy/sites.d/mimir.caddy` to `mimir.caddy.disabled`.
