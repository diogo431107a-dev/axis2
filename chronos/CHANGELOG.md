# Chronos changelog

## 0.0.2 — 2026-12-14

- **Chronos joins Axis 2.** It is Chronos from Axis 1 (0.0.9), the same calendar. Users sign in with their Heimdall 2 account, and it is in the **Free** plan, so everyone has it. It starts with no calendars; a backup saved earlier from Chronos in Axis 1 can be restored (sidebar → Backup), and `.ics` files import as before. Chronos in Axis 1 is switched off, and its address now opens this one; its calendars stay on the server, unopened.
- **No sharing for now.** Every calendar is private to its owner. The Share button, and calendars shared with you, are gone.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their calendars, events and settings are deleted.
- **By hand**, before the first install: switch off Chronos in Axis 1, because both answer at `chronos.gansoazul.com.br`: `sudo systemctl disable --now chronos`, then rename `/etc/caddy/sites.d/chronos.caddy` to `chronos.caddy.disabled`.
