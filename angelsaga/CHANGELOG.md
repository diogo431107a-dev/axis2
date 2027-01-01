# Angel Saga changelog

## 0.0.16 — 2027-01-01

- **A memory limit.** Angel Saga can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.14 — 2026-12-16

- **Companions have faces.** Each of the eight classes now has its own character, painted for the game: a Brawler, a Herbalist, a Scholar, a Bard, a Mystic, a maid for the Warden, a Knight and an Envoy. Their paintings stand on the roster cards, and pixel versions of them fight in battle and stand in the camp's party. All companions of one class now look alike; the random skin tone is gone with the old figures. The party also stands more spread out in battle, so the taller figures don't hide each other.

## 0.0.12 — 2026-12-16

- **A tidier Angels page.** The two Angel cards now share the whole width of the page instead of leaving an empty space beside them, so their tables no longer squeeze each line into a column of single words or spill past the card's edge. At her highest level an Angel's table drops the empty next-level column, Lunaria's name can be read on the light theme, and each button sits on its own line with its note beside it.

## 0.0.10 — 2026-12-16

- **Angel shards and upgrades.** The boss at the end of each region now leaves angel shards the first time you beat it on the road: 1 in the Cellar Meadows, up to 8 in the Ember Peaks. A new **Angels** page spends them: 30 shards raise Lunaria or Alecta one level, up to 5. Your own Angel gets stronger and stays a turn longer each level; the one you didn't choose makes every companion hit 5% harder and have 5% more HP each level instead.
- **Your Angel is no longer for life.** From hero level 3, the Angels page can give the place to the other Angel, at camp, while no one stands in it. Games already under way start with no shards and both Angels at level 1.

## 0.0.8 — 2026-12-15

- **Dates the suite's way.** Dates in the camp log and the check-in and tithe histories read `2026-11-14` (with the day of the week, the ISO way: `2026-11-14 W46-6 Sat`, week 46, day 6, Monday being 1), whatever language your browser is set to.

## 0.0.5 — 2026-12-15

- **Heimdall 2 is now called Heimdall.** Links to your account and to sign in go to `heimdall.gansoazul.com.br`.
- **Your data.** The Account page can now download every hero you have played, with its record in the Hall of Fame and its saved game, as one JSON file. It can't be imported back: games are played, not written.

## 0.0.2 — 2026-12-09

- **Angel Saga joins Axis 2.** It is Habits Saga from Axis 1 (4.2.0), the same game, renamed after its Angels. Players sign in with their Heimdall 2 account, and it is in the **Tier 1** plan: Bifrost, the plans page and Draupnir's Tier 1 card list it. It starts with no heroes; Habits Saga keeps running in Axis 1 as it is.
- **Your account and plan on the Account page:** your name, your plan, and a link to your Heimdall 2 account.
- **Deleted users** are forgotten within the hour: their game goes, and their heroes past the first boss stay in the Hall of Fame with no owner, as in Habits Saga.
- **By hand**, before the first install on the server: a DNS record for `angelsaga.gansoazul.com.br`.
