# Valgrind

A turn-based 3D RPG. Four heroes walk the ring road around an arena, open the coffers buried along it, put down the bands that ambush them in the hollows, and once the ring is clear pass the gate to face the Ashen Wyrm. It is in **Tier 2** and up.

Valgrind is the gate before Valhalla: old and holy, and few know how it is locked.

It began as a pilot called Embergate, played as a Claude artifact. The rules are the pilot's, unchanged; the name and the engine's version string are new.

| Layer    | Technology                                                                                    |
| -------- | --------------------------------------------------------------------------------------------- |
| Frontend | The pilot's page and script as they were (plain JavaScript), three.js 0.160 bundled by Vite 8 |
| Engine   | `shared/engine.js`: deterministic, headless, no dependencies; the same file runs in Node      |
| Backend  | `node:http`, only to ask Heimdall who is signed in; no database                               |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                                    |
| Start    | systemd socket activation: `axis2-valgrind.socket` holds the port and starts the service      |

```
shared/
  engine.js       the rules: heroes, monsters, waves, the ring road, turns, damage, scoring, replay
  engine.test.ts  same seed and moves give the same run; verifyRun catches forged runs and claims
server/
  app.ts          /healthz and /api/me
  idle.ts         listening on the socket systemd hands over, and stopping when idle (from Jörmungandr)
  index.ts        start-up
web/
  main.ts         start-up: Heimdall's sign-in, then the game
  game.js         the 3D scene, the screens and the controls (the pilot's script)
index.html        the screens and their styles
deploy/
  axis2-valgrind.socket   holds 127.0.0.1:<port> and starts the service at the first visit
  axis2-valgrind.service  systemd unit (sandboxed, MemoryMax=256M), started only by the socket
  axis2-valgrind.caddy    Caddy site: /api to the socket, everything else from dist/web
```

## How it works

**The game** runs entirely in the browser. `web/game.js` draws the arena with three.js and turns the engine's events into animation; `shared/engine.js` decides everything that happens. The engine uses no `Math.random`, no `Date` and no floating-point function whose result may differ between JavaScript engines, so a run is fully described by its **seed** and the **list of commands** the player gave. Replaying them gives the same run, event for event, on any machine.

**Runs and scores.** The end screen shows the seed, the number of commands and the engine's version, and **Copy run JSON** copies `{ v, seed, log, claim }`. `verifyRun` replays such a run and compares its claimed score, wave and turns with the truth; it never trusts the claim. Nothing is sent to the server yet.

**The engine's version** (`ENGINE_VERSION`, now `valgrind-1`) names the rules a run was played on, and `verifyRun` refuses a run from any other version. Change it with every change to the rules or the balance, however small: a run played on old rules must not quietly replay differently under new ones. Each release's `engine.js` stays in git under its tag, so an old run can always be checked against the engine it was played on.

**Sign-in.** The page asks `/api/me` before loading the game. Nobody signed in, or a plan without Valgrind, goes to Heimdall. Valgrind stores nothing about its players, so it has nothing to delete when Heimdall deletes a user, and no **Your data**: there is no data. Both arrive with the leaderboard.

**Starting and stopping.** The installer enables `axis2-valgrind.socket`, not the service. Caddy serves the game's files itself, whether or not the service runs. The page's one question to `/api/me` starts the service, which exits after `IDLE_MINUTES` (15) without a request; systemd then listens again. The first visit after a pause takes a moment longer.

## The leaderboard, later

A leaderboard would make the server check scores: the page sends its run, the server replays it with `verifyRun` and keeps the truth, never the claim. It would live in this module: a SQLite database in `/var/lib/axis2-valgrind`, owned by Heimdall's user **id**, routes under `/api` (Caddy already forwards them), deleted users forgotten through `watchDeletedUsers`, and Your data. The server must then keep every engine version that has stored runs, side by side, and replay each run with its own.

## Development

```bash
pnpm --filter heimdall dev     # Heimdall on http://127.0.0.1:4000
pnpm --filter valgrind dev     # Valgrind at http://127.0.0.1:5192, the API on 127.0.0.1:4019
```

Valgrind needs Heimdall running to sign in, and Heimdall learns of it from `heimdall/dev-modules/valgrind.json`. Open it at `127.0.0.1`, not `localhost`.

`pnpm --filter valgrind test` plays whole runs with a simple bot to check the engine replays exactly and catches forged runs, and runs the API against a stand-in Heimdall.
