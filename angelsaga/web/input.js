import {
  askMember,
  decide,
  doFlee,
  doTravel,
  planChanged,
  planFor,
  runTurn,
  startBattle,
  stepAsk,
  updateBattleLog,
  updateCmd,
} from "./battle.js";
import { TUNE } from "./data.js";
import { openInn } from "./inn.js";
import { account, createHero, startOver } from "./net.js";
import { applyItem, buyItem, skipTier } from "./rules/camp.js";
import { addLog, isWiped, partyUnits } from "./rules/core.js";
import { applyDamage, chooseAngel, defeatEnemy, gameOver, upgradeAngel } from "./rules/fight.js";
import {
  addHabit,
  benchMember,
  joinParty,
  removeHabit,
  renameHabit,
  setHabitNote,
  swapMember,
} from "./rules/roster.js";
import { addTask, removeTask } from "./rules/spells.js";
import { addVice, logVice, removeVice } from "./rules/vices.js";
import { BT } from "./scene.js";
import { play, setVolume } from "./sound.js";
import { state } from "./state.js";
import { app, go, modal, render } from "./views.js";
import { showRanking } from "./views/fame.js";
import { inBattle } from "./views/parts.js";
import { closePicker, openPicker, renderModal } from "./views/picker.js";

/* =====================================================================
   INPUT
   ===================================================================== */
// Whether a battle is playing out, when nothing new may be started.
const busyInBattle = () => inBattle() && BT.busy;

