# Axis 2 changelog

Each module has its own changelog in its folder. This file lists the releases of Axis 2 as a whole, with every module's version at the time.

## 0.0.282 — 2027-01-01

- **Stoa: a Listen button.** The recording on the last screen plays when you press it, instead of on its own.
- Modules: Heimdall 0.0.79, Atman 0.0.28, Angel Saga 0.0.16, Loggbok 0.0.20, Vinr 0.0.14, Chronos 0.0.19, Yggdrasil 0.0.23, Janus 0.0.23, Papyrus 0.0.13, Valkyrie 0.0.13, Mimir 0.0.11, Urd 0.0.10, Every Man is a Star 0.0.7, Fafnir Personal Finances 0.0.13, Tyr 0.0.7, Althing 0.0.7, Valhalla 0.0.14, Hermod 0.0.7, Jörmungandr 0.0.15, Valgrind 0.0.4, Skalds 0.0.4, Runar 0.0.6.

## 0.0.280 — 2027-01-01

- **Stoa speaks at the end.** A recording plays as the words start falling on the last screen.
- Modules: Heimdall 0.0.77, Atman 0.0.28, Angel Saga 0.0.16, Loggbok 0.0.20, Vinr 0.0.14, Chronos 0.0.19, Yggdrasil 0.0.23, Janus 0.0.23, Papyrus 0.0.13, Valkyrie 0.0.13, Mimir 0.0.11, Urd 0.0.10, Every Man is a Star 0.0.7, Fafnir Personal Finances 0.0.13, Tyr 0.0.7, Althing 0.0.7, Valhalla 0.0.14, Hermod 0.0.7, Jörmungandr 0.0.15, Valgrind 0.0.4, Skalds 0.0.4, Runar 0.0.6.

## 0.0.278 — 2027-01-01

- **Stoa, a life clock in Heimdall.** A small tombstone in the corner of every Heimdall page opens it. It asks a few questions and shows your life in large numbers.
- **Session statistics on Heimdall's Home:** how long you were signed in and active. Stoa shows the active total near its end.
- Modules: Heimdall 0.0.75, Atman 0.0.28, Angel Saga 0.0.16, Loggbok 0.0.20, Vinr 0.0.14, Chronos 0.0.19, Yggdrasil 0.0.23, Janus 0.0.23, Papyrus 0.0.13, Valkyrie 0.0.13, Mimir 0.0.11, Urd 0.0.10, Every Man is a Star 0.0.7, Fafnir Personal Finances 0.0.13, Tyr 0.0.7, Althing 0.0.7, Valhalla 0.0.14, Hermod 0.0.7, Jörmungandr 0.0.15, Valgrind 0.0.4, Skalds 0.0.4, Runar 0.0.6.

## 0.0.275 — 2027-01-01

- **A memory limit for every module.** None can use more than 1 GB, or 2 GB for Valhalla, so a module in trouble restarts instead of crowding out the mail server. Valgrind already had one. It starts working on each module as you install it.
- **Newer libraries.** The ones that send and read mail for Heimdall, Chronos, Hermod and Atman, and one inside Valhalla, are up to date. That clears every known security warning.
- **Heimdall: stricter limits.** The limits on sign-in tries and mails count a whole IPv6 network as one client, and email addresses with characters that don't belong in them are refused. See Heimdall's changelog.
- **Fafnir:** the months of the Worth chart no longer overlap.
- Modules: Heimdall 0.0.72, Atman 0.0.28, Angel Saga 0.0.16, Loggbok 0.0.20, Vinr 0.0.14, Chronos 0.0.19, Yggdrasil 0.0.23, Janus 0.0.23, Papyrus 0.0.13, Valkyrie 0.0.13, Mimir 0.0.11, Urd 0.0.10, Every Man is a Star 0.0.7, Fafnir Personal Finances 0.0.13, Tyr 0.0.7, Althing 0.0.7, Valhalla 0.0.14, Hermod 0.0.7, Jörmungandr 0.0.15, Valgrind 0.0.4, Skalds 0.0.4, Runar 0.0.6.

## 0.0.250 — 2027-01-01

