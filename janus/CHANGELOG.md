# Changelog

What changed in Janus, newest first. Each version is tagged in git as `janus-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.23 — 2027-01-01

- **A memory limit.** Janus can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.21 — 2027-01-01

- **Strangers can't slow Janus down.** Janus read what it was sent before checking who sent it, so large requests from anyone could make it stop answering. It checks the sign-in first now.

## 0.0.19 — 2026-12-31

- **Security.** The new **Security** item, above the recycle bin, counts the entries whose passwords need changing and lists them: **Critical** ones are guessed almost at once (`senha123`, a name and a year), **Weak** ones with some effort, and **Reused** ones are the same in more than one account. The entry itself says so too, under its password. Until now only the password generator had a strength bar: the passwords you had saved were never checked.
- The check runs on the server and never sends the page a password. It covers your own entries, without the recycle bin. Copies of an entry with the same username and site don't count as reused.
- **Copy an entry by dragging it.** Drag an entry from the list onto a group, a shared one too, and choose **Copy here** or **Move here**. Resting on a closed group opens it. **Copy to…** in the entry does the same on a phone. The copy has everything: password, notes, attachments and two-factor code. Moving can be undone, and works only within one person's groups.
- A copy in a group someone shares with you is theirs, like anything you add there. Copying an entry you may only read leaves out its two-factor code, because the copy would give you its secret.
- A shared group with a long name no longer pushes its ✕ out of the sidebar, and an entry's title keeps its room beside the buttons in a narrow window.

## 0.0.16 — 2026-12-17

- **Share a group of passwords.** Select one of your groups and press the new **Share** button under the list of groups. Type the person's exact username or email address and choose **Read only** or **Read & write**. They see the group at once under **Shared with me**, with every entry, file and subgroup in it, now and later. Nothing else in your vault is shown to them.
- **Read only** shows usernames, passwords, URLs, notes, attachments and the current two-factor codes, but not the setup link, which would let them make codes after you stop sharing. **Read & write** shows that too, and lets them add, change and move entries and subgroups and send entries to your recycle bin. What they add is yours. Only you can delete for good, remove an attachment, or share the group.
- **Stop sharing** at any time with the ✕ beside the person. They may have kept what they saw, so change the passwords that matter.
- **Search** finds entries shared with you too, marked with whose they are. **All entries**, the recycle bin and Your data stay your own.
- **Coming back to Janus's tab** loads the vault again, so changes made elsewhere show up without reloading the page.

## 0.0.14 — 2026-12-17

- **Attach files to an entry**, SSH keys above all. In the editor, **Attach files…** takes any file, and **Paste a key** keeps a key you paste as text as a file. They are encrypted like everything else and come back exactly as they were. Entries with attachments have a paperclip in the list. At most 1 MB a file, 20 files and 5 MB an entry, 20 MB in all.
- **SSH keys are recognised**: OpenSSH, PEM, DER and PuTTY's `.ppk`, and public keys. The entry shows the key's type, its fingerprint and whether it has a passphrase, with buttons to copy the public key and the private one (which is cleared from the clipboard after 90 seconds). Keep the passphrase in the entry's Password.
- **Your data** has the attachments inside the JSON file, so importing it brings them back. A file you downloaded before this version doesn't mention attachments, and importing it leaves the ones you have alone. The KeePassXC CSV can't hold attachments.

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
