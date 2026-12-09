import { ENEMIES, TIERS } from "../data.js";
import { state } from "../state.js";
import { esc } from "./parts.js";

// The Bestiary: every foe on the road, by region.

export function bestiaryView() {
  const s = state;
  const slain = Object.keys(s.defeated).length;
  return `<main style="display:flex;flex-direction:column;gap:22px">
    <div class="page-head">
      <div>
        <h1 class="page-title">Bestiary</h1>
        <p class="page-sub">The Dragon's brood, from the meadows to the peaks. ${slain} of ${ENEMIES.length} kinds slain.</p>
      </div>
    </div>
    ${TIERS.map((t, ti) => {
      const list = ENEMIES.filter((e) => e.tier === ti + 1);
      return `<section class="tier-block">
      <div class="tier-head"><h2>${esc(t.region)}</h2><span class="tier-tag">Tier ${t.roman} · ${t.name} · ${list[0].hp}–${list[5].hp} HP</span></div>
      <p class="task-meta">${esc(t.lore)}</p>
      <div class="beasts">${list
        .map((e) => {
          const seen = s.seen[e.key],
            kills = s.defeated[e.key] || 0,
            cur = s.enemy.key === e.key;
          return `<div class="beast ${seen ? "" : "unseen"} ${cur ? "current" : ""}">
          <div class="art"><canvas class="px" data-sprite="enemy:${e.key}" data-s="${e.base === "dragon" ? 2 : 3}"></canvas></div>
          <div class="b-name">${seen ? esc(e.name) : "???"}</div>
          <div class="b-meta">${cur ? "FIGHTING NOW" : kills ? `SLAIN ×${kills}` : seen ? "SEEN" : `${e.hp} HP`}</div>
          ${seen ? `<div class="b-lore">${esc(e.lore)}</div>` : ""}
        </div>`;
        })
        .join("")}</div>
    </section>`;
    }).join("")}
  </main>`;
}