- **Security fixes.** Janus and Yggdrasil check who is asking before reading what they are sent, so strangers can't slow them down. Loggbok and Runar always show typed HTML as text. In Heimdall, a new password cancels an email change that was still waiting, and a new email cancels password links sent to the old address. See their changelogs.
- **Jörmungandr, Atman and Valgrind: nothing shows before you sign in.** On a slow connection, part of the page appeared for a moment before the sign-in page.
- Modules: Heimdall 0.0.68, Atman 0.0.25, Angel Saga 0.0.14, Loggbok 0.0.18, Vinr 0.0.12, Chronos 0.0.16, Yggdrasil 0.0.21, Janus 0.0.21, Papyrus 0.0.11, Valkyrie 0.0.11, Mimir 0.0.9, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.10, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.13, Valgrind 0.0.4, Skalds 0.0.2, Runar 0.0.4.

## 0.0.241 — 2027-01-01

- **Fafnir: one main currency, and no exchange rates on the pages.** **Settings…** picks the currency of every total, US dollars or reais, and the coin crypto adds up in, Bitcoin at first. Each account and entry shows one amount, in its own currency, and only coins also say what they're worth. Your entries don't change. See Fafnir's changelog.
- Modules: Heimdall 0.0.66, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.16, Vinr 0.0.12, Chronos 0.0.16, Yggdrasil 0.0.19, Janus 0.0.19, Papyrus 0.0.11, Valkyrie 0.0.11, Mimir 0.0.9, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.10, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.11, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.239 — 2027-01-01

- **Jörmungandr: upload pictures in the studio, and new cards start in the game.** The studio takes your own pictures at 832 × 1216 or the same proportions, and the album's upload now checks the same. New cards are in the game at once. Skills can aim at the enemy with the highest HP, and cards can attack the one with the lowest ATK. See Jörmungandr's changelog.
- Modules: Heimdall 0.0.66, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.16, Vinr 0.0.12, Chronos 0.0.16, Yggdrasil 0.0.19, Janus 0.0.19, Papyrus 0.0.11, Valkyrie 0.0.11, Mimir 0.0.9, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.11, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.234 — 2027-01-01

- **Papyrus: a view mode, emoji moods and smart tags.** **View** shows a page with its Markdown, and its arrows turn to the previous or next day you wrote, skipping blank ones. Moods are emojis with an explanation. Pages without a mood or with fewer than three tags are flagged as incomplete and listed in the sidebar. See Papyrus's changelog.
- Modules: Heimdall 0.0.66, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.16, Vinr 0.0.12, Chronos 0.0.16, Yggdrasil 0.0.19, Janus 0.0.19, Papyrus 0.0.11, Valkyrie 0.0.11, Mimir 0.0.9, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.6, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.232 — 2026-12-31

- **Loggbok: a view mode, and F5 asks first.** **View** shows an entry as formatted text that the browser can read aloud. With unsaved changes, F5 offers to save before reloading, and a reload opens the entry you were on. See Loggbok's changelog.
- **Heimdall: "Keep me signed in" lasts 48 hours without use**, instead of 12, and signing in again falls on the same two days of each month. The long explanations on its screens moved to the README. See Heimdall's changelog.
- **Janus: copy entries and find bad passwords.** Drag an entry onto a group, a shared one too, to copy or move it there. **Security** lists the passwords that are easily guessed or used more than once. See Janus's changelog.
- Yggdrasil: only one of its tests changed; there is nothing new to see.
- Modules: Heimdall 0.0.66, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.16, Vinr 0.0.12, Chronos 0.0.16, Yggdrasil 0.0.19, Janus 0.0.19, Papyrus 0.0.9, Valkyrie 0.0.11, Mimir 0.0.9, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.6, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.226 — 2026-12-31

- **Jörmungandr: new cards can be made in the studio.** **Make the card** did nothing when clicked; now it makes the card. See Jörmungandr's changelog.
- **Installer: no more waiting for key files.** Installing Jörmungandr or Valhalla makes any of their API key files that is missing an empty one, as it already did for the mail passwords, so they start without those keys (no pictures, no Grok, GPT or speech) instead of not starting at all. Valhalla still needs its Claude key to start. And the installer's final check gives up after a while instead of waiting forever on a module that can't start.
- Modules: Heimdall 0.0.64, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.14, Vinr 0.0.12, Chronos 0.0.16, Yggdrasil 0.0.17, Janus 0.0.16, Papyrus 0.0.9, Valkyrie 0.0.11, Mimir 0.0.9, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.6, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.221 — 2026-12-20

