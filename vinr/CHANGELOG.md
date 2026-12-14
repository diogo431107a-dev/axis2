# Vinr changelog

## 0.0.2 — 2026-12-14

- **Vinr joins Axis 2.** It is Vinr from Axis 1 (0.0.8), the same contacts app. Users sign in with their Heimdall 2 account, and it is in the **Free** plan, so everyone has it. It starts with no contacts; a JSON backup exported earlier from Vinr in Axis 1 can be imported (sidebar → Export and import). Vinr in Axis 1 is switched off, and its address now opens this one; its contacts stay on the server, unopened.
- **Your plan** is shown next to your name at the bottom of the sidebar, which links to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their contacts, groups and settings are deleted.
- **By hand**, before the first install: switch off Vinr in Axis 1, because both answer at `vinr.gansoazul.com.br`: `sudo systemctl disable --now vinr`, then rename `/etc/caddy/sites.d/vinr.caddy` to `vinr.caddy.disabled`.
