import { account, fetchRanking } from "../net.js";
import { fameTitle, regionReached } from "../rules/progress.js";
import { state } from "../state.js";
import { render } from "../views.js";
import { esc } from "./parts.js";

// The Hall of Fame: every hero, legacies too, ranked, loaded from the server (state.ui.ranking). It
// shows only heroes, never whose they are; the player's own are marked.
export function fameView() {
  const s = state,
    by = s.ui.rankBy || "fame",
    r = s.ui.ranking;
  const row = (r) => `<tr class="${r.you ? "you" : ""}">
          <td class="num">${r.rank}</td>
          <td><span class="rank-who"><canvas class="px" data-sprite="avatar:${esc(r.avatar)}" data-s="2"></canvas><span><b>${esc(r.heroName)}</b>${r.you ? " (you)" : r.yours ? " (your legacy)" : ""}<span class="t">${esc(fameTitle({ ...r, name: r.heroName }))}</span></span></span></td>
          <td class="r num">${r.fame}</td>
          <td class="r num">${r.level}</td>
          <td>${esc(regionReached(r.front))}</td>
        </tr>`;
  let body;
  if (!r || r.loading) body = '<p class="page-sub">Gathering the heralds…</p>';
  else if (r.failed) body = '<p class="page-sub">The Hall of Fame couldn\'t be loaded. Try again in a moment.</p>';
  else if (!r.rows.length) body = '<p class="page-sub">The heralds have no one to sing of yet.</p>';
  else {
    const below = r.you && !r.rows.some((x) => x.you);
    body = `<table class="rank-table">
        <thead><tr><th>#</th><th>Hero</th><th class="r ${by === "fame" ? "rank-sorted" : ""}">Fame</th><th class="r ${by === "level" ? "rank-sorted" : ""}">Level</th><th>Furthest region</th></tr></thead>
        <tbody>${r.rows.map(row).join("")}${below ? row(r.you) : ""}</tbody>
      </table>`;
  }
  const yours = r && r.you ? ` You are rank #${r.you.rank} by ${by}.` : "";
  return `<main style="display:flex;flex-direction:column;gap:16px">
    <div class="page-head">
      <div>
        <h1 class="page-title">Hall of Fame</h1>
        <p class="page-sub">What the heralds sing.${yours}</p>
      </div>
    </div>
    <div class="filters" role="group" aria-label="Rank by">
      <button class="fchip" data-action="rankBy" data-by="fame" aria-pressed="${by === "fame"}">By fame</button>
      <button class="fchip" data-action="rankBy" data-by="level" aria-pressed="${by === "level"}">By level</button>
    </div>
    <section class="win rank-wrap">${body}</section>
  </main>`;
}

/** Loads the ranking for the Hall of Fame and shows it, if the page is still there. */
export async function showRanking(by) {
  state.ui.rankBy = by;
  state.ui.ranking = { loading: true };
  render();
  const data = await fetchRanking(by);
  if (state.ui.view !== "fame" || state.ui.rankBy !== by) return;
  state.ui.ranking = data || { failed: true };
  if (data && data.you) account.rank = by === "fame" ? data.you.rank : account.rank;
  render();
}
