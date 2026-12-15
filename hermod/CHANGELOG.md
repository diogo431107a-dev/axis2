# Hermod changelog

## 0.0.2 — 2026-12-15

- **Hermod is new.** Write a letter to your future self, pick the day, and Hermod emails it to you then, at 09:00 (São Paulo time), from hermod@gansoazul.com.br. The day is 6 months away unless you choose another, at least a month and at most ten years ahead. It goes to your account's email address as it is on that day. Until then you can change or cancel it; afterwards you keep a copy under **Sent**. Tier 2 and up.
- **Your data…** exports every letter as one file and imports it back, as in the other modules. Sent letters can't be rewritten that way, and an old file never sends a letter twice.
- **By hand**, once, before letters can go out: put the password of the hermod@ mailbox in `/etc/axis2/hermod-smtp.password` (see "Turning on sending" in the README). Until then letters wait. Install Heimdall first: Hermod needs its new address lookup.
