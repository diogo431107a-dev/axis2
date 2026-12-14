# Changelog

What changed in Valhalla 2, newest first. Each version is tagged in git as `valhalla2-v<version>`. How versions are numbered and released is in [CLAUDE.md](../CLAUDE.md#versions-and-changelogs).

## 0.0.2 — 2026-12-14

- **Valhalla 2 joins Axis 2.** It is Valhalla 2 from Axis 1 (0.0.71), the same companions. Users sign in with their Heimdall 2 account, and it is in the **Tier 3** plan, the only module there: every message costs the server's API keys. It starts with no companions. Valhalla 2 in Axis 1 is switched off when this one is installed.
- **Your plan** is shown next to your name, under the list of companions.
- **Deleted users** are forgotten within the hour: their companions, chats, memory and pictures are deleted.
- **The API keys** are now in `/etc/axis2/valhalla2-anthropic.key`, `-civitai.key`, `-xai.key`, `-openai.key` and `-speech.key`. The Claude and OpenAI libraries stay at the versions Axis 1 runs.
- **By hand**, before the first install: put the five key files in `/etc/axis2` (copies of Axis 1's will do: `sudo install -m 600 -o root -g root /etc/axis-suite/valhalla2-*.key /etc/axis2/`), then switch off Valhalla 2 in Axis 1, because both answer at `valhalla2.gansoazul.com.br`: `sudo systemctl disable --now valhalla2`, then rename `/etc/caddy/sites.d/valhalla2.caddy` to `valhalla2.caddy.disabled`.
