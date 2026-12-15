# Changelog

What changed in Mimir, newest first. Each version is tagged in git as `mimir-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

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
