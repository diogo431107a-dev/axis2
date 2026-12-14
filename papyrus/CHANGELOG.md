# Changelog

What changed in Papyrus, newest first. Each version is tagged in git as `papyrus-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.2 — 2026-12-14

- **Papyrus joins Axis 2.** It is Papyrus from Axis 1 (0.0.9), the same journal. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no journals; a file exported from Papyrus in Axis 1 (sidebar → Export) can be imported. Papyrus in Axis 1 is switched off when this one is installed, so export your journals there first.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their journals, templates and settings are deleted.
- **By hand**, before the first install: switch off Papyrus in Axis 1, because both answer at `papyrus.gansoazul.com.br`: `sudo systemctl disable --now papyrus`, then rename `/etc/caddy/sites.d/papyrus.caddy` to `papyrus.caddy.disabled`.
