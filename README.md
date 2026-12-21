# Axis 2

A suite of web modules behind one sign-in. It starts with **Heimdall**, the login manager: everyone registers and signs in there, and every other module asks it who is signed in and whether their tier lets them in.

| Module                                                | What it is                                                                              |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [Heimdall](heimdall/README.md)                        | Sign-in, registration, tiers, Bifrost (the list of modules) and the admin panel         |
| [Atman](atman/README.md)                              | Getting Things Done: workspaces, Inbox clarifying, projects, weekly review (Tier 2)     |
| [Angel Saga](angelsaga/README.md)                     | A habit tracker played as a pixel-art fantasy game, with a Hall of Fame (Tier 1)        |
| [Loggbok](loggbok/README.md)                          | Notes, private to each user, with search (Free)                                         |
| [Vinr](vinr/README.md)                                | Contacts: phones, emails, addresses, birthdays, groups, vCard (Free)                    |
| [Chronos](chronos/README.md)                          | Calendars and events, with .ics import and export (Free)                                |
| [Yggdrasil](yggdrasil/README.md)                      | An outliner, with files and images (Tier 1)                                             |
| [Janus](janus/README.md)                              | Passwords and two-factor codes, encrypted on the server (Tier 1)                        |
| [Papyrus](papyrus/README.md)                          | A journal, one page a day, with moods and #tags (Tier 1)                                |
| [Valkyrie](valkyrie/README.md)                        | Kanban boards: lists, cards, labels, checklists and due dates (Tier 1)                  |
| [Mimir](mimir/README.md)                              | Mind maps that lay themselves out, with arrows and OPML (Tier 1)                        |
| [Urd](urd/README.md)                                  | A time tracker: one clock, one Play/Stop button, projects and interruptions (Tier 1)    |
| [Every Man is a Star](star/README.md)                 | The people you know and their families, charted as a night sky (Tier 1)                 |
| [Fafnir Personal Finances](fafnir/README.md)          | What you have, what you owe and where your money goes, in US dollars (Tier 1)           |
| [Tyr](tyr/README.md)                                  | A dossier of people: what they said, when and where, and how you know it (Tier 1)       |
| [Althing](althing/README.md)                          | Real-time chat: a lobby, rooms and direct messages, under nicknames (Tier 1)            |
| [Valhalla](valhalla/README.md)                        | Companions you define, on Claude, Grok or GPT, who remember (Tier 3)                    |
| [Hermod](hermod/README.md)                            | Letters to your future self, emailed on the day you choose (Tier 2)                     |
| [Jörmungandr](jormungandr/README.md)                  | A card battler: summon, grow and battle cards; starts when someone opens it (Tier 2)    |
| [Valgrind](valgrind/README.md)                        | A turn-based 3D RPG: four heroes, a ring road and a dragon; starts when opened (Tier 2) |
| [Skalds](skalds/README.md)                            | The public blog at www…/blog: anyone reads, Tier 2 and up publish; no comments          |
| [Runar](runar/README.md)                              | The public wiki at www…/wiki: anyone reads, Tier 2 and up edit; every version is kept   |
| [heimdall-client](packages/heimdall-client/README.md) | How a module learns who is signed in (a package, not a service)                         |
| [data-exchange](packages/data-exchange/README.md)     | "Your data": export, import and attachment zips, the same in every module (a package)   |

Axis 2 replaced Axis 1 (`axis-suite`, Heimdall and its modules), which is no longer installed anywhere. Axis 2's ports, cookie, folders and service names are its own, all prefixed `axis2-`.

## Installing

On Debian 13, from a clone of this repository, as root:

```bash
sudo bash deploy/install.sh heimdall localhost           # WSL: https://localhost:9443
sudo bash deploy/install.sh heimdall gansoazul.com.br    # a server: https://heimdall.gansoazul.com.br
sudo heimdall create-admin                          # once, for the first admin
```

The installer builds the module into `/opt/axis2/<module>`, runs it as the service `axis2-<module>` under its own system user, keeps its data in `/var/lib/axis2-<module>`, writes its settings to `/etc/axis2/`, and adds a Caddy site in `/etc/caddy/sites.d/axis2-<module>.caddy`. It is safe to re-run. It never writes Caddy's main `Caddyfile`, which must import `/etc/caddy/sites.d/*.caddy`.

With a real domain, each module is at `https://<host>.<domain>`, `host` being its column in [deploy/modules.conf](deploy/modules.conf), which needs a DNS record. On `localhost` or an IP address, each module has its own port instead.

