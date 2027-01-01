# Valgrind changelog

## 0.0.4 — 2027-01-01

- **Nothing shows before you sign in.** On a slow connection, Valgrind's title screen appeared for a moment before the sign-in page. Now there is only "Opening the gate…" until Heimdall answers.

## 0.0.2 — 2026-12-16

- **Valgrind is new.** A turn-based 3D RPG: four heroes (a knight, a sorceress, a cleric and a rogue) walk a ring road, open the coffers the old watch left, fight what climbs out of the hollows, and face the Ashen Wyrm behind the gate. It is the Embergate pilot you played as a Claude artifact, renamed and with the same rules, now in Axis 2 for Tier 2 and up. Sign in through Heimdall as in every module.
- **Every run can be replayed.** A run is its seed and the moves you made: **Replay Seed** plays the same road again, and **Copy run JSON** copies the run so it can be checked later. Runs stay in your browser for now; nothing about them is kept on the server.
- **Nothing loads from other sites.** The pilot fetched its 3D library from a public CDN; Valgrind carries its own copy.
- **It starts when you open it.** The little service that checks who is signed in runs only for a quarter of an hour after a visit, and the game itself is served by Caddy, so Valgrind takes no memory while nobody plays. The installer sets it up.
- **By hand**, once, before installing: a DNS record for `valgrind.gansoazul.com.br`, pointing at the server like the other modules' (without it, Caddy can't get its certificate).
