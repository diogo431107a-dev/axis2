# Heimdall 2 changelog

## 0.0.79 — 2027-01-01

- **Stoa: a Listen button under the last passage.** The recording no longer starts on its own. Press Listen to hear it and Stop to end it. It is loaded only when you press the button, and if it can't be played, the page says so.

## 0.0.77 — 2027-01-01

- **Stoa speaks at the end.** When you leave, a recording plays from the moment the words start falling on the page. The last screen stays until you click, and clicking fades the sound out. If your browser blocks sound, the page is the same, in silence.

## 0.0.75 — 2027-01-01

- **Stoa, a life clock.** The small tombstone in the corner of every Heimdall page opens it. Stoa asks a few questions, estimates a lifespan, and shows your life as one day on a clock, in weeks, heartbeats, distances and dates. It estimates; it doesn't predict, and it isn't medical advice.
  - **Your answers are asked once.** Heimdall keeps them for you alone and deletes them with your account. What you say about your health and orgasms is never kept, not even sent: Stoa asks for it at each visit. On the Account page you can change the other answers or make Heimdall forget them. The nightly backups hold a copy until they expire.
  - **Your time in Axis** is near the end: your active time in every app together, since the day it was first counted. It is the same number as the total on Home.
- **Session statistics, on Home.** Under the "Open Bifrost" button, Heimdall shows your session time and your active time for today, the last 7 days, this month and in total. Session time is how long you were signed in, even with nothing open. Active time is how long the apps kept asking the server for something, with no more than 5 minutes between requests, so an app that refreshes on its own while it is showing (Atman, Hermod) counts. Several devices at once count once. Active time starts at zero with this version; session time also includes the sessions open right now, from when they were signed in. Only the two sums per day are kept, never which app you used. These are not your worked hours: Urd keeps those.

## 0.0.72 — 2027-01-01

- **Newer mail library.** The library that sends Heimdall's mail is up to date, which clears the security warnings about its old version. Nothing changes in the mails.
- **Sign-in limits hold for IPv6 too.** Addresses of the same IPv6 network now count as one, so someone can't get more tries at a password, or ask for more mails, by changing address within it.
- **Email addresses are checked more strictly.** Addresses with characters like `<`, `(` or `,` are refused, so the address kept is always the one written to.
- **A memory limit.** Heimdall can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.68 — 2027-01-01

- **A new password cancels a waiting email change.** Resetting or changing your password now stops any link to change your email that hasn't been opened yet, and the Account page says so when you change it there. If you did ask for the email change yourself, ask again.
- **A new email cancels old password links.** A "Forgot your password?" link sent to your old address stops working once your email changes.

## 0.0.66 — 2026-12-31

- **"Keep me signed in" lasts 48 hours without use**, instead of 12. Without it nothing changes: 12 hours unused, 3 days at most.
- **Signing in again falls on the same days of the month.** With "Keep me signed in" you sign in again about every two weeks, always on the same two days: the 5th and the 19th, for example. The session ends at 04:00 Brasília time, never in the middle of the day. Whoever is signed in now keeps the end date they had until they next sign in.
- **Fewer explanations on the screens.** The text under the sign-in form, Bifrost's introduction, Draupnir's "How it works" and a few others are now in the README. Where a short word helps, there is a **?** to point at or tap.

## 0.0.64 — 2026-12-20

- **A module set up with the wrong name now shows up as an error, not as "no access".** If a module asks Heimdall about a name it doesn't know (a typo in its settings, or a module that isn't installed), Heimdall now says so. The module's journal names the problem, and its page says sign-in is unavailable, instead of sending everyone to the plans page as if their plan didn't include it.

## 0.0.62 — 2026-12-16

- **Signing in opens Bifrost**, the page with the apps, instead of Home. Home is still a click away in the menu. A sign-in that came from a module (or another page) still goes back there.

## 0.0.60 — 2026-12-16

- **Draupnir never charges twice for the same month.** If someone starts paying in two tabs (or for two plans) and approves both at PayPal, only the first is taken; the other is left untaken, so PayPal charges nothing for it, and Draupnir says why and shows the new price. Should PayPal ever have taken one anyway (its answer lost on the way), it is counted and the recent actions in the admin panel say "paid twice" with the order to refund in PayPal. Moving up still costs only the difference for the months already paid.

## 0.0.58 — 2026-12-16

- The development server lists Runar (Tier 2), the wiki, too, so it can be tried with `pnpm dev`. Nothing changes on a server: the installer tells Heimdall about each module.

## 0.0.56 — 2026-12-16

