# Angel Saga

**Angel Saga**: a habit tracker played as a pixel-art fantasy game. Your habits become companions, your one-off tasks become spells, and every real repetition is a blow against the Dragon's brood. Heroes are ranked in a Hall of Fame. It is in the **Tier 1** plan.

Angel Saga began in Axis 1 as Habits Saga (4.2.0). It came to Axis 2 with its game unchanged and started with no heroes: Axis 1 and Axis 2 accounts are separate.

Players sign in through Heimdall, like every module. On their first visit they make a hero, with a name of their choosing, and that name is all the Hall of Fame shows of them.

The thinking behind the game is in `docs/`: the [philosophy](docs/philosophy.md), the [player's manual](docs/manual.md), the [lore](docs/lore.md), the [in-game help text](docs/help.md), the [roadmap](docs/roadmap.md) and the [credits](docs/credits.md).

| Layer    | Technology                                                                              |
| -------- | --------------------------------------------------------------------------------------- |
| Frontend | Plain JavaScript and a canvas, bundled by Vite 8; pixel fonts bundled too               |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                                 |
| Database | `/var/lib/axis2-angelsaga/angelsaga.db` on a server, `data/angelsaga.db` in development |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                              |

```
server/
  app.ts             routes, /healthz
  index.ts           start-up, and forgetting users deleted in Heimdall
  db.ts              SQLite schema and migrations (PRAGMA user_version)
  heroes.ts          the heroes: each player's hero in play and their legacies
  saves.ts           the saved games, and the ranking
web/
  data.js            every balance number (TUNE), attributes, classes, foes, items, statuses
  grids.js           the pixel art: sprite grids, props, battle backgrounds
  rules/             the game itself: plain functions over the state object, no DOM
    core.js            a companion's numbers, lookups, the log, dated history, the hero's sheet
    fight.js           a battle: damage, falls, the Angel, the foe's turn, actions, victory, fleeing
    spells.js          what each school does, casting, the Spellbook's tasks
    camp.js            the shop's items, the inn, travel
    roster.js          companions and the party
    vices.js           vices and their tithes
    progress.js        fame, titles, the ranking's numbers, the battle report
    save.js            a new game, GAME_VERSION and the migrations of older saves
  rules.js           every file in rules/ in one import, for tools/balance.js
  state.js           the game in play: the one state object the page works on
  views.js           draws the page: the top bar and whichever screen is open
  views/             each screen as HTML strings (camp, roster, spellbook, angels, shop,
                     bestiary, rewards, account and hero creation, fame), the picker dialog,
                     and the parts they share
  battle.js          the battle screen: the command list, the turn's plan and its choreography
  scene.js           the battle's canvas: the loop, sprites in place, damage numbers
  inn.js             the inn's scene
  sprites.js         grids into pixels, the battle backgrounds
  sound.js           the sound effects, as note lists the browser plays, and the volume
  input.js           clicks, keys and forms
  net.js             the hero, loading and saving the game, the ranking, the trip to Heimdall
  main.js            start-up
public/
  angels/            the paintings of Lunaria and Alecta (see docs/credits.md)
  companions/        each class's painting (.webp) and battle sprite (.png), made by tools/companion-art.py
deploy/
  axis2-angelsaga.service  systemd unit (sandboxed)
  axis2-angelsaga.caddy    Caddy site: /api and /healthz to the service, everything else from dist/web
```

## How it works

**The game runs in the browser.** All of a player's game is one object (`state`). The rules in `web/rules/` change it, and the screens are drawn from it. The server never plays the game. It keeps it: about a second after anything changes, the page sends the whole game to `PUT /api/save` (and again as the tab closes), so a reload or another device carries on exactly where you were, in the middle of a battle included.

**Sound** is made in code too: each effect is a short list of notes in `web/sound.js`, played by the browser's Web Audio, so there are no sound files. It is always on. The volume slider on the Account page is kept in that browser only, not in the saved game.

**Trust.** An attack means "I just did this habit", so the game is played on trust anyway. The server checks only the shape and size of a save, not whether the moves in it were fair.

**Two tabs or devices.** Each save names the revision it was built on. If another tab or device saved in between, the server refuses it and the page reloads with the newer game and a notice, so nothing is overwritten by an older copy.

**New players** start with an empty roster, some gold and a starter bag. The camp asks for their first habit before they can fight.

**The Hall of Fame** lists every hero, legacies too, the top 100 by fame (ties by level) or by level (ties by fame), and a player also sees their own row below. Their legacies are marked _(your legacy)_, for them only. Like everything in Angel Saga, only signed-in users can see it. It shows heroes, never whose they are: a Heimdall username is half of someone's sign-in, so the only account Angel Saga ever sends to a page is the player's own, for their Account page. With every save the page also sends the numbers the ranking sorts by (level, fame, furthest foe, dragons). The server keeps them on the hero's row, its record, so ranking never needs to read the saved games, and the record outlives the game.

**Players and heroes.** Who is signed in comes from Heimdall, on every request; Angel Saga has no accounts, passwords or sessions of its own. It keeps Heimdall's id for the user, never the username or email, which can change. A player's first visit asks for their hero: a name of up to 40 letters, unique in any case (_Prefsbs, Destroyer of Delayed Tasks_), and a look. The Account page shows which Heimdall account the hero belongs to, its plan, and a link to it; signing in and out, and changing plans (Draupnir), happen in Heimdall.

**Plans.** Angel Saga is in Tier 1, and every higher plan includes it. A user whose plan doesn't is sent to Heimdall's plans page. If a plan ends, nothing of theirs is deleted: their heroes and game wait for them.

A player has one hero in play at a time. **Start over** goes back to the hero screen, for a new hero with a new name and look, and the old game goes. If the old hero has beaten the first boss (the Cellar Meadows' sixth foe), the player chooses what becomes of it:

- **Keep it as a legacy.** It stays in the Hall of Fame as it is, and the new hero gets a row of its own. A player can keep any number of legacies, one per hero, each past the first boss: _Odin Crushing House Chores_ and _Odin loves Football_ both stay while Odin plays a third.
- **Let it go.** The new hero takes its row, from nothing, and the old name is free for anyone. For a game that was only a try.

A hero that hasn't beaten the first boss leaves no legacy: the new hero takes its row. The rule keeps the Hall of Fame from filling with heroes made only to be dropped. Nothing in Angel Saga deletes or renames a legacy, and its name stays taken. A player who doesn't like their hero's name starts over.

**Your data** (on the Account page) downloads `GET /api/data`: every hero the player has played, the one in play and their legacies, each with its Hall of Fame record and its saved game, as `{ "format": "angelsaga", "version": 2, "exportedAt", "heroes": [ … ] }` (see [`@axis2/data-exchange`](../packages/data-exchange/README.md)). It can't be imported (`PUT /api/data` answers `405`): a game written by hand would make the Hall of Fame unfair.

**Deleted users.** A record belongs to the Hall of Fame, not to the person who earned it. When a user is deleted in Heimdall, Angel Saga hears of it within the hour (and at start-up) and deletes their saved game (it holds their habits and tasks), and takes their id off every hero of theirs (it becomes empty, `NULL`). Their legacies stay in the Hall of Fame, and so does their hero in play if it has beaten the first boss, now as a legacy; one that hasn't is deleted. This is Angel Saga's exception to the rule that a deleted user leaves nothing behind. Renaming a user changes nothing here: the id stays.

## Development

```bash
pnpm --filter heimdall dev    # Heimdall on http://127.0.0.1:4000
pnpm --filter angelsaga dev    # Angel Saga at http://127.0.0.1:5185, the API on 127.0.0.1:4002
```

Angel Saga needs Heimdall running to sign in, and Heimdall learns of it from `heimdall/dev-modules/angelsaga.json`. Sign in with a development account on Tier 1 or above. Data goes in `data/angelsaga.db`. In development, a strip of tools under each page adds gold, defeats the current foe and so on. Those tools change the saved game. They are left out of the production build, because the Hall of Fame is shared by every player.

**Changing the game.** The balance numbers are all in `TUNE` in `web/data.js`. If a change reshapes the state object (a new field that old saves won't have, a renamed one), raise `GAME_VERSION` in `web/rules/save.js` and add a step to `MIGRATIONS` beside it that upgrades an older save. Saves are upgraded when they are loaded. `ANGELSAGA_TUNE='{"dmg":{"scale":30}}' node tools/balance.js` tries other numbers without editing `web/data.js`.

## Configuration

Set by `deploy/install.sh` in `/etc/axis2/suite.env` and `/etc/axis2/angelsaga.env`:

| Variable                | What it is                                     |
| ----------------------- | ---------------------------------------------- |
| `HOST`, `PORT`          | Where the API listens (127.0.0.1:4002)         |
| `AXIS_MODULE`           | `angelsaga`, the name Heimdall checks plans by |
| `HEIMDALL_INTERNAL_URL` | Where the server reaches Heimdall              |
| `HEIMDALL_PUBLIC_URL`   | Where the browser signs in                     |
| `STATE_DIRECTORY`       | The database's folder, set by systemd          |

## Installing and data

```bash
sudo bash deploy/install.sh angelsaga localhost           # WSL: https://localhost:9445
sudo bash deploy/install.sh angelsaga gansoazul.com.br    # https://angelsaga.gansoazul.com.br
```

With a real domain, `angelsaga.<domain>` needs a DNS record first, unless there is a wildcard. Every hero, legacy and saved game is in `/var/lib/axis2-angelsaga/angelsaga.db`, one SQLite file with no WAL. Back it up with the service stopped.
