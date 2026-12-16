# Valgrind changelog

## Unreleased

- **Valgrind is new.** A turn-based 3D RPG: four heroes (a knight, a sorceress, a cleric and a rogue) walk a ring road, open the coffers the old watch left, fight what climbs out of the hollows, and face the Ashen Wyrm behind the gate. It is the Embergate pilot you played as a Claude artifact, renamed and with the same rules, now in Axis 2 for Tier 2 and up. Sign in through Heimdall as in every module.
- **Every run can be replayed.** A run is its seed and the moves you made: **Replay Seed** plays the same road again, and **Copy run JSON** copies the run so it can be checked later. Runs stay in your browser for now; nothing about them is kept on the server.
- **Nothing loads from other sites.** The pilot fetched its 3D library from a public CDN; Valgrind carries its own copy.
- **It starts when you open it.** The little service that checks who is signed in runs only for a quarter of an hour after a visit, and the game itself is served by Caddy, so Valgrind takes no memory while nobody plays. Nothing to do by hand: the installer sets it up. Valgrind needs its DNS record, `valgrind.gansoazul.com.br`, like every module.
