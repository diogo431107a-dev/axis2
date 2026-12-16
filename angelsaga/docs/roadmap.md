# Angel Saga roadmap

**For review.** What is expected to change in Angel Saga, in an order where early work isn't undone by later work.

Items tagged #review or #approved in the owner's notes, and what the owner asked for directly, are guaranteed. Everything else is under deliberation, with no promise that it happens.

## The order at a glance

| Phase | Work                                  | Status   | Why it comes here                                        |
| ----- | ------------------------------------- | -------- | -------------------------------------------------------- |
| 0     | The documents                         | Done     | Everything below refers to them                          |
| 1     | Two small fixes                       | Done     | Independent of everything else                           |
| 2     | Roster cards and notes                | Done     | One redesign of the card, one change to the saved game   |
| 3     | In-game help, then strip explanations | Done     | Explanations need a new home before they leave           |
| 4     | Lore in the labels                    | Done     | Only what survives phase 3 gets rewritten, and only once |
| 5     | Roster simple/detailed mode           | Rejected | Phase 2's button already solved it                       |
| 6     | Inn art and clerk                     | Done     | Speaks in the voice set by phase 4                       |
| 7     | Damage formula and misses             | Done     | Misses by chance rejected; Blind stays                   |
| 8     | Angel mode                            | Done     | Needs the lore; tuned against today's combat numbers     |
| 9     | Falls, feathers and deed spells       | Done     | Asked for by the owner with phases 6 and 7               |
| 10    | Spells explain themselves             | Done     | Deed spells made spells an everyday choice               |
| 11    | Planned turns and charging foes       | Done     | Asked for by the owner                                   |
| 12    | Angel shards and upgrades             | Done     | Asked for by the owner                                   |

## Done

### Phase 0: The documents

[Philosophy](philosophy.md) with the theory of the attributes, [manual](manual.md), [lore](lore.md), [in-game help text](help.md) and this roadmap.

### Phase 1: Two small fixes

- The "who steps out?" screen no longer appears after creating a habit. With the party full, a new companion waits on the bench. The same screen stays on the Join button, where you are in fact asking someone to join.
- New companions and new vices start on the attribute being viewed. The filter stays on after creating one, unless the new one wouldn't show under it.

### Phase 2: Roster cards and notes

- Mastery, spell and flee levels are behind a Skills button on each card.
- Each companion has a note of up to 500 characters, behind a Note button. Older saves upgrade on load (`GAME_VERSION` 5).
- **Rejected by the owner:** an optional note when attacking.

### Phase 3: In-game help, then strip the explanations

- The **?** at the top of every screen, battle included, opens [the help](help.md). It links to the manual on GitHub, the simplest way to reach it for now.
- Stripped: the Attributes note and blurbs on the sheet, page introductions, the battle hint, "Victory pays…", the Inn's explanation, the Travel and tithe introductions, the note on heat, the tooltip on a companion's points, spell effects in the Spellbook and in battle.
- Foes' attack descriptions and the rewards in the Bestiary are gone too. HP stays. The attack list moved to the manual.
- The attribute descriptions moved into the help, and the attribute picker links there, so a new player can still classify a habit.

**Stayed, in plain words:** warnings before irreversible actions (deleting a companion or a vice, paying a tithe, starting over, deleting the account), damage, HP, MP, gold and levels, and the Account page and sign-in forms.

### Phase 4: Lore in the labels

- The story's opening appears once for each hero, and again from the help.
- A line of story arrives in the chronicle when the party reaches each region, and those lines also head the Bestiary's regions.
- Foe lines that named the real world are rewritten in-world.
- Titles now say who is speaking: the villagers at first, the songs from 25 fame.
- Labels speak the lore's language: "Pay the tithe", "Run", "Call a companion", "The party falls". Attack, Spell, Item and Guard stay, as classic RPG words every player knows.
- Attribute blurbs carry the new meaning of Resolve.

### Phase 8: Angel mode

Like Trance in Final Fantasy IX: a bar fills slowly and, once full, gives benefits for a few turns before resetting to zero. It matches the Angel chosen at the start: Lunaria, whose rightful place it is, or Alecta, who usurps it and loves it. The game has no neutral word such as "patron". Whoever holds the place is the Angel.

