# Changelog

What changed in Valkyrie, newest first. Each version is tagged in git as `valkyrie-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.2 — 2026-12-14

- **Valkyrie joins Axis 2.** It is Valkyrie from Axis 1 (0.0.8), the same Kanban boards. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no boards; a backup saved from Valkyrie in Axis 1 (sidebar → Backup) can be restored. Valkyrie in Axis 1 is switched off when this one is installed, so save a backup there first.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their boards, lists, cards and labels are deleted.
- **By hand**, before the first install: switch off Valkyrie in Axis 1, because both answer at `valkyrie.gansoazul.com.br`: `sudo systemctl disable --now valkyrie`, then rename `/etc/caddy/sites.d/valkyrie.caddy` to `valkyrie.caddy.disabled`.
