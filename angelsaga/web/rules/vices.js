import { ATTR, STATUSES, TUNE } from "../data.js";
import { DAY, addLog, applyStatus, cleanName, countSince, findVice, heroInfo, sheetAttr, standing } from "./core.js";

// Vices: naming them, what a tithe costs now, and paying it.

/* ---------- vices ---------- */
// Repeats hurt more: cost and drain grow by `growth` for each tithe paid in the last `window` days.
// Only time cools a vice: after `window` days without one, it is back to the price it was named with.
export const viceRecent = (v, now = Date.now()) => countSince(v.times, TUNE.vice.window, now);
export function viceNow(v, now = Date.now()) {
  const m = Math.pow(TUNE.vice.growth, viceRecent(v, now));
  return { cost: Math.round(v.cost * m), drain: Math.max(1, Math.round(v.drain * m)) };
}
// Two vices can't share a name (case ignored), or the log couldn't tell their tithes apart.
export const viceNameTaken = (s, name) => {
  const n = String(name).trim().toLowerCase();
  return s.vices.some((v) => v.name.trim().toLowerCase() === n);
};
// Returns null when the name is already taken.
export function addVice(s, { name, attr, cost, drain }) {
  name = cleanName(name);
  if (viceNameTaken(s, name)) return null;
  const v = { id: "v" + s.nextVid++, name, attr, cost, drain, count: 0, times: [] };
  s.vices.push(v);
  addLog(s, `${name} is named a vice.`);
  return v;
}
// Stops tracking a vice. The points it already took from the hero's sheet stay taken.
export function removeVice(s, id) {
  const v = findVice(s, id);
  if (!v) return null;
  s.vices = s.vices.filter((x) => x.id !== id);
  addLog(s, `${v.name} is no longer named a vice.`);
  return v;
}
// What logging a vice would do now, for asking before it is logged.
export function vicePreview(s, v, now = Date.now()) {
  const price = viceNow(v, now);
  return { drain: Math.min(price.drain, sheetAttr(s, v.attr)), cost: price.cost, canPay: s.hero.gold >= price.cost };
}
// Logging a vice is never blocked and never uses a turn. It takes points from the hero's sheet,
// charges gold, and if the purse can't cover it, an ailment strikes. The moment is kept in its history.
export function logVice(s, id, rng = Math.random, now = Date.now()) {
  const v = findVice(s, id);
  if (!v) return null;
  const price = viceNow(v, now);
  const hero0 = heroInfo(s).level;
  const drained = Math.min(price.drain, sheetAttr(s, v.attr));
  s.vicePenalty[v.attr] = (s.vicePenalty[v.attr] || 0) + drained;
  v.count++;
  v.times.push(now);
  const cut = now - TUNE.history.days * DAY;
  v.times = v.times.filter((t) => t >= cut);
  let paid = 0,
    ailment = null;
  if (s.hero.gold >= price.cost) {
    s.hero.gold -= price.cost;
    paid = price.cost;
  } else ailment = randomAilment(s, rng);
  const hero1 = heroInfo(s).level;
  const a = ATTR[v.attr];
  let text = `${v.name}: ${a.name} −${drained}${hero1 < hero0 ? ` (hero drops to LV ${hero1})` : ""}`;
  text +=
    paid || !price.cost
      ? `, −${paid} gold.`
      : ailment
        ? `. No gold to pay, so ${STATUSES[ailment.id].name} strikes ${ailment.whole ? "the whole party" : ailment.names[0]}.`
        : ". No gold to pay.";
  addLog(s, text, now);
  if (s.session) s.session.vices.push(v.name);
  return { v, drained, paid, ailment, hero0, hero1, text };
}

// One random ailment, on one random standing party member or (1 in 3) the whole party.
export function randomAilment(s, rng) {
  const pool = standing(s);
  if (!pool.length) return null;
  const ids = Object.keys(STATUSES);
  const id = ids[Math.floor(rng() * ids.length)];
  const targets = rng() < TUNE.status.wholeParty ? pool : [pool[Math.floor(rng() * pool.length)]];
  targets.forEach((u) => applyStatus(u, id));
  return { id, names: targets.map((u) => u.name), whole: targets.length > 1 };
}
