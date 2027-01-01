# Heimdall

The login manager of Axis 2. People register and sign in here; every other module asks it who is signed in, and whether their plan lets them in.

- **Stack:** TypeScript on Node's built-in `http` and `node:sqlite`. One runtime dependency, `nodemailer`, for sending email. Pages are built on the server; Caddy sits in front and handles HTTPS.
- **Security:**
  - Passwords are scrypt hashes, with the cost written into each hash. A hash made with an older cost is replaced at the next sign-in.
  - Session cookies are HttpOnly and SameSite=Lax. The database keeps only a SHA-256 of each token, never the cookie value, and the same goes for the links sent by email.
  - Every form must come from Heimdall's own pages (Origin header), and every signed-in form carries the session's CSRF token.
  - A strict nonce-based Content-Security-Policy. Pages are built with an `html` template tag that escapes everything put into it.
  - An unknown username takes as long to refuse as a wrong password.
- **Nothing about users is in the repository.** Accounts live in `heimdall.db` on the server.

```
server/
  index.ts       starts the server with the settings from the environment
  app.ts         every route
  db.ts          the database and its migrations
  users.ts       accounts, and the rules for usernames, names, emails and passwords
  sessions.ts    sessions and their lifetimes
  usage.ts       session time and active time per day, for Home and Stoa
  stoa.ts        Stoa's answers, and the files of its page
  copy-assets.ts puts Stoa's pictures, recording, fonts and stylesheet in dist (part of the build)
  tokens.ts      the links sent by email
  tiers.ts       the plans and what each opens
  modules.ts     the installed modules (and other apps, from deploy/links), read from /etc/axis2/modules.d
  mail.ts        sending email (SMTP, or the log)
  password.ts    scrypt hashing
  throttle.ts    attempt limits
  html.ts        the escaping template tag
  cli.ts         the server command (axis2-heimdall)
  views/         the pages and the emails
web/stoa/        Stoa's page in the browser: its calculations, script, look, pictures, recording and fonts
deploy/
  axis2-heimdall.service   systemd unit
  axis2-heimdall.caddy     Caddy site
dev.env          settings for local development (no secrets)
dev-modules/     example module entries for development
```

## Run locally

```bash
pnpm --filter heimdall dev                   # http://127.0.0.1:4000
pnpm --filter heimdall cli create-admin      # an admin in ./data/heimdall.db
```

Emails are written to the console instead of being sent (`MAIL_MODE=log`), links included. Bifrost shows the example modules in `dev-modules/`.

## The first admin, and getting back in

Admins are made only on the server, with a root shell:

```bash
sudo heimdall create-admin             # asks for username, name, email and password
sudo heimdall set-tier <user> admin    # make an existing user an admin (or free, 1, 2, 3)
sudo heimdall reset-password <user>    # new password, and that user is signed out everywhere
sudo heimdall list-admins
```

The command works on the database directly, as the service's own user. It is also the way back in if every admin forgets their password. The admin panel can't make admins, change an admin's plan or delete an admin, so a stolen admin session can't make more admins or lock the others out. Every use of the command is recorded with the panel's actions, as done by `server`.

## Plans

| Plan   | Opens                                                                 |
| ------ | --------------------------------------------------------------------- |
| Free   | The modules of tier `free`: notes, the calendar and contacts          |
| Tier 1 | Free's, and the modules of tier `1`                                   |
| Tier 2 | Tier 1's, and the modules of tier `2`                                 |
| Tier 3 | Tier 2's, and the modules of tier `3`                                 |
| Admin  | Every module, including those of tier `admin`, which nobody else sees |

- A module's tier is the `tier` column of its line in `deploy/modules.conf`. Changing it means reinstalling that module; Heimdall's code never changes for it.
- Everyone who registers starts on Free. An admin changes a user's plan in the admin panel. It applies on the user's next request, without signing them out. Lowering a plan deletes nothing: the modules keep the data, and it is there again if the plan is raised.
- Users can also pay for a plan themselves in **Draupnir** (below). The plan in effect is the higher of the one an admin gave and the one paid for.

## Bifrost

Bifrost (`/bifrost`) is the page with the modules, where signing in leads. The user's favorites come first, marked with ☆. Every other module follows under its plan, the ones the user opens most first. Modules of higher plans are listed at the end, with how to get them.

## Stoa

Stoa (`/stoa`) is a life clock in the spirit of the Stoics. It opens from the small tombstone in the corner of every page, and nothing else ever points to it. It asks some questions, estimates a lifespan and turns it into large numbers.

