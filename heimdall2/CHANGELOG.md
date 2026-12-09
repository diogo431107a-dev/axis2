# Heimdall 2 changelog

## 0.0.10 — 2026-12-08

- **Bifrost** and the plans page have a look of their own: the rainbow bridge over snowy plains, with snow falling (it stays still if your device is set to reduce motion). From 1 December to 6 January they turn Christmassy, with lit pines, a star on the tallest one, and red and green buttons. Nothing to do by hand.

## 0.0.9 — 2026-12-06

- **Registration can be opened and closed** with a switch at the top of the admin panel. While it is closed, visitors see "currently not accepting new users" and the sign-in page has no "Create an account" link. Admins can still create users.
- Registration is **closed** after this update. Open it in the admin panel if you want visitors to create their own accounts.

## 0.0.7 — 2026-12-06

- Emails are sent again: Heimdall 2 now signs in to the mail server as `axis`, the way Roundcube does, instead of the full address, which the mail server refused.

## 0.0.5 — 2026-12-06

- The first version. People create their own account on the **Free** plan and confirm their email; they can reset a forgotten password by email, change their name, email and password, and see and sign out their devices. Either way, 12 hours unused signs them out. Without "Keep me signed in", closing the browser signs them out too, and they sign in again after 3 days at most; with it, after 14 days at most.
- **Bifrost** lists the installed modules their plan opens, most used first, and the others grayed out. The plans page explains how to get more.
- The **admin panel** (admins only, after entering the password again) lists every user, creates users (they choose their own password from an email), changes plans between Free and Tier 3, signs users out, sends password links and deletes users. Every action is recorded.
- **By hand:** the first admin is made on the server with `sudo heimdall2 create-admin`. Making someone an admin is only possible that way.
- **By hand:** for real emails, put the password of axis@gansoazul.com.br in `/etc/axis2/heimdall2-smtp.password` (one line). The installer makes that file root-only.