- **The choice:** right after the story, and on the next visit for heroes who started earlier. It lasted for the hero's whole road until phase 12.
- **Build-up:** about 33 turns with one or two companions acting, about 22 with a full party. Only a turn with a deed (an attack or a spell) fills the bar, so it can't be filled by pressing End turn.
- **Duration:** 6 turns, which carry over between battles. If the party falls, she leaves.
- **The Angel arrives and delivers the benefits, and doesn't attack.** The lore explains why: angels and devils may not strike a blow.
- **Lunaria:** an extra attack at half power for each party member after using their action, less damage taken, and HP and MP back each turn.
- **Alecta:** the foe takes more damage and deals less, and critical hits come far more often.
- **The extra attack is not a check-in.** It adds damage only, and the foe doesn't counter it.
- **Her place** is apart from the five, behind the party, and she shows only while present. The bar shows at camp and in battle.
- **Art:** her painting when she arrives and in the choice, and a pixel sprite for the turns in battle. See the [credits](credits.md).

The numbers are `TUNE.angel` in `web/data.js`, and the manual's spoiler part lists them. If Phase 7 ever changes the combat numbers, they need tuning again.

### Phase 6: Inn art and clerk

- **Inn** at camp opens a scene: the inn's room (`web/inn.js`), the innkeeper behind the counter (the `clerk` grid in `web/grids.js`) and the hero at it.
- The innkeeper names the night's price for the region, one line for each tier (`INN` in `web/data.js`), then **Rest** or **Not tonight**. With no one to rest, or too little gold, they say so and only **Leave** shows.
- Resting lets the night fall over the room and lifts it again, then the party is back at camp.
- The inn's panel on the camp page is gone.

### Phase 7: Damage formula and misses

- **Misses by chance are rejected.** When an activity is done, the reward it gives in the game is the damage done. In another game a miss just means attacking again; here it would mean doing the deed again. So no base hit chance and no evasive foes.
- **Blind stays as it is**, a 50% chance of missing that still records the habit. Blind comes only from a tithe the purse couldn't pay, so a miss always traces back to a vice, never to luck. In Final Fantasy, Blind (or Darkness) works the same way: physical attacks miss far more often until it is cured.
- **Level-scaled damage**, in the Final Fantasy style: `power = (8 + 7 × level) × (1 + level² / 40) × 1.06^(mastery − 1)`. Max HP grows the same way, `(40 + 10 × level) × (1 + level² / 30)`. The redundant `points` term is gone.
- **Defense** as a share of each blow by foe family, like Final Fantasy VII's `(512 − defense) / 512`, with 5% more for a boss and never more than 40% (`TUNE.defense`). A blow always lands for most of its power, never 0 or 1.
- **Tuned by simulation.** `tools/balance.js` plays a party up the road with the real rules. With today's rules its party is stuck in tiers II–IV, falling hundreds of times per victory. With the new numbers it reaches the end: tiers I–IV take about 8–10 deeds per victory, tiers V–VII are the hardest stretch with a fall about every one or two victories, and the dragons give way to a party kept long enough. Foe HP now grows ×1.82 per tier, foe damage ×1.42 and XP ×2.05.
- The hero's sheet still has no effect in battle.

### Phase 9: Falls, feathers and deed spells

- **A fall no longer heals the foe.** It keeps its wounds and the engagement earned against it, as when the party runs. Each knockout still costs its XP. No gold is lost.
- **The Angel stays** when the party falls, with the turns she has left. She used to be sent away on purpose.
- **The glitch where the party stood up again** before "The party falls": the party now stays down until the battle closes (`wakeAtCamp` runs from `finishSession`). A game saved mid-fall goes straight to its battle report on loading.
- **Phoenix Feathers** cost 72 gold instead of 90. Chests are unchanged, by the owner's choice.
- **A deed can be a spell.** A companion can spend a habit just done on its school's spell instead of an attack. It costs MP, counts the habit and trains mastery and the spell. Tasks still cast as before.
- **Counting a deed** ([honor.md](honor.md)): advice for the honor system, linked from the help.

