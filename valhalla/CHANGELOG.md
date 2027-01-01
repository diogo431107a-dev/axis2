# Changelog

What changed in Valhalla 2, newest first. Each version is tagged in git as `valhalla2-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.14 — 2027-01-01

- A library Valhalla doesn't use directly is up to date, which clears its security warnings.
- **A memory limit.** Valhalla can't use more than 2 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.11 — 2026-12-16

- **Export a chat as a page to keep.** In a chat, **Chat** → **Download as HTML** saves the conversation as one HTML file that opens anywhere, without Valhalla: the companion's newest profile picture and name at the top, the chat day by day, and each picture after its message with its caption (click one to see it full size). The pictures are inside the file. Your turns carry your name from the `<user_persona>` part of the companion's profile, which you can change before downloading.

## 0.0.9 — 2026-12-15

- **No more backups of its own.** Valhalla no longer copies its database every day, and the **Back up now** button and the line about backups are gone from the Memory page. Those copies stayed on the same disk and left the pictures out. Axis 2's nightly backup already keeps everything Valhalla has, on this server and in pCloud (see Backups in the main README). Valhalla deletes its old copies in `/var/lib/axis2-valhalla/backups/` the first time it starts. To take a backup before something risky, such as a memory rebuild: `sudo systemctl start axis2-backup`.

## 0.0.7 — 2026-12-15

- **Dates the suite's way.** When a picture was made, when a memory changed and how long a download stays available read like `2026-12-15 14:30`: year-month-day and a 24-hour clock, whatever language your browser is set to. The companion's profile size counts characters with a comma (`12,345`).

## 0.0.5 — 2026-12-15

- **Valhalla 2 is now just Valhalla,** since Axis 1's Valhalla is gone. It answers at `valhalla.gansoazul.com.br`, and the old `valhalla2.` address leads there. Companions, chats, memory and pictures stay as they are. Files from **Your data** exported before the rename still import. The read-aloud switch starts on again once.
- **By hand**, once: `sudo bash ~/rename-heimdall-valhalla.sh` (see Heimdall's changelog). In development, rename `valhalla/data/valhalla2.db` to `valhalla.db`.
- **Your data.** **Your data**, beside Account under the list, downloads every companion (its settings, chats, memory files, pinned moments, topics left alone and pictures' details) as one JSON file, and imports such a file back in their place, so you can correct it with another tool and bring it back. Before anything changes it shows how much would be added, changed and deleted, and asks you to confirm. Anything the file leaves out is deleted; edited messages keep their old words, as when you edit them in a chat. The pictures can be downloaded as a zip, which the server deletes after 48 hours.

## 0.0.2 — 2026-12-14

- **Valhalla 2 joins Axis 2.** It is Valhalla 2 from Axis 1 (0.0.71), the same companions. Users sign in with their Heimdall 2 account, and it is in the **Tier 3** plan, the only module there: every message costs the server's API keys. It starts with no companions. Valhalla 2 in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name, under the list of companions.
- **Deleted users** are forgotten within the hour: their companions, chats, memory and pictures are deleted.
- **The API keys** are now in `/etc/axis2/valhalla2-anthropic.key`, `-civitai.key`, `-xai.key`, `-openai.key` and `-speech.key`. The Claude and OpenAI libraries stay at the versions Axis 1 runs.
- **By hand**, before the first install: put the five key files in `/etc/axis2` (copies of Axis 1's will do: `sudo install -m 600 -o root -g root /etc/axis-suite/valhalla2-*.key /etc/axis2/`), then switch off Valhalla 2 in Axis 1, because both answer at `valhalla2.gansoazul.com.br`: `sudo systemctl disable --now valhalla2`, then rename `/etc/caddy/sites.d/valhalla2.caddy` to `valhalla2.caddy.disabled`.
