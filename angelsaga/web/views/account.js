import { AVATARS, HERO_NAME_MAX, LEGACY_FRONT } from "../data.js";
import { account } from "../net.js";
import { volume } from "../sound.js";
import { state } from "../state.js";
import { esc, noticeBar } from "./parts.js";

// The hero screen (the first visit, and starting over), the page for when Angel Saga can't load,
// and the Account page. Signing in and out is Heimdall 2's, and so is removing a player: there is no deleting
// a hero here.

/** Whether the hero in play has beaten the first boss, and so may stay as a legacy. */
const earnedLegacy = () => state.frontIndex >= LEGACY_FRONT;

// The hero looks to pick from.
function avatarPicker(pick) {
  return `<fieldset class="field" style="border:0;padding:0;margin:0">
    <span>Choose your look</span>
    <div class="avatar-pick">${AVATARS.map(
      (a) => `<label><input type="radio" name="avatar" value="${a.id}" ${a.id === pick ? "checked" : ""}>
      <span class="av"><canvas class="px" data-sprite="avatar:${a.id}" data-s="4"></canvas><span>${a.name}</span></span></label>`,
    ).join("")}</div>
  </fieldset>`;
}
// The hero's name.
function heroNameField(id, label, value = "") {
  return `<div class="field">
    <label for="${id}">${label} <span class="hint-inline">(up to ${HERO_NAME_MAX} letters, in the Hall of Fame)</span></label>
    <input class="text-in" id="${id}" name="heroName" required maxlength="${HERO_NAME_MAX}" value="${esc(value)}" placeholder="e.g. Rowan, Breaker of Idle Mornings" autocomplete="off">
  </div>`;
}

// Starting over with a hero past the first boss: keep it in the Hall of Fame as a legacy, or let it
// go. Neither is chosen beforehand, so the player has to answer. Before the boss there is no choice.
function legacyChoice(p) {
  const name = esc(p.heroName);
  if (!earnedLegacy()) {
    return `<p class="page-sub">${name} hasn't beaten the Cellar Meadows' boss, so it leaves no legacy: your new hero takes its place in the Hall of Fame.</p>`;
  }
  return `<fieldset class="field legacy-pick">
    <span>What becomes of ${name}?</span>
    <label><input type="radio" name="legacy" value="keep" required>
      <span><b>Keep ${name} in the Hall of Fame as a legacy.</b> It stays there as it is now, and your new hero gets a row of its own.</span></label>
    <label><input type="radio" name="legacy" value="go" required>
      <span><b>Let ${name} go.</b> Your new hero takes its row and starts from nothing. For a game that was only a try.</span></label>
  </fieldset>`;
}

// The hero screen. On a player's first visit they name their hero; starting over, a new hero takes
// the old one's place, and the old game stays until Begin. Errors are written into the form's
// .form-err in place, so what was typed stays.
function heroScreen(again) {
  const p = account.player;
  return `<main class="welcome">
    <h1 class="welcome-title">ANGEL<br>SAGA</h1>
    <p class="welcome-intro">Every habit you keep calls a companion out of the dark. Every deed done is a blow against the Dragon's brood. Who will lead them?</p>
    ${noticeBar()}
    <section class="win">
      <form id="${again ? "hero-form" : "create-hero-form"}" class="welcome-form" autocomplete="off">
        <p class="page-sub">${
          again
            ? "A new hero starts from nothing: every companion, vice, task, item, foe and point of fame goes."
            : "Choose the name the Hall of Fame will remember. It is all anyone else sees of you here."
        }</p>
        ${again ? legacyChoice(p) : ""}
        ${heroNameField("c-hero", again ? "New hero name" : "Hero name")}
        ${avatarPicker(again ? p.avatar : "knight")}
        <span class="form-err" role="alert"></span>
        <div class="form-actions">${
          again ? '<button type="button" class="btn" data-action="keepGame">Keep my game</button>' : ""
        }<button type="submit" class="btn primary">Begin</button></div>
      </form>
    </section>
  </main>`;
}
export const welcomeView = () => heroScreen(false);
export const startOverView = () => heroScreen(true);

// Angel Saga couldn't be reached, or the game couldn't be loaded.
export function troubleView() {
  return `<main class="welcome">
    <h1 class="welcome-title">ANGEL<br>SAGA</h1>
    ${noticeBar()}
    <button class="btn primary" data-action="reload">Try again</button>
  </main>`;
}

export function accountView() {
  const p = account.player;
  const me = account.me ?? { name: "", username: "", tierLabel: "", accountUrl: "" };
  return `<main style="display:flex;flex-direction:column;gap:16px;max-width:760px;width:100%;margin:0 auto">
    <div class="page-head">
      <div>
        <h1 class="page-title">Account</h1>
        <p class="page-sub">You play as <b>${esc(me.name)}</b> (${esc(me.username)})${me.tierLabel ? `, on the ${esc(me.tierLabel)} plan` : ""}. Only you see it: the Hall of Fame knows you as ${esc(p.heroName)}. Your game is saved on the server as you play, so you can carry on from any device.</p>
        ${me.accountUrl ? `<p class="page-sub"><a href="${esc(me.accountUrl)}">Your account and plan</a> are in Heimdall 2.</p>` : ""}
      </div>
    </div>
    <section class="win">
      <h2 class="sect">Sound</h2>
      <div class="slider"><label for="volume">Volume <output id="volume-v">${volume()}</output></label>
        <input type="range" id="volume" min="0" max="100" step="5" value="${volume()}" data-out="volume-v"></div>
      <p class="hint">Sounds play at this volume on this device. 0 is silent.</p>
    </section>
    <section class="win">
      <h2 class="sect">Your data</h2>
      <div class="inn-row"><p class="inn-text">Every hero you have played, with its record in the Hall of Fame and its saved game, as one JSON file to keep or read. It can't be imported back: games are played, not written.</p>
      <a class="btn small" href="/api/data" download>Download</a></div>
    </section>
    <section class="win">
      <h2 class="sect">Start over</h2>
      ${
        state.ui.confirmReset
          ? `<div class="inn-row"><p class="inn-text">Every companion, vice, task, item, foe and point of fame goes, and a new hero takes ${esc(p.heroName)}'s place.${earnedLegacy() ? ` ${esc(p.heroName)} has beaten the first boss, so you may keep it in the Hall of Fame as a legacy.` : ""} Next you choose the new hero's name and look; until you press Begin, nothing is lost.</p>
          <div class="form-actions"><button class="btn small" data-action="cancelReset">Keep my game</button>
          <button class="btn small danger" data-action="startOver">Start over</button></div></div>`
          : `<div class="inn-row"><p class="inn-text">Leave this game behind and begin again with a new hero.</p>
          <button class="btn small danger" data-action="newCharacter">Start over</button></div>`
      }
    </section>
  </main>`;
}
