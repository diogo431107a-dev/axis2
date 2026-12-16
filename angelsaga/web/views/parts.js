import { ANGELS, ATTR, SCHOOLS, STATUSES, TUNE } from "../data.js";
import { account } from "../net.js";
import { countSince, dayKey, historyDays, isKO, maxHpOf, maxMpOf } from "../rules/core.js";
import { spellActive, spellInfo } from "../rules/spells.js";
import { vicePreview } from "../rules/vices.js";
import { state } from "../state.js";

// Pieces the screens share: escaping, bars, dates, chips, the Angel's place and some questions.

export const RM = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const pct = (a, b) => Math.max(0, Math.min(100, (a / b) * 100)).toFixed(1) + "%";
export const bar = (p, color, cls = "") =>
  `<div class="bar ${cls}" ${color ? `style="--c:${color}"` : ""}><i style="width:${p}"></i></div>`;
export const hpColor = (hp, max) => (hp / max > 0.5 ? "#5fbf6a" : hp / max > 0.25 ? "#e9b949" : "#d9534f");
export const hpBar = (u, cls = "thin") => bar(pct(u.hp, maxHpOf(u, state)), hpColor(u.hp, maxHpOf(u, state)), cls);
export const mpBar = (u, cls = "thin") => bar(pct(u.mp, maxMpOf(u)), "var(--mp)", cls);
export const coin = '<span class="coin" aria-hidden="true"></span>';

/* ---------- dates, the suite's way: YYYY-MM-DD and English day names, never the browser's language ---------- */
const keyDate = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const ISO_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * "W42-2 Tue": a YYYY-MM-DD date's ISO week and day of the week (Monday is 1), then the day's English
 * name. The week has its year when it isn't the date's: 2027-01-01 is "2026-W53-5 Fri".
 */