- **Heimdall: a module set up with the wrong name shows as an error.** If a module asks Heimdall about a name it doesn't know, its journal now says so and its page says sign-in is unavailable, instead of sending everyone to the plans page as if their plan didn't include it. See Heimdall's changelog.
- **Chronos, Mimir, Vinr, Valkyrie, Yggdrasil and Loggbok: a clearer name inside the database.** The column that keeps who something is shared with is now `person`, as in Janus, instead of `username`: it always held the person's Heimdall id. Each module renames it by itself the first time it starts; nothing changes on screen. See their changelogs.
- Modules: Heimdall 0.0.64, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.14, Vinr 0.0.12, Chronos 0.0.16, Yggdrasil 0.0.17, Janus 0.0.16, Papyrus 0.0.9, Valkyrie 0.0.11, Mimir 0.0.9, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.212 — 2026-12-17

- **Janus: share a group of passwords.** Share one of your groups, with everything in it, with another user by their exact username or email address, **Read only** or **Read & write**. It shows up for them under **Shared with me**; the rest of your vault stays yours alone. See Janus's changelog.
- Modules: Heimdall 0.0.62, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.14, Yggdrasil 0.0.15, Janus 0.0.16, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.210 — 2026-12-17

- **Janus keeps SSH keys.** Attach any file to an entry, or paste a key as text. They are encrypted like the passwords, and SSH keys show their type and fingerprint, with a button to copy the public key. See Janus's changelog.
- Modules: Heimdall 0.0.62, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.14, Yggdrasil 0.0.15, Janus 0.0.14, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.207 — 2026-12-17

- **Atman and Yggdrasil exchange outlines (OPML).** Atman's **Your data** downloads your workspaces as an outline Yggdrasil opens, with lists, projects, agendas, reference and horizons, and takes an outline back, adding only what is new. See Atman's changelog.
- **Yggdrasil: CherryTree in and out.** Import a `.ctb` or `.ctd` document with its images and files, and export bullets as a `.ctd`. See Yggdrasil's changelog.
- Modules: Heimdall 0.0.62, Atman 0.0.23, Angel Saga 0.0.14, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.14, Yggdrasil 0.0.15, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.204 — 2026-12-16

- **Valhalla: export a chat as a page to keep.** In a chat, **Chat** → **Download as HTML** saves the conversation as one HTML file that opens anywhere, with the companion's portrait, the chat day by day and its pictures inside the file. See Valhalla's changelog.
- Modules: Heimdall 0.0.62, Atman 0.0.21, Angel Saga 0.0.14, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.14, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.11, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.202 — 2026-12-16

- **Heimdall: signing in opens Bifrost**, the page with the apps, instead of Home. Home is still in the menu, and a sign-in that came from a module still goes back there. See Heimdall's changelog.
- Modules: Heimdall 0.0.62, Atman 0.0.21, Angel Saga 0.0.14, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.14, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.200 — 2026-12-16

- **Angel Saga: companions with faces.** Each of the eight classes now has its own painted character: portraits on the roster cards, pixel versions in battle and at camp, and a more spread-out battle line. See Angel Saga's changelog.
- Modules: Heimdall 0.0.60, Atman 0.0.21, Angel Saga 0.0.14, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.14, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.198 — 2026-12-16

