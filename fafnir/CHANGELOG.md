# Changelog

What changed in Fafnir, newest first. Each version is tagged in git as `fafnir-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.13 — 2027-01-01

- **The Worth chart's months no longer overlap.** The last two labels could be drawn on top of each other. They are now spaced evenly, counting back from the latest month.
- **A memory limit.** Fafnir can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.10 — 2027-01-01

- **One main currency.** **Settings…**, in the sidebar, sets the currency of every total and report: US dollars, as until now, or reais. In reais, what you spent or received in reais counts exactly as typed, whatever the dollar did, and what you bought with reais counts as what you paid. Each account keeps its own currency, and none of your entries change, so you can switch back and forth.
- **One main crypto**, Bitcoin unless you pick another in Settings. The Crypto page adds up all your coins in it, with what they're worth in your main currency below, and new crypto accounts start with it.
- **No more exchange rates on the pages.** Every account, entry, loan and thing you own shows one amount, in its own currency. Only coins also say what they're worth, in your main currency. The forms no longer show the day's rate either, or offer to type an entry's dollars: they ask what an amount was worth only if no rate is known for that day, and an exchange says so if its two amounts are more than 10% away from the day's rate.
- New accounts, loans, budgets and things you own start in your main currency instead of always in reais.

## 0.0.8 — 2026-12-15

- **Dates the suite's way.** Dates read `2026-01-01` and months `2026-12` everywhere, including every label of the chart and the spending table, whatever language your browser is set to. Every date field is typed as `2026-10-13` (`20261013` works too) or picked from a small month, Monday first, by its calendar button, instead of the browser's own date picker.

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
