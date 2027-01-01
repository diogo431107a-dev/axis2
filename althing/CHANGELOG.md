# Changelog

What changed in Althing, newest first. Each version is tagged in git as `althing-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.7 — 2027-01-01

- **A memory limit.** Althing can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** **Your data…**, at the foot of the sidebar, downloads your profile, every nickname you have had, the rooms you have been in with the messages you wrote there, and your direct conversations, as one JSON file. It can't be imported back: Althing is on record.

## 0.0.2 — 2026-12-14

- **Althing joins Axis 2.** It is Althing from Axis 1 (0.0.6), the same chat. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with an empty lobby: the Axis 1 record stays on the server, unopened. Althing in Axis 1 is switched off when this one is installed.
- **Profiles are made on the first visit,** with the Heimdall 2 username as the first nickname, as before. Heimdall 2 gives modules no list of its users, so someone appears in Althing once they have opened it.
- **Online now means having Althing open.** Heimdall 2 doesn't say who is signed in elsewhere.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their profile, nicknames and unread counts go, and what they said stays as a _deleted user_'s, as before.
- **By hand**, before the first install: switch off Althing in Axis 1, because both answer at `althing.gansoazul.com.br`: `sudo systemctl disable --now althing`, then rename `/etc/caddy/sites.d/althing.caddy` to `althing.caddy.disabled`.
