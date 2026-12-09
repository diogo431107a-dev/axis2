import { signInUrl } from "@axis2/heimdall2-client/browser";
import { addLog } from "./rules/core.js";
import { finishSession, summaryOf } from "./rules/progress.js";
import { freshUi, seed, upgradeSave } from "./rules/save.js";
import { setState, state } from "./state.js";
import { render } from "./views.js";

/* =====================================================================
   SERVER — the player's hero, loading and saving the game, the ranking
   ===================================================================== */
// Signing in is Heimdall 2's: a page without a Heimdall 2 session goes there and comes back, and a
// user whose plan doesn't include Angel Saga is shown the plans there.
// player: the signed-in player's hero ({ heroName, avatar }), or null before they have made one.
// me: their Heimdall 2 account ({ name, username, tierLabel, accountUrl }), shown only on their own
// Account page.
// rank: the player's place by fame, for the hero sheet. notice: a message shown under the top bar.
export const account = { player: null, me: null, rank: null, rankAt: 0, notice: "", saveFailing: false };

/** Leaves for Heimdall 2's sign-in page, which brings the browser back here afterwards. */
function goSignIn(loginUrl) {
  reloading = true;
  location.replace(signInUrl(loginUrl));
}

/** Calls the API. Never throws: a network failure is { status: 0 } with an error to show. */
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch("/api" + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { status: 0, data: { error: "Can't reach the server. Check the connection and try again." } };
  }
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  return { status: res.status, data };
}

/* ---------- saving ---------- */
// The game is saved whole, a moment after anything changes, so a reload never loses (or undoes)
// a turn. Each save names the revision it builds on; if another tab or device saved in between,
// the server refuses it and hands back the newer game, which this page then shows.
let revision = 0;
let savedJson = null;
let saving = false;
let reloading = false;

// A notice that should outlive a reload of the page.
const NOTICE_KEY = "angelsaga:notice";

/** Reloads the page with a notice to show. Stops whatever the page was doing, a battle included. */
function reloadWith(notice) {
  reloading = true;
  try {
    sessionStorage.setItem(NOTICE_KEY, notice);
  } catch {
    // storage unavailable: reload without the notice
  }
  location.reload();
}

const snapshot = (s) => {
  const game = { ...s };
  delete game.ui;
  return JSON.stringify(game);
};

/** The game from a save, brought up to date, with a fresh page state. */
function adopt(save) {
  const s = save.state;
  upgradeSave(s);
  // A battle saved mid-way picks up where it was. One saved as the party fell goes straight to its report.
  const fell = !!(s.session && s.session.gameOver);
  if (fell) s.lastRewards = finishSession(s);
  s.ui = freshUi(fell && s.lastRewards ? "rewards" : s.session ? "battle" : "camp");
  setState(s);
  revision = save.revision;
  savedJson = snapshot(s);
}

/** A new game for the signed-in player, saved on the next tick. */
function newGame() {
  const p = account.player;
  setState(seed({ name: p.heroName, avatar: p.avatar }));
  addLog(state, `${p.heroName} takes up the lead. The road begins in the Cellar Meadows.`);
  revision = 0;
  savedJson = null;
}

/** The story's opening, shown once to each hero, and then the choice of who stands in the Angel's place. */
function offerOpening() {
  if (!state.openingSeen) {
    state.openingSeen = true;
    state.ui.picker = { type: "opening" };
  } else if (!state.angel.who) state.ui.picker = { type: "angel" };
}

function updateSaveChip() {
  const chip = document.getElementById("hud-save");
  if (chip) chip.hidden = !account.saveFailing;
}

async function saveNow(keepalive = false) {
  if (!account.player || !state || saving || reloading) return;
  const json = snapshot(state);
  if (json === savedJson) return;
  saving = true;
  const body = `{"baseRevision":${revision},"state":${json},"summary":${JSON.stringify(summaryOf(state))}}`;
  try {
    const res = await fetch("/api/save", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body,
      // A page being closed may only send small bodies this way; a bigger game is sent normally.
      keepalive: keepalive && body.length < 60000,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      revision = data.revision;
      savedJson = json;
      account.saveFailing = false;
    } else if (res.status === 409 && data.code === "no-hero") {
      reloadWith("This hero is no longer in play.");
    } else if (res.status === 409) {
      // Another tab or device saved first. Its game is the one that counts.
      reloadWith("This game was played on another device or tab. Showing the latest.");
    } else if (res.status === 401 && data.loginUrl) {
      // The Heimdall 2 session ended (or the plan did). What wasn't saved is lost; signing in again brings back the rest.
      goSignIn(data.loginUrl);
    } else account.saveFailing = true;
  } catch {
    account.saveFailing = true;
  } finally {
    saving = false;
    updateSaveChip();
  }
}

