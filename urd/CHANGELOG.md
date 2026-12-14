# Changelog

What changed in Urd, newest first. Each version is tagged in git as `urd-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.2 — 2026-12-14

- **Urd joins Axis 2.** It is Urd from Axis 1 (2.1.1), the same time tracker. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no sessions, and Urd has no import: to keep a record of the time tracked in Axis 1, save its CSV export there first. Urd in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name at the top right, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their sessions, projects and tasks are deleted.
- **By hand**, before the first install: switch off Urd in Axis 1, because both answer at `urd.gansoazul.com.br`: `sudo systemctl disable --now urd`, then rename `/etc/caddy/sites.d/urd.caddy` to `urd.caddy.disabled`.