export const ACTIONS = {
  nav: (d) => go(d.view),
  fight: () => startBattle(),
  // In battle, a choice is a decision for the turn's plan; nothing happens until the turn plays out.
  plan: (d) => decide(d.id, { kind: d.kind }),
  ask: (d) => askMember(d.id),
  endTurn: () => runTurn(),
  flee: () => doFlee(),
  toCamp: () => go("camp"),
  join: (d) => {
    if (joinParty(state, d.id) === "full") state.ui.swapFor = d.id;
    render();
  },
  bench: (d) => {
    benchMember(state, d.id);
    render();
  },
  swap: (d) => {
    swapMember(state, d.out, state.ui.swapFor);
    state.ui.swapFor = null;
    render();
  },
  cancelSwap: () => {
    state.ui.swapFor = null;
    render();
  },
  filter: (d) => {
    state.ui.filter = d.attr;
    state.ui.taskSchool = null;
    render();
  },
  toggleAdd: () => {
    state.ui.adding = !state.ui.adding;
    state.ui.formErr = "";
    render();
    if (state.ui.adding) {
      const n = document.getElementById("f-name");
      if (n) n.focus();
    }
  },
  toggleAddVice: () => {
    state.ui.addingVice = !state.ui.addingVice;
    state.ui.formErr = "";
    render();
    if (state.ui.addingVice) {
      const n = document.getElementById("vf-name");
      if (n) n.focus();
    }
  },
  dismissTurn: () => {
    if (state.lastTurn) state.lastTurn.dismissed = true;
    render();
  },
  buy: (d) => {
    if (buyItem(state, d.item)) play("buy");
    render();
  },
  inn: () => openInn(),
  askDelete: (d) => {
    state.ui.confirmDelete = { kind: d.kind, id: d.id };
    state.ui.confirmVice = null;
    render();
  },
  confirmDelete: () => {
    const c = state.ui.confirmDelete;
    state.ui.confirmDelete = null;
    if (c.kind === "habit") {
      removeHabit(state, c.id);
      if (state.ui.swapFor === c.id) state.ui.swapFor = null;
    } else removeVice(state, c.id);
    render();
  },
  cancelConfirm: () => {
    state.ui.confirmDelete = null;
    state.ui.confirmVice = null;
    if (state.ui.picker) renderModal();
    else render();
  },
  removeTask: (d) => {
    removeTask(state, d.id);
    render();
  },
  about: () => openPicker({ type: "about" }),
  help: () => openPicker({ type: "help" }),
  opening: () => openPicker({ type: "opening" }),
  // A hero who hasn't chosen an Angel chooses straight after the story.
  afterOpening: () => {
    if (state.angel.who) closePicker();
    else openPicker({ type: "angel" });
  },
  openAngel: () => {
    if (!busyInBattle()) openPicker({ type: "angel" });
  },
  pickAngel: (d) => {
    if (chooseAngel(state, d.who)) play("angel");
    closePicker();
    render();
  },
  // The Angels page: shards spent on an Angel, and the place given to another.
  upgradeAngel: (d) => {
    if (upgradeAngel(state, d.who)) play("angel");
    render();
  },
  switchAngel: (d) => {
    if (chooseAngel(state, d.who)) play("angel");
    render();
  },
  shards: () => {
    state.angel.shards += 30;
    render();
  },
  fillAngel: () => {
    state.angel.bar = TUNE.angel.bar - 0.5;
    render();
  },
  toggleSkills: (d) => {
    state.ui.skillsOpen[d.id] = !state.ui.skillsOpen[d.id];
    render();
  },
  toggleHistory: (d) => {
    state.ui.historyOpen[d.id] = !state.ui.historyOpen[d.id];
    render();
  },
  toggleChronicle: () => {
    state.ui.chronicleAll = !state.ui.chronicleAll;
    render();
  },
  editNote: (d) => {
    state.ui.noteFor = d.id;
    state.ui.renameFor = null;
    render();
    const n = document.querySelector("#note-form textarea");
    if (n) n.focus();
  },
  cancelNote: () => {
    state.ui.noteFor = null;
    render();
  },
  rename: (d) => {
    state.ui.renameFor = d.id;
    state.ui.noteFor = null;
    render();
    const n = document.querySelector("#rename-form input");
    if (n) {
      n.focus();
      n.select();
    }
  },
  cancelRename: () => {
    state.ui.renameFor = null;
    render();
  },
  openItems: (d) => {
    if (!busyInBattle()) openPicker({ type: "items", user: d.user });
  },
  openSpells: (d) => {
    if (!busyInBattle()) openPicker({ type: "spells", user: d.user });
  },
  cast: (d) => {
    const user = state.ui.picker.user;
    closePicker();
    decide(user, { kind: "spell", task: d.task });
  },
  pickItem: (d) => openPicker({ type: "target", item: d.item, user: state.ui.picker && state.ui.picker.user }),
  useOn: (d) => {
    const p = state.ui.picker;
    if (inBattle()) {
      closePicker();
      decide(p.user, { kind: "item", item: p.item, target: d.id });
      return;
    }
    if (applyItem(state, p.item, d.id)) play("heal");
    closePicker();
    render();
  },
  openVices: () => {
    if (!busyInBattle()) openPicker({ type: "vices" });
  },
  // Logging a vice asks first: the button shows what it will cost, and Log it confirms.
  logVice: (d) => {
    state.ui.confirmVice = d.id;
    state.ui.confirmDelete = null;
    if (state.ui.picker) renderModal();
    else render();
  },
  confirmVice: () => {
    const id = state.ui.confirmVice;
    state.ui.confirmVice = null;
    const r = logVice(state, id);
    if (r) play("vice");
    if (state.ui.picker && state.ui.picker.type === "vices") {
      state.ui.picker.result = r && r.text;
    }
    if (!inBattle()) {
      render();
      return;
    }
    updateCmd();
    updateBattleLog();
    renderModal();
    // an ailment may leave no one able to act (the foe rolls on), or everyone left decided
    if (!BT.busy) {
      const before = state.ui.picker;
      planChanged();
      if (BT.busy && before) closePicker();
    }
  },
  newVice: () => {
    state.ui.addingVice = true;
    state.ui.filter = "all";
    go("roster");
    const n = document.getElementById("vf-name");
    if (n) {
      n.closest("section").scrollIntoView({ block: "center" });
      n.focus({ preventScroll: true });
    }
  },
  openTravel: () => {
    if (!inBattle()) openPicker({ type: "travel" });
  },
  travel: (d) => doTravel(d.to),
  closePicker: () => closePicker(),
  gold: () => {
    state.hero.gold += 100;
    addLog(state, "Found a pouch of 100 gold (prototype tool).");
    render();
  },
  noGold: () => {
    state.hero.gold = 0;
    addLog(state, "The purse is empty (prototype tool).");
    render();
  },
  kill: () => {
    defeatEnemy(state);
    render();
  },
  skipTier: () => {
    skipTier(state);
    render();
  },
  wipe: () => {
    partyUnits(state).forEach((u) => applyDamage(state, u, u.hp));
    if (isWiped(state)) gameOver(state);
    render();
  },
  rankBy: (d) => showRanking(d.by),
  newCharacter: () => {
    state.ui.confirmReset = true;
    render();
  },
  cancelReset: () => {
    state.ui.confirmReset = false;
    render();
  },
  // Starting over opens the hero screen. The game stays as it is until Begin.
  startOver: () => {
    go("startover");
    const n = document.getElementById("c-hero");
    if (n) n.focus();
  },
  keepGame: () => go("account"),
  firstHabit: () => {
    state.ui.adding = true;
    state.ui.filter = "all";
    go("roster");
    const n = document.getElementById("f-name");
    if (n) n.focus();
  },
  dismissNotice: () => {
    account.notice = "";
    render();
  },
  reload: () => location.reload(),
};
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el || el.disabled || !(app.contains(el) || modal.contains(el))) return;
  const fn = ACTIONS[el.dataset.action];
  if (fn) fn(el.dataset, el);
});
app.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "volume") setVolume(el.value);
  if (el.dataset.out) {
    const out = document.getElementById(el.dataset.out);
    if (out) out.textContent = el.value;
  }
});
// Letting go of the volume slider plays a sample at the new volume.
app.addEventListener("change", (e) => {
  if (e.target.id === "volume") play("buy");
  if (e.target.name === "school") state.ui.taskSchool = e.target.value;
});
// Making a hero and the account page talk to the server. Their errors are written into the form
// in place, so what was typed stays; the button is disabled while the server answers.
const ACCOUNT_FORMS = {
  "create-hero-form": (v) => createHero(v.heroName, v.avatar || "knight"),
  "hero-form": (v) => startOver(v.heroName, v.avatar || "knight", v.legacy === "keep"),
};
async function submitAccountForm(f) {
  const values = Object.fromEntries(new FormData(f));
  const button = f.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const err = await ACCOUNT_FORMS[f.id](values, f);
    if (err) showFormError(f, err);
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}
function showFormError(f, text) {
  const out = f.querySelector(".form-err");
  if (out && out.isConnected) out.textContent = text;
}
app.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  if (ACCOUNT_FORMS[f.id]) {
    submitAccountForm(f);
    return;
  }
  if (f.id === "note-form") {
    setHabitNote(state, f.dataset.id, f.elements.note.value);
    state.ui.noteFor = null;
    render();
    return;
  }
  if (f.id === "rename-form") {
    const name = f.elements.name.value.trim();
    const r = renameHabit(state, f.dataset.id, name);
    if (r === "empty") showFormErr(f, "Give it a name first.");
    else if (r === "taken") showFormErr(f, `${name} already walks with you. Choose another name.`);
    else {
      state.ui.renameFor = null;
      render();
    }
    return;
  }
  const name = f.elements.name.value.trim();
  if (!name) {
    state.ui.formErr = "Give it a name first.";
    render();
    return;
  }
  state.ui.formErr = "";
  if (f.id === "add-form") {
    const attr = (f.querySelector('input[name="attr"]:checked') || {}).value || "body";
    const h = addHabit(state, { name, attr });
    if (!h) {
      showFormErr(f, `${name} already walks with you. Give this one another name.`);
      return;
    }
    state.ui.adding = false;
    if (state.ui.filter !== attr) state.ui.filter = "all";
    joinParty(state, h.id); // with the party full, the new companion waits on the bench
  } else if (f.id === "vice-form") {
    const attr = (f.querySelector('input[name="attr"]:checked') || {}).value || "body";
    const v = addVice(state, { name, attr, drain: +f.elements.drain.value, cost: +f.elements.cost.value });
    if (!v) {
      showFormErr(f, `${name} is already named a vice. Give this one another name.`);
      return;
    }
    state.ui.addingVice = false;
    if (state.ui.filter !== attr) state.ui.filter = "all";
  } else if (f.id === "task-form") {
    const school = (f.querySelector('input[name="school"]:checked') || {}).value || "force";
    addTask(state, { name, school });
    state.ui.taskSchool = school;
    render();
    const n = document.getElementById("tf-name");
    if (n) n.focus();
    return;
  }
  render();
});
// Shows an error in a form without redrawing it, so what was typed and chosen stays, and selects the name.
function showFormErr(f, text) {
  let el = f.querySelector(".form-err");
  if (!el) {
    el = document.createElement("span");
    el.className = "form-err";
    f.querySelector(".form-actions").prepend(el);
  }
  el.textContent = text;
  f.elements.name.focus();
  f.elements.name.select();
}
// The battle's keys, for the member whose decision is asked for. 1 to 5 move the box to that member.
const BATTLE_KEYS = {
  a: () => planFor("attack"),
  s: () => planFor("spell"),
  i: () => planFor("item"),
  g: () => planFor("guard"),
  " ": () => planFor("skip"),
  p: () => stepAsk(-1),
  n: () => stepAsk(1),
  enter: () => runTurn(),
  r: () => doFlee(),
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.ui.picker) {
    closePicker();
    return;
  }
  // Up and down move through a list's choices; Enter picks one.
  if (state.ui.picker && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    const picks = [...modal.querySelectorAll(".pick:not(:disabled)")];
    if (!picks.length) return;
    e.preventDefault();
    const i = picks.indexOf(document.activeElement);
    picks[(i + (e.key === "ArrowDown" ? 1 : -1) + picks.length) % picks.length].focus();
    return;
  }
  if (!inBattle() || state.ui.picker || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest && e.target.closest("input, textarea, select")) return;
  const key = e.key.toLowerCase();
  const n = parseInt(e.key, 10);
  const id = n >= 1 && n <= TUNE.partySize ? state.party[n - 1] : null;
  const fn = id ? () => askMember(id) : BATTLE_KEYS[key];
  if (!fn) return;
  // Space and Enter would also press a focused button, and Space would scroll the page.
  e.preventDefault();
  if (BT.busy || e.repeat) return;
  fn();
});
