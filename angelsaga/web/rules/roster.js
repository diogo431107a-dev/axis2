import { ATTR, TUNE } from "../data.js";
import { addLog, cleanName, findHabit, maxHpOf, maxMpOf } from "./core.js";

// The roster and the party: calling, naming, noting and deleting companions.

/* ---------- party and roster ---------- */
export function joinParty(s, id) {
  if (s.party.includes(id)) return "already";
  if (s.party.length >= TUNE.partySize) return "full";
  s.party.push(id);
  return "ok";
}
export function benchMember(s, id) {
  s.party = s.party.filter((x) => x !== id);
}
export function swapMember(s, outId, inId) {
  const i = s.party.indexOf(outId);
  if (i >= 0 && !s.party.includes(inId)) s.party[i] = inId;
}
export function newHabit(id, name, attr, xp = 0, checkins = 0) {
  const h = {
    id,
    name,
    attr,
    xp,
    checkins,
    casts: 0,
    escapes: 0,
    lastActedTurn: 0,
    guardTurn: 0,
    hp: 0,
    mp: 0,
    koCount: 0,
    statuses: [],
    note: "",
    days: {}, // check-ins by local day, YYYY-MM-DD → count
    lastAt: null, // the moment of the last check-in
  };
  h.hp = maxHpOf(h);
  h.mp = maxMpOf(h);
  return h;
}
// Two companions can't share a name (case ignored), or the log couldn't tell them apart.
// exceptId leaves one companion out, so it can change only the capitals of its own name.
export const nameTaken = (s, name, exceptId) => {
  const n = String(name).trim().toLowerCase();
  return s.habits.some((h) => h.id !== exceptId && h.name.trim().toLowerCase() === n);
};

// Returns null when the name is already taken.
export function addHabit(s, { name, attr }) {
  name = cleanName(name);
  if (nameTaken(s, name)) return null;
  const h = newHabit("h" + s.nextId++, name, attr);
  h.hp = maxHpOf(h, s);
  s.habits.push(h);
  addLog(s, `${name} answers, and walks with you as a ${ATTR[attr].cls}.`);
  return h;
}
// A new name for a companion; nothing else about it changes. Returns "empty" or "taken" when it
// can't have it, else the companion. The log notes the change; older lines keep the old name.
export function renameHabit(s, id, name) {
  const h = findHabit(s, id);
  if (!h) return null;
  name = cleanName(name);
  if (!name) return "empty";
  if (name === h.name) return h;
  if (nameTaken(s, name, id)) return "taken";
  const old = h.name;
  h.name = name;
  addLog(s, `${old} is now called ${name}.`);
  return h;
}
// A companion's note: why this habit, what counts as doing it, what the current goal is.
export function setHabitNote(s, id, text) {
  const h = findHabit(s, id);
  if (h) h.note = String(text).trim().slice(0, TUNE.noteMax);
  return h;
}
// Deletes a companion for good: it leaves the party and the roster, and the attribute points it
// carried leave the hero's sheet with it, so the hero's level may drop. Fame stays.
export function removeHabit(s, id) {
  const h = findHabit(s, id);
  if (!h) return null;
  s.habits = s.habits.filter((x) => x.id !== id);
  s.party = s.party.filter((x) => x !== id);
  addLog(s, `${h.name} leaves the roster for good.`);
  return h;
}