- **Chronos: notifications, a daily email and overlap warnings.** Chronos can notify each of your devices at the time of an event, even with no tab open (Settings → Notifications; on iPhone and iPad only from the Home Screen). It can email you, at a time you pick, the events of each day that has any (Settings → Daily email, off until you turn it on). And while you make or move an event, it warns about events it overlaps and offers the next free time. See Chronos's changelog.
- The installer now gives Chronos what it needs to send mail, as it does Hermod.
- **By hand**, once, for the daily email: make the mailbox chronos@ on the mail server, the same way as hermod@, and put its password in `/etc/axis2/chronos-smtp.password` (see "Daily email" in Chronos's README). Until then no daily emails go out; everything else works without it.
- **Releases tag themselves.** When a release reaches `main` on GitHub, GitHub now adds its version tags (`axis2-v…` and one per module) by itself, so a release no longer stalls when Claude can't push tags. It also catches up on any recent release that was left without its tags, such as 0.0.192.
- Modules: Heimdall 0.0.60, Atman 0.0.21, Angel Saga 0.0.12, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.14, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.192 — 2026-12-16

- **Angel Saga: a tidier Angels page.** The two Angel cards now share the whole width of the page, so their tables read in full lines instead of a word a line, nothing spills past a card's edge, an Angel at her highest level has no empty column, and Lunaria's name can be read on the light theme. See Angel Saga's changelog.
- Modules: Heimdall 0.0.60, Atman 0.0.21, Angel Saga 0.0.12, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.10, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.190 — 2026-12-16

- **Angel Saga: angel shards and upgrades.** The boss at the end of each region now leaves angel shards the first time it is beaten on the road (1 in the Cellar Meadows, up to 8 in the Ember Peaks), and a new Angels page spends them: 30 shards raise Lunaria or Alecta a level, up to 5. Your own Angel grows stronger and stays longer; the other one makes every companion stronger instead. From hero level 3 the Angel can be changed. See Angel Saga's changelog.
- Modules: Heimdall 0.0.60, Atman 0.0.21, Angel Saga 0.0.10, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.10, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.188 — 2026-12-16

- **Atman: cultivation points and a Statistics page.** Atman now measures how you work the GTD method over time: points for capturing, clarifying, organizing, reflecting (the weekly review earns most, then Inbox zero) and engaging, with daily limits so busyness doesn't pay, and a slow drain (half in 30 days) instead of streaks or penalties. The new Statistics page shows them as a chart over time, with the last 30 days against the 30 before. See Atman's changelog.
- Modules: Heimdall 0.0.60, Atman 0.0.21, Angel Saga 0.0.8, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.10, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.186 — 2026-12-16

- **Draupnir never charges twice for the same month.** A second payment for months already paid (started in another tab, say, and approved at PayPal too) is left untaken, so PayPal charges nothing for it, and Draupnir says why. Moving up still costs only the difference for the months already paid, and the next months are paid at the new plan's full price. See Heimdall's changelog.
- Modules: Heimdall 0.0.60, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.10, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.184 — 2026-12-16

- **Runar is new**: Ganso Azul's public wiki, at `https://www.gansoazul.com.br/wiki/`. Anyone reads it without an account; Tier 2, Tier 3 and admins write. Pages link each other with `[[Page name]]`, every version is kept with a public history and line-by-line changes, and only admins delete pages (they can be brought back for 30 days). History shows the display name of the author's first edit, never the username. See Runar's changelog.
- Heimdall's development server lists Runar too. Nothing changes on the server.
- **By hand**, after installing Runar: `sudo bash ~/gansoazul-www/install.sh`, which takes down the "Coming soon" page at `/wiki/`.
- Modules: Heimdall 0.0.58, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.10, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2, Runar 0.0.2.

## 0.0.182 — 2026-12-16

- **Skalds is new**: Ganso Azul's public blog, at `https://www.gansoazul.com.br/blog/`. Anyone reads it without an account; Tier 2, Tier 3 and admins publish. Bylines show the display name of the author's first post, never the username. No comments and no images in this version. See Skalds's changelog.
- **Modules in a folder of a site.** Skalds is the first module on the public site rather than a subdomain of its own (public areas are folders under `www`, intranet things are subdomains). Heimdall now keeps a module's path, so its Bifrost card and sign-in lead back to the right folder. The installer understands a host like `www/blog` in `deploy/modules.conf`: it writes the module's Caddy snippet to `/etc/caddy/sites.d/www.d/`, which the `www` site imports, and on localhost a small site of its own.
- **By hand**, once, in this order: `sudo bash ~/gansoazul-www/install.sh` (the public site, which now imports `www.d`), then the installer for Heimdall, then for Skalds.
- Modules: Heimdall 0.0.56, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.10, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2, Skalds 0.0.2.

## 0.0.178 — 2026-12-16

- **Sharing is back**, in six modules. You share one thing at a time with someone, **Read only** or **Read & write**, by typing their exact username or email address: no module lists or searches the people who have accounts, so a part of a name finds nobody. What you share shows up for them right away under **Shared with me**, with nothing to accept. Your plans still apply: someone whose plan doesn't include the module can be added, and sees it once their plan does. Whatever someone adds to what you shared stays yours, and only you delete it, rename it or share it further. They can take it off their own list. See each module's changelog.
  - **Loggbok:** a note.
  - **Vinr:** a group, with every contact in it (never a single contact).
  - **Chronos:** a calendar, with its events (never a single event).
  - **Mimir:** a map.
  - **Valkyrie:** a board (never a list or a card).
  - **Yggdrasil:** a bullet, with everything under it.
- **Heimdall** answers the modules' two new questions: who has exactly this username or email address, and what the people with these ids are called now. Nobody can ask it from outside the server. See Heimdall's changelog.
- Modules: Heimdall 0.0.54, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.12, Vinr 0.0.10, Chronos 0.0.10, Yggdrasil 0.0.13, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.9, Mimir 0.0.7, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2.

## 0.0.170 — 2026-12-16

- **Valgrind is new** (Tier 2): a turn-based 3D RPG. Four heroes walk a ring road, open the coffers along it, fight the bands that ambush them, and face the Ashen Wyrm behind the gate. It is the Embergate pilot you played as a Claude artifact, renamed, with the same rules. Every run can be replayed from its seed. Like Jörmungandr it **starts on demand**, and the game itself is served by Caddy, so it takes no memory while nobody plays. See Valgrind's changelog. **By hand**, once, before installing: the DNS record for `valgrind.gansoazul.com.br`.
- Heimdall's development server lists Valgrind too. Nothing changes on the server.
- Modules: Heimdall 0.0.52, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3, Valgrind 0.0.2.

## 0.0.168 — 2026-12-15

- **Jörmungandr is new** (Tier 2): a card battler. Summon cards, grow them with stars and evolutions, and send a team of five against rivals; your game is saved on the server. It is the first module that **starts on demand**: it runs only once someone opens it and stops after an hour without visits, so it takes no memory while nobody plays. Admins get the **card studio**: change and add cards, write each picture's prompt, have CivitAI make pictures, and use one for everyone; card sets bring cards and prompts in as one file (the twelve zodiac cards come in that way). See Jörmungandr's changelog. **By hand**, once, before installing: the CivitAI key in `/etc/axis2/jormungandr-civitai.key` (Jörmungandr doesn't start without that file); then the checkpoint's CivitAI link in the studio's Settings.
- **Heimdall: Bifrost by plan.** Modules are listed under a heading for each plan, your favorites in a row of their own at the top. See Heimdall's changelog.
- **The installer and `restore.sh` handle modules that start on demand** (a `.socket` unit, and a `.timer` when the module has one). Nothing changes for the others.
- Modules: Heimdall 0.0.50, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4, Jörmungandr 0.0.3.

## 0.0.163 — 2026-12-15

- **Valhalla keeps no backups of its own any more.** Its daily copies of the database sat on the same disk and left the pictures out; the nightly backup already keeps all of Valhalla, here and in pCloud. The **Back up now** button is gone from the Memory page. The old copies are deleted when Valhalla starts. To back up before something risky: `sudo systemctl start axis2-backup`.
- Modules: Heimdall 0.0.47, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.9, Hermod 0.0.4.

## 0.0.161 — 2026-12-15

- **Key backup.** The keys and passwords the nightly backup leaves out (`janus.key`, Valhalla's API keys, PayPal's secret, the mail passwords, and the backup's own password and pCloud token) now have a backup of their own in pCloud. It is encrypted with a passphrase only you know, which the server never stores. `keys.sh save` makes one, `keys.sh restore` opens one, and any computer with gpg can open it too. The nightly backup's mail now reminds you when a key has changed since your last key backup, and its subject says "needs attention". See README, "Backups", "Keys". **By hand**, once: `sudo bash deploy/backup/install.sh`, then `sudo /opt/axis2/backup/keys.sh save`, and keep the passphrase in KeePassXC and on paper. Until then, every nightly mail reminds you.
- Modules: Heimdall 0.0.47, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7, Hermod 0.0.4.

## 0.0.159 — 2026-12-15

- **Nightly backups.** Every night at about 03:30, everything Axis 2 keeps (each module's data and its settings) is saved, encrypted, on this server and in your pCloud, keeping 7 daily, 4 weekly and 12 monthly copies. Keys and passwords are never in it. If a backup fails, you get a mail. `restore.sh` puts one module's data back from any copy. See README, "Backups". **By hand**, once: set up pCloud in rclone on your computer, then run `sudo bash deploy/backup/install.sh` and save the password it shows off the server, together with `janus.key` and Valhalla's API keys. Put the pCloud section in `/etc/axis2/backup/rclone.conf` and your address in `/etc/axis2/backup/notify`, and run the installer again.
- **Axis 1 is removed from the server.** Its stopped services, programs, data and settings are deleted; the safety tarballs in `/root` are kept. Nothing in Axis 2 changes. **By hand**, once: `sudo bash /home/claude/axis1-delete.sh`, which lists what it deletes and asks first.
- Modules: Heimdall 0.0.47, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7, Hermod 0.0.4.

## 0.0.156 — 2026-12-15

- **Heimdall: favorites in Bifrost.** Each module you can open has a star (☆); click it to make the module a favorite (★), and favorites come first in Bifrost, before the ones you open most. Click again to take it off. See Heimdall's changelog.
- Modules: Heimdall 0.0.47, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7, Hermod 0.0.4.

## 0.0.154 — 2026-12-15

- **Hermod: letters are sealed.** Once you schedule a letter, it can't be read, changed, moved or cancelled until it arrives in your inbox; the list shows only its date, and Hermod asks before sealing it. **Show subject** lets you peek at the subject after a warning, nothing more. Letters already waiting are sealed too. Your data… still exports them in full, as a backup. See Hermod's changelog.
- Modules: Heimdall 0.0.45, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7, Hermod 0.0.4.

## 0.0.152 — 2026-12-15

- **Atman:** mail to `gtd@` from your own `@gansoazul.com.br` address counts too, when sent from Roundcube or a mail app logged in to this server. See Atman's changelog. **By hand**, once: `sudo bash ~/postfix-sender-login.sh`, which lets each mailbox send only as its own addresses on port 587.
- Modules: Heimdall 0.0.45, Atman 0.0.19, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7, Hermod 0.0.2.

## 0.0.150 — 2026-12-15

- **Atman: capture by email.** Mail sent to `gtd@gansoazul.com.br` from your account's address becomes an item in your Inbox within a minute: in your first workspace, or in the one a `#tag` in the subject names (`#work`, `#personal`, any workspace you made). Only genuine mail (DKIM/DMARC checked by Atman) from an Atman user counts; anything else is deleted without a reply. See Atman's changelog. **By hand**, once: the `gtd` mailbox password in `/etc/axis2/atman-imap.password`, then restart axis2-atman; until then mail waits in that mailbox.
- **Heimdall:** tells Atman which account an email address belongs to and whether its plan includes Atman; only modules on the server itself can ask. Install Heimdall before Atman. See Heimdall's changelog.
- Modules: Heimdall 0.0.45, Atman 0.0.17, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7, Hermod 0.0.2.

## 0.0.146 — 2026-12-15

- **Hermod is new** (Tier 2): write a letter to your future self and Hermod emails it to you on the day you choose, at 09:00 (São Paulo time), from a month to ten years ahead (six months unless you pick another). It goes from hermod@gansoazul.com.br to your account's email address as it is on that day. See Hermod's changelog. **By hand**, once: the hermod@ mailbox password in `/etc/axis2/hermod-smtp.password`; until then letters wait.
- **Heimdall:** gives Hermod your current email address on the day a letter is due; only modules on the server itself can ask. Install Heimdall before Hermod. See Heimdall's changelog.
- Modules: Heimdall 0.0.43, Atman 0.0.15, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7, Hermod 0.0.2.

## 0.0.142 — 2026-12-15

- **Heimdall:** Bifrost has a card for Roundcube, the webmail, for Tier 1 and up, in the most-used order with the modules. Other apps on the server can be listed the same way, from `deploy/links/` (see the README). See Heimdall's changelog.
- Modules: Heimdall 0.0.41, Atman 0.0.15, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7.

## 0.0.140 — 2026-12-15

- **Dates the same way in every module**, whatever language your browser is set to: dates `2026-12-15`, months `2026-12`, times `14:30` on a 24-hour clock, weeks starting on Monday. Where the day of the week is shown it reads the ISO way, `2026-12-15 W51-2 Tue` (week 51, day 2, Monday being 1). Date fields are typed as `YYYY-MM-DD` or picked from a small Monday-first month, never the browser's own date picker. Changed in Loggbok, Janus, Valhalla, Yggdrasil, Vinr, Papyrus, Urd, Fafnir, Atman, Angel Saga, Chronos and Heimdall; see each one's changelog.
- **Papyrus:** the **Weeks start on** setting is gone; every calendar starts on Monday.
- Modules: Heimdall 0.0.39, Atman 0.0.15, Angel Saga 0.0.8, Loggbok 0.0.10, Vinr 0.0.8, Chronos 0.0.8, Yggdrasil 0.0.11, Janus 0.0.12, Papyrus 0.0.9, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.8, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.8, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.7.

## 0.0.119 — 2026-12-15

- **Janus:** a copied password, code or setup link stays on the clipboard for 90 seconds before it is cleared (it was 30). See Janus's changelog.
- Modules: Heimdall 0.0.37, Atman 0.0.13, Angel Saga 0.0.5, Loggbok 0.0.8, Vinr 0.0.5, Chronos 0.0.6, Yggdrasil 0.0.8, Janus 0.0.10, Papyrus 0.0.5, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.5, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.5, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.5.

## 0.0.117 — 2026-12-15

- **Janus:** the password generator makes passphrases of up to 20 words (it stopped at 10). See Janus's changelog.
- Modules: Heimdall 0.0.37, Atman 0.0.13, Angel Saga 0.0.5, Loggbok 0.0.8, Vinr 0.0.5, Chronos 0.0.6, Yggdrasil 0.0.8, Janus 0.0.8, Papyrus 0.0.5, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.5, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.5, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.5.

## 0.0.115 — 2026-12-15

- **Loggbok:** switching entries no longer loses what you typed. Unsaved changes are kept, on that device, until you press Update, and **Revert** next to Update goes back to the saved version. **Your data…** also imports text files, each as a new entry titled with its file name. See Loggbok's changelog.
- Modules: Heimdall 0.0.37, Atman 0.0.13, Angel Saga 0.0.5, Loggbok 0.0.8, Vinr 0.0.5, Chronos 0.0.6, Yggdrasil 0.0.8, Janus 0.0.6, Papyrus 0.0.5, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.5, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.5, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.5.

## 0.0.113 — 2026-12-15

- **Installer:** when Axis 2's settings change, it restarts only the modules installed on this machine. Installing Heimdall during the rename in 0.0.111 stopped with "Unit axis2-valhalla.service not found"; run `sudo bash ~/rename-heimdall-valhalla.sh` again, which picks up where it stopped.
- Modules: unchanged from 0.0.111.

## 0.0.111 — 2026-12-15

- **Your data** in every module: everything you have there downloads as one JSON file, and comes back in by importing it, which replaces your data with the file after showing what would change. Althing, Angel Saga and Tyr only download. Yggdrasil's files and Valhalla's pictures come as a zip, deleted after 48 hours. Janus also reads and writes KeePassXC's CSV. The old backup buttons are gone. See each module's changelog.
- **Heimdall 2 and Valhalla 2 are now Heimdall and Valhalla,** since Axis 1's are gone: `heimdall.gansoazul.com.br` and `valhalla.gansoazul.com.br`, and the old addresses lead there. Everyone stays signed in.
- **By hand**, once, instead of the installer: `sudo bash ~/rename-heimdall-valhalla.sh`. It moves Heimdall's and Valhalla's data, settings and keys to the new names, removes the old ones, then installs every module.
- Shared parts: the new package `@axis2/data-exchange`; `@axis2/heimdall2-client` is now `@axis2/heimdall-client`; the installer writes `HEIMDALL_INTERNAL_URL` and `HEIMDALL_PUBLIC_URL`.
- Modules: Heimdall 0.0.37, Atman 0.0.13, Angel Saga 0.0.5, Loggbok 0.0.6, Vinr 0.0.5, Chronos 0.0.6, Yggdrasil 0.0.8, Janus 0.0.6, Papyrus 0.0.5, Valkyrie 0.0.7, Mimir 0.0.5, Urd 0.0.5, Every Man is a Star 0.0.5, Fafnir Personal Finances 0.0.5, Tyr 0.0.5, Althing 0.0.5, Valhalla 0.0.5.

## 0.0.85 — 2026-12-14

- **Valhalla 2** joins Axis 2 from Axis 1 (0.0.71), in the Tier 3 plan: the same companions, signing in with Heimdall 2. It starts with no companions; its Axis 1 version is switched off and its address opens the new one. Its API keys move to `/etc/axis2`. See Valhalla 2's changelog.
- Every module of Axis 1 is now in Axis 2.
- Modules: Heimdall 2 0.0.18, Atman 0.0.10, Angel Saga 0.0.2, Loggbok 0.0.2, Vinr 0.0.2, Chronos 0.0.2, Yggdrasil 0.0.3, Janus 0.0.3, Papyrus 0.0.2, Valkyrie 0.0.2, Mimir 0.0.2, Urd 0.0.2, Every Man is a Star 0.0.2, Fafnir Personal Finances 0.0.2, Tyr 0.0.2, Althing 0.0.2, Valhalla 2 0.0.2.

## 0.0.81 — 2026-12-14

- **Tier 1 joins Axis 2:** Yggdrasil, Janus, Papyrus, Valkyrie, Mimir, Urd, Every Man is a Star, Fafnir, Tyr and Althing, from Axis 1. They sign in with Heimdall 2, are in the Tier 1 plan, and start empty; their Axis 1 versions are switched off and their addresses open the new ones. Yggdrasil's sharing is off for now, and Althing's "online" now means having Althing open. See each module's changelog for what can be brought over from Axis 1 and what to do by hand.
- **The installer** makes a module's encryption key on its first install (`/etc/axis2/janus.key`, for Janus), as Axis 1's did.
- Modules: Heimdall 2 0.0.18, Atman 0.0.10, Angel Saga 0.0.2, Loggbok 0.0.2, Vinr 0.0.2, Chronos 0.0.2, Yggdrasil 0.0.3, Janus 0.0.3, Papyrus 0.0.2, Valkyrie 0.0.2, Mimir 0.0.2, Urd 0.0.2, Every Man is a Star 0.0.2, Fafnir Personal Finances 0.0.2, Tyr 0.0.2, Althing 0.0.2.

## 0.0.47 — 2026-12-14

- **Loggbok, Vinr and Chronos** join Axis 2 from Axis 1, in the Free plan: the same notes, contacts and calendar apps, signing in with Heimdall 2. They start empty, and sharing is gone for now. Their Axis 1 versions are switched off and their addresses open the new ones. See each module's changelog.
- Modules: Heimdall 2 0.0.18, Atman 0.0.10, Angel Saga 0.0.2, Loggbok 0.0.2, Vinr 0.0.2, Chronos 0.0.2.

## 0.0.35 — 2026-12-09

- **Angel Saga** joins Axis 2: Habits Saga from Axis 1 (4.2.0), the same habit tracker game, renamed after its Angels. It is in the Tier 1 plan, signs in with Heimdall 2 and starts with no heroes; Habits Saga keeps running in Axis 1. See Angel Saga's changelog.
- Modules: Heimdall 2 0.0.18, Atman 0.0.10, Angel Saga 0.0.2.

## 0.0.31 — 2026-12-08

- Atman: your tier is shown next to your name, and clicking **Atman GTD** shows Atman's version and Axis 2's. See Atman's changelog.
- Heimdall 2: tells the apps which tier you are on, for showing it. Clicking **Heimdall 2** at the top left now shows the versions, instead of the footer. See Heimdall 2's changelog.
- Modules: Heimdall 2 0.0.18, Atman 0.0.10.

## 0.0.27 — 2026-12-08

- Heimdall 2: Draupnir, where people pay for their plan with PayPal, R$ 30, 60 or 90 a month in reais or US$ 5, 10 or 15 in US dollars, in the currency they choose. A month's plan lasts until the end of the 5th of the next month; after that it ends on its own and nothing is deleted. Everyone now has a country too. See Heimdall 2's changelog.
- Installer: makes Heimdall 2's PayPal settings file, `/etc/axis2/heimdall2-paypal.secret`, which stays empty (payments off) until it is filled by hand.
- Modules: Heimdall 2 0.0.15, Atman 0.0.8.

## 0.0.21 — 2026-12-08

- Heimdall 2: Bifrost and the plans page have a look of their own, the rainbow bridge over snowy plains, turning Christmassy from 1 December to 6 January. See Heimdall 2's changelog.
- Modules: Heimdall 2 0.0.10, Atman 0.0.8.

## 0.0.19 — 2026-12-08

- Atman: a Trash for deleted items, reference notes and projects; Clarify first asks which workspace an item belongs in; lock a workspace with a PIN; Export / import on a page of its own. See Atman's changelog.
- Modules: Heimdall 2 0.0.9, Atman 0.0.8.

## 0.0.17 — 2026-12-06

- Atman: manage your contexts (add, rename, delete) and pick or create one with a click while clarifying; Reference notes that keep many lines and can be edited; a note on any item. See Atman's changelog.
- Modules: Heimdall 2 0.0.9, Atman 0.0.6.

## 0.0.13 — 2026-12-06

- **Atman** joins Axis 2: Getting Things Done for Tier 2 and above, from the Atman GTD artifact, with each user's system kept on the server, sample data to start with, and export and import.
- Modules: Heimdall 2 0.0.9, Atman 0.0.2.

## 0.0.11 — 2026-12-06

- Heimdall 2: registration can be closed from the admin panel, and is closed after this update.
- Modules: Heimdall 2 0.0.9.

## 0.0.9 — 2026-12-06

- Heimdall 2 sends its emails: confirmation, password and welcome links.
- Modules: Heimdall 2 0.0.7.

## 0.0.7 — 2026-12-06

- Axis 2 begins, with **Heimdall 2**: sign-in, self-registration to the Free plan, tiers, and an admin panel.
- Modules: Heimdall 2 0.0.5.
