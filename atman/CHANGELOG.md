# Atman changelog

## 0.0.28 — 2027-01-01

- **Newer mail library.** The library that reads the mail you send to Atman is up to date, which clears the security warnings about its old version.
- **A memory limit.** Atman can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.25 — 2027-01-01

- **Nothing shows before you sign in.** On a slow connection, Atman's top bar appeared for a moment before the sign-in page. Now there is only a line saying it is opening until Heimdall answers. No data was ever shown there.

## 0.0.23 — 2026-12-17

- **To and from Yggdrasil, as an outline (OPML).** **Your data** can now download or copy your workspaces as an OPML outline, all of them or just one, with or without what's completed. In Yggdrasil, import it from its own Your data: lists, projects with their plans and actions, agendas, reference and horizons come in as nested bullets, contexts as `@mentions` and days as date chips. Dynalist reads it too. Trash, PINs and review history stay out, so the JSON file is still your backup.
- **Import an outline.** The same place takes an OPML file and shows what it would add before adding it. It only adds: what you already have is skipped, and nothing is changed, ticked off or deleted, so an action you reworded in Yggdrasil arrives beside the old one. An outline that came from Atman goes back to its lists and projects, along with what you added. Any other outline goes to the Inbox of the workspace you're in, one item for each top bullet, with the bullets inside it in the note. Clear the sample data first if you still have it. An import can't be undone with Undo.

## 0.0.21 — 2026-12-16

- **Cultivation points and a Statistics page.** A new **Statistics** page in the side menu shows how you've been working the GTD method lately, not just how many tasks there are. You earn points as you go for each stage: a little for capturing, more for clarifying and organizing (giving actions contexts and projects, planning, filing), the most for finishing your weekly review (60) and reaching Inbox zero (25). Completing actions is capped each day, so a hundred tiny tasks earn no more than a solid day, and finishing a project earns more than its actions added together. Nothing is ever taken away and there are no streaks to break: points just drain slowly, half in 30 days, like an hourglass.
- The page shows your points now, a chart over the last 4 weeks, 6 months or everything (points earned per day, week or month by stage, under the hourglass line, also as a table), and the last 30 days against the 30 before: actions completed, items captured and clarified, weekly reviews, projects completed. Points start counting from this version on; actions completed goes back to the Done dates you already have. Points aren't part of Your data.

## 0.0.19 — 2026-12-15

- **Capture by email from @gansoazul.com.br addresses.** Mail to `gtd@` from your own `@gansoazul.com.br` address now counts too, when you send it from Roundcube or a mail app that logs in to this server. Before, it was dropped, because mail that stays on the server isn't signed.
- **By hand**, once, before trying it: `sudo bash ~/postfix-sender-login.sh` (asks for `yes`). On port 587 it lets each mailbox send only as its own addresses and aliases (diogo as diogo@, dsilva@ and the others), so no one can pose as someone else. Mail to other servers still goes through Mailgun as before. It backs up `master.cf` and says how to undo.

## 0.0.17 — 2026-12-15

- **Capture by email.** Send a mail to `gtd@gansoazul.com.br` from your account's email address and it lands in your Inbox within a minute: the subject is the item, the body its note (attachments aren't kept). It goes to your first workspace, or to the one a tag in the subject names: `#work`, `#personal`, or any workspace you made (`#side-project` for "Side project"). The page you have open picks it up by itself and says "1 item arrived by email". Only genuine mail from an Atman user's own address counts; anything else is deleted without a reply.
- **By hand**, once, after installing: put the `gtd` mailbox password in `/etc/axis2/atman-imap.password` (`sudo vim` it, one line), then `sudo systemctl restart axis2-atman`. Until then mail to `gtd@` waits in its mailbox. Install Heimdall first.

## 0.0.15 — 2026-12-15

- **Dates the suite's way.** The date fields (scheduling an item, adding to Scheduled) are plain fields written `2026-10-13` (`20261013` works too) instead of the browser's own date picker, which showed dates in your browser's language. A date that isn't a real day is refused with a message.

