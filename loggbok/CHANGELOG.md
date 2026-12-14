# Loggbok changelog

## 0.0.2 — 2026-12-14

- **Loggbok joins Axis 2.** It is Loggbok from Axis 1 (0.0.18), the same notes app. Users sign in with their Heimdall 2 account, and it is in the **Free** plan, so everyone has it. It starts with no notes. Loggbok in Axis 1 is switched off, and its address now opens this one; its notes stay on the server, unopened.
- **No sharing for now.** Every note is private to its owner. The Share button, and notes shared with you, are gone.
- **Your plan** is shown next to your name, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their notes are deleted.
- **By hand**, before the first install: switch off Loggbok in Axis 1, because both answer at `loggbok.gansoazul.com.br`: `sudo systemctl disable --now loggbok`, then rename `/etc/caddy/sites.d/loggbok.caddy` to `loggbok.caddy.disabled`.
