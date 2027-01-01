# Changelog

What changed in Star, newest first. Each version is tagged in git as `star-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.7 — 2027-01-01

- **A memory limit.** Every Man is a Star can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** A new **Your data** button, next to your account, downloads your whole sky as one JSON file in which every star and connection has its id. You can change that file with any tool and **import** it back: you first see how many stars and connections would be added, changed and deleted, then **Replace my data** makes your sky exactly what the file says. Stars you add in the file without a position are put next to their star.

## 0.0.2 — 2026-12-14

- **Every Man is a Star joins Axis 2.** It is Star from Axis 1 (0.0.6), the same sky of people and their families. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with an empty sky. Star in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their sky is deleted.
- **By hand**, before the first install: switch off Every Man is a Star in Axis 1, because both answer at `star.gansoazul.com.br`: `sudo systemctl disable --now star`, then rename `/etc/caddy/sites.d/star.caddy` to `star.caddy.disabled`.
