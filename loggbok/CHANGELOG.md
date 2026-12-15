# Loggbok changelog

## 0.0.6 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** A new **Your data…** button at the foot of the sidebar. **Download** saves all your notes as one JSON file. You can change that file with any tool and **import** it back: you first see how many notes would be added, changed and deleted, then **Replace my data** makes your notes exactly what the file says. Notes are matched by their id, a note without an id is added, and notes missing from the file are deleted.

## 0.0.2 — 2026-12-14

- **Loggbok joins Axis 2.** It is Loggbok from Axis 1 (0.0.18), the same notes app. Users sign in with their Heimdall 2 account, and it is in the **Free** plan, so everyone has it. It starts with no notes. Loggbok in Axis 1 is switched off, and its address now opens this one; its notes stay on the server, unopened.
- **No sharing for now.** Every note is private to its owner. The Share button, and notes shared with you, are gone.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their notes are deleted.
- **By hand**, before the first install: switch off Loggbok in Axis 1, because both answer at `loggbok.gansoazul.com.br`: `sudo systemctl disable --now loggbok`, then rename `/etc/caddy/sites.d/loggbok.caddy` to `loggbok.caddy.disabled`.
