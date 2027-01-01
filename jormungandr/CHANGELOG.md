# Jörmungandr changelog

## 0.0.15 — 2027-01-01

- **A memory limit.** Jörmungandr can't use more than 1 GB of memory, far more than it needs. Past that it restarts, instead of crowding out the mail server.

## 0.0.13 — 2027-01-01

- **Nothing shows before you sign in.** On a slow connection, Jörmungandr's top bar appeared for a moment before the sign-in page. Now there is only a line saying it is opening until Heimdall answers. No data was ever shown there.

## 0.0.11 — 2027-01-01

- **Upload your own pictures in the studio.** Each of a card's three pictures now has **Upload a picture…**, next to the ones CivitAI makes. It takes a JPEG, PNG or WebP up to 20 MB, at 832 × 1216 or any size in the same proportions, and keeps the file exactly as it is. A picture of another shape is refused, and you are told its size. An uploaded picture joins the stage's other pictures, and **Use** makes it the card's for everyone. It works without a CivitAI key.
- **The album's upload checks the picture too.** The **Upload…** button under a zoomed card follows the studio's rule: 832 × 1216 or the same proportions. Pictures already on cards stay as they are.
- **New cards start in the game.** A card made in the studio, or new in an imported card set, can be pulled and met in battle at once, drawn as a silhouette until it has a picture. **Take it out of the game** still retires it. To bring a card in retired, its card set says `"inGame": false`. Cards you already have stay as they are.
- **Two more targets for cards.** A skill can aim at **the enemy with the highest HP**, and a card can attack the enemy with the **lowest ATK**. Cards you already have keep their targets until you change them in the studio.
- **The album says what it counts.** The number beside the cards discovered was called "evolution pictures", but it counts the evolutions (+1 and +2) you have owned yourself, not the pictures uploaded. It now says "evolutions discovered".
- **A new picture no longer shows as one you just threw away.** After throwing away the newest picture, the next one could appear in the studio with the old image.

## 0.0.6 — 2026-12-31

- **New cards can be made in the studio.** **Make the card** did nothing when clicked; now it makes the card. The stats under the form also follow what you type in a new card, as they already did when changing one.

## 0.0.3 — 2026-12-15

- **Jörmungandr is new.** A card battler: summon cards, grow them with stars and evolutions, put five in a team and send it against a rival. It is the game you tried as a Claude artifact, with the same rules and cards, now in Axis 2 for Tier 2 and up. Everyone starts with a fresh game.
- **Your game is saved on the server**, so it is the same on every device you sign in on. If two tabs play at once, the one that saves second reloads with the newer game and tells you so. **Your data…** exports your game as one file and imports it back, as in the other modules.
- **Pictures for the cards.** Admins see every card in the album, and the zoom on a card lets them give it a picture for its base, +1 and +2 stages, or remove one. Players see the new picture without reloading. Cards without a picture are drawn as before. The pictures stay on the server, never in the repository.
- **The card studio, for admins.** A **Studio** link in the game's menu opens a page that lists every card. There you can change a card (its name, rarity, role, skills and lore, with its stats worked out as you type), make new ones, and put a card in or take it out of the game. Each card's three pictures (base, +1, +2) have their own prompt. **Make a picture** asks CivitAI for one, and **Use** makes it the card's picture for everyone; the last 12 pictures of each stage are kept to choose from. **What does it cost?** shows the Buzz first. Cards are never deleted: a card out of the game stays with whoever owns it.
- **Card sets.** The studio downloads every card with its prompts as one file and imports such a file, showing first what it would change. That is how the twelve zodiac cards come in: import the file I made from your zodiac document. They arrive out of the game, so you can make their pictures first and put each in when it is ready.
- **By hand**, before installing: the CivitAI key in `/etc/axis2/jormungandr-civitai.key` (Valhalla's works: `sudo install -m 600 -o root -g root /etc/axis2/valhalla-civitai.key /etc/axis2/jormungandr-civitai.key`). Jörmungandr doesn't start without that file; an empty one is fine but makes no pictures. Then, in the studio's **Settings**, paste the link to the checkpoint's CivitAI page (AniMayhem Pale Rider V4).
- **It starts when you open it.** Jörmungandr doesn't run until someone visits, and it stops again after an hour without visits, so it takes no memory while nobody plays. The first visit after a pause takes a moment longer. Nothing to do by hand: the installer sets it up.