- **The 24 seconds of loading are there on purpose**, to read the passages and settle in. Nothing needs loading. It can't be skipped.
- **The answers** are in `stoa_answers` in `heimdall.db`, one row per user, deleted with the account. Health issues and orgasms never leave the browser, and the server refuses them. The name and the country come from the account. The nightly backups include the answers, so a copy of forgotten ones stays there until the backups expire.
- **The life clock is the one 12-hour clock in Axis 2:** born at midnight, gone by 11:59 PM. Every real date and time is written the suite's way.
- **"Your time in Axis"** is the total active time on Home, since the first day any was counted.
- **Its security policy is its own** (`STOA_CSP`): files only from Heimdall, no inline styles or scripts. Every other page keeps the strict one. Scripts write `data-css="…"` instead of `style="…"` (`dom.ts`).
- **A recording plays on the way out** (`seneca.mp3`, 19 seconds), from the moment the words start falling. Leaving fades it out. If the browser refuses sound or the file is late, the page is the same in silence (`voice.ts`).
- **Passages are word for word** from published translations. The calculations must keep giving the numbers in `server/stoa-expected.json`.
- **Credits:** life expectancy from the UN's World Population Prospects 2024; cities from GeoNames (CC BY 4.0); the fonts GFS Didot and Commissioner (OFL, licences beside them). The pictures are the owner's, and the owner supplied the recording.

## Payments (Draupnir)

Draupnir (`/draupnir`) is where users pay for Tier 1, Tier 2 or Tier 3 a month, through PayPal. There is no annual plan, and nothing is ever charged automatically.

| Plan   | In reais | In US dollars |
| ------ | -------- | ------------- |
| Tier 1 | R$ 30    | US$ 5         |
| Tier 2 | R$ 60    | US$ 10        |
| Tier 3 | R$ 90    | US$ 15        |

- **Each user chooses their currency**, on Draupnir or the Account page, and can change it at any time. It is the currency of the PayPal account they pay with, which has nothing to do with where they live: someone in China may pay in dollars, someone in Thailand with a Brazilian account in reais. Draupnir shows only that currency's prices, and asks for it before the first payment.
- **Why two currencies:** the shop's PayPal account is Brazilian. PayPal refuses a payment in another currency between two Brazilian accounts: in the sandbox, a Brazilian buyer couldn't pay in dollars, while a US buyer could. As far as we know, PayPal takes reais only from Brazilian accounts. So PayPal itself refuses the wrong currency, and choosing one can't buy a cheaper price. The prices are `PRICES` in `server/billing.ts`.
- **The country** is a separate thing, kept for later (taxes, for example), and decides nothing today. It is asked when registering and when an admin creates a user. Anyone can change theirs on the Account page. Accounts made before this (and admins made with the server command) have none, so Draupnir asks for it before their first payment.
- Country and currency are kept only in Heimdall's database and are never given to the modules.

- **Each payment covers a calendar month**, at the full price. One made after the 20th covers the next month too.
- **Moving up** costs the difference, for every month already paid. Moving down refunds nothing: the user chooses the lower plan when they pay the next month.
- **Nobody pays twice for a month.** Just before taking the money, Heimdall checks that the payment's months still cost what it says (one user's payments are taken one at a time). If another payment for them went through first, from a second tab say, this one is left untaken at PayPal, which then charges nothing. If PayPal had taken it anyway, it counts, and the admin panel's recent actions say "paid twice" with the order to refund.
- **A month's plan lasts until the end of the 5th of the next month.** If the next month isn't paid by then, the user is back on the plan an admin gave them (Free for most) on their next request. Nothing is deleted: the modules keep their data, and it is there again once they pay.
- **Days are counted in Brasília time** (`America/Sao_Paulo`). `BILLING_TIME_ZONE` in `/etc/axis2/heimdall.env` would change it.
- **How it works:** Heimdall makes a PayPal order and sends the browser to PayPal. When PayPal sends it back, Heimdall takes the money and records the months. If the browser never comes back, Heimdall asks PayPal every 10 minutes and records it anyway, and gives up on orders not approved within 3 hours. No webhook is needed, so it works on WSL too. Payments that went through, and those that didn't, appear in the admin panel's list of recent actions.
- **Settings** are in `/etc/axis2/heimdall-paypal.secret` (root only, 0600), which systemd hands to the service. The installer makes it empty if it is missing; while it is empty, Draupnir says payments aren't open yet and the plans page still says to write to support. In development, `PAYPAL_MODE`, `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` do the same.
- **Refunds** are made by hand in PayPal. They don't change the months recorded; change the user's plan in the admin panel if needed.

### Turning on payments (server)

