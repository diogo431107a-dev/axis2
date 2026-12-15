# Changelog

What changed in Janus, newest first. Each version is tagged in git as `janus-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.12 — 2026-12-15

- **Dates the suite's way.** When an entry was created, changed or deleted reads like `2026-12-15 14:30`: year-month-day and a 24-hour clock, whatever language your browser is set to.

## 0.0.10 — 2026-12-15

- **More time to paste.** A copied password, code or setup link now stays on the clipboard for 90 seconds before Janus clears it (it was 30).

## 0.0.8 — 2026-12-15

- **Longer passphrases.** The generator now makes passphrases of up to 20 words (it stopped at 10).

## 0.0.6 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data replaces Export and import.** The sidebar's **Export and import** is now **Your data…**, the one place to get the vault in and out. **Download** saves every group and entry as one JSON file in which each has its id. You can change that file with any tool and **import** it back: you first see how many groups and entries would be added, changed and deleted, then **Replace my data** makes the vault exactly what the file says. Entries the file leaves out go to the recycle bin.
- **KeePassXC CSV, both ways.** Your data also downloads the vault as the CSV KeePassXC exports, and imports such a CSV from KeePassXC (Database → Export → CSV File). That import only adds entries, skipping those already in the vault, and never changes or deletes anything.
- **Gone:** importing an old backup (a JSON file saved by the old Export and import, here or in Axis 1). **By hand:** if you still have such a backup to bring in, import it **before** installing this update.

## 0.0.3 — 2026-12-14

- **Janus joins Axis 2.** It is Janus from Axis 1 (0.0.9), the same password manager. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with an empty vault and a new key of its own; a file exported from Janus in Axis 1 (sidebar → Export) can be imported, TOTP codes included. Janus in Axis 1 is switched off when this one is installed, so **export your vault there first**.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their vault is deleted.
- **The key** is now `/etc/axis2/janus.key`, made by the installer on the first install. Back it up apart from the server, as before: without it, no vault can be read.
- **By hand**, before the first install: export every vault you want to keep from Janus in Axis 1, then switch it off, because both answer at `janus.gansoazul.com.br`: `sudo systemctl disable --now janus`, then rename `/etc/caddy/sites.d/janus.caddy` to `janus.caddy.disabled`. After the install, copy `/etc/axis2/janus.key` somewhere safe.
