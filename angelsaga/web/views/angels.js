import { ANGELS, TIERS, TUNE } from "../data.js";
import { angelFavour } from "../rules/core.js";
import { angelFx, angelLevel, angelStay, switchBlock, upgradeBlock, upgradeCost } from "../rules/fight.js";
import { state } from "../state.js";
import { esc } from "./parts.js";

// The Angels page: the shards the bosses have left, each Angel's level and what the next one brings,
// and giving the place to another Angel.

const pc = (v) => Math.round(v * 100) + "%";

// What each Angel does while she stands with the party, in the order her card lists it.
const FX_ROWS = {
  lunaria: [
    ["echo", "Extra blow after each action", (v) => pc(v) + " power"],
    ["shelter", "Damage the party takes", (v) => "−" + pc(v)],
    ["regen", "HP and MP back each turn", (v) => "+" + pc(v)],
  ],
  alecta: [
    ["exposed", "Damage the foe takes", (v) => "+" + pc(v)],
    ["unnerved", "Damage the foe deals", (v) => "−" + pc(v)],
    ["crit", "Critical chance", (v) => pc(v)],
  ],
};

const SWITCH_NOTE = {
  battle: "Not during a battle.",
  here: "Not while an Angel stands with you.",
  level: `From hero level ${TUNE.angel.switchLevel}.`,
};

function angelCard(s, who) {
  const def = ANGELS[who],
    lv = angelLevel(s, who),
    max = TUNE.angel.upgrade.max,
    top = lv >= max,
    chosen = s.angel.who === who,
    now = angelFx(s, who, lv),
    next = top ? null : angelFx(s, who, lv + 1),
    favour = (l) => "+" + pc(TUNE.angel.upgrade.party * (l - 1)),
    // At her highest level there is no next level, so the table has no column for it.
    row = (label, a, b) => `<tr><th scope="row">${label}</th><td>${a}</td>${top ? "" : `<td>${b}</td>`}</tr>`;
  const rows = FX_ROWS[who].map(([k, label, f]) => row(label, f(now[k]), next && f(next[k])));
  rows.push(row("Turns she stays", angelStay(s, who, lv), next && angelStay(s, who, lv + 1)));
  const where = chosen
    ? s.angel.left > 0
      ? `She stands with you now, for ${s.angel.left} more turn${s.angel.left === 1 ? "" : "s"}.`
      : "She stands in your place."
    : lv > 1
      ? `She isn't in your place, and her favour gives every companion ${favour(lv)} attack and max HP.`
      : "She isn't in your place. Upgraded, her favour would give every companion more attack and max HP.";
  const block = upgradeBlock(s, who),
    cost = upgradeCost(who);
  const sw = chosen ? null : switchBlock(s);
  return `<article class="win angel-card" style="--c:${def.color}">
    <img src="${def.painting}" alt="${def.name}">
    <div class="angel-card-body">
      <div>
        <h2 class="angel-name">${def.name}</h2>
        <div class="angel-meta">Tier ${TIERS[def.tier - 1].roman} Angel · LV ${lv} / ${max}</div>
      </div>
      <p>${esc(where)}</p>
      <table class="angel-fx">
        <thead><tr><th scope="col">While she stands with you</th><th scope="col">LV ${lv}</th>${top ? "" : `<th scope="col">LV ${lv + 1}</th>`}</tr></thead>
        <tbody>${rows.join("")}</tbody>
        <tbody class="angel-favour">${row("Favour while not chosen: attack and max HP", favour(lv), next && favour(lv + 1))}</tbody>
      </table>
      <div class="angel-acts">
        ${
          top
            ? `<p class="foot-note">Her highest level.</p>`
            : `<div><button class="btn small primary" data-action="upgradeAngel" data-who="${who}" ${block ? "disabled" : ""}>Upgrade · ${cost} shards</button>${block === "shards" ? `<span class="foot-note">You have ${s.angel.shards}.</span>` : ""}</div>`
        }
        ${
          chosen
            ? ""
            : `<div><button class="btn small" data-action="switchAngel" data-who="${who}" ${sw ? "disabled" : ""}>Give her the place</button>${sw ? `<span class="foot-note">${SWITCH_NOTE[sw]}</span>` : ""}</div>`
        }
      </div>
    </div>
  </article>`;
}

export function angelsView() {
  const s = state,
    boost = angelFavour(s) - 1;
  return `<main style="display:flex;flex-direction:column;gap:16px">
    <div class="page-head">
      <div>
        <h1 class="page-title">Angels</h1>
        <p class="page-sub">A boss on the road ahead leaves angel shards, as many as its tier. Shards buy an Angel's favour.</p>
      </div>
      <span class="chip" title="Angel shards">Shards <span class="num">${s.angel.shards}</span></span>
    </div>
    ${
      boost > 0
        ? `<p class="foot-note">The Angels you didn't choose give every companion +${pc(boost)} attack and max HP.</p>`
        : ""
    }
    <div class="angel-cards">${Object.keys(ANGELS)
      .map((who) => angelCard(s, who))
      .join("")}</div>
  </main>`;
}
