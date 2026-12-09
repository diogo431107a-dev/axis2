import { INN, TIERS } from "./data.js";
import { innCost, innNeeded, restAtInn } from "./rules/camp.js";
import { enemyDef, isKO, partyUnits } from "./rules/core.js";
import { dur, tween, wait } from "./scene.js";
import { play } from "./sound.js";
import { SH, SW, clerkSprite, heroSprite, paintAtFeet } from "./sprites.js";
import { state } from "./state.js";
import { render } from "./views.js";
import { RM, esc } from "./views/parts.js";

/* =====================================================================
   THE INN — a room, the innkeeper behind the counter, a word on the price, and a night's rest
   ===================================================================== */
const IN = { el: null, ctx: null, raf: 0, night: 0, busy: false };

// The room, painted fresh each frame so the fire can flicker and the night can fall.
function drawRoom(g, now) {
  const n = IN.night;
  // plank walls
  g.fillStyle = "#5a3b22";
  g.fillRect(0, 0, SW, SH);
  g.fillStyle = "#4a2f1a";
  for (let y = 9; y < 128; y += 12) g.fillRect(0, y, SW, 1);
  for (let x = 30; x < SW; x += 46) g.fillRect(x, 0, 1, 128);
  // floor
  g.fillStyle = "#3b2616";
  g.fillRect(0, 128, SW, SH - 128);
  g.fillStyle = "#4b3220";
  for (let y = 134; y < SH; y += 9) g.fillRect(0, y, SW, 1);
  // window, by day or by night
  g.fillStyle = "#2a1a10";
  g.fillRect(238, 22, 52, 44);
  g.fillStyle = n > 0.5 ? "#1a2040" : "#8fd3e8";
  g.fillRect(241, 25, 46, 38);
  if (n > 0.5) {
    g.fillStyle = "#f4ecd8";
    g.fillRect(272, 31, 6, 6);
    g.fillStyle = "#ffffff";
    [
      [248, 34],
      [258, 46],
      [282, 52],
      [252, 56],
    ].forEach(([x, y]) => g.fillRect(x, y, 1, 1));
  }
  g.fillStyle = "#2a1a10";
  g.fillRect(263, 25, 2, 38);
  g.fillRect(241, 43, 46, 2);
  // shelf of bottles behind the counter
  g.fillStyle = "#3b2616";
  g.fillRect(122, 58, 96, 4);
  ["#4f8ad8", "#d23a4a", "#4fae4a", "#e9b949", "#9a5ad0", "#d23a4a"].forEach((c, i) => {
    g.fillStyle = "#1b1424";
    g.fillRect(128 + i * 15, 44, 8, 14);
    g.fillStyle = c;
    g.fillRect(129 + i * 15, 48, 6, 10);
    g.fillRect(131 + i * 15, 45, 2, 3);
  });
  // hearth, stone around a fire that flickers
  g.fillStyle = "#6a6580";
  g.fillRect(16, 62, 70, 66);
  g.fillStyle = "#4a4560";
  for (let y = 66; y < 128; y += 8) for (let x = (y / 8) % 2 ? 16 : 22; x < 86; x += 12) g.fillRect(x, y, 1, 4);
  g.fillStyle = "#14101c";
  g.fillRect(28, 86, 46, 42);
  const flick = RM ? 0 : Math.sin(now / 90) + Math.sin(now / 37);
  const low = 1 - 0.55 * n;
  g.fillStyle = "#ff5a1a";
  g.fillRect(36, Math.round(128 - 26 * low - flick * 2), 30, Math.round(26 * low + flick * 2));
  g.fillStyle = "#ffb43a";
  g.fillRect(42, Math.round(128 - 18 * low + flick), 18, Math.round(18 * low - flick));
  g.fillStyle = "#fff2a8";
  g.fillRect(47, Math.round(128 - 9 * low), 8, Math.round(9 * low));
  // the innkeeper, then the counter in front of them, then the hero at it
  paintAtFeet(g, clerkSprite(), 170, 120, 3);
  g.fillStyle = "#8a5a2e";
  g.fillRect(112, 104, 118, 6);
  g.fillStyle = "#5e3b1c";
  g.fillRect(116, 110, 110, 30);
  g.fillStyle = "#4a2f1a";
  for (let x = 128; x < 226; x += 16) g.fillRect(x, 112, 1, 26);
  paintAtFeet(g, heroSprite(state.hero.avatar), 262, 166, 3);
  // night falls over everything but the fire's glow
  if (n > 0) {
    g.fillStyle = `rgba(8, 6, 24, ${0.72 * n})`;
    g.fillRect(0, 0, SW, SH);
    g.fillStyle = `rgba(255, 140, 40, ${0.12 * n})`;
    g.fillRect(10, 70, 90, 70);
  }
}

