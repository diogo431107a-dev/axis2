# Changelog

What changed in Papyrus, newest first. Each version is tagged in git as `papyrus-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.13 — 2027-01-01

- **A memory limit.** Papyrus can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.11 — 2027-01-01

- **View mode.** The **View** button on a page (or the **V** key) shows it to be read: Markdown appears as headings, bold, lists, quotes, links and tables, and a click on a `#tag` searches for it. **Write** (or **V** again) goes back.
- **Turning pages.** In view mode the arrows, and ← → on the keyboard, go to the previous or next day you wrote, skipping blank days. Two cards at the end of the page show which entries those are, the top says where you are (entry 12 of 87), and the small calendar only opens days with an entry. **Today** goes back to writing today's page.
- **Moods are emojis**, 😢 🙁 😐 🙂 😄, from Awful to Great. Point at one (or tap it in view mode) to read what it means. The calendars keep their colours.
- **Smart tags.** Papyrus marks by itself the pages with **No mood**, **No tags** or **Under 3 tags**. They are in the sidebar with how many pages each has, and a click lists them. Nothing is added to your text. The Under 3 tags list includes pages with none.
- **Incomplete pages are flagged.** A page with any smart tag has a small flag, at its end and in the calendar, the search results and On this day. Searches understand `is:incomplete`, `mood:none` and `tags:<3`.

## 0.0.9 — 2026-12-15

- **Weeks start on Monday.** Every calendar starts its weeks on Monday, the ISO way, as in the rest of the suite. The **Weeks start on** setting is gone; a choice saved there before is ignored, and so is one in an older JSON export you import.
- **Dates the suite's way.** A page's heading reads `2026-10-12 W42-1 Mon`: the date, its ISO week and day of the week (Monday is 1), then the day's name; near New Year the week has its year, `2027-01-01 2026-W53-5 Fri`. The Markdown export heads each page the same way. Months read `2026-10` (the year view's columns `01` to `12`) and times are on a 24-hour clock, whatever language your browser is set to. The calendar button on a page opens the same small month as the sidebar's, instead of the browser's own date picker.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data replaces Export and import.** The sidebar's **Export and import** is now **Your data…**, the one place to get your journals in and out. **Download** saves every journal with its pages, your templates and settings as one JSON file, in which journals and templates have their ids and pages their dates. You can change that file with any tool and **import** it back: you first see how many journals, pages and templates would be added, changed and deleted, then **Replace my data** makes your journals exactly what the file says. Journals the file leaves out go to the recycle bin. The Markdown export is next to it.
- **Gone:** importing an old backup (a JSON file saved by the old Export and import, here or in Axis 1). **By hand:** if you still have such a backup to bring in, import it **before** installing this update.

## 0.0.2 — 2026-12-14

- **Papyrus joins Axis 2.** It is Papyrus from Axis 1 (0.0.9), the same journal. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no journals; a file exported from Papyrus in Axis 1 (sidebar → Export) can be imported. Papyrus in Axis 1 is switched off when this one is installed, so export your journals there first.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their journals, templates and settings are deleted.
- **By hand**, before the first install: switch off Papyrus in Axis 1, because both answer at `papyrus.gansoazul.com.br`: `sudo systemctl disable --now papyrus`, then rename `/etc/caddy/sites.d/papyrus.caddy` to `papyrus.caddy.disabled`.
