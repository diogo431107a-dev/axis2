# Jörmungandr

A card battler. Summon cards, grow them with stars and evolutions, put five in a team and send it against a rival. It is in **Tier 2** and up. Admins also get the **card studio**, where they make and change the cards and have CivitAI paint their pictures.

Jörmungandr is the first module that **starts on demand**: it isn't running until someone opens it, and it stops again after an hour without visits, so it takes no memory while nobody plays.

Jörmungandr, the world serpent, lies coiled around Midgard with its tail in its mouth, asleep until it is woken.

| Layer    | Technology                                                                                    |
| -------- | --------------------------------------------------------------------------------------------- |
| Frontend | Plain TypeScript and CSS on Vite 8 (the game as it was written, split into files)             |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                                       |
| Database | `/var/lib/axis2-jormungandr/jormungandr.db` on a server, `data/jormungandr.db` in development |
| Pictures | `/var/lib/axis2-jormungandr/art/` on a server, `data/art/` in development; never in this repo |
| Studio   | CivitAI's orchestration API makes the pictures (the client is copied from Valhalla's)         |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                                    |
| Start    | systemd socket activation: `axis2-jormungandr.socket` holds the port and starts the service   |

```
shared/
  rules.ts        cards: rarities, roles, skills, stats by stars and evolution, reading a card's definition
  save.ts         a player's game: its shape, a fresh one, and reading one strictly (saves and imports)
  play.ts         the game's moves: summons and pity, feeding, evolving, the rival's hand, battles, rewards
  studio.ts       the studio's rules: prompts, picture settings, takes, the card-set file
server/
  starter.ts      the 27 cards the game came with, put in the catalogue on the first start
  store.ts        cards, pictures and saves; Your data; forgetting deleted users
  image-size.ts   an uploaded picture's width and height, read from its file
  studio.ts       the card studio: card editing, prompts, takes made in the background, card sets
  civitai.ts      CivitAI: its key, making a picture, its cost, looking a checkpoint up (from Valhalla)
  app.ts          routes, /healthz
  studio-routes.ts  the studio's routes, admins only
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
  studio.ts       the card studio (studio.html), for admins
deploy/
  axis2-jormungandr.socket   holds 127.0.0.1:<port> and starts the service at the first visit
  axis2-jormungandr.service  systemd unit (sandboxed), started only by the socket or the timer
  axis2-jormungandr.timer    wakes it once a day, to forget users deleted in Heimdall
  axis2-jormungandr.caddy    Caddy site: /api to the socket, everything else from dist/web
```

## How it works

**The game.** The rules are the original game's, unchanged: six rarities with their pull rates, a pity counter that guarantees an SSR or better within 30 premium pulls, stars by feeding other cards (up to 9★), evolutions by merging copies (up to +4, with a new picture at +1 and +2), and battles of five against five in which every skill flips a coin. The rules live in `shared/` and are tested there.

**Saving.** The whole game (purse, cards, team, showcase, album and counts) is one save on the server, so it is the same on every device. The page saves a second after each change, and when the tab is hidden or closed. Each save names the revision it started from: if another tab or device saved in between, the server refuses it (`409`) and the page reloads with the newer game, saying so. A new player starts with the original starter purse and cards; nothing was carried over from the version that ran as a Claude artifact.

**Cards and pictures.** The catalogue of cards is in the database, not the code. On the first start it gets the 27 cards the game came with. Each card has up to three pictures: base, +1 and +2. A stage without one shows the stage below; a card without any is drawn as a silhouette in its rarity's colours, as in the original game. Pictures come from the card studio, or are uploaded by an admin from the zoom in the album, where admins see every card; they are JPEG, PNG or WebP, up to 20 MB, an uploaded one in the proportions of 832 × 1216, and served with a long cache that a new picture breaks. The page asks for the catalogue again at most once a minute, when it comes back into view, so a new picture appears in an open game without a reload. A card that is **out of the game** is never pulled or met in battle, but whoever owns it keeps it: cards are never deleted, since players' games name them.

**Admins.** Heimdall says who is one: Jörmungandr asks it on every request (`/whoami`), and only a user whose plan Heimdall reports as `admin` may use the studio or change pictures. The page can't claim it.

