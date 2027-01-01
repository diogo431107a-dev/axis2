# Loggbok changelog

## 0.0.20 — 2027-01-01

- **A memory limit.** Loggbok can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.18 — 2027-01-01

- **Safer view mode.** An entry with certain HTML typed in it could show some of it as real HTML, such as a picture or a link, instead of as the text typed. It is always text now. This matters most for entries shared with you.

## 0.0.16 — 2026-12-31

- **View mode.** The new **View** button at the bottom shows an entry as formatted text: headings, bold, lists, quotes, code, links and tables written in Markdown. It fills the page, so Edge's **Read aloud** reads the entry from its title. **Edit** (or Esc) goes back.
- **F5 asks first.** With unsaved changes, F5 and Ctrl+R offer **Save and reload**, **Reload without saving** (the changes stay on the device, as before) and **Cancel**. The browser's own reload button and closing the tab show the browser's shorter warning, which can't have a Save button.
- **A reload opens the entry you were on** instead of an empty one.

## 0.0.14 — 2026-12-20

- Nothing changes on screen. Inside the database, the list of who a note is shared with now calls its column `person` instead of `username`. It always held the person's Heimdall id, never their username; the old name could have led a future change to store usernames, which can change. Loggbok renames it by itself the first time it starts; shares stay as they are.

## 0.0.12 — 2026-12-16

- **Sharing is back.** A saved note's **Share** button (next to **Update**) shares it with other people, each **Read only** or **Read & write**. Type their exact username or email address: Loggbok can't list who has an account, so a part of a name finds nobody. The note shows up in their list under **Shared with me** right away, with nothing to accept. If their plan doesn't include Loggbok yet, the dialog says so, and they see it once it does. Someone who can write changes the note like you do; if you both change it at once, the second save gets the same "changed somewhere else" choice as two tabs. Only you can delete or share your note, and the ✕ on a shared note takes it off the other person's list.

## 0.0.10 — 2026-12-15

- **Dates the suite's way.** "Saved" times and the dates in the list read like `2026-12-15 14:30`: year-month-day and a 24-hour clock, whatever language your browser is set to.

## 0.0.8 — 2026-12-15

- **Switching entries no longer loses what you typed.** Changes stay unsaved until you press **Update** (or **Save Entry**), but they are kept when you open another entry, and also when you reload the page or close the browser. They are kept on that device only. An entry with unsaved changes says so in the list, and new entries you haven't saved yet are listed at the top.
- **Revert.** Next to **Update**, while an entry has unsaved changes: it goes back to the saved version, after asking. For a new entry that was never saved, the button is **Discard** and throws the entry away.
- If an entry with unsaved changes was saved meanwhile in another tab or on another device, opening it shows the usual choice: load that version or keep yours.
- **Import text files.** In **Your data…**, **Import text files…** takes one or more text files. Each becomes a new entry, titled with the file's name without its extension (`Shopping list.txt` becomes "Shopping list"). Your other entries stay as they are.

## 0.0.6 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** A new **Your data…** button at the foot of the sidebar. **Download** saves all your notes as one JSON file. You can change that file with any tool and **import** it back: you first see how many notes would be added, changed and deleted, then **Replace my data** makes your notes exactly what the file says. Notes are matched by their id, a note without an id is added, and notes missing from the file are deleted.

## 0.0.2 — 2026-12-14

- **Loggbok joins Axis 2.** It is Loggbok from Axis 1 (0.0.18), the same notes app. Users sign in with their Heimdall 2 account, and it is in the **Free** plan, so everyone has it. It starts with no notes. Loggbok in Axis 1 is switched off, and its address now opens this one; its notes stay on the server, unopened.
- **No sharing for now.** Every note is private to its owner. The Share button, and notes shared with you, are gone.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their notes are deleted.
- **By hand**, before the first install: switch off Loggbok in Axis 1, because both answer at `loggbok.gansoazul.com.br`: `sudo systemctl disable --now loggbok`, then rename `/etc/caddy/sites.d/loggbok.caddy` to `loggbok.caddy.disabled`.
