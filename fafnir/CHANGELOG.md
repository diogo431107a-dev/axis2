# Changelog

What changed in Fafnir, newest first. Each version is tagged in git as `fafnir-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## Unreleased

- **Dates the suite's way.** Dates read `2026-01-01` and months `2026-12` everywhere, including the chart and the spending table (`2026-01` at the start of each year, then `02`, `03`…), whatever language your browser is set to. Every date field is typed as `2026-10-13` (`20261013` works too) or picked from a small month, Monday first, by its calendar button, instead of the browser's own date picker.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** **Your data…**, in the sidebar, downloads your books as one JSON file and imports such a file back in their place, so you can correct them with another tool and bring them back. Before anything changes it shows how many accounts, categories, entries and budgets would be added, changed and deleted, and asks you to confirm. Anything the file leaves out is deleted. Entries are saved by the same rules as the forms, so their dollars stay as they were unless you change the date, the amount or the dollars, and every change is kept in the history. The spreadsheet (CSV) download moved there from the Accounts page.
- The full backup (JSON) link on Accounts is gone: the Your data file replaces it, and unlike it, can be imported.

## 0.0.2 — 2026-12-14

- **Fafnir joins Axis 2.** It is Fafnir Personal Finances from Axis 1 (2.1.0), the same books. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with empty books, and Fafnir has no import: to keep a record of the books in Axis 1, download the spreadsheet or the full backup from Accounts there first. Fafnir in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their accounts, entries and budgets are deleted. Exchange rates are shared and stay.
- In development, Fafnir's pages are now on port 5189, since Angel Saga has 5185.
- **By hand**, before the first install: switch off Fafnir in Axis 1, because both answer at `fafnir.gansoazul.com.br`: `sudo systemctl disable --now fafnir`, then rename `/etc/caddy/sites.d/fafnir.caddy` to `fafnir.caddy.disabled`.
