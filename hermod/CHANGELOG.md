# Hermod changelog

## 0.0.7 — 2027-01-01

- **Newer mail library.** The library that sends Hermod's mail is up to date, which clears the security warnings about its old version. Nothing changes in the mails.
- **A memory limit.** Hermod can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.4 — 2026-12-15

- **Letters are sealed.** Once you schedule a letter, it can't be read, changed, moved to another day or cancelled until it arrives in your inbox. The list shows only its date. Hermod asks before sealing it. Letters already waiting are sealed too.
- **Show subject** on a sealed letter lets you peek at its subject, after a warning, and nothing more. It is hidden again when you open another letter.
- Sent copies are as before: read them, or delete them. **Your data…** still exports sealed letters in full, as a backup. An import can't change or cancel them.

## 0.0.2 — 2026-12-15

- **Hermod is new.** Write a letter to your future self, pick the day, and Hermod emails it to you then, at 09:00 (São Paulo time), from hermod@gansoazul.com.br. The day is 6 months away unless you choose another, at least a month and at most ten years ahead. It goes to your account's email address as it is on that day. Until then you can change or cancel it; afterwards you keep a copy under **Sent**. Tier 2 and up.
- **Your data…** exports every letter as one file and imports it back, as in the other modules. Sent letters can't be rewritten that way, and an old file never sends a letter twice.
- **By hand**, once, before letters can go out: put the password of the hermod@ mailbox in `/etc/axis2/hermod-smtp.password` (see "Turning on sending" in the README). Until then letters wait. Install Heimdall first: Hermod needs its new address lookup.