1. Make a PayPal **Business** account, then a REST app in the PayPal developer dashboard (developer.paypal.com → Apps & Credentials). It shows a client ID and a secret, one pair for **Sandbox** (test money) and one for **Live**.
2. Put them in the settings file:

   ```bash
   sudo vim /etc/axis2/heimdall-paypal.secret
   ```

   ```ini
   mode=sandbox
   client_id=<the client ID>
   client_secret=<the secret>
   ```

3. `sudo systemctl restart axis2-heimdall`. The journal says "Payments in Draupnir are on". Try a payment with a sandbox buyer account from the developer dashboard. Then switch to `mode=live` with the live pair, and restart again.

## Sessions

- **Without "Keep me signed in":** the cookie is forgotten when the browser closes. The session ends after 12 hours unused, and 3 days after signing in at the latest.
- **With it:** closing the browser keeps you signed in. The session ends after 48 hours unused, and about two weeks after signing in at the latest.
  - **The day it ends** keeps to the same two days of the month: signed in on the 5th, it ends on the 19th; signed in again that day, on the 5th of the next month, and so on. That is 14 days in the first half of a month and 14 to 17 in the second. The 29th to the 31st lead to the 15th. Signing in on another day starts from that day.
  - It ends at 04:00 Brasília time (`BILLING_TIME_ZONE`, as for payments), so nobody is signed out in the middle of the day.
  - Leave it unticked on a computer others use: whoever opens that browser within 48 hours is signed in, to Janus's passwords too.
- Using any module counts as use. The Account page lists every device signed in, and can sign out one or all the others.
- **Home shows session statistics:** today, the last 7 days (today included), this calendar month and in total, for the signed-in user only. Days are counted in `BILLING_TIME_ZONE`.
  - **Session time** is how long you were signed in on any device, even with nothing open. Closing the browser without "Keep me signed in" doesn't tell Heimdall, so that session counts until its 12 hours are over.
  - **Active time** adds up the gaps of at most 5 minutes between requests to Heimdall, which every request to a module makes. Reading longer than that without touching anything isn't counted. An app that refreshes on its own is counted while it does.
  - Several devices at once count once. The database keeps the two sums per user and day, not which module was used. They are deleted with the account. Worked time is Urd's, and has nothing to do with these.
- **What signs people out:**
  - Changing the password signs out every other device.
  - A password reset by email signs out every device.
  - An admin can sign a user out everywhere, and deleting a user does the same.
- **Attempt limits**, kept in memory, so a restart clears them:
  - Five wrong passwords from one address make it wait 15 minutes.
  - One address may ask for five emails an hour (registrations, links sent again, forgotten passwords).
  - Each email address gets at most one every five minutes.

## Registration and email

- **Registration is closed** until an admin opens it with the switch at the top of the admin panel. While closed, the sign-in page has no "Create an account" link and `/register` says Heimdall is "currently not accepting new users". Admins can still create users, and accounts that already exist still get their confirmation and password links. Opening and closing are recorded with the panel's other actions.
- A new account can't sign in until its email is confirmed through the link (valid 24 hours). An account never confirmed is deleted after 7 days.
- **Registering with an email that already has an account** gives the same "check your inbox" answer. The owner of that address is told someone tried, so nobody learns which addresses are registered here.
- **"Forgot your password?"** answers the same for any address. The link works once, for an hour.
- **Email changes** go through a link sent to the new address, and the old address is told.
- **Links open a page with a button**, so a mail scanner that opens links can't use them up.
- **Sending:** mail goes from `axis@gansoazul.com.br` through the mail server's submission port (127.0.0.1:587, STARTTLS), signed in as the mailbox's user name, `axis` (the mail server knows its mailboxes by their Linux user names, not by address). The password is in `/etc/axis2/heimdall-smtp.password` (root only, 0600), which systemd hands to the service; it is never in the repository.
- **Without that file, or with `MAIL_MODE=log`** (WSL), mails are written to the journal instead: `journalctl -u axis2-heimdall`.

### Turning on real email (server)

The mailbox password goes in a root-only file, never in the repository:

```bash
sudo vim /etc/axis2/heimdall-smtp.password     # one line: the password of axis@gansoazul.com.br
sudo chmod 600 /etc/axis2/heimdall-smtp.password
sudo systemctl restart axis2-heimdall
```

## The contract with other modules

Modules use [`@axis2/heimdall-client`](../packages/heimdall-client/README.md) rather than calling these themselves.