- **Modules in a folder of a site.** A module can now live at an address with a path, such as `https://www.gansoazul.com.br/blog`, beside others on the same site. Its Bifrost card opens that folder, and signing in from one of its pages comes back to it (or to the plans, if your plan doesn't include it). Modules on their own subdomain work as before.
- The development server lists Skalds (Tier 2), the blog, too.

## 0.0.54 — 2026-12-16

- **Modules can share again.** A module can now ask Heimdall for the one account with exactly the username or email address someone typed, and for the current names of the people something is shared with. There is still no list or search of accounts, so nobody can find out who else has one. Only modules on the server itself can ask, and they keep ids, never names or addresses.

## 0.0.52 — 2026-12-16

- The development server lists Valgrind (Tier 2) too, so it can be tried with `pnpm dev`.

## 0.0.50 — 2026-12-15

- **Bifrost by plan.** Bifrost now shows the modules under a heading for each plan: Free, Tier 1, Tier 2 and Tier 3 (and Admin, for admins), the ones you open most first under each. Your favorites (★) get a row of their own at the top. **Not in your plan** is split by plan the same way, so you can see which plan opens what.
- The development server lists Jörmungandr (Tier 2) too, so it can be tried with `pnpm dev`.

## 0.0.47 — 2026-12-15

- **Favorites in Bifrost.** Each module you can open has a star (☆) in its corner. Click it to make that module a favorite (★): favorites come first in Bifrost, so the important ones you seldom open are easy to find. The rest follow, the ones you open most first. Click the star again to take it off. Each person's favorites are their own.

## 0.0.45 — 2026-12-15

- **Atman can tell who mailed it.** Atman, which now turns mail sent to `gtd@gansoazul.com.br` into Inbox items, asks Heimdall which account has the sender's address and whether its plan includes Atman. Only modules on the server itself can ask, and Atman keeps your id, never the address.

## 0.0.43 — 2026-12-15

- **Hermod can find your email address.** Hermod, the new mail scheduler, asks Heimdall for your current email address on the day a letter is due, so a letter still reaches you if you change your address in the meantime. Only modules on the server itself can ask, and none of them keeps the address. The development server lists Hermod (Tier 2) too, so it can be tried with `pnpm dev`.

## 0.0.41 — 2026-12-15

- **Roundcube in Bifrost.** Bifrost has a card for Roundcube, the webmail, for Tier 1 and up. It takes its place among the modules you open most; the Free plan sees it under **Not in your plan**. Roundcube keeps its own sign-in (your email address and its password). Other apps on the server can be listed the same way, from `deploy/links/`; see the main README.

## 0.0.39 — 2026-12-15

- **Dates the suite's way.** Times on Heimdall's pages read `2026-12-15 14:30` on a 24-hour clock in your own time zone, and Draupnir's months and deadlines read `2026-12` and `2027-01-05` (also in payment descriptions and messages), whatever language your browser is set to.

## 0.0.37 — 2026-12-15

- **Heimdall 2 is now just Heimdall,** since Axis 1's Heimdall is gone. It answers at `heimdall.gansoazul.com.br`, and the old `heimdall2.` address leads there. Everyone stays signed in, and Bifrost keeps its order. The server command is now `sudo heimdall`.
- **By hand**, once, instead of the installer: `sudo bash ~/rename-heimdall-valhalla.sh`. It moves Heimdall's and Valhalla's data, settings and keys to the new names, then installs every module. In development, rename `heimdall/data/heimdall2.db` to `heimdall.db`.
- **Axis 1's modules in development.** The development server lists the modules as they join Axis 2 from Axis 1, so they can be tried with `pnpm dev`: Loggbok, Vinr and Chronos (Free), and Yggdrasil, Janus, Papyrus, Valkyrie, Mimir, Urd, Every Man is a Star, Fafnir, Tyr and Althing (Tier 1), and Valhalla 2 (Tier 3). Nothing changes on a server: the installer tells Heimdall 2 about each module.
- **Angel Saga in development.** The development server lists Angel Saga (Tier 1) beside Atman, so it can be tried with `pnpm dev`. Nothing changes on a server: the installer tells Heimdall 2 about each module.
- **The README's plans table** now says the Free plan is for notes, the calendar and contacts (Loggbok, Chronos and Vinr, once they join Axis 2), instead of a text editor, the calendar and email. Only the documentation changes.
- **Create an account** now tells newcomers the Free plan is for notes, the calendar and contacts, instead of a text editor, the calendar and email.

## 0.0.18 — 2026-12-08

- **Modules can show your plan.** Heimdall 2 now tells the Axis 2 apps which tier you are on (Free, Tier 1, 2, 3 or Admin), so they can show it next to your name. It still decides alone which apps you may open. Atman is the first to show it.
- **The version moved.** Click **Heimdall 2** at the top left to see its version and Axis 2's, as in every Axis app. The footer that showed them is gone.

## 0.0.15 — 2026-12-08

- **Draupnir**, a new page in the menu, is where people pay for their plan with PayPal: Tier 1, 2 and 3 at R$ 30, 60 and 90 a month in reais, or US$ 5, 10 and 15 in US dollars. Each person chooses the currency their PayPal account pays in, on Draupnir or the Account page, wherever they live (a Brazilian PayPal account pays only in reais). Each payment buys the current month, and after the 20th the next one too. Moving up costs only the difference. A month's plan lasts until the end of the 5th of the next month (Brasília time). After that, anyone who hasn't paid is back on Free automatically. Nothing of theirs is deleted, and it all comes back when they pay. The plans page and Home point to Draupnir. The admin panel shows what each user paid for, and payments appear in its list of recent actions. A plan you give in the admin panel still works as before. If someone also pays for a higher one, they get the higher one.
- **Everyone now has a country**, kept for later. It doesn't decide the currency. The registration form asks for it, and so does the admin panel's "Create a user". People can change it on the Account page. Accounts that already exist have none yet: Draupnir asks before their first payment. The admin panel shows each user's country.
- Until PayPal is set up, Draupnir says payments aren't open yet and nothing else changes.
- **By hand:** to turn payments on, make a PayPal Business account and a REST app in the PayPal developer dashboard. Then put `mode=sandbox`, `client_id=…` and `client_secret=…` in `/etc/axis2/heimdall2-paypal.secret` with `sudo vim`, and run `sudo systemctl restart axis2-heimdall2`. Try a payment with a sandbox buyer, then switch to `mode=live` with the live keys. See "Payments (Draupnir)" in the README.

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
