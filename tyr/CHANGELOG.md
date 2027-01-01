# Changelog

What changed in Tyr, newest first. Each version is tagged in git as `tyr-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.7 — 2027-01-01

- **A memory limit.** Tyr can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** **Your data…**, at the foot of the drawer, downloads your whole drawer as one JSON file to keep or read: every file, entry and place, every version of every answer, care notes, words given, concerns, corrections, what was said about you, and incidents with their history. It can't be imported back, because Tyr is written by hand and only added to. The file isn't encrypted, so keep it safe.

## 0.0.2 — 2026-12-14

- **Tyr joins Axis 2.** It is Tyr from Axis 1 (0.0.10), the same dossier of people. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with an empty drawer, and Tyr has no import. Tyr in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their files, entries, places and incidents are deleted.
- In development, `pnpm --filter tyr seed` now needs your Heimdall 2 user id (the `id` in `/api/me`), since drawers belong to ids.
- **By hand**, before the first install: switch off Tyr in Axis 1, because both answer at `tyr.gansoazul.com.br`: `sudo systemctl disable --now tyr`, then rename `/etc/caddy/sites.d/tyr.caddy` to `tyr.caddy.disabled`.
