import { ATTR, ENEMY_BY_KEY, SCHOOLS, TUNE } from "../data.js";
import { itemCount } from "../rules/camp.js";
import { enemyName } from "../rules/core.js";
import { state } from "../state.js";
import { campView } from "./camp.js";
import { esc } from "./parts.js";

// The battle report, shown when a battle closes.

export const signed = (n) => (n < 0 ? "−" : "+") + Math.abs(n);

export function rewardsView() {
  const r = state.lastRewards;
  if (!r) return campView();
  const e = r.enemy;
  const title = r.gameOver ? "Fallen" : r.kills.length ? "Victory!" : r.fled ? "Escaped" : "Well fought";
  const status = r.gameOver
    ? `${enemyName(e)} still stands at ${e.hp} / ${e.maxHp} HP. It keeps its wounds, and so do you.`
    : r.kills.length
      ? `${ENEMY_BY_KEY[r.kills[0]].name} defeated. Next foe: ${enemyName(e)}.`
      : `${enemyName(e)} still stands at ${e.hp} / ${e.maxHp} HP. Its wounds remain.`;
  const pay = r.payout;
  return `<main class="rewards">
    <section class="win r-card">
      <div>
        <div class="eyebrow">${r.turns} turn${r.turns === 1 ? "" : "s"} played · Battle report</div>
        <h1 class="r-title ${r.gameOver ? "over" : ""}">${title}</h1>
        <p class="r-sub">${esc(status)}</p>
      </div>
      ${r.gameOver ? `<div class="r-banner bad"><b>The party fell</b>You woke at camp with 1 HP each${r.members.some((c) => c.lost) ? ", and each companion lost some XP" : ""}.</div>` : ""}
      ${r.dropped ? `<div class="r-banner bad"><b>Coins scattered</b>A failed escape dropped ${r.dropped} gold.</div>` : ""}
      ${r.title1 !== r.title0 ? `<div class="r-banner"><b>New title</b>${esc(state.hero.name)} is now known as “${esc(r.title1)}”.</div>` : ""}
      ${r.hero1 !== r.hero0 ? `<div class="r-banner ${r.hero1 < r.hero0 ? "bad" : ""}"><b>Hero level ${r.hero1 > r.hero0 ? "up" : "down"}</b>The hero is now level ${r.hero1}.</div>` : ""}
      ${
        pay && pay.chest
          ? `<div class="r-banner"><b>A chest</b>${esc(
              Object.entries(pay.chest)
                .map(([k, n]) => itemCount(k, n))
                .join(", "),
            )}</div>`
          : ""
      }
      ${pay && pay.shards ? `<div class="r-banner"><b>Angel shards</b>The boss leaves ${pay.shards} shard${pay.shards === 1 ? "" : "s"}. You have ${state.angel.shards}; the Angels page spends them.</div>` : ""}
      ${r.vices.length ? `<div class="r-banner bad"><b>Tithes paid</b>${esc(r.vices.join(", "))}</div>` : ""}
      <div class="r-stats">
        <div class="r-stat"><span class="r-label">XP shared</span><span class="r-num">${pay ? "+" + pay.xp : "0"}</span><span class="r-note">${pay ? "shared" : "no spoils"}</span></div>
        <div class="r-stat"><span class="r-label">Gold</span><span class="r-num">${pay ? "+" + pay.gold : r.dropped ? signed(-r.dropped) : "0"}</span><span class="r-note">${pay ? "the foe's bounty" : "no bounty"}</span></div>
        <div class="r-stat"><span class="r-label">Damage dealt</span><span class="r-num">${r.dmg}</span><span class="r-note">${r.casts.length} task${r.casts.length === 1 ? "" : "s"} cast</span></div>
        <div class="r-stat"><span class="r-label">Damage taken</span><span class="r-num">${r.dmgTaken}</span><span class="r-note">${r.kos.length ? `${r.kos.length} knocked out` : "no one fell"}</span></div>
      </div>
      <div>
        <h2 class="sect">Party</h2>
        <ul class="r-comps">${r.members
          .map((c) => {
            const a = ATTR[c.attr];
            const ups = [];
            if (c.lv1 > c.lv0)
              ups.push(`<span class="lvup">LV ${c.lv1} · +${(c.lv1 - c.lv0) * TUNE.pointsPerLevel} ${a.name}</span>`);
            if (c.m1 > c.m0) ups.push(`<span class="lvup">MASTERY ${c.m1}</span>`);
            if (c.sp1 > c.sp0) ups.push(`<span class="lvup">${SCHOOLS[a.school].name.toUpperCase()} ${c.sp1}</span>`);
            if (c.fl1 > c.fl0) ups.push(`<span class="lvup">FLEE ${c.fl1}</span>`);
            return `<li style="--c:${a.color}">
          <canvas class="px ${c.ko ? "is-ko" : ""}" data-sprite="comp:${c.id}" data-s="2"></canvas>
          <div><div>${esc(c.name)}</div><div class="meta">${a.cls} · LV ${c.lv1}${c.ko ? " · knocked out" : ""} ${ups.join("")}</div></div>
          <span class="num">${c.xp ? "+" + c.xp + " XP" : c.lost ? "−" + c.lost + " XP" : "—"}</span>
        </li>`;
          })
          .join("")}</ul>
      </div>
      <button class="btn primary" data-action="toCamp" style="align-self:flex-start">Return to camp</button>
    </section>
  </main>`;
}
