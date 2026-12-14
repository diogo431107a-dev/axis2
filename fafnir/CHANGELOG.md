# Changelog

What changed in Fafnir, newest first. Each version is tagged in git as `fafnir-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.2 — 2026-12-14

- **Fafnir joins Axis 2.** It is Fafnir Personal Finances from Axis 1 (2.1.0), the same books. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with empty books, and Fafnir has no import: to keep a record of the books in Axis 1, download the spreadsheet or the full backup from Accounts there first. Fafnir in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their accounts, entries and budgets are deleted. Exchange rates are shared and stay.
- In development, Fafnir's pages are now on port 5189, since Angel Saga has 5185.
- **By hand**, before the first install: switch off Fafnir in Axis 1, because both answer at `fafnir.gansoazul.com.br`: `sudo systemctl disable --now fafnir`, then rename `/etc/caddy/sites.d/fafnir.caddy` to `fafnir.caddy.disabled`.
