import { ITEMS, TUNE } from "../data.js";
import { state } from "../state.js";
import { coin } from "./parts.js";

// The Shop.

export function shopView() {
  const s = state;
  return `<main style="display:flex;flex-direction:column;gap:16px">
    <div class="page-head">
      <div>
        <h1 class="page-title">Shop</h1>
        <p class="page-sub">Coin earned on the road, spent on staying on it.</p>
      </div>
      <span class="chip">${coin}<span class="num">${s.hero.gold}</span></span>
    </div>
    <div class="shop-grid">${Object.keys(ITEMS)
      .map((k) => {
        const it = ITEMS[k],
          price = TUNE.items[k].price,
          owned = s.bag[k];
        return `<article class="win item-card">
        <div class="item-top">
          <canvas class="px" data-sprite="item:${k}" data-s="5"></canvas>
          <div><div class="item-name">${it.name}</div><p class="item-desc">${it.desc}</p></div>
        </div>
        <div class="item-foot">
          <span class="price">${coin}${price}<span class="foot-note" style="font-family:var(--body)">· you own ${owned}</span></span>
          <span class="acts">
            ${owned ? `<button class="btn small" data-action="pickItem" data-item="${k}">Use</button>` : ""}
            <button class="btn small primary" data-action="buy" data-item="${k}" ${s.hero.gold < price ? "disabled" : ""}>Buy</button>
          </span>
        </div>
      </article>`;
      })
      .join("")}
    </div>
  </main>`;
}
