# Valkyrie

A kanban. Each user has any number of boards (Work, Home, Garden…); a board has lists side by side, and the lists hold cards that move along as the work goes, with the mouse, a finger or the keyboard. Valkyrie has no login of its own: it uses the sessions of [Heimdall](../heimdall/README.md), and whoever is signed in there sees their own boards and nobody else's. It is in the **Tier 1** plan: Heimdall lets in only users on Tier 1 or above.

| Layer    | Technology                                                                           |
| -------- | ------------------------------------------------------------------------------------ |
| Frontend | React 19, Vite 8, Tailwind CSS 4                                                     |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                              |
| Database | `/var/lib/axis2-valkyrie/valkyrie.db` on a server, `data/valkyrie.db` in development |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                           |

```
shared/
  protocol.ts        API types and limits: the wire format, used by the server and the page
  dates.ts           days as YYYY-MM-DD (due dates), months and ISO weeks for the date picker
server/
  index.ts           routes, /healthz, removed users' boards, graceful shutdown
  db.ts              SQLite schema and migrations (PRAGMA user_version)
  ranks.ts           where things sit in a list: fractional indexes
  store.ts           the only place boards, lists, cards and checklists are read and written
web/
  board/
    model.ts         the board in the page, and every move, as pure functions
    saver.ts         sends moves to the server one at a time, merging repeated ones
    keys.ts          what each key means
    dnd.ts           drag and drop with pointer events (mouse, pen, finger)
    BoardView.tsx    the board: lists, cards, keys, drags
  card/              the card dialog and its checklist
  dialogs/           board, labels, your data, keyboard help, "are you sure"
  inputs/            the due date field (YYYY-MM-DD) and its small month
deploy/
  valkyrie.service   systemd unit (sandboxed)
  valkyrie.caddy     Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Boards** have a name (unique, ignoring case) and a colour. A new board starts with the lists To do, Doing and Done and six coloured labels, or empty. Boards are ordered in the sidebar by dragging them, or with Ctrl+Shift+↑/↓ on one. Up to 100 boards, 50 lists and 5,000 cards on a board, 50,000 cards in all.

**Cards** have a title, labels, a due date, a description and a checklist. On the board a card shows its labels (a colour bar, or a chip with the name), its title, and badges: the due date (red when it has passed, amber on the day), the checklist (`3/5`, green when done) and a mark when it has a description. Clicking a card opens it; each change there is saved at once.

- **Labels** belong to a board (Labels, above the board): a colour, with a name if wanted. Deleting one takes it off its cards.
- **Due dates** are dates only, written `YYYY-MM-DD`, with no time or time zone. "Today" is the device's date.
- **The checklist** is one list of items to tick. Drag an item by its grip, or press Ctrl+Shift+↑/↓ in it, to reorder.

**Moving cards.** A move shows at once and is saved behind it. Moves are saved one at a time, in order; a card moved again before its turn is saved once, where it ended up. Each move tells the server which card it now follows (never a position number), and the server keeps the order as fractional indexes, so a move changes one row. If a save fails, the board is reloaded from the server and a notice says so. The board also reloads when the window gets the focus back, so changes from another tab show up.

**Moving to another board** is in the card's dialog (_Move…_, which also picks a list and a position, and is the easy way on a phone). Labels go to the other board's label with the same name and colour; those it doesn't have are left off, and the notice says how many.

**Deleting** a card, a list with cards, or a board asks first, saying how much goes with it. Nothing can be brought back afterwards except from a backup or an exported file (sidebar → Your data…).

**Saving card changes.** Every change names the version of the card it was made to. If the card was changed elsewhere since (another tab, another device), the dialog shows it as it is now and says so; the change has to be made again.

**Signing out.** If the session ends, a banner asks to sign in again in a new tab. If a different user signs in (in another tab), the page starts over with that user's boards: every request names the user the page belongs to, and the API refuses it (409) if someone else is signed in.

**Sharing.** A board's owner shares it with **Share** in the board's header, with up to 50 people, each **Read only** or **Read & write**. A list or a card can't be shared on its own.

- **Who:** you type the person's exact username or email address. Valkyrie asks Heimdall for that one account (`findUser`); there is no list or search of the people who have accounts, and a part of a name finds nobody. The board keeps their id, and Valkyrie asks Heimdall for current names when it shows them (`userNames`, kept five minutes).
- **At once:** the board appears in their sidebar under **Shared with me**, with nothing to accept. Someone whose plan doesn't include Valkyrie can be added; the dialog says so, and they see it once their plan includes it.
- **Read only** shows the board and its cards, and nothing can be dragged, added, changed or deleted. **Read & write** lets them work on its lists, cards, checklists and labels. What they add is the owner's and counts against the owner's limits. Renaming, recolouring, deleting, ordering and sharing the board stay the owner's.
- **Cards stay with their owner:** a card moves only between boards of the same person, so nobody can move a card from a shared board onto their own, or the other way. The owner can still move cards between their own boards, shared or not.
- **Together:** each sees the other's changes when their window gets the focus. Two saves of the same card: the later one is told the card changed and shows both.
- **Leaving:** the ⇥ button in the header of a board shared with you takes it off your list. The owner can share it again.
- **Your data** holds only your own boards, without the people they are shared with. A deleted board takes its shares with it, and a user deleted in Heimdall drops out of every share within the hour.

## Using it

**With the mouse,** drag a card to another place in its list or to another list; a gap opens where it will land, and the board scrolls when the card nears its edge (a list scrolls near its top or bottom). Drag a list by its name. Esc while dragging puts it back. A click without dragging opens the card.

**With a finger,** rest it on a card for a moment until it lifts, then drag. A quick swipe scrolls the board instead.

**With the keyboard,** Tab into the board (one stop), then:

| Keys                  | Action                                                                               |
| --------------------- | ------------------------------------------------------------------------------------ |
| ↑ ↓ ← →               | Move the focus between cards and lists                                               |
| Home / End            | First / last card of the list                                                        |
| Ctrl+Shift+↑ ↓        | Move the card up / down                                                              |
| Ctrl+Shift+← →        | Move the card to the next list, at the same height (on a list's name: move the list) |
| Ctrl+Shift+Home / End | Move the card to the top / bottom of its list                                        |
| Space                 | Pick the card up; arrows carry it, Space or Enter puts it down, Esc puts it back     |
| Enter                 | Open the card (on a list's name: rename the list)                                    |
| N                     | New card at the bottom of the list (Enter adds one and stays for the next)           |
| Delete                | Delete the card (asks)                                                               |
| ?                     | The keys                                                                             |

On a Mac, Cmd works where it says Ctrl. A picked-up card is put back if the focus leaves it. Every move is read out to screen readers ("Fix login: Doing, 2 of 5").

## Local development

From Axis 2's root, `pnpm dev` starts every module. Open **http://127.0.0.1:5179**, not `localhost`: the cookie is set for the address Heimdall is on. Heimdall learns of Valkyrie from `heimdall/dev-modules/valkyrie.json`.

`pnpm --filter valkyrie dev` starts only Valkyrie: the frontend on 127.0.0.1:5179 and the API on 127.0.0.1:4009. It still needs Heimdall on 127.0.0.1:4000.

```bash
pnpm --filter valkyrie test    # the server, the board model, keys and saving (Vitest)
```

The database is created at `data/valkyrie.db` on first run. If `STATE_DIRECTORY` is set (systemd does), it lives there instead; the log's first line names the file in use.

## API

Every endpoint but `/healthz` requires a Heimdall session on Tier 1 or above (`401 { error, loginUrl }` without one). Writes must be `application/json` and come from Valkyrie's own origin (`403` otherwise). Responses are never cached. Errors are `{ error, code? }`.

| Method | Path                           | Description                                                                                                                                                         |
| ------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /api/me                        | The signed-in user: `{ id, username, name, tier, tierLabel, accountUrl }`                                                                                           |
| GET    | /api/boards                    | Your boards in order, then those shared with you, with how many cards each has, its `owner`, your `role`, `shared` and, for a shared one, `ownerPerson`             |
| POST   | /api/boards                    | `{ name, color, template? }` → the new board (`409 exists` if the name is taken, ignoring case)                                                                     |
| GET    | /api/boards/:id                | The whole board: `{ board, lists, labels, cards }`, in the order shown                                                                                              |
| PATCH  | /api/boards/:id                | `{ name?, color? }`                                                                                                                                                 |
| DELETE | /api/boards/:id                | Delete a board with everything on it                                                                                                                                |
| POST   | /api/boards/:id/move           | `{ afterId }` (null: first) → the boards in their new order                                                                                                         |
| GET    | /api/boards/:id/shares         | Who the board is shared with: `[{ username: <Heimdall id>, permission, person }]` (owner only)                                                                      |
| POST   | /api/boards/:id/shares         | `{ q, permission }`: share with the account whose username or email is exactly `q` → `{ shares, added: { id, username, name, allowed } }`; `404` when there is none |
| PUT    | /api/boards/:id/shares/:person | `{ permission }` for someone it is already shared with                                                                                                              |
| DELETE | /api/boards/:id/shares/:person | Stop sharing with them (owner); `me` takes it off your own list                                                                                                     |
| POST   | /api/lists                     | `{ boardId, name }` → the new list, last on the board                                                                                                               |
| PATCH  | /api/lists/:id                 | `{ name }`                                                                                                                                                          |
| DELETE | /api/lists/:id                 | Delete a list and its cards                                                                                                                                         |
| POST   | /api/lists/:id/move            | `{ afterId }` → the board's lists in their new order                                                                                                                |
| POST   | /api/labels                    | `{ boardId, name, color }` → the new label                                                                                                                          |
| PATCH  | /api/labels/:id                | `{ name?, color? }`                                                                                                                                                 |
| DELETE | /api/labels/:id                | Delete a label (it comes off its cards)                                                                                                                             |
| POST   | /api/cards                     | `{ listId, title, afterId? }` (no `afterId`: last) → the card as the board shows it                                                                                 |
| GET    | /api/cards/:id                 | The card with its description and checklist                                                                                                                         |
| PATCH  | /api/cards/:id                 | `{ rev, title?, description?, dueDate?, labelIds? }` → the card; `409 conflict` with the current `card` if `rev` is old                                             |
| DELETE | /api/cards/:id                 | Delete a card                                                                                                                                                       |
| POST   | /api/cards/:id/move            | `{ listId, afterId }`, the list on any of the user's boards → `{ card, droppedLabels }`                                                                             |
| POST   | /api/cards/:id/items           | `{ text }` → a new checklist item, last                                                                                                                             |
| PATCH  | /api/items/:id                 | `{ text?, done? }`                                                                                                                                                  |
| DELETE | /api/items/:id                 | Delete a checklist item                                                                                                                                             |
| POST   | /api/items/:id/move            | `{ afterId }` → the checklist in its new order                                                                                                                      |
| GET    | /api/data                      | Your data: every board, with everything on it, as one JSON file                                                                                                     |
| PUT    | /api/data                      | Replace your boards with such a file (`?preview=1`: only count)                                                                                                     |
| GET    | /healthz                       | `ok` while the service runs (not served through Caddy)                                                                                                              |

A move names the item it now follows in its list (`afterId`, or `null` for first), never a position number; the server answers `400` if that item isn't there. Card revisions come from one counter for the whole database; moving a card within a board doesn't change it, moving it to another board does (its labels change). The page sends `X-Valkyrie-User: <user id>` with every request; the API answers `409 other-user` if someone else is signed in. The types are in [`shared/protocol.ts`](shared/protocol.ts).

## Installing and data

```bash
sudo bash deploy/install.sh valkyrie localhost           # WSL: https://localhost:9452
sudo bash deploy/install.sh valkyrie gansoazul.com.br    # https://valkyrie.gansoazul.com.br
```

With a real domain, `valkyrie.<domain>` needs a DNS record first, unless there is a wildcard.

All users' boards are in one file, `/var/lib/axis2-valkyrie/valkyrie.db` (one file: no write-ahead log). It is not encrypted, so keep backups where only you can read them, with the service stopped:

```bash
sudo systemctl stop axis2-valkyrie
sudo install -m 600 -o "$USER" /var/lib/axis2-valkyrie/valkyrie.db ~/valkyrie-backup-$(date +%Y%m%d).db
sudo systemctl start axis2-valkyrie
```

Each user can also save their own boards (sidebar → **Your data…**), as described by [`@axis2/data-exchange`](../packages/data-exchange/README.md). The file is `{ "format": "valkyrie", "version": 2, "exportedAt", "boards": [ … ] }`: each board with its `labels` and its `lists`, each list with its `cards`, each card with its `labels` and checklist `items`, all in the order shown and each with its `id`. Importing such a file makes the boards exactly what it says: items with one of your ids are overwritten (and moved, if the file puts them elsewhere), items without an `id` are added, and whatever the file leaves out is deleted. A card's `labels` are ids of its board's labels; a script may also give a label by its name, or a nameless label by its colour. Board names must differ, ignoring case.

Boards belong to a Heimdall user **id**, so a user can change their username or email and keep them. When a user is deleted in Heimdall, Valkyrie deletes their boards, lists, cards and labels within the hour (it asks Heimdall at start-up and then every hour).
