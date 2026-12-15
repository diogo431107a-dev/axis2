# Janus

A password manager in the style of KeePass: a tree of groups, entries with a username, password, URL and notes, a recycle bin, and TOTP codes for two-factor sign-in. Each signed-in user has one vault. Janus has no login of its own: it uses the sessions of [Heimdall 2](../heimdall2/README.md), and whoever is signed in there sees their own vault and nobody else's. It is in the **Tier 1** plan: Heimdall 2 lets in only users on Tier 1 or above.

| Layer    | Technology                                                                   |
| -------- | ---------------------------------------------------------------------------- |
| Frontend | React 19, Vite 8, Tailwind CSS 4, jsQR (QR codes)                            |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`, AES-256-GCM at rest |
| Database | `/var/lib/axis2-janus/janus.db` on a server, `data/janus.db` in development  |
| Key      | `/etc/axis2/janus.key` on a server, `data/janus.key` in development          |
| Sign-in  | Heimdall 2, through `@axis2/heimdall2-client`                                |

```
shared/
  protocol.ts        API types and limits: the wire format, used by the server and the page
  totp.ts            TOTP codes (RFC 6238), otpauth:// links, base32; used by both sides
server/
  index.ts           routes, /healthz, removed users' vaults, recycle-bin purge, graceful shutdown
  keys.ts            loads the encryption key
  seal.ts            encrypts and decrypts what is stored
  db.ts              SQLite schema and migrations (PRAGMA user_version)
  vault.ts           the only place vaults are read and written
