# Changelog

What changed in Yggdrasil, newest first. Each version is tagged in git as `yggdrasil-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.3 — 2026-12-14

- **Yggdrasil joins Axis 2.** It is Yggdrasil from Axis 1 (1.3.0), the same outliner, with files and images. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no bullets; an OPML file exported from Yggdrasil in Axis 1 (a bullet's menu → Export…, or the sidebar's export) can be imported, but without its uploaded files and images. Yggdrasil in Axis 1 is switched off when this one is installed.
- **No sharing for now.** Every tree is private to its owner. The **Share…** menu item, and the **Shared with me** and **Shared by me** lists, are gone.
- **Your plan** is shown next to your name at the top right, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their bullets and files are deleted.
- **By hand**, before the first install: switch off Yggdrasil in Axis 1, because both answer at `yggdrasil.gansoazul.com.br`: `sudo systemctl disable --now yggdrasil`, then rename `/etc/caddy/sites.d/yggdrasil.caddy` to `yggdrasil.caddy.disabled`.