export function isoWeekDay(date) {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  // The week belongs to the year its Thursday is in.
  d.setUTCDate(d.getUTCDate() + 3 - day);
  const year = d.getUTCFullYear();
  const week = Math.floor((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 / 7) + 1;
  const text = `W${String(week).padStart(2, "0")}-${day + 1} ${ISO_DAYS[day]}`;
  return year === Number(date.slice(0, 4)) ? text : `${year}-${text}`;
}
// "2026-11-14", or "2026-11-14 W46-6 Sat" with the ISO week and day of the week.
export function shortDate(ms, { weekday = false } = {}) {
  const key = dayKey(+ms);
  return weekday ? `${key} ${isoWeekDay(key)}` : key;
}
// "today · 2026-11-14", "yesterday · 2026-11-13", "3 days ago · 2026-11-11".
export function ago(ms, now = Date.now()) {
  const days = Math.round((keyDate(dayKey(now)) - keyDate(dayKey(ms))) / 86400000);
  return `${days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`} · ${shortDate(ms)}`;
}
// A companion's check-ins or a vice's tithes by day: totals first, then each day, newest first.
export function historyBox(src, total) {
  const now = Date.now(),
    days = historyDays(src);
  return `<div class="history">
    <div class="skills">
      <div class="skill"><span class="k">7 days</span><span class="v">${countSince(src, 7, now)}</span></div>
      <div class="skill"><span class="k">30 days</span><span class="v">${countSince(src, 30, now)}</span></div>
      <div class="skill"><span class="k">All time</span><span class="v">${total}</span></div>
    </div>
    ${
      days.length
        ? `<ol class="days">${days.map((d) => `<li><span>${shortDate(keyDate(d.day), { weekday: true })}</span><span class="num">×${d.n}</span></li>`).join("")}</ol>`
        : '<p class="foot-note">No dates yet. They are kept from now on.</p>'
    }
  </div>`;
}

export const inBattle = () => state.ui.view === "battle";

export const schoolLabel = (sc) => {
  const a = ATTR[SCHOOLS[sc].attr];
  return `${a.icon} ${SCHOOLS[sc].name}`;
};
// Ailments as filled chips; `extra` adds what is helping (see effectChips) after them.
export const statusChips = (u, extra = "") =>
  u.statuses.length || extra
    ? `<span class="sts">${u.statuses.map((x) => `<span class="st" style="--sc:${STATUSES[x.id].color}" title="${STATUSES[x.id].text}">${STATUSES[x.id].name.toUpperCase()}${x.left != null ? " " + x.left : ""}</span>`).join("")}${extra}</span>`
    : "";
const share = (x) => Math.round(x * 100 + 1e-9) + "%"; // the nudge keeps 1 - (1 - 0.105) at 11%
const boon = (color, name, title) => `<span class="st boon" style="--sc:${color}" title="${esc(title)}">${name}</span>`;
// What is helping a member right now, as outlined chips: Ward and Anthem this turn, and Guard.
export function effectChips(s, u) {
  if (isKO(u)) return "";
  return [
    spellActive(s, "ward") &&
      boon(ATTR.order.color, "WARD", `Ward: the party takes ${share(1 - s.ward.share)} less damage this turn`),
    spellActive(s, "anthem") &&
      boon(ATTR.craft.color, "ANTHEM", `Anthem: every blow this turn lands ${share(s.anthem.bonus)} harder`),
    u.guardTurn === s.turn &&
      boon("#c8c0d8", "GUARD", `Guarding: takes ${share(1 - TUNE.guardShare)} less damage until the turn ends`),
  ]
    .filter(Boolean)
    .join("");
}
// What is waiting on the foe: Insight and Charm, until its next turn uses them up, and its own gathered strength.
export function foeChips(s) {
  const e = s.enemy;
  return [
    e.charged &&
      `<span class="st" style="--sc:#ff6b6b" title="Charging: its next attack lands ${TUNE.charge.mult}× as hard">CHARGING</span>`,
    e.insight &&
      boon(ATTR.mind.color, "WEAKENED", `Weakened: its next turn does ${share(1 - e.insight.mult)} less damage`),
    e.charmed && boon(ATTR.charisma.color, "CHARMED", "Charmed: it loses its next turn"),
  ]
    .filter(Boolean)
    .join("");
}
export const WHEN = { now: "At once", turn: "Until the turn ends", foe: "Until the foe's next turn" };
const ALREADY = {
  ward: "Ward is already up this turn. Casting it again replaces it; the two don't add up.",
  anthem: "Anthem is already up this turn. Casting it again replaces it; the two don't add up.",
  insight: "The foe is already weakened for its next turn. Casting again replaces it; the two don't add up.",
  charm: "The foe is already charmed. Casting again can't add to it.",
};
// The top of a companion's spell list: what its school does, at its level and the next, and whether it is up.
export function spellInfoHtml(s, u) {
  const i = spellInfo(s, u),
    next = spellInfo(s, u, i.level + 1);
  return `<div class="spell-info" style="--c:${ATTR[u.attr].color}">
    <p><span class="si-when">${WHEN[i.when]}</span> ${esc(i.does)}</p>
    <p class="si-now"><b>LV ${i.level}:</b> ${esc(i.now)}${i.blow != null ? ` <span class="si-blow">(An attack: about ${i.blow}.)</span>` : ""}</p>
    <p class="si-next">LV ${next.level}: ${esc(next.now)}</p>
    ${i.active ? `<p class="si-active">${esc(ALREADY[i.school])}</p>` : ""}
  </div>`;
}
export const bagCount = (s) => Object.values(s.bag).reduce((a, b) => a + b, 0);

// A message from the server side (another device saved, signed out…), dismissed with ×.
export function noticeBar() {
  if (!account.notice) return "";
  return `<p class="notice" role="status"><span>${esc(account.notice)}</span><button class="linkish" data-action="dismissNotice" aria-label="Dismiss">×</button></p>`;
}

// The Angel's place: a bar with no numbers, or who stands there now.
export function angelPlace(s) {
  const a = s.angel;
  if (!a.who)
    return `<div class="angel-place"><span>The Angel's place stands empty.</span><button class="btn small" data-action="openAngel">Choose</button></div>`;
  const def = ANGELS[a.who];
  if (a.left)
    return `<div class="angel-place is-here" style="--c:${def.color}"><canvas class="px" data-sprite="angel:${a.who}" data-s="1"></canvas><span>${def.name} stands with you.</span></div>`;
  return `<div class="angel-place" style="--c:${def.color}"><span>The Angel's place</span>${bar(pct(a.bar, TUNE.angel.bar), def.color, "thin")}</div>`;
}

// Asks before logging a vice (state.ui.confirmVice), saying what it will cost right now.
export function viceConfirm(s, v) {
  if (s.ui.confirmVice !== v.id) return "";
  const a = ATTR[v.attr],
    p = vicePreview(s, v);
  const points = p.drain
    ? `It takes ${p.drain} ${a.name} from the hero${p.cost && p.canPay ? ` and costs ${p.cost} gold` : ""}.`
    : `The hero has no ${a.name} left for it to take.${p.cost && p.canPay ? ` It costs ${p.cost} gold.` : ""}`;
  const purse =
    p.cost && !p.canPay ? ` The purse can't pay its ${p.cost} gold, so an ailment will strike the party instead.` : "";
  return `<div class="swap confirm vice">
    <p>Pay the tithe for ${esc(v.name)}? ${points}${purse}</p>
    <div class="swap-list"><button class="btn small vice" data-action="confirmVice">Pay</button>
    <button class="btn small" data-action="cancelConfirm">Cancel</button></div>
  </div>`;
}

export function formErr() {
  return state.ui.formErr ? `<span class="form-err">${esc(state.ui.formErr)}</span>` : "";
}