### Phase 10: Spells explain themselves

Asked for by the owner after playing 2.0.0: nothing in the game said what Force LV 1 meant. This undoes, for spells only, the part of phase 3 that took spell effects out of the Spellbook and the battle.

- **The spell list explains the companion's own school,** and only that one: what it does, a tag for when (at once, until the turn ends, until the foe's next turn), its effect at this level and the next in fight numbers, and a note if it is already up. Force and Finish also show what an attack would do instead. Charm's odds stay in words.
- **Effects you can see.** Outlined chips beside the ailments: WARD, ANTHEM and GUARD on the party, WEAKENED and CHARMED on the foe's plate. Each has its effect in its tooltip.
- **The Spellbook** says what each school does, in words.
- The numbers come from one table in `rules/spells.js` (`SPELL_FX`) that the casting reads too, so what is shown is what is cast. No balance changed.

Asked for by the owner while trying it:

- **The battle log has every change to HP:** spell damage, who took what from the foe's attack, poison, heals from Mend, Purge and Lunaria, and the full HP of a new level. Hits come before the counters and knockouts they cause.
- **Only a fall costs XP.** A knockout alone costs nothing, so a win or an escape loses no XP. When the whole party falls, each companion in it loses the XP a knockout used to cost (`koPenalty`, from `gameOver`). This replaces phase 9's "each knockout still costs its XP".

### Phase 11: Planned turns and charging foes

Asked for by the owner: a turn like a classic turn-based RPG's.

- **Planning, then execution.** The game asks each companion that can act what it will do, in party order: A Attack, S Spell, I Item, G Guard, Space Skip, P and N to go back and forth, 1 to 5 to jump, Enter to end the turn, R to run; in the Spell and Item lists, the arrow keys and Enter. A box in the companion's colour shows who is asked, and a pointer floats above it on the stage. Each decision shows as a chip on its row. Nothing happens until the turn plays out.
- **The turn plays out** when everyone has a decision, or on Enter: the decisions in party order with their animations, then the foe. Counters still land right after the hit that caused them. The battle log updates once, when the turn is over.
- **Run** stays a party action, at once, and drops the plan.
- **Foes that gather strength:** giants, dragons and every boss from tier II on spend every third of their turns gathering strength, and their next attack lands 2.5× as hard (`TUNE.charge`). A CHARGING chip shows it. Charm takes the turn and the strength with it. The simulation (`tools/balance.js`) shows almost no change in the tiers; a charging turn deals nothing, and many fights end before the blow.
- The plan lives only in the page (`state.ui.plan`), so the saved game is unchanged.

### Phase 12: Angel shards and upgrades

Asked for by the owner. The choice of an Angel is no longer for the hero's whole road, and the Angels gain levels.

- **Shards** come from bosses, the last foe of each tier, and only on the road ahead: a Tier N boss leaves N, 36 on each lap. A boss faced again after travelling back leaves none, so the easy ones can't be farmed.
- **Levels:** each Angel goes from 1 to 5. Lunaria and Alecta are Tier I Angels: each upgrade costs 30 shards, about one a lap. An Angel's tier sets her price, for Angels to come.
- **The chosen Angel's upgrades** make her effects 20% of their level-1 strength stronger each, and her stay a turn longer (6 to 10).
- **The other Angel's upgrades** give no better effects, but every companion 5% more attack power and max HP each.
- **Changing the Angel** from the hero's level 3, on the Angels page, at camp, while no one stands in the place. The bar keeps what was put in it.
- **The Angels page** shows the shards, each Angel's level and her effects at this level and the next. The battle report says when a boss left shards.

The numbers are `TUNE.angel.upgrade` and `TUNE.angel.switchLevel` in `web/data.js`. Older saves upgrade on load with no shards and every Angel at level 1 (`GAME_VERSION` 8).

## Rejected

### Phase 5: Roster simple/detailed mode

Phase 2's button already does this. The owner decided it stays as it is.

## Open questions from the documents

- **Tasks and the Finish school.** The manual says a task that took unusual effort goes in Finish, whatever its subject. This means a task's school now depends on effort for this one school and on subject for the other seven. Worth seeing how it plays.
