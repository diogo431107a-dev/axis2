# Changelog

What changed in Star, newest first. Each version is tagged in git as `star-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.2 — 2026-12-14

- **Every Man is a Star joins Axis 2.** It is Star from Axis 1 (0.0.6), the same sky of people and their families. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with an empty sky. Star in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their sky is deleted.
- **By hand**, before the first install: switch off Every Man is a Star in Axis 1, because both answer at `star.gansoazul.com.br`: `sudo systemctl disable --now star`, then rename `/etc/caddy/sites.d/star.caddy` to `star.caddy.disabled`.