A public module can live in a folder of a site instead: `host` is then the site and the folder, `www/blog`, for `https://www.<domain>/blog` (Skalds, the blog, and Runar, the wiki, are). Its `deploy/axis2-<module>.caddy` holds only its routes (`@MOUNT@` is the folder), which the installer writes to `/etc/caddy/sites.d/www.d/axis2-<module>.caddy`. The site `www.<domain>` isn't Axis 2's: it must import that folder with `import /etc/caddy/sites.d/www.d/*.caddy` in its block (gansoazul.com.br's does). On `localhost` or an IP address the module gets a site of its own on its port, around the same routes, so it is still at `/blog` there.

A heavier module can start on demand instead of with the server: it has `deploy/axis2-<module>.socket` beside its `.service`. systemd then listens on the module's port and starts the service at the first request, which waits a moment rather than failing; the service stops itself after an hour with no visits (`IDLE_MINUTES` in its unit), and the memory is free until the next one. A `deploy/axis2-<module>.timer` wakes it now and then for work it must do even when nobody visits, such as forgetting deleted users. The installer enables the socket and the timer, not the service, and `restore.sh` stops the socket during a restore. `systemctl status axis2-<module>.socket` shows it waiting; the service shows as inactive while nobody uses the module, which is how it should be. Jörmungandr is the first.

A module that encrypts its data with a key of the server's (its unit has `LoadCredential=…:/etc/axis2/<module>.key`, as Janus's does) gets that key on its first install: random, readable by root only, and never replaced. Back it up apart from the server: without it, that module's data can't be read.

Any other key a module's unit loads from `/etc/axis2` (Valhalla's and Jörmungandr's API keys) is put there by hand. The installer makes the file empty if it is missing (root only) and never replaces it, since systemd won't start a service while one of its files is missing. An empty key turns off what it opens, such as pictures or another model; Valhalla alone needs its Claude key to start. A test install, such as WSL, can keep them all empty.

A module that sends mail (Heimdall, Hermod) signs in to the mail server's submission port as its own mailbox, with the password in `/etc/axis2/<module>-smtp.password` (root only, handed to the service by systemd). The installer makes the file empty if it is missing and never replaces it; the owner puts the password in by hand. Until then Heimdall writes its mail to the journal and Hermod keeps its letters waiting. On `localhost` or a bare IP address both write their mail to the journal.

Atman reads the mailbox `gtd@` (capture by email) over IMAP, with that mailbox's password in `/etc/axis2/atman-imap.password`, kept the same way: made empty if missing, root only, never replaced, put in by hand. Until then mail to `gtd@` waits in its mailbox.

## Adding a module

1. Give it a line in `deploy/modules.conf` (the next free `port` and `local_port`, its `host` and its `tier`) and in `pnpm-workspace.yaml`.
2. Its `package.json` has an `"axis2": { "name", "what", "about" }` block: what Bifrost says about it.
3. It has `deploy/axis2-<module>.service` and `deploy/axis2-<module>.caddy`, like Heimdall's, and uses [`@axis2/heimdall-client`](packages/heimdall-client/README.md) for sign-in and for deleting the data of deleted users.

4. It offers "Your data" with [`@axis2/data-exchange`](packages/data-exchange/README.md): its data as a JSON file the user can edit and import back, the import replacing what the file covers.

Installing it tells Heimdall about it, so it appears on Bifrost for everyone whose plan includes it.

## Other apps in Bifrost

An app on the same server that isn't part of Axis 2, such as Roundcube, can be listed in Bifrost like a module: it gets a card, takes its place in the most-used order, and shows to the plans its tier opens. It is a file in `deploy/links/`, `<key>.json`:

```json
{ "key": "roundcube", "name": "Roundcube", "what": "Webmail", "about": "…", "host": "roundcube", "tier": "1" }
```

It is served at `https://<host>.<domain>`; its `key` must not be a module's. Installing Heimdall (`sudo bash deploy/install.sh heimdall`) writes it into `/etc/axis2/modules.d` and takes out of Bifrost any app whose file was removed. On `localhost` or a bare IP address no apps are listed. The tier only decides who sees the card: the app keeps its own sign-in, and anyone can still type its address.

## Your data

Every module lets its users export their data as one JSON file, change it with any tool, and import it back: the import replaces their data with the file (matched by id; what the file leaves out is deleted). Modules with attachments also build a zip of them on request, which the server keeps for 48 hours. The contract, the routes and the rules are in [`packages/data-exchange`](packages/data-exchange/README.md).

## Backups

