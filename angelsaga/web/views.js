import { battleView, updateBattleLog, updateCmd } from "./battle.js";
import { account, refreshRank } from "./net.js";
import { startScene, stopScene } from "./scene.js";
import { hydrate } from "./sprites.js";
import { state } from "./state.js";
import { accountView, startOverView, troubleView, welcomeView } from "./views/account.js";
import { angelsView } from "./views/angels.js";
import { bestiaryView } from "./views/bestiary.js";
import { campView } from "./views/camp.js";
import { fameView, showRanking } from "./views/fame.js";
import { coin, inBattle, noticeBar } from "./views/parts.js";
import { renderModal } from "./views/picker.js";
import { rewardsView } from "./views/rewards.js";
import { rosterView } from "./views/roster.js";
import { shopView } from "./views/shop.js";
import { spellbookView } from "./views/spellbook.js";

// Drawing the page: the top bar and whichever screen is open. Each screen is in views/, and the
// pieces they share are in views/parts.js. The battle screen is in battle.js.

export const app = document.getElementById("app");
export const modal = document.getElementById("modal");

export function header() {
  const tabs = [
    ["camp", "Camp"],
    ["roster", "Roster"],
    ["spellbook", "Spellbook"],
    ["angels", "Angels"],
    ["shop", "Shop"],
    ["bestiary", "Bestiary"],
    ["fame", "Hall of Fame"],
    ["account", "Account"],
  ];
  return `<header class="top">
    <button class="logo" data-action="about" title="About Angel Saga">ANGEL<br>SAGA</button>
    ${
      inBattle()
        ? ""
        : `<nav class="tabs" aria-label="Sections">${tabs
            .map(
              ([v, l]) =>
                `<button class="tab" data-action="nav" data-view="${v}" ${state.ui.view === v ? 'aria-current="page"' : ""}>${l}</button>`,
            )
            .join("")}</nav>`
    }
    <div class="hud">
      <button class="btn small" data-action="help" title="Help" aria-label="Help">?</button>
      <span class="chip warn" id="hud-save" title="Your progress is kept on this page and sent again every second" ${account.saveFailing ? "" : "hidden"}>Not saved · retrying</span>
      <span class="chip">Turn <span class="num" id="hud-turn">${state.turn}</span></span>
      <span class="chip" title="Gold">${coin}<span class="num" id="hud-gold">${state.hero.gold}</span></span>
    </div>
  </header>`;
}
// Shortcuts for trying the game out, only in development (pnpm dev): the Hall of Fame is real.
export function debugStrip() {
  if (!import.meta.env.DEV || inBattle()) return "";
  return `<footer class="debug" aria-label="Prototype tools">
    <span>Development tools. They change the saved game.</span>
    <button class="btn small" data-action="gold">+100 gold</button>
    <button class="btn small" data-action="noGold">Gold to 0</button>
    <button class="btn small" data-action="kill">Defeat current foe</button>
    <button class="btn small" data-action="skipTier">Skip to next tier</button>
    <button class="btn small" data-action="wipe">Wipe party</button>
    <button class="btn small" data-action="fillAngel">Fill the Angel's bar</button>
    <button class="btn small" data-action="shards">+30 angel shards</button>
  </footer>`;
}

export const VIEWS = {
  welcome: welcomeView,
  trouble: troubleView,
  startover: startOverView,
  account: accountView,
  camp: campView,
  roster: rosterView,
  spellbook: spellbookView,
  angels: angelsView,
  shop: shopView,
  bestiary: bestiaryView,
  fame: fameView,
  battle: battleView,
  rewards: rewardsView,
};
export function render() {
  const view = state.ui.view;
  // The hero screen and the trouble page stand apart from the game, so they have no top bar.
  const bare = view === "welcome" || view === "startover" || view === "trouble" || !account.player;
  app.innerHTML = (bare ? "" : header() + noticeBar()) + VIEWS[view]() + (bare ? "" : debugStrip());
  hydrate(app);
  if (inBattle()) {
    startScene();
    updateCmd();
    updateBattleLog();
  } else stopScene();
  renderModal();
}
export function go(view) {
  state.ui.view = view;
  state.ui.swapFor = null;
  state.ui.noteFor = null;
  state.ui.renameFor = null;
  state.ui.picker = null;
  state.ui.formErr = "";
  state.ui.confirmReset = false;
  state.ui.confirmDelete = null;
  state.ui.confirmVice = null;
  if (view === "fame") showRanking(state.ui.rankBy || "fame");
  else render();
  if (view === "camp") refreshRank();
  window.scrollTo(0, 0);
}
