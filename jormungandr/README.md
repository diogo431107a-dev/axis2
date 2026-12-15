# Jörmungandr

A card battler. Summon cards, grow them with stars and evolutions, put five in a team and send it against a rival. It is in **Tier 2** and up.

Jörmungandr is the first module that **starts on demand**: it isn't running until someone opens it, and it stops again after an hour without visits, so it takes no memory while nobody plays.

Jörmungandr, the world serpent, lies coiled around Midgard with its tail in its mouth, asleep until it is woken.

| Layer    | Technology                                                                                    |
| -------- | --------------------------------------------------------------------------------------------- |
| Frontend | Plain TypeScript and CSS on Vite 8 (the game as it was written, split into files)             |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                                       |
| Database | `/var/lib/axis2-jormungandr/jormungandr.db` on a server, `data/jormungandr.db` in development |
| Pictures | `/var/lib/axis2-jormungandr/art/` on a server, `data/art/` in development; never in this repo |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                                    |
| Start    | systemd socket activation: `axis2-jormungandr.socket` holds the port and starts the service   |

```
shared/
  rules.ts        cards: rarities, roles, skills, stats by stars and evolution, reading a card's definition
  save.ts         a player's game: its shape, a fresh one, and reading one strictly (saves and imports)
  play.ts         the game's moves: summons and pity, feeding, evolving, the rival's hand, battles, rewards
server/
  starter.ts      the 27 cards the game came with, put in the catalogue on the first start
  store.ts        cards, pictures and saves; Your data; forgetting deleted users
  app.ts          routes, /healthz
  idle.ts         listening on the socket systemd hands over, and stopping when idle
  index.ts        start-up
  db.ts           SQLite schema and migrations (PRAGMA user_version)
web/
  main.ts         start-up: who is signed in, the cards, the saved game
  game.ts         every view: table, summon, collection, team, battle, album, shop
  cards.ts        drawing a card: its picture, or the drawn silhouette when it has none
  dialogs.ts      About, Your data, and the admin's picture panel
  net.ts          the API, and keeping the game saved
  icons.ts        Tabler icons
deploy/
  axis2-jormungandr.socket   holds 127.0.0.1:<port> and starts the service at the first visit
  axis2-jormungandr.service  systemd unit (sandboxed), started only by the socket or the timer
  axis2-jormungandr.timer    wakes it once a day, to forget users deleted in Heimdall
  axis2-jormungandr.caddy    Caddy site: /api to the socket, everything else from dist/web
```

## How it works

**The game.** The rules are the original game's, unchanged: six rarities with their pull rates, a pity counter that guarantees an SSR or better within 30 premium pulls, stars by feeding other cards (up to 9★), evolutions by merging copies (up to +4, with a new picture at +1 and +2), and battles of five against five in which every skill flips a coin. The rules live in `shared/` and are tested there.

**Saving.** The whole game (purse, cards, team, showcase, album and counts) is one save on the server, so it is the same on every device. The page saves a second after each change, and when the tab is hidden or closed. Each save names the revision it started from: if another tab or device saved in between, the server refuses it (`409`) and the page reloads with the newer game, saying so. A new player starts with the original starter purse and cards; nothing was carried over from the version that ran as a Claude artifact.

**Cards and pictures.** The catalogue of cards is in the database, not the code. On the first start it gets the 27 cards the game came with. Each card has up to three pictures: base, +1 and +2. A stage without one shows the stage below; a card without any is drawn as a silhouette in its rarity's colours, as in the original game. Pictures are uploaded by an **admin** (Heimdall's Admin plan) from the zoom in the album, where admins see every card; they are JPEG, PNG or WebP, up to 20 MB, and served with a long cache that a new picture breaks. The page asks for the catalogue again at most once a minute, when it comes back into view, so a new picture appears in an open game without a reload. A later stage (the card studio) adds prompts for each picture and makes them on CivitAI.

**Starting and stopping.** The installer enables `axis2-jormungandr.socket`, not the service. systemd listens on the port; the first visit starts the service, which takes the socket over and answers. After `IDLE_MINUTES` (60) without a request or an open connection, the service exits and systemd listens again. The page never polls on a timer, so an open tab doesn't keep it awake. The first visit after a pause takes a moment longer.

**Owners.** A save belongs to Heimdall's **id** for its user, never the username or email.

**Deleted users.** While it runs, Jörmungandr asks Heimdall which users were deleted (at start-up and every hour) and deletes their saves for good. Since it can sleep for days, `axis2-jormungandr.timer` also starts it once a day at about 04:47, which does that check; it then stops after its idle hour.

## Development

```bash
pnpm --filter heimdall dev       # Heimdall on http://127.0.0.1:4000
pnpm --filter jormungandr dev    # Jörmungandr at http://127.0.0.1:5191, the API on 127.0.0.1:4018
```

Jörmungandr needs Heimdall running to sign in, and Heimdall learns of it from `heimdall/dev-modules/jormungandr.json`. Open it at `127.0.0.1`, not `localhost`. In development it listens on its port like any module and never stops by itself; socket activation only happens under systemd. Data and pictures go in `data/`.

`pnpm --filter jormungandr test` runs the rules, and the API against a stand-in Heimdall.

## Configuration

Nothing by hand: the installer sets up the socket, the service and the timer. `IDLE_MINUTES` in the service sets how long it waits before stopping (`0` never stops).

## API

Every endpoint requires a Heimdall session on a plan that includes Jörmungandr (`401 { error, loginUrl }` otherwise). Writes must be `application/json` and come from Jörmungandr's own origin (`403` otherwise).

| Method | Path                  | Description                                                                          |
| ------ | --------------------- | ------------------------------------------------------------------------------------ |
| GET    | /api/me               | `{ id, username, name, tier, tierLabel, accountUrl, admin }`                         |
| GET    | /api/cards            | `{ version, cards }`: the catalogue, with the address of each picture                |
| GET    | /api/art/:card/:stage | A card's picture for stage 0, 1 or 2 (`404` when it has none)                        |
| PUT    | /api/art/:card/:stage | Admins: give it a picture, `{ image }` in base64 (`403` for anyone else)             |
| DELETE | /api/art/:card/:stage | Admins: remove it; the card falls back to the stage below, or its drawing            |
| GET    | /api/save             | `{ revision, game }`, or `404` before the first save                                 |
| PUT    | /api/save             | `{ baseRevision, game }`: save (`409 { current }` when another save came in between) |
| GET    | /api/data             | Your data: your game as one JSON file                                                |
| PUT    | /api/data             | Replace your game with such a file (`?preview=1`: only count)                        |
| GET    | /healthz              | `ok` while the service runs                                                          |