setInterval(saveNow, 1000);
addEventListener("pagehide", () => saveNow(true));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveNow(true);
});

/* ---------- starting ---------- */
/** The hero creation screen, for a player who hasn't made a hero yet. */
function showCreate(notice = "") {
  setState(seed());
  state.ui = freshUi("welcome");
  account.player = null;
  account.notice = notice;
  account.rank = null;
  revision = 0;
  savedJson = null;
  render();
}

/** A page for when Angel Saga can't be reached or can't load: the reason, and a button to try again. */
function showTrouble(notice) {
  setState(seed());
  state.ui = freshUi("trouble");
  account.player = null;
  account.notice = notice;
  render();
}

async function loadGame() {
  const { status, data } = await api("GET", "/save");
  if (status === 200) adopt(data);
  else if (status === 404) newGame();
  else if (status === 409)
    return showCreate(); // the hero was deleted meanwhile
  else return showTrouble(data.error || "Couldn't load your game. Try again in a moment.");
  offerOpening();
  render();
  refreshRank(true);
}

/** Where the page starts: Heimdall 2's sign-in, the hero creation, or the player's game. */
export async function boot() {
  const { status, data } = await api("GET", "/me");
  if (status === 401 && data.loginUrl) return goSignIn(data.loginUrl);
  try {
    account.notice = sessionStorage.getItem(NOTICE_KEY) || "";
    sessionStorage.removeItem(NOTICE_KEY);
  } catch {
    // storage unavailable: no notice
  }
  if (status !== 200) return showTrouble(data.error || "Angel Saga can't be reached. Try again in a moment.");
  account.me = {
    name: data.name,
    username: data.username,
    tierLabel: data.tierLabel || "",
    accountUrl: data.accountUrl || "",
  };
  if (!data.hero) return showCreate(account.notice);
  account.player = data.hero;
  await loadGame();
}

/** Makes the player's first hero and starts their game. Returns an error to show, or null. */
export async function createHero(heroName, avatar) {
  const { status, data } = await api("POST", "/hero", { heroName, avatar });
  if (status !== 201) return data.error || "Couldn't make your hero. Try again.";
  account.player = data;
  account.notice = "";
  newGame();
  offerOpening();
  render();
  window.scrollTo(0, 0);
  refreshRank(true);
  return null;
}

/* ---------- the account page ---------- */
/**
 * Starts over: a new hero takes the player's place, and the server drops the old game in the same
 * step. With `keepLegacy` the old hero stays in the Hall of Fame as a legacy (only one past the
 * first boss may); otherwise the new hero takes its row. Returns an error to show, or null.
 */
export async function startOver(heroName, avatar, keepLegacy) {
  // The old game is saved first, so no late save of it can land after the new hero's.
  await saveNow();
  const { status, data } = await api("PUT", "/hero", { heroName, avatar, keepLegacy });
  if (status !== 200) return data.error || "Couldn't make the new hero.";
  account.player = data;
  newGame();
  offerOpening();
  render();
  window.scrollTo(0, 0);
  refreshRank(true);
  return null;
}

/* ---------- the ranking ---------- */
/** The ranking, by "fame" or "level": { rows, you }, or null if it couldn't be loaded. */
export async function fetchRanking(by) {
  await saveNow(); // so the player's own row is up to date
  const { status, data } = await api("GET", "/ranking?by=" + by);
  return status === 200 ? data : null;
}

/** Refreshes the player's rank by fame on the hero sheet, at most every 30 seconds. */
export async function refreshRank(force = false) {
  if (!account.player || (!force && Date.now() - account.rankAt < 30_000)) return;
  account.rankAt = Date.now();
  const r = await fetchRanking("fame");
  const rank = r && r.you ? r.you.rank : null;
  if (rank !== account.rank) {
    account.rank = rank;
    if (state.ui.view === "camp" && !state.ui.picker) render();
  }
}