`deploy/backup/` backs Axis 2 up every night at about 03:30 with [restic](https://restic.net/), into two repositories that don't depend on each other: one on this server's disk (`/var/backups/axis2/restic`), and one in pCloud (`axis2-restic`, through rclone) once it is set up. Each keeps 7 daily, 4 weekly and 12 monthly snapshots, encrypted with one password. On Sundays both are checked. If anything fails, a mail goes to the address in `/etc/axis2/backup/notify`.

- **What's in it:** every module's `/var/lib/axis2-<module>`. Databases are copied with SQLite's own `.backup` while the modules run, then checked. Files are copied as they are: Yggdrasil's attachments, Valhalla's pictures and speech. Valhalla's own `backups/` is left out because it only repeats its database. `/etc/axis2` is copied too, but without any file only root can read.
- **What's never in it:** `janus.key`, Valhalla's API keys, the mail passwords, PayPal's secret, and the backup's own `/etc/axis2/backup`. The backups' password has to live on the server for the nightly run, so anyone who had it and your pCloud would have every key. The keys get a backup of their own instead, under a passphrase only you know (see Keys, below). Without `janus.key`, Janus's data can't be read even after a restore.

### Setting it up

1. On your computer, with [rclone](https://rclone.org/downloads/) installed: run `rclone config`, add a remote named `pcloud` of type `pcloud`, and sign in to pCloud in the browser it opens. Then `rclone config show pcloud` prints a `[pcloud]` section with `hostname` and `token`.
2. On the server: `sudo bash deploy/backup/install.sh`. It installs restic, rclone and sqlite3, makes the local repository, starts the nightly timer, and **shows the backups' password once**. Save it, then:
3. `sudo vim /etc/axis2/backup/rclone.conf`: replace the `[pcloud]` section with the one from step 1.
4. `sudo vim /etc/axis2/backup/notify`: the address to tell about failures, alone on a line.
5. `sudo bash deploy/backup/install.sh` again makes the pCloud repository. `sudo systemctl start axis2-backup` makes a backup now, and `sudo journalctl -u axis2-backup` shows how it went.

Until rclone.conf has a token, backups stay on this server only.

### Restoring

```bash
sudo /opt/axis2/backup/restore.sh --list                      # snapshots here (add --from pcloud for pCloud's)
sudo /opt/axis2/backup/restore.sh loggbok                     # Loggbok's data from the latest snapshot
sudo /opt/axis2/backup/restore.sh janus 1a2b3c4d --from pcloud
sudo /opt/axis2/backup/restore.sh config                      # /etc/axis2's settings, into a folder to copy from
```

A restore asks first. It then stops the module, moves its current data aside to `/var/lib/axis2-<module>.before-restore-<date>`, puts the snapshot's data in place and starts the module again. Nothing is deleted: remove the moved-aside folder when you're sure.

On a new server, open the newest key backup first (see Keys, below) and copy its files into `/etc/axis2`, `backup/` included. Then run `deploy/backup/install.sh`, which keeps the restic password and rclone.conf it finds, install each module, and restore each one. To restore everything from pCloud with no server at all: `restic -r rclone:pcloud:axis2-restic restore latest --target <folder>`, with rclone set up as in step 1.

### Keys

The keys and passwords in `/etc/axis2` are every file there that only root can read: `janus.key`, Valhalla's API keys, PayPal's secret, the mail passwords, and the backup's own `restic.password` and `rclone.conf`. They are backed up apart, by hand, under a passphrase you type each time. The server never stores it, so a key backup in pCloud is useless to anyone without it.

```bash
sudo /opt/axis2/backup/keys.sh save        # asks for the passphrase twice, then uploads to pCloud
sudo /opt/axis2/backup/keys.sh list        # the key backups in pCloud, newest first
sudo /opt/axis2/backup/keys.sh restore     # opens the newest into /root/axis2-keys-restore-<date>
```

- **Each save** is one new file in pCloud, `axis2-keys/axis2-keys-<YYYY-MM-DD-HHMM>.tar.gpg`. It is a tar archive encrypted with AES-256 (OpenPGP, `gpg --symmetric`), checked before it is uploaded. Old ones are never replaced or deleted.
- **The passphrase:** 12 characters or more. Keep it in KeePassXC on your computer and on paper, never in Janus (Janus needs these very keys). It is the one thing that can't be recovered: without it, the key backups are lost.
- **The reminder:** the nightly backup compares the keys with the last key backup. When one is new, changed or gone, or there is no key backup yet, its alert mail says so and names them. Save again then.
- **Restoring** never writes `/etc/axis2`. The files go into a new root-only folder, and you copy back what you need (`sudo cp -p …/janus.key /etc/axis2/`, then restart that module). Remove the folder afterwards: it holds every key, unencrypted.
- **With no server at all:** download the file from pCloud's web page and open it with gpg (Gpg4win on Windows): `gpg -d axis2-keys-….tar.gpg | tar -x`. `backup/restic.password` and `backup/rclone.conf` in it then open the nightly backups too.