## 0.0.13 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data replaces Export / import.** The page is now called **Your data**, like in the other modules. **Download** and **Copy** save everything as one JSON file in which every workspace, item, project, agenda and reference entry has its id. You can change that file with any tool and **import** it back: you first see how many of each would be added, changed and deleted, then **Replace my data** makes Atman exactly what the file says. Files saved by the old Export, and by the Atman GTD artifact, still import. Importing can no longer be undone with Undo: download a copy first if you may want to go back.

## 0.0.10 — 2026-12-08

- **Your plan next to your name.** The top right shows your tier from Heimdall 2 (Tier 2, Tier 3 or Admin) beside your name.
- **About Atman.** Click **Atman GTD** at the top left to see Atman's version and Axis 2's, as in every Axis app.

## 0.0.8 — 2026-12-08

Brought up to date with the latest Atman GTD artifact.

- **Trash.** Deleting an item, a reference note or a project no longer deletes it: it goes to the new **Trash** page, where **Restore** puts it back where it was and × deletes it for good. **Empty trash** asks for a second click. Trashing from Clarify goes there too.
- **Delete project**, on each project page, moves the project to Trash together with its open actions; restoring it brings them all back.
- **Clarify asks about the workspace first.** With more than one workspace, the first question for each Inbox item is whether it belongs here (Y), or should move to another workspace's Inbox (N when there is just one other).
- **Lock a workspace with a PIN.** The lock button at the end of the workspace tabs sets, changes or removes a PIN. A locked workspace shows only a PIN screen; it locks again when you click Lock now, reload the page or leave Atman idle for 10 minutes. Capturing to its Inbox still works while locked. It hides the workspace on screen; it isn't encryption.
- **Export / import** is now a page of its own in the side menu, instead of links at the bottom: download the JSON file or copy it, and import from a file or from pasted JSON (a second click confirms; Undo takes it back). Backups exported from the Atman GTD artifact import too.

## 0.0.6 — 2026-12-06

Brought up to date with the latest Atman GTD artifact.

- **Manage contexts**, at the top of Next actions: add a context (`garden` becomes `@garden`), rename one (every action in it follows), or delete one (its actions move to No context). Next actions with a context Atman did not know before (from an import, say) now show up too.
- **Contexts while clarifying.** When you decide what to do with an item, for a single action or for a project you just made or picked, your contexts are buttons to click instead of a drop-down, and **Or type a new context** creates one on the spot: it joins your contexts when you add the action or schedule it. Enter in that box adds to Next actions.
- **Reference keeps whole notes.** A reference note can run over many lines, when you file it and afterwards: each one is an editable box on the Reference page, saved as you go, with × to delete it. Folders you already have are suggested as you type. Filing from Clarify takes several lines too. Project support material boxes grow with what you write as well.
- **Notes on any item.** **+ Note** next to the capture box adds a note to what you capture (Ctrl+Enter captures it). Every item has a **+ Note** button, shown as **Note** once it has one. While clarifying, the note sits under the item: it is filed with it in Reference, becomes the first support material of a project made from it, or goes in brackets after it on an agenda.
- The Weekly review has a new step, **Review notes on open items**, listing the open items that carry a note.

## 0.0.2 — 2026-12-06

- The first version: **Atman**, the Getting Things Done system from the Atman GTD artifact, now an Axis 2 module for **Tier 2** and above. Sign in through Heimdall 2; it is on Bifrost for everyone whose plan includes it.
- Everything the artifact does is here: workspaces (Work and Personal, add your own; Alt + 1, 2, 3 switches), capture, clarifying the Inbox one item at a time, Next actions by context, Waiting for, Scheduled, Someday/Maybe, projects planned with the Natural Planning Model, Agendas, Reference, Horizons of focus, the Weekly review and Done.
- Your system is kept on the server, so it is the same on every device and browser. It saves as you go. If two tabs change it at once, the one that saves second shows the other's version, and says so.
- A new user starts with the **sample data**, to try the workflow. **Clear it** at the bottom of any page to start your own system, with empty Work and Personal workspaces.
- **Export** downloads your whole system as a JSON file. **Import** replaces everything with such a file, after asking. Undo takes back an import or a clear right after.
- Deleting a user in Heimdall 2 deletes their system in Atman within the hour.