**The card studio** (`/studio.html`, linked from the game's menu for admins) lists every card. For each it edits the definition (name, line, rarity, role, attack, gender, kind, lore and up to three skills, with the stats worked out as it is typed), puts it in or takes it out of the game, and holds the prompt of each of its three pictures: a title, a line saying what it shows, the prompt and the negative prompt. **Make a picture** asks CivitAI for one from the saved prompt, on the studio's checkpoint and settings (sampler, steps, CFG, clip skip, size; by default Euler a, 24 steps, CFG 4, clip skip 2, 832 × 1216) with a new random seed. It takes up to a minute; the take appears under the prompt, and **Use** makes it the card's picture for everyone. Each stage keeps its newest 12 takes, in `takes/` beside the database; at most 4 are made at once. **Upload a picture…** adds the admin's own to the same takes, unchanged: a JPEG, PNG or WebP up to 20 MB that the browser can show, 832 × 1216 or another size in the same proportions (a side may be one pixel off, for rounding). The page checks it first and the server checks it again. **What does it cost?** asks CivitAI without making anything. While a take is being made the service doesn't stop for being idle, and one it stopped in the middle of is picked up again at the next start. A new card is in the game at once (drawn as a silhouette if it has no picture), until an admin takes it out.

**Card sets.** The studio downloads every card, with its prompts and the settings, as one JSON file (`"format": "jormungandr-cards"`) and imports such a file, after showing what it would change. Cards and prompts are matched by the card's id: new ones are added (in the game unless the file says `"inGame": false`), the rest changed; a prompt left `null` stays as it is, and nothing is ever deleted. That is how a series written elsewhere, such as the twelve zodiac cards, comes in. Card sets with their prompts stay out of this repository, like the pictures.

**Starting and stopping.** The installer enables `axis2-jormungandr.socket`, not the service. systemd listens on the port; the first visit starts the service, which takes the socket over and answers. After `IDLE_MINUTES` (60) without a request or an open connection, the service exits and systemd listens again. The page never polls on a timer, so an open tab doesn't keep it awake. The first visit after a pause takes a moment longer.

**Owners.** A save belongs to Heimdall's **id** for its user, never the username or email.

**Deleted users.** While it runs, Jörmungandr asks Heimdall which users were deleted (at start-up and every hour) and deletes their saves for good. Since it can sleep for days, `axis2-jormungandr.timer` also starts it once a day at about 04:47, which does that check; it then stops after its idle hour.

## Development

```bash
pnpm --filter heimdall dev       # Heimdall on http://127.0.0.1:4000
pnpm --filter jormungandr dev    # Jörmungandr at http://127.0.0.1:5191, the API on 127.0.0.1:4018
```

Jörmungandr needs Heimdall running to sign in, and Heimdall learns of it from `heimdall/dev-modules/jormungandr.json`. Open it at `127.0.0.1`, not `localhost`. In development it listens on its port like any module and never stops by itself; socket activation only happens under systemd. Data and pictures go in `data/`. For the studio to make pictures, put `CIVITAI_API_KEY=…` in `data/secret.env`, which git ignores.

`pnpm --filter jormungandr test` runs the rules, and the API and the studio against stand-ins for Heimdall and CivitAI.

## Configuration

The installer sets up the socket, the service and the timer. `IDLE_MINUTES` in the service sets how long it waits before stopping (`0` never stops).

**By hand, before the first install of the studio:** the CivitAI API key, one line, root only, in `/etc/axis2/jormungandr-civitai.key`. systemd hands it to the service and refuses to start Jörmungandr while the file is missing, so the installer makes it empty if it isn't there. An empty file is fine: the studio then edits cards and prompts but makes no pictures. The same CivitAI account as Valhalla's works:

```bash
sudo install -m 600 -o root -g root /etc/axis2/valhalla-civitai.key /etc/axis2/jormungandr-civitai.key
```

Or, for an empty one: `sudo install -m 600 -o root -g root /dev/null /etc/axis2/jormungandr-civitai.key`. After changing the key, `sudo systemctl restart axis2-jormungandr` (or wait for it to rest and wake). The key never reaches the browser. Like every root-only file in `/etc/axis2`, it stays out of the nightly backup and goes in the key backup (`keys.sh save`); the cards, prompts, pictures and takes are in the nightly backup.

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

The studio's endpoints answer admins only (`403` for anyone else):

| Method | Path                              | Description                                                                     |
| ------ | --------------------------------- | ------------------------------------------------------------------------------- |
| GET    | /api/studio                       | `{ hasKey, settings, prompts, takes }`: everything the studio starts with       |
| PUT    | /api/studio/settings              | Change the settings: `{ sampler, steps, cfg, clipSkip, width, height }`         |
| POST   | /api/studio/checkpoint            | `{ link }`: look a checkpoint up on CivitAI and make pictures on it             |
| POST   | /api/studio/cards                 | `{ card }`: a new card, in the game                                             |
| PUT    | /api/studio/cards/:id             | `{ card, inGame? }`: change a card (never its id), put it in or out             |
| PUT    | /api/studio/prompts/:card/:stage  | `{ prompt }`: a stage's `{ title, note, prompt, negative }`, or null            |
| GET    | /api/studio/estimate/:card/:stage | `{ buzz }`: what a picture would cost, asked without making it                  |
| GET    | /api/studio/takes                 | `{ takes }`, newest first                                                       |
| POST   | /api/studio/takes                 | `{ card, stage }`: make a picture; it is `working` until done or `failed`       |
| POST   | /api/studio/uploads               | `{ card, stage, name, image: base64 }`: an uploaded picture, as a finished take |
| GET    | /api/studio/takes/:id/image       | A finished take                                                                 |
| POST   | /api/studio/takes/:id/use         | Make it the card's picture for that stage                                       |
| DELETE | /api/studio/takes/:id             | Throw it away                                                                   |
| GET    | /api/studio/set                   | The card set: every card with its prompts, and the settings                     |
| PUT    | /api/studio/set                   | Import a card set (`?preview=1`: only count)                                    |
