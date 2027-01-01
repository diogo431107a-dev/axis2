# Changelog

What changed in Urd, newest first. Each version is tagged in git as `urd-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.10 — 2027-01-01

- **A memory limit.** Urd can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.8 — 2026-12-15

- **Dates the suite's way.** Days read `2026-10-15 W42-4 Thu` (the date, its ISO week and day of the week with Monday as 1, then the day's name; near New Year the week has its year, `2027-01-01 2026-W53-5 Fri`), times `09:12` on a 24-hour clock, whatever language your browser is set to. When you edit a session, its start and end are plain fields written `2026-10-15 09:12:03` (seconds may be left out) instead of the browser's own date and time pickers.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** A new database button in the header opens **Your data**. **Download** saves every project and session as one JSON file in which each has its id. You can change that file with any tool and **import** it back: you first see how many projects and sessions would be added, changed and deleted, then **Replace my data** makes Urd exactly what the file says.
- **The CSV download moved** from History into Your data.

## 0.0.2 — 2026-12-14

- **Urd joins Axis 2.** It is Urd from Axis 1 (2.1.1), the same time tracker. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no sessions, and Urd has no import: to keep a record of the time tracked in Axis 1, save its CSV export there first. Urd in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name at the top right, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their sessions, projects and tasks are deleted.
- **By hand**, before the first install: switch off Urd in Axis 1, because both answer at `urd.gansoazul.com.br`: `sudo systemctl disable --now urd`, then rename `/etc/caddy/sites.d/urd.caddy` to `urd.caddy.disabled`.