web/
  vault/             groups, the entry list, an entry, the editor, Your data
  totp/              codes on screen, the TOTP setup dialog, reading QR codes
  generator/         passwords and passphrases (with the EFF's word list)
deploy/
  janus.service      systemd unit (sandboxed, with the key as a credential)
  janus.caddy        Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Encryption.** Everything people type (titles, usernames, passwords, URLs, notes, group names and TOTP secrets) is stored encrypted with AES-256-GCM under one key. Only ids, owners, links between rows and times are plain. Each value is bound to its user and row, so a value copied to another row, or another user's row, can't be opened there. The key is kept outside the database: on a server, systemd hands `/etc/axis2/janus.key` to the service as a credential that only the service can read.

**What that protects, and what it doesn't.** A copy of `janus.db` alone, such as a stolen backup, reveals nothing. But the server holds the key, so it can read every vault:

- Anyone with root on the server can read the key, and with it every password.
- Anyone who has a Heimdall 2 session (or a Heimdall 2 password) can open that user's vault. There is no separate master password.
- **Losing the key loses every vault.** Back it up once, apart from the server (see below).

**The page never holds more than it needs.** The vault list has no passwords, notes or TOTP secrets. An entry's password and notes are fetched when it is opened. TOTP codes are made on the server, so after setup a secret only leaves it when you ask for the setup link explicitly ("Show setup link", to move a TOTP to another app). The page stops asking for codes while its tab is hidden, so a forgotten tab doesn't keep the Heimdall 2 session alive.

**Saving.** Each entry has a revision number. If an entry changed in another tab or on another device after you started editing it, saving says so. You can then save your changes over it (only the fields you changed replace the others) or discard yours.

**Deleting.** Entries go to the recycle bin first, and are deleted for good after 30 days (at start-up and daily) or when deleted from the bin. Only an empty group can be deleted.

**Signing out.** If the session ends while someone is editing, a banner asks them to sign in again in a new tab; the changes wait. If a different user signs in (in another tab), the page starts over with that user's vault: every request names the user the page belongs to, and the API refuses it (409) if someone else is signed in.

## Using it

**TOTP.** In an entry's editor, "Set up TOTP" takes the code setup from a site in any of these forms:

- its `otpauth://` link, or the secret key it shows (base32, like `JBSW Y3DP EHPK 3PXP`);
- a screenshot of its QR code, pasted with Ctrl+V;
- an image file of the QR code;
- the QR code itself, scanned with the camera.

The dialog shows the current code before you save, so you can check it against the site. SHA-1, SHA-256 and SHA-512, 6 to 8 digits and any period are supported. HOTP (counter-based) codes, Steam codes and Google Authenticator's export QR codes are not.

**Generator.** Random passwords (8–64 characters from a–z, A–Z, 0–9 and symbols, optionally without look-alike characters) or passphrases of 3–10 words from the [EFF's long word list](https://www.eff.org/dice) (CC BY 3.0 US, Electronic Frontier Foundation), with the number of bits of randomness shown. It is in the sidebar, and in the editor next to the password.

**Copying** a password, a code or a setup link clears it from the clipboard again after 30 seconds if Janus has the focus then, or else when you come back to Janus. Copying a username or URL doesn't.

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

**Your data…** (sidebar) is the one place to get the vault in and out. **The files are not encrypted:** they hold every password and TOTP secret in plain text, so the dialog asks you to confirm before downloading.

- **Everything, as JSON** downloads the whole vault, recycle bin excluded, as `{ "format": "janus", "version": 2, "exportedAt", "entries": [ … ], "groups": [ … ] }`, described by [`@axis2/data-exchange`](../packages/data-exchange/README.md). `entries` are those at the top level; each group has its `id`, `name`, `entries` and nested `groups`; an entry has its `id`, `title`, `username`, `password`, `url`, `notes` and `totp` (an `otpauth://` link, a bare Base32 secret, or null). Importing such a file makes the vault exactly what it says: groups and entries with one of your ids are overwritten (an entry moves to the group it is in), those without an `id` are added, entries it leaves out go to the recycle bin (one there whose id is in the file comes back), and groups it leaves out are deleted.
- **KeePassXC CSV** downloads the vault as KeePassXC writes its CSV (`Group`, `Title`, `Username`, `Password`, `URL`, `Notes`, `TOTP`, `Icon`, `Last Modified`, `Created`; groups as `Root/Work/Servers`), and imports one: KeePassXC's root group is dropped and its recycle bin skipped. A CSV import only adds: groups are matched by their path of names and made when missing, and an entry identical to one already in its group is skipped, so the same file twice adds nothing.

## Local development

From Axis 2's root, `pnpm dev` starts every module. Open **http://127.0.0.1:5175**, not `localhost`: the cookie is set for the address Heimdall 2 is on. Heimdall 2 learns of Janus from `heimdall2/dev-modules/janus.json`.

`pnpm --filter janus dev` starts only Janus: the frontend on 127.0.0.1:5175 and the API on 127.0.0.1:4007. It still needs Heimdall 2 on 127.0.0.1:4000.

```bash
pnpm --filter janus test    # the server and browser tests (Vitest)
```

On first run Janus makes `data/janus.key` and `data/janus.db`. Both are ignored by git. Deleting the key makes the database unreadable: delete both to start over.

## API

Every endpoint but `/healthz` requires a Heimdall 2 session on Tier 1 or above (`401 { error, loginUrl }` without one). Writes must be `application/json` and come from Janus's own origin (`403` otherwise). Responses are never cached. Errors are `{ error, code? }`.

| Method | Path                      | Description                                                                                                    |
| ------ | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| GET    | /api/me                   | The signed-in user: `{ id, username, name, tier, tierLabel, accountUrl }`                                      |
| GET    | /api/vault                | `{ groups, entries }`: every group, and every entry without its password, notes or TOTP (recycle bin included) |
| POST   | /api/groups               | `{ name, parentId }` → the new group                                                                           |
| PATCH  | /api/groups/:id           | `{ name?, parentId? }`: rename or move (never inside itself)                                                   |
| DELETE | /api/groups/:id           | Delete an empty group (`409 not-empty` otherwise)                                                              |
| POST   | /api/entries              | `{ groupId, title, username, password, url, notes, totp? }` → the new entry                                    |
| GET    | /api/entries/:id          | The whole entry: password, notes, and the TOTP's settings (not its secret)                                     |
| PATCH  | /api/entries/:id          | The fields that change, with `rev` (`409 conflict` if the entry changed since); `totp: null` removes the TOTP  |
| DELETE | /api/entries/:id          | Move to the recycle bin; with `?purge=1`, delete from the bin for good                                         |
| POST   | /api/entries/:id/restore  | Take out of the recycle bin                                                                                    |
| GET    | /api/entries/:id/totp     | `{ code, period, remaining }`: the current code                                                                |
| GET    | /api/entries/:id/totp/uri | `{ uri }`: the TOTP as an `otpauth://` link, secret included                                                   |
| GET    | /api/data                 | Your data: the vault as one JSON file (plain text)                                                             |
| PUT    | /api/data                 | Replace the vault with such a file (`?preview=1`: only count)                                                  |
| GET    | /api/data.csv             | The vault as KeePassXC's CSV (plain text)                                                                      |
| POST   | /api/data.csv             | `{ csv }`: add a KeePassXC CSV's entries (`?preview=1`: only count)                                            |
| GET    | /healthz                  | `ok` while the service runs (not served through Caddy)                                                         |

`totp` in a request is an `otpauth://totp/…` link or a bare base32 secret. The page sends `X-Janus-User: <user id>` with every request; the API answers `409 other-user` if someone else is signed in. The types are in [`shared/protocol.ts`](shared/protocol.ts).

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

Vaults belong to a Heimdall 2 user **id**, so a user can change their username or email and keep their vault. When a user is deleted in Heimdall 2, Janus deletes their vault (recycle bin included) within the hour (it asks Heimdall 2 at start-up and then every hour).