- **`GET /whoami?module=<module>`**, with the browser's `Cookie` header forwarded:
  - `200 {"id","username","name","tier","tierLabel","expiresAt"}` when someone is signed in and their plan includes the module. Only this answer counts as use of the session. `tier` is `free`, `1`, `2`, `3` or `admin`, and `tierLabel` how to show it ("Tier 2"). They are for showing: Heimdall alone decides who may open a module.
  - `401` when nobody is signed in.
  - `403 {"error","noAccess":true,"module"}` when their plan doesn't include it.
  - `400 {"error","module"}` when Heimdall has no module of that name (it isn't installed, or the module asks with the wrong name), signed in or not. `@axis2/heimdall-client` writes Heimdall's `error` to the module's journal and answers the page 503.
  - `400` without `module`.
- **Modules store `id`.** It never changes. Username, name and email can.
- **`GET /internal/deleted?after=<seq>`** returns `{"deleted":[{"seq","id","deletedAt"}],"last"}`, the accounts deleted after `seq`, oldest first, at most 1000 at a time.
  - Only a module's server on the same machine may ask: a request through Caddy, or from another address, gets a 404.
  - A module remembers `last` and deletes the data of every id listed. Nothing else ever makes a module delete a user's data.
- **`GET /internal/email?id=<id>`** returns `{"id","email","name"}` for a confirmed account, and `404 {"error","gone":true}` for one that doesn't exist or isn't confirmed. It is for a module that mails its user on its own (Hermod), asked right before sending: modules never store emails.
- **`GET /internal/user-by-email?email=<address>&module=<name>`** returns `{"id","allowed"}` for the confirmed account with that address (case ignored), `allowed` saying whether its plan includes the module, and `404 {"error","gone":true}` when no confirmed account has it. It is for a module that takes mail from its users (Atman's `gtd@` address).
  - Only a module's server on the same machine may ask, as for `/internal/deleted`. Ids are random, so they can't be guessed.
- **`GET /internal/user-lookup?q=<username or address>&module=<name>`** returns `{"id","username","name","allowed"}` for the confirmed account with exactly that username (case ignored), or that email address when `q` has an `@`, and `404 {"error","gone":true}` otherwise. It is for sharing: a module looks up the person its user typed. It never searches, so it can't be used to list who has an account.
- **`GET /internal/names?ids=<id>,<id>,…`** returns `{"users":[{"id","username","name"}]}` for those of the ids (at most 200) whose confirmed accounts still exist; the others are left out. It is for showing who something is shared with or by: modules store ids, not names.
  - Both are only for a module's server on the same machine, as for `/internal/deleted`.
- **`/?next=<url>`**: after signing in, or at once if already signed in, the browser goes back to that URL, if it belongs to an installed module. A module's address may have a path (`https://www.example.com/blog`, for a module in a folder of a shared site): the module whose path holds the URL is the one meant, and the rest of that site counts as its own pages. When the user's plan doesn't include that module, it goes to the plans page instead. Any other address is ignored, so this can't be used as an open redirect.
- **The cookie** is `heimdall2_sid`, a name kept from when this was Heimdall 2: renaming it would sign everyone out, and `heimdall_sid` was Axis 1's. On a server it is scoped to the whole domain (`COOKIE_DOMAIN`), so every module's subdomain receives it. It stays HttpOnly, Secure and SameSite=Lax.

## Operating it

```bash
journalctl -u axis2-heimdall -f                  # sign-ins, registrations, admin actions, mail on WSL
sudo systemctl restart axis2-heimdall            # keeps sessions; clears attempt limits
sudo cp /var/lib/axis2-heimdall/heimdall.db ~/heimdall-backup.db   # a backup is this one file
```

## Configuration

Environment variables. On a server, `deploy/install.sh` writes them to `/etc/axis2/`.

| Variable                              | Meaning                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `HOST`, `PORT`                        | Where to listen. Default `127.0.0.1:4000`.                                  |
| `PUBLIC_URL`                          | Where browsers reach Heimdall. Forms must come from this origin.            |
| `STATE_DIRECTORY`                     | Where `heimdall.db` is. Set by systemd; default `./data`.                   |
| `MODULES_DIR`                         | The installed modules' entries. Default `/etc/axis2/modules.d`.             |
| `TRUST_PROXY=1`                       | Take the client's address from Caddy's `X-Forwarded-For`.                   |
| `COOKIE_SECURE=1`                     | Only send the cookie over HTTPS.                                            |
| `COOKIE_DOMAIN`                       | Share the cookie with every subdomain of this. Empty: this host only.       |
| `MAIL_MODE=log`                       | Write mail to the log instead of sending it.                                |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` | The mail server. Default `127.0.0.1`, `587`, `axis`.                        |
| `MAIL_FROM`                           | The sender. Default `Axis <axis@gansoazul.com.br>`.                         |
| `SMTP_SERVERNAME`                     | The name on the mail server's certificate. Default `mail.gansoazul.com.br`. |
| `SUPPORT_EMAIL`                       | Where users write about their plan. Default `axis@gansoazul.com.br`.        |
