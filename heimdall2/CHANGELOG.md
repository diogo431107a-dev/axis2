# Heimdall 2 changelog

## Unreleased

- The first version. People create their own account on the **Free** plan and confirm their email; they can reset a forgotten password by email, change their name, email and password, and see and sign out their devices. "Keep me signed in" keeps them in for 30 days after their last visit.
- **Bifrost** lists the installed modules their plan opens, most used first, and the others grayed out. The plans page explains how to get more.
- The **admin panel** (admins only, after entering the password again) lists every user, creates users (they choose their own password from an email), changes plans between Free and Tier 3, signs users out, sends password links and deletes users. Every action is recorded.
- **By hand:** the first admin is made on the server with `sudo heimdall2 create-admin`. Making someone an admin is only possible that way.
- **By hand:** for real emails, put the password of axis@gansoazul.com.br in `/etc/axis2/heimdall2-smtp.password` (one line). The installer makes that file root-only.
