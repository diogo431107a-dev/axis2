# Janus

A password manager in the style of KeePass: a tree of groups, entries with a username, password, URL, notes and attached files such as SSH keys, a recycle bin, and TOTP codes for two-factor sign-in. Each signed-in user has one vault, and can share groups of it with other users. Janus has no login of its own: it uses the sessions of [Heimdall](../heimdall/README.md), and whoever is signed in there sees their own vault and the groups others share with them, nothing else. It is in the **Tier 1** plan: Heimdall lets in only users on Tier 1 or above.

| Layer    | Technology                                                                   |
| -------- | ---------------------------------------------------------------------------- |
| Frontend | React 19, Vite 8, Tailwind CSS 4, jsQR (QR codes)                            |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`, AES-256-GCM at rest |
| Database | `/var/lib/axis2-janus/janus.db` on a server, `data/janus.db` in development  |
| Key      | `/etc/axis2/janus.key` on a server, `data/janus.key` in development          |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                   |

```
shared/
  protocol.ts        API types and limits: the wire format, used by the server and the page
  totp.ts            TOTP codes (RFC 6238), otpauth:// links, base32; used by both sides
server/
  index.ts           routes, /healthz, removed users' vaults, recycle-bin purge, graceful shutdown
  keys.ts            loads the encryption key
  seal.ts            encrypts and decrypts what is stored
  db.ts              SQLite schema and migrations (PRAGMA user_version)
  vault.ts           the only place vaults are read and written, and where it is decided who may
  attachments.ts     files attached to entries, and their limits
  sshkey.ts          recognises SSH keys: type, fingerprint, public key
  strength.ts        how easily a password is guessed (zxcvbn)
