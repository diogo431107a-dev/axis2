# Changelog

What changed in Mimir, newest first. Each version is tagged in git as `mimir-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.2 — 2026-12-14

- **Mimir joins Axis 2.** It is Mimir from Axis 1 (0.0.8), the same mind maps. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no maps; a backup saved from Mimir in Axis 1 (sidebar → Backup) can be restored. Mimir in Axis 1 is switched off when this one is installed, so save a backup there first.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their maps are deleted.
- **By hand**, before the first install: switch off Mimir in Axis 1, because both answer at `mimir.gansoazul.com.br`: `sudo systemctl disable --now mimir`, then rename `/etc/caddy/sites.d/mimir.caddy` to `mimir.caddy.disabled`.
