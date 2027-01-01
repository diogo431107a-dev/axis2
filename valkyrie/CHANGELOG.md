# Changelog

What changed in Valkyrie, newest first. Each version is tagged in git as `valkyrie-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.13 — 2027-01-01

- **A memory limit.** Valkyrie can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.11 — 2026-12-20

- Nothing changes on screen. Inside the database, the list of who a board is shared with now calls its column `person` instead of `username`. It always held the person's Heimdall id, never their username; the old name could have led a future change to store usernames, which can change. Valkyrie renames it by itself the first time it starts; shares stay as they are.

## 0.0.9 — 2026-12-16

- **Share a board.** **Share** in a board's header shares it with other people, each **Read only** or **Read & write**. Type their exact username or email address: Valkyrie can't list who has an account, so a part of a name finds nobody. The board shows up in their sidebar under **Shared with me** right away, with nothing to accept. If their plan doesn't include Valkyrie yet, the dialog says so, and they see it once it does. Someone who can write works on its lists, cards, checklists and labels; only you rename, delete, reorder or share your boards. A card can't move between your boards and someone else's. You see each other's changes when you come back to the window. The ⇥ button on a shared board takes it off the other person's list.

## 0.0.7 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data replaces Backup.** The sidebar's **Backup** is now **Your data…**. **Download** saves every board, with its lists, labels, cards and checklists, as one JSON file in which everything has its id. You can change that file with any tool and **import** it back: you first see how much would be added, changed and deleted, then **Replace my data** makes your boards exactly what the file says: changed cards are overwritten and moved where the file puts them, cards without an id are added, and whatever the file leaves out is deleted. The count shows only real changes: deleting or adding one card doesn't count the cards after it as moved.
- **Gone:** restoring an old backup (a file saved by the old Backup, here or in Axis 1) and exporting one board from its settings. **By hand:** if you still have such a backup to bring in, restore it **before** installing this update.

## 0.0.2 — 2026-12-14

- **Valkyrie joins Axis 2.** It is Valkyrie from Axis 1 (0.0.8), the same Kanban boards. Users sign in with their Heimdall 2 account, and it is in the **Tier 1** plan. It starts with no boards; a backup saved from Valkyrie in Axis 1 (sidebar → Backup) can be restored. Valkyrie in Axis 1 is switched off when this one is installed, so save a backup there first.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their boards, lists, cards and labels are deleted.
- **By hand**, before the first install: switch off Valkyrie in Axis 1, because both answer at `valkyrie.gansoazul.com.br`: `sudo systemctl disable --now valkyrie`, then rename `/etc/caddy/sites.d/valkyrie.caddy` to `valkyrie.caddy.disabled`.