web/
  vault/             groups, sharing, the entry list, Security, an entry, the editor, Your data
  totp/              codes on screen, the TOTP setup dialog, reading QR codes
  generator/         passwords and passphrases (with the EFF's word list)
deploy/
  janus.service      systemd unit (sandboxed, with the key as a credential)
  janus.caddy        Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Encryption.** Everything people type (titles, usernames, passwords, URLs, notes, group names and TOTP secrets) and every attached file, name and contents, is stored encrypted with AES-256-GCM under one key. Only ids, owners, links between rows and times are plain, and the size of an attachment can be seen. Each value is bound to its user and row, so a value copied to another row, or another user's row, can't be opened there. A shared entry is not copied or encrypted again: it stays its owner's, and the server opens it for the people who may see it. The key is kept outside the database: on a server, systemd hands `/etc/axis2/janus.key` to the service as a credential that only the service can read.

**What that protects, and what it doesn't.** A copy of `janus.db` alone, such as a stolen backup, reveals nothing. But the server holds the key, so it can read every vault:

- Anyone with root on the server can read the key, and with it every password.
- Anyone who has a Heimdall session (or a Heimdall password) can open that user's vault, and every group shared with that user. There is no separate master password.
- **Losing the key loses every vault.** Back it up once, apart from the server (see below).

**The page never holds more than it needs.** The vault list has no passwords, notes, TOTP secrets or attachments. An entry's password and notes are fetched when it is opened, an attachment's contents only when you download or copy it. TOTP codes are made on the server, so after setup a secret only leaves it when you ask for the setup link explicitly ("Show setup link", to move a TOTP to another app). The page stops asking for codes while its tab is hidden, so a forgotten tab doesn't keep the Heimdall session alive.

**Saving.** Each entry has a revision number. If an entry changed in another tab, on another device, or by someone it is shared with after you started editing it, saving says so. You can then save your changes over it (only the fields you changed replace the others) or discard yours.

**Copying and moving.** Dragging an entry from the list onto a group asks whether to copy or move it there; **Copy to…** in an entry copies too, for phones and the keyboard. The server makes the copy, with the TOTP and attachments, sealed for the owner of the group it goes to, and it counts against their limits. That is how something of yours gets into a group shared with you, or out of one. Moving stays within one person's vault. Whoever may only read an entry gets a copy without its TOTP, whose secret they aren't given. The two entries then change apart.

**Security.** The **Security** view lists the user's own entries (without the recycle bin) whose passwords need changing, and an entry says so under its password.

- **Critical** and **Weak** come from [zxcvbn](https://github.com/zxcvbn-ts/zxcvbn), which estimates how many guesses a password takes: under a million is critical, under 10,000 million weak. It knows common passwords, names and words in English and Portuguese, dates, repeats and keyboard patterns, and is told the entry's username, title and site. A generated password passes.
- **Reused** is the same password in more than one account. Entries with the same username and site are one account, so a copy in a shared group doesn't count.
- The server does it, so the page still gets no passwords, only which entries and why. Nothing goes to any other service. Ratings are kept in memory until the entry changes or the service restarts. The word lists take some 50 MB of memory from the first time anyone opens Janus after a restart.

**Deleting.** Entries go to the recycle bin first, and are deleted for good after 30 days (at start-up and daily) or when deleted from the bin. Only an empty group can be deleted.

**Sharing.** Select a group of yours and press **Share** under the list of groups. You can share it with up to 50 people, each **Read only** or **Read & write**. That shares everything in it, subgroups included, now and later; an entry is never shared on its own.

- **Who:** you type the person's exact username or email address. Janus asks Heimdall for that one account (`findUser`); there is no list or search of the people who have accounts. The group keeps their Heimdall id.
- **At once:** the group appears in their sidebar under **Shared with me**, with nothing to accept. Search finds its entries, marked with whose they are; **All entries** and the recycle bin stay their own. Someone whose plan doesn't include Janus can be added; the dialog says so, and they see it once their plan includes it.
- **Read only** shows entries whole: passwords, notes, attachments (private keys too) and the current TOTP codes. It doesn't give the TOTP setup link, whose secret would make codes for ever.
- **Read & write** also gives the setup link, and lets them add, change and move entries, send them to the owner's recycle bin (and undo that), and make, rename, move and delete subgroups. What they add is the owner's and counts against the owner's limits. Nothing moves between two people's vaults, but an entry can be copied (below).
- **The owner's alone:** renaming, moving, deleting and sharing the shared group itself (and any subgroup shared on its own), the recycle bin, and removing attachments, because a removed one is gone for good.
- **Groups in groups:** where a group and one inside it are both shared with someone, the better permission counts. They don't see which group of the owner's a shared one is in.
- **Ending it:** the owner takes someone off the list, or they leave with the ✕ beside the group; a deleted group takes its shares with it, and a user deleted in Heimdall drops out of every share within the hour. It works at once, but they may have kept what they saw: change the passwords that matter.
- **Your data** holds only your own vault, without the people it is shared with. Importing it keeps the shares of the groups that stay.

The page loads the vault again whenever you come back to its tab, which is when other people's changes appear.

**Signing out.** If the session ends while someone is editing, a banner asks them to sign in again in a new tab; the changes wait. If a different user signs in (in another tab), the page starts over with that user's vault: every request names the user the page belongs to, and the API refuses it (409) if someone else is signed in.

## Using it

**TOTP.** In an entry's editor, "Set up TOTP" takes the code setup from a site in any of these forms:

- its `otpauth://` link, or the secret key it shows (base32, like `JBSW Y3DP EHPK 3PXP`);
- a screenshot of its QR code, pasted with Ctrl+V;
- an image file of the QR code;
- the QR code itself, scanned with the camera.

The dialog shows the current code before you save, so you can check it against the site. SHA-1, SHA-256 and SHA-512, 6 to 8 digits and any period are supported. HOTP (counter-based) codes, Steam codes and Google Authenticator's export QR codes are not.

**Attachments.** "Attach files…" in an entry's editor takes any file, and "Paste a key" keeps pasted text as a file (with the line ending at the end that `ssh` needs). They are saved, and removed for good, when the entry is. Files come back byte for byte, always as a download. The limits are 1 MB a file, 20 files and 5 MB an entry, and 20 MB a user, recycle bin included (`LIMITS` in `shared/protocol.ts`; they are set so that an entry fits in one request and a vault in one import).

**SSH keys** among the attachments are recognised: the entry shows the key's type, its fingerprint (as `ssh-keygen -l` does) and whether it has a passphrase, and copies its public key or, for text formats, the private key.

| Format                                          | Without a passphrase | With a passphrase    |
| ----------------------------------------------- | -------------------- | -------------------- |
| OpenSSH (`-----BEGIN OPENSSH PRIVATE KEY-----`) | everything           | everything           |
| PuTTY `.ppk`, versions 2 and 3                  | everything           | everything           |
| PEM (PKCS#1, PKCS#8, SEC1)                      | everything           | only that it has one |
| DER, the same in binary                         | everything           | kept as a plain file |
| `.p12`/`.pfx`, certificates, anything else      | kept as a plain file | kept as a plain file |

The passphrase goes in the entry's password. After downloading a private key, `chmod 600` it, or `ssh` refuses to use it. Don't keep the **only** copy of the key that gets you into this server in Janus: you would need it just when Janus is down.

**Generator.** Random passwords (8–64 characters from a–z, A–Z, 0–9 and symbols, optionally without look-alike characters) or passphrases of 3–20 words from the [EFF's long word list](https://www.eff.org/dice) (CC BY 3.0 US, Electronic Frontier Foundation), with the number of bits of randomness shown. It is in the sidebar, and in the editor next to the password.

**Copying** a password, a code or a setup link clears it from the clipboard again after 90 seconds if Janus has the focus then, or else when you come back to Janus. So does copying a private key. Copying a username, a URL or a public key doesn't.

| Keys                      | Action                                           |
| ------------------------- | ------------------------------------------------ |
| / or Ctrl+F               | Search all entries (title, username, URL, group) |
| ↑ / ↓                     | Previous / next entry (from the search box too)  |
| N                         | New entry (in the group shown)                   |
| E or Enter                | Edit the entry                                   |
| Ctrl+S / Esc              | Save / cancel, in the editor                     |
| Ctrl+B                    | Copy the username                                |
| Ctrl+C (nothing selected) | Copy the password                                |
| T                         | Copy the TOTP code                               |
| Ctrl+U                    | Open the URL                                     |
| Delete                    | Move the entry to the recycle bin                |

KeePass uses Ctrl+N, Ctrl+E and Ctrl+T, but browsers keep those for their own windows and tabs, so Janus uses N, E and T.

**Your data…** (sidebar) is the one place to get the vault in and out. **The files are not encrypted:** they hold every password, TOTP secret and attached key in plain text, so the dialog asks you to confirm before downloading.

- **Everything, as JSON** downloads the whole vault, recycle bin excluded, as `{ "format": "janus", "version": 2, "exportedAt", "entries": [ … ], "groups": [ … ] }`, described by [`@axis2/data-exchange`](../packages/data-exchange/README.md). `entries` are those at the top level; each group has its `id`, `name`, `entries` and nested `groups`; an entry has its `id`, `title`, `username`, `password`, `url`, `notes`, `totp` (an `otpauth://` link, a bare Base32 secret, or null) and `attachments`, each with its `id`, `name`, `size` and contents (`data`, in base64). Importing such a file makes the vault exactly what it says: groups and entries with one of your ids are overwritten (an entry moves to the group it is in), those without an `id` are added, entries it leaves out go to the recycle bin (one there whose id is in the file comes back), and groups it leaves out are deleted. Attachments follow the same rule, and one left out of its entry's list is deleted for good; but an entry with no `attachments` at all keeps those it has, and so does an attachment with no `data` keep its contents. The other modules offer attachments as a separate zip instead; Janus doesn't, because the server would keep your private keys unencrypted on its disk for as long as it keeps the zip.
- **KeePassXC CSV** downloads the vault as KeePassXC writes its CSV (`Group`, `Title`, `Username`, `Password`, `URL`, `Notes`, `TOTP`, `Icon`, `Last Modified`, `Created`; groups as `Root/Work/Servers`), and imports one: KeePassXC's root group is dropped and its recycle bin skipped. A CSV import only adds: groups are matched by their path of names and made when missing, and an entry identical to one already in its group is skipped, so the same file twice adds nothing. A CSV can't hold attachments: the download leaves them out.

## Local development

From Axis 2's root, `pnpm dev` starts every module. Open **http://127.0.0.1:5175**, not `localhost`: the cookie is set for the address Heimdall is on. Heimdall learns of Janus from `heimdall/dev-modules/janus.json`.

`pnpm --filter janus dev` starts only Janus: the frontend on 127.0.0.1:5175 and the API on 127.0.0.1:4007. It still needs Heimdall on 127.0.0.1:4000.

```bash
pnpm --filter janus test    # the server and browser tests (Vitest)
```

On first run Janus makes `data/janus.key` and `data/janus.db`. Both are ignored by git. Deleting the key makes the database unreadable: delete both to start over.

## API

Every endpoint but `/healthz` requires a Heimdall session on Tier 1 or above (`401 { error, loginUrl }` without one). Writes must be `application/json` and come from Janus's own origin (`403` otherwise). Responses are never cached. Errors are `{ error, code? }`.

| Method | Path                                 | Description                                                                                                                                                                                                                   |
| ------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /api/me                              | The signed-in user: `{ id, username, name, tier, tierLabel, accountUrl }`                                                                                                                                                     |
| GET    | /api/vault                           | `{ groups, entries }`: your groups and those shared with you, and their entries without password, notes, TOTP or attachments (your recycle bin included). Each has its `owner` and your `role`: `owner`, `editor` or `viewer` |
| GET    | /api/security                        | `{ checked, entries: [{ id, strength, reuse }] }`: your entries with a `critical` or `weak` password (else null), or one that others have too (`reuse`: the same number on each)                                              |
| POST   | /api/groups                          | `{ name, parentId }` → the new group                                                                                                                                                                                          |
| PATCH  | /api/groups/:id                      | `{ name?, parentId? }`: rename or move (never inside itself)                                                                                                                                                                  |
| DELETE | /api/groups/:id                      | Delete an empty group (`409 not-empty` otherwise)                                                                                                                                                                             |
| GET    | /api/groups/:id/shares               | Who the group is shared with: `[{ id, permission, person }]` (owner only)                                                                                                                                                     |
| POST   | /api/groups/:id/shares               | `{ q, permission }`: share with the account whose username or email is exactly `q`, to `read` or `write` → `{ shares, added: { id, username, name, allowed } }`; `404` when there is none                                     |
| PUT    | /api/groups/:id/shares/:person       | `{ permission }` for someone it is already shared with                                                                                                                                                                        |
| DELETE | /api/groups/:id/shares/:person       | Stop sharing with them (owner); `me` takes it off your own list                                                                                                                                                               |
| POST   | /api/entries                         | `{ groupId, title, username, password, url, notes, totp?, attachments? }` → the new entry                                                                                                                                     |
| GET    | /api/entries/:id                     | The whole entry: password, notes, the TOTP's settings (not its secret), and its files without their contents                                                                                                                  |
| PATCH  | /api/entries/:id                     | The fields that change, with `rev` (`409 conflict` if the entry changed since); `totp: null` removes the TOTP                                                                                                                 |
| POST   | /api/entries/:id/copy                | `{ groupId }`: copy it to a group, or with null to the top level of your own vault → the copy, as the vault lists it                                                                                                          |
| DELETE | /api/entries/:id                     | Move to the recycle bin; with `?purge=1`, delete from the bin for good                                                                                                                                                        |
| POST   | /api/entries/:id/restore             | Take out of the recycle bin                                                                                                                                                                                                   |
| GET    | /api/entries/:id/totp                | `{ code, period, remaining }`: the current code                                                                                                                                                                               |
| GET    | /api/entries/:id/totp/uri            | `{ uri }`: the TOTP as an `otpauth://` link, secret included                                                                                                                                                                  |
| GET    | /api/entries/:id/attachments/:fileId | An attached file, as a download                                                                                                                                                                                               |
| GET    | /api/data                            | Your data: the vault as one JSON file (plain text)                                                                                                                                                                            |
| PUT    | /api/data                            | Replace the vault with such a file (`?preview=1`: only count)                                                                                                                                                                 |
| GET    | /api/data.csv                        | The vault as KeePassXC's CSV (plain text)                                                                                                                                                                                     |
| POST   | /api/data.csv                        | `{ csv }`: add a KeePassXC CSV's entries (`?preview=1`: only count)                                                                                                                                                           |
| GET    | /healthz                             | `ok` while the service runs (not served through Caddy)                                                                                                                                                                        |

`totp` in a request is an `otpauth://totp/…` link or a bare base32 secret. `attachments` is `{ add?: [{ name, data }], remove?: [id] }`, with `data` in base64; the changes are made together with the entry's others. What isn't there, or isn't shared with you, answers `404`; what is shared with you but takes more than you may do, `403 forbidden`. The page sends `X-Janus-User: <user id>` with every request; the API answers `409 other-user` if someone else is signed in. The types are in [`shared/protocol.ts`](shared/protocol.ts).

## Installing and data

```bash
sudo bash deploy/install.sh janus localhost           # WSL: https://localhost:9450
sudo bash deploy/install.sh janus gansoazul.com.br    # https://janus.gansoazul.com.br
```

With a real domain, `janus.<domain>` needs a DNS record first, unless there is a wildcard.

**The key.** The first install makes `/etc/axis2/janus.key` (32 random bytes, root-only) and says so. Later installs never replace it. **Copy it somewhere safe, apart from the server, right away**, e.g. into a password manager on another machine or onto a USB stick kept offline:

```bash
sudo cat /etc/axis2/janus.key
```

Without the key, `janus.db` can't be read by anyone, you included. The service refuses to start if the key is missing, or isn't the one the database was made with, and says which in `journalctl -u axis2-janus`. To move Janus to a new server, restore the key to `/etc/axis2/janus.key` (`sudo install -m 600 -o root -g root janus.key /etc/axis2/`) **before** its first install there.

**The database.** All users' vaults are in one file, `/var/lib/axis2-janus/janus.db` (one file: no write-ahead log). Back it up regularly, with the service stopped, and keep the copies where only you can read them:

```bash
sudo systemctl stop axis2-janus
sudo install -m 600 -o "$USER" /var/lib/axis2-janus/janus.db ~/janus-backup-$(date +%Y%m%d).db
sudo systemctl start axis2-janus
```

Keep database backups and the key apart: together they open every vault.

Vaults and shares belong to a Heimdall user **id**, so a user can change their username or email and keep their vault. When a user is deleted in Heimdall, Janus deletes their vault (recycle bin included) within the hour (it asks Heimdall at start-up and then every hour).
