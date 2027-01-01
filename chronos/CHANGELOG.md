# Chronos changelog

## 0.0.19 — 2027-01-01

- **Newer mail library.** The library that sends Chronos's mail is up to date, which clears the security warnings about its old version. Nothing changes in the mails.
- **A memory limit.** Chronos can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.16 — 2026-12-20

- Nothing changes on screen. Inside the database, the list of who a calendar is shared with now calls its column `person` instead of `username`. It always held the person's Heimdall id, never their username; the old name could have led a future change to store usernames, which can change. Chronos renames it by itself the first time it starts; shares stay as they are.

## 0.0.14 — 2026-12-16

- **Warns about overlapping events.** While you make an event, or change an event's time, Chronos checks it against the events of every calendar you have shown. If it overlaps any, a yellow note under the form lists them and offers the **next free** time of the same length within two weeks, with **Move it there** to take it. It is only advice: you can still save the event where it is. All-day events, and events with no length, don't count as busy.
- **A daily email of your day.** In **Settings**, turn on **Daily email** and pick a time (07:00 unless you choose another). On every day with at least one event, Chronos then emails you that day's events at that time in your home zone: times, titles, calendars and places, from the calendars you have shown (your own and those shared with you). Days without events send nothing. It goes to your account's email address, from chronos@gansoazul.com.br. It is off until you turn it on. On WSL the email is written to the journal instead.
- **By hand**, once, before it can be sent from the VPS: make the mailbox chronos@ on the mail server, the same way as hermod@ (a Linux user `chronos` with a password), and put its password in `/etc/axis2/chronos-smtp.password` (see "Daily email" in the README). Until then no daily emails go out.
- **Notifications.** Chronos can now notify you at the time of each event, even with no Chronos tab open. Turn it on in **Settings → Notifications → Notify me on this device**, on each computer or phone you want them on; the browser asks for permission first. Settings also chooses when: at the start or 5 to 60 minutes before, and for all-day events a time on their first day (08:00 unless you change it) or never. They come for the calendars you show, your own and those shared with you; hidden calendars stay quiet. **Send a test** checks that a device gets them, and the list of devices lets you remove one. A notification more than 15 minutes late (the server was down at the time) is skipped.
- **iPhone and iPad:** notifications only come to Chronos added to the Home Screen (in Safari: Share → Add to Home Screen), and opened from there. Chronos now has the icon and settings that need.

## 0.0.10 — 2026-12-16

- **Sharing is back.** A calendar's pencil → **Share** shares it with other people, each **Read only** or **Read & write**. Type their exact username or email address: Chronos can't list who has an account, so a part of a name finds nobody. It shows up in their sidebar under **Shared with me** right away, with nothing to accept. If their plan doesn't include Chronos yet, the dialog says so, and they see it once it does. Shared calendars show the owner's name, and whoever a calendar is shared with can take it off their list. Single events can't be shared on their own.

## 0.0.8 — 2026-12-15

- **Days of the week the ISO way.** A day's heading (the agenda, a day's events) reads `2026-10-13 W42-2 Tue`: the date, then its ISO week and day of the week (Monday is 1), then the day's name. Near New Year the week has its year: `2027-01-01 2026-W53-5 Fri`.

## 0.0.6 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data replaces Backup.** The sidebar's **Backup** is now **Your data…**, the one place to get your calendars in and out. **Download** saves every calendar and event, and your settings, as one JSON file in which everything has its id. You can change that file with any tool and **import** it back: you first see how many calendars and events would be added, changed and deleted, then **Replace my data** makes your calendars exactly what the file says. The `.ics` import has moved there from the sidebar, next to an **Export .ics** for each calendar (a calendar's pencil still has both).
- **Gone:** restoring an old backup (a file saved by the old Backup, here or in Axis 1). **By hand:** if you still have such a backup to bring in, restore it **before** installing this update.

## 0.0.2 — 2026-12-14

- **Chronos joins Axis 2.** It is Chronos from Axis 1 (0.0.9), the same calendar. Users sign in with their Heimdall 2 account, and it is in the **Free** plan, so everyone has it. It starts with no calendars; a backup saved earlier from Chronos in Axis 1 can be restored (sidebar → Backup), and `.ics` files import as before. Chronos in Axis 1 is switched off, and its address now opens this one; its calendars stay on the server, unopened.
- **No sharing for now.** Every calendar is private to its owner. The Share button, and calendars shared with you, are gone.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their calendars, events and settings are deleted.
- **By hand**, before the first install: switch off Chronos in Axis 1, because both answer at `chronos.gansoazul.com.br`: `sudo systemctl disable --now chronos`, then rename `/etc/caddy/sites.d/chronos.caddy` to `chronos.caddy.disabled`.
