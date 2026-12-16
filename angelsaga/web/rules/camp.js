import { ENEMIES, ITEMS, TIERS, TUNE } from "../data.js";
import {
  addLog,
  atFront,
  cureStatus,
  enemyDef,
  enemyName,
  findHabit,
  hasStatus,
  isKO,
  maxHpOf,
  maxMpOf,
  spawnEnemy,
} from "./core.js";

// Between battles: the shop's items, the inn, and travelling back along the road. An item used in
// battle goes through applyItem too.

/* ---------- items, inn ---------- */

// "1 Ether", "2 Remedies".
export const itemCount = (key, n) => {
  const name = ITEMS[key].name;
  return `${n} ${n === 1 ? name : name.endsWith("y") ? name.slice(0, -1) + "ies" : name + "s"}`;
};

export function buyItem(s, key) {
  const price = TUNE.items[key].price;
  if (s.hero.gold < price) return false;
  s.hero.gold -= price;
  s.bag[key]++;
  addLog(s, `Bought a${/^[AEIOU]/.test(ITEMS[key].name) ? "n" : ""} ${ITEMS[key].name} for ${price} gold.`);
  return true;
}
export function canUse(key, u, s) {
  if (key === "potion") return !isKO(u) && u.hp < maxHpOf(u, s);
  if (key === "ether") return !isKO(u) && u.mp < maxMpOf(u);
  if (key === "antidote") return hasStatus(u, "poison");
  if (key === "remedy") return u.statuses.length > 0;
  return isKO(u);
}
// Returns the text and a value (HP, MP or cure worth) used as engagement credit when used in battle.
export function applyItem(s, key, id) {
  const u = findHabit(s, id);
  if (!u || !s.bag[key] || !canUse(key, u, s)) return null;
  s.bag[key]--;
  const max = maxHpOf(u, s);
  let text, value;
  if (key === "potion") {
    value = Math.min(max - u.hp, Math.ceil(max * TUNE.items.potion.heal));
    u.hp += value;
    text = `${u.name} drinks a Health Potion (+${value} HP).`;
  } else if (key === "ether") {
    value = Math.min(maxMpOf(u) - u.mp, TUNE.items.ether.mp);
    u.mp += value;
    text = `${u.name} drinks an Ether (+${value} MP).`;
  } else if (key === "antidote" || key === "remedy") {
    value = Math.round(max * 0.1 * cureStatus(u, key === "antidote" ? ["poison"] : null));
    text = `${u.name} takes ${key === "antidote" ? "an Antidote" : "a Remedy"} and feels clear.`;
  } else {
    u.hp = key === "feather" ? 1 : Math.max(1, Math.ceil(max * TUNE.items.eliteFeather.revive));
    value = u.hp + Math.round(max * 0.2);
    text = `${u.name} rises again with ${u.hp} HP.`;
  }
  addLog(s, text);
  return { u, text, value };
}
// Inns are priced by the region the party is in, so travelling back to an easy region is a cheap way to recover.
export const innCost = (s) => TUNE.innPerTier * enemyDef(s.enemy).tier;
export const innNeeded = (s) =>
  s.habits.some((u) => !isKO(u) && (u.hp < maxHpOf(u, s) || u.mp < maxMpOf(u) || u.statuses.length));
// The inn restores every standing member's HP and MP and cures their ailments. It never revives.
export function restAtInn(s) {
  const cost = innCost(s);
  if (s.hero.gold < cost || !innNeeded(s)) return false;
  s.hero.gold -= cost;
  for (const u of s.habits)
    if (!isKO(u)) {
      u.hp = maxHpOf(u, s);
      u.mp = maxMpOf(u);
      u.statuses = [];
    }
  addLog(s, `The party rests at the inn for ${cost} gold and wakes refreshed.`);
  return true;
}

/* ---------- travel (camp only) ---------- */
// Foes you can travel back to: the strongest version of each kind already passed on the road.
export function travelOptions(s) {
  const best = {};
  for (let i = 0; i < s.frontIndex; i++) best[ENEMIES[i % ENEMIES.length].key] = i;
  return Object.values(best)
    .filter((i) => i !== s.enemy.index)
    .sort((a, b) => (a % ENEMIES.length) - (b % ENEMIES.length));
}
export function travelTo(s, index) {
  if (index >= s.frontIndex || index === s.enemy.index) return false;
  if (atFront(s)) s.frontSaved = s.enemy;
  s.enemy = spawnEnemy(index);
  addLog(s, `The party travels to ${TIERS[enemyDef(s.enemy).tier - 1].region} to face ${enemyName(s.enemy)}.`);
  return true;
}
export function returnToFront(s) {
  if (atFront(s)) return false;
  s.enemy = s.frontSaved || spawnEnemy(s.frontIndex);
  s.frontSaved = null;
  addLog(s, `The party returns to the front to face ${enemyName(s.enemy)}.`);
  return true;
}
export const frontPreview = (s) => (atFront(s) ? s.enemy : s.frontSaved || spawnEnemy(s.frontIndex));
export function skipTier(s) {
  s.frontSaved = null;
  s.frontIndex = (Math.floor(s.frontIndex / 6) + 1) * 6;
  s.enemy = spawnEnemy(s.frontIndex);
  s.seen[s.enemy.key] = true;
  addLog(s, `The party marches on. ${enemyName(s.enemy)} blocks the path.`);
}
