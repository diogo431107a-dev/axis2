import { ANGELS } from "../data.js";
import { addLog, spawnEnemy } from "./core.js";

// The shape of a game: a new one, its version, and the steps that bring older saves up to date.

// The version of the state object. A change that reshapes it raises this and adds a step to
// MIGRATIONS below, which brings older saves up to date when they are loaded.
export const GAME_VERSION = 8;

// Saves before version 7 kept no dates: history starts empty, and vices lose the old heat.
export function upgradeToDated(s) {
  s.habits.forEach((h) => {
    h.days = {};
    h.lastAt = null;
  });
  s.vices.forEach((v) => {
    v.times = [];
    delete v.heat;
  });
}

// Steps that bring an older save up to date, by the version they upgrade from:
// { 4: s => { … } } turns a version 4 state into version 5. Add one whenever GAME_VERSION goes up.
const MIGRATIONS = {
  // Companions get a note, and players who started before the story get to read it once.
  4: (s) => {
    s.habits.forEach((h) => {
      h.note = "";
    });
    s.openingSeen = false;
  },
  // The Angel's place stands empty until the hero chooses who stands there.
  5: (s) => {
    s.angel = freshAngel();
  },
  // Companions and vices start keeping dates, and a vice's price now cools with time, not victories.
  6: upgradeToDated,
  // The Angels gain levels, bought with the shards bosses leave. Bosses already beaten leave none.
  7: (s) => {
    s.angel.shards = 0;
    s.angel.levels = freshLevels();
  },
};

// Brings a loaded save up to GAME_VERSION, one step at a time.
export function upgradeSave(s) {
  while (s.v < GAME_VERSION) {
    MIGRATIONS[s.v](s);
    s.v++;
  }
  return s;
}

// What only this page needs: the view, open forms and pickers. Never saved.
export function freshUi(view = "camp") {
  return {
    view,
    filter: "all",
    taskSchool: null,
    adding: false,
    addingVice: false,
    swapFor: null,
    noteFor: null,
    renameFor: null,
    skillsOpen: {},
    historyOpen: {},
    chronicleAll: false,
    confirmReset: false,
    confirmDelete: null,
    confirmVice: null,
    formErr: "",
    picker: null,
    rankBy: "fame",
    avatarPick: "knight",
  };
}

// The Angel's place, before anyone stands in it. deeds and dealt are this turn's, for the bar. The
// shards and every Angel's level belong to the hero, whoever stands in the place.
export const freshLevels = () => Object.fromEntries(Object.keys(ANGELS).map((who) => [who, 1]));
export const freshAngel = () => ({
  who: null,
  bar: 0,
  left: 0,
  arriving: false,
  deeds: 0,
  dealt: 0,
  shards: 0,
  levels: freshLevels(),
});

// A new game: no companions, vices or tasks yet, some gold and a starter bag.
export function seed(character = {}) {
  const s = {
    v: GAME_VERSION,
    turn: 1,
    hero: { name: character.name || "Wanderer", avatar: character.avatar || "knight", gold: 80 },
    habits: [],
    party: [],
    nextId: 1,
    vices: [],
    nextVid: 1,
    vicePenalty: {},
    tasks: [],
    nextTid: 1,
    enemy: spawnEnemy(0),
    frontIndex: 0,
    frontSaved: null,
    seen: {},
    defeated: {},
    fame: 0,
    dragonKills: 0,
    loops: 0,
    bag: { potion: 3, ether: 1, feather: 1, eliteFeather: 0, antidote: 1, remedy: 0 },
    anthem: null,
    ward: null,
    angel: freshAngel(),
    log: [],
    openingSeen: false,
    session: null,
    lastRewards: null,
    lastTurn: null,
    ui: freshUi(),
  };
  s.seen[s.enemy.key] = true;
  addLog(s, "The party makes camp. Something small rustles in the grass.");
  return s;
}
