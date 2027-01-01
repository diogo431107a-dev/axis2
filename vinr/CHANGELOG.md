# Vinr changelog

## 0.0.14 — 2027-01-01

- **A memory limit.** Vinr can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.12 — 2026-12-20

- Nothing changes on screen. Inside the database, the list of who a group is shared with now calls its column `person` instead of `username`. It always held the person's Heimdall id, never their username; the old name could have led a future change to store usernames, which can change. Vinr renames it by itself the first time it starts; shares stay as they are.

## 0.0.10 — 2026-12-16

- **Share a group.** A group's pencil → **Share** shares the group, with everyone in it, with other people, each **Read only** or **Read & write**. Type their exact username or email address: Vinr can't list who has an account, so a part of a name finds nobody. The group shows up in their sidebar under **Shared with me** right away, with nothing to accept; its contacts appear only there, never in their All contacts, Favourites or Upcoming. If their plan doesn't include Vinr yet, the dialog says so, and they see it once it does. Someone who can write changes the group's contacts and adds new ones, which stay yours; only you star or delete your contacts, and only you rename, delete or share your groups. A single contact can't be shared on its own. The ✕ on a shared group takes it off the other person's list.

## 0.0.8 — 2026-12-15

- **Dates the suite's way.** Birthdays and other dates read `1986-10-13` (`--10-13` when the year is left out), Upcoming's headings read `2026-10` and its days `2026-10-13 W42-2 Tue` (the date, its ISO week and day of the week with Monday as 1, then the day's name), and when something was saved or deleted reads `2026-12-15 14:30`, whatever language your browser is set to. In the contact form a date is now entered year, month, day, with the month as a number.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data replaces Export and import.** The sidebar's **Export and import** is now **Your data…**, the one place to get your contacts in and out. **Download** saves every contact, group and setting as one JSON file in which everything has its id. You can change that file with any tool and **import** it back: you first see how many contacts and groups would be added, changed and deleted, then **Replace my data** makes your contacts exactly what the file says. Contacts the file leaves out go to the recycle bin. vCard export and import sit next to it, and work as before: importing vCard still only adds and fills in.
- **Gone:** importing an old backup (a JSON file saved by the old Export and import, here or in Axis 1). **By hand:** if you still have such a backup to bring in, import it **before** installing this update.

## 0.0.2 — 2026-12-14

- **Vinr joins Axis 2.** It is Vinr from Axis 1 (0.0.8), the same contacts app. Users sign in with their Heimdall 2 account, and it is in the **Free** plan, so everyone has it. It starts with no contacts; a JSON backup exported earlier from Vinr in Axis 1 can be imported (sidebar → Export and import). Vinr in Axis 1 is switched off, and its address now opens this one; its contacts stay on the server, unopened.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their contacts, groups and settings are deleted.
- **By hand**, before the first install: switch off Vinr in Axis 1, because both answer at `vinr.gansoazul.com.br`: `sudo systemctl disable --now vinr`, then rename `/etc/caddy/sites.d/vinr.caddy` to `vinr.caddy.disabled`.
