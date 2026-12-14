# Changelog

What changed in Janus, newest first. Each version is tagged in git as `janus-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.3 — 2026-12-14

- **Janus joins Axis 2.** It is Janus from Axis 1 (0.0.9), the same password manager. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with an empty vault and a new key of its own; a file exported from Janus in Axis 1 (sidebar → Export) can be imported, TOTP codes included. Janus in Axis 1 is switched off when this one is installed, so **export your vault there first**.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their vault is deleted.
- **The key** is now `/etc/axis2/janus.key`, made by the installer on the first install. Back it up apart from the server, as before: without it, no vault can be read.
- **By hand**, before the first install: export every vault you want to keep from Janus in Axis 1, then switch it off, because both answer at `janus.gansoazul.com.br`: `sudo systemctl disable --now janus`, then rename `/etc/caddy/sites.d/janus.caddy` to `janus.caddy.disabled`. After the install, copy `/etc/axis2/janus.key` somewhere safe.