function frame(now) {
  if (!IN.ctx) return;
  drawRoom(IN.ctx, now);
  IN.raf = requestAnimationFrame(frame);
}

// What the innkeeper says, and what can be done about it.
function offer() {
  const s = state,
    price = innCost(s),
    tier = enemyDef(s.enemy).tier;
  const fallen = partyUnits(s).some(isKO);
  if (!innNeeded(s)) return { text: fallen ? INN.fallen : INN.rested, rest: false };
  if (s.hero.gold < price)
    return { text: INN.poor.replace("{price}", price).replace("{gold}", s.hero.gold), rest: false };
  return { text: INN.prices[tier - 1].replace("{price}", price), rest: true, price };
}

function say(text, buttons) {
  const box = IN.el.querySelector(".inn-say");
  box.innerHTML = `<p><span class="inn-who">The innkeeper</span>${esc(text)}</p>
    <div class="inn-acts">${buttons}</div>`;
  const first = box.querySelector("button");
  if (first) first.focus();
}

export function closeInn() {
  cancelAnimationFrame(IN.raf);
  IN.ctx = null;
  if (IN.el) IN.el.remove();
  IN.el = null;
  IN.busy = false;
  render();
}

async function rest() {
  if (IN.busy || !restAtInn(state)) return;
  IN.busy = true;
  play("inn");
  const box = IN.el.querySelector(".inn-say");
  box.innerHTML = `<p class="inn-night">${esc(INN.night)}</p>`;
  await tween(dur(900), (t) => {
    IN.night = t;
  });
  await wait(dur(1100));
  await tween(dur(700), (t) => {
    IN.night = 1 - t;
  });
  box.innerHTML = `<p class="inn-night">${esc(INN.morning)}</p>`;
  await wait(dur(1300));
  closeInn();
}

// Opens the inn from camp. The innkeeper names the price for the region, and the party can rest or leave.
export function openInn() {
  if (IN.el) return;
  const o = offer(),
    region = TIERS[enemyDef(state.enemy).tier - 1].region;
  IN.night = 0;
  IN.el = document.createElement("div");
  IN.el.className = "inn-scene";
  IN.el.setAttribute("role", "dialog");
  IN.el.setAttribute("aria-modal", "true");
  IN.el.setAttribute("aria-label", `The inn, ${region}`);
  IN.el.innerHTML = `<div class="inn-frame">
    <div class="eyebrow">The inn · ${esc(region)}</div>
    <canvas width="${SW}" height="${SH}"></canvas>
    <div class="inn-say win"></div>
  </div>`;
  document.body.append(IN.el);
  IN.ctx = IN.el.querySelector("canvas").getContext("2d");
  IN.ctx.imageSmoothingEnabled = false;
  IN.raf = requestAnimationFrame(frame);
  say(
    o.text,
    o.rest
      ? `<button class="btn primary" data-inn="rest">Rest (${o.price} gold)</button>
         <button class="btn" data-inn="leave">Not tonight</button>`
      : `<button class="btn" data-inn="leave">Leave</button>`,
  );
  IN.el.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-inn]");
    if (!b) return;
    if (b.dataset.inn === "rest") rest();
    else if (!IN.busy) closeInn();
  });
  IN.el.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !IN.busy) closeInn();
  });
}
