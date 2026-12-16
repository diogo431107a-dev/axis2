import { ANGELS, ATTR, ENEMY_BY_KEY, STATUSES, TIERS } from "./data.js";
import { canAct, findHabit, isKO, maxHpOf, maxMpOf } from "./rules/core.js";
import { angelHere } from "./rules/fight.js";
import {
  ambient,
  angelSprite,
  companionSprite,
  enemySprite,
  makeBg,
  paintAtFeet,
  scaleFor,
  tombSprite,
} from "./sprites.js";
import { state } from "./state.js";
import { RM, hpColor } from "./views/parts.js";

// The battle's stage: the canvas loop, who stands where, damage numbers, and the timing helpers
// (dur, tween, wait) the inn's scene uses too.

export const BT = {
  ctx: null,
  raf: 0,
  last: 0,
  shown: null,
  flash: 0,
  shake: 0,
  dissolve: 0,
  fade: 1,
  ex: 0,
  offsets: {},
  hits: {},
  floaters: [],
  busy: false,
  allDown: false,
};
export const dur = (ms) => (RM ? Math.round(ms * 0.35) : ms);
export const ease = (t) => 1 - Math.pow(1 - t, 3);
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Animates fn(t) for t in 0..1. A timer backs up the frame loop, so a battle never stalls
// when the browser pauses animation frames (background tabs, hidden panes).
export function tween(ms, fn) {
  if (document.hidden) {
    fn(1);
    return Promise.resolve();
  }
  return new Promise((res) => {
    const t0 = performance.now();
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        fn(1);
        res();
      }
    };
    const step = (now) => {
      if (done) return;
      const t = Math.min(1, (now - t0) / ms);
      if (t >= 1) finish();
      else {
        fn(t);
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
    setTimeout(finish, ms + 80);
  });
}
// Feet positions on the 320×180 stage, by party slot. The first slot is front and centre.
// Staggered so the companions' taller art doesn't hide the ones behind.
export const FORMATION = [
  [198, 148],
  [256, 128],
  [160, 120],
  [290, 160],
  [230, 171],
];
export const ENEMY_FEET = [88, 158];
// The Angel's place: behind the party, off the ground. She never strikes, so she never moves from it.
export const ANGEL_FEET = [288, 92];
export const slotPos = (id) => FORMATION[Math.max(0, state.party.indexOf(id))];
export const foeTop = () => {
  const def = ENEMY_BY_KEY[BT.shown.key];
  return ENEMY_FEET[1] - enemySprite(def).gh * (def.tier <= 2 ? 2 : 3) - 6;
};

export function startScene() {
  const cv = document.getElementById("stage");
  BT.ctx = cv.getContext("2d");
  BT.ctx.imageSmoothingEnabled = false;
  BT.shown = { ...state.enemy };
  BT.flash = BT.shake = BT.dissolve = BT.ex = 0;
  BT.fade = 1;
  BT.offsets = {};
  BT.hits = {};
  BT.floaters = [];
  BT.busy = false;
  BT.allDown = false;
  cancelAnimationFrame(BT.raf);
  BT.last = performance.now();
  BT.raf = requestAnimationFrame(frame);
}
// Leaving the battle screen also clears the busy flag, so camp buttons never inherit a finished fight's lock.
export function stopScene() {
  cancelAnimationFrame(BT.raf);
  BT.raf = 0;
  BT.ctx = null;
  BT.busy = false;
}
export function frame(now) {
  if (!BT.ctx || !BT.ctx.canvas.isConnected) {
    BT.raf = 0;
    return;
  }
  const dt = Math.min(64, now - BT.last);
  BT.last = now;
  drawScene(now, dt);
  BT.raf = requestAnimationFrame(frame);
}
export function groundShadow(g, x, y, w) {
  g.fillStyle = "rgba(0,0,0,0.28)";
  g.fillRect(Math.round(x - w / 2), y - 1, Math.round(w), 3);
  g.fillRect(Math.round(x - w / 2 + 2), y + 2, Math.round(w - 4), 1);
}
export function addFloater(text, x, y, color, big) {
  BT.floaters.push({ text, x, y, color, big, t0: performance.now() });
}
export function drawScene(now, dt) {
  const g = BT.ctx,
    def = ENEMY_BY_KEY[BT.shown.key],
    bgKey = TIERS[def.tier - 1].bg;
  g.drawImage(makeBg(bgKey), 0, 0);
  ambient(g, bgKey, now);
  BT.flash = Math.max(0, BT.flash - dt / 150);
  BT.shake = Math.max(0, BT.shake - dt / 280);
  for (const id in BT.hits) BT.hits[id] = Math.max(0, BT.hits[id] - dt / 200);

  // foe
  const es = def.tier <= 2 ? 2 : 3,
    sp = enemySprite(def);
  const bob = RM ? 0 : Math.round(Math.sin(now / 420));
  const sx = BT.shake > 0 ? Math.round((Math.random() * 2 - 1) * 3 * BT.shake) : 0;
  const [efx, efy] = ENEMY_FEET;
  if (BT.dissolve < 0.95 && BT.fade > 0.5) groundShadow(g, efx + BT.ex, efy, sp.gw * es * 0.7);
  g.globalAlpha = BT.fade;
  paintAtFeet(g, sp, efx + sx + BT.ex, efy + bob, es, { white: BT.flash > 0.45, dissolve: BT.dissolve });
  g.globalAlpha = 1;

  // the Angel, while she stays, and a pip for each turn she has left
  if (angelHere(state)) {
    const [ax, ay] = ANGEL_FEET,
      who = state.angel.who;
    paintAtFeet(g, angelSprite(who), ax, ay + (RM ? 0 : Math.round(Math.sin(now / 600) * 2)), 2);
    g.fillStyle = ANGELS[who].color;
    for (let k = 0; k < state.angel.left; k++) g.fillRect(ax - 14 + k * 5, ay + 6, 3, 3);
  }

  // party, back to front
  const units = state.party.map((id, i) => ({ u: findHabit(state, id), pos: FORMATION[i] })).filter((x) => x.u);
  units.sort((a, b) => a.pos[1] - b.pos[1]);
  const warded = state.ward && state.ward.turn === state.turn;
  const asked = !BT.busy && state.ui.plan && state.ui.plan.turn === state.turn ? state.ui.plan.at : null;
  units.forEach(({ u, pos }, i) => {
    const [fx, fy] = pos;
    if (isKO(u) || BT.allDown) {
      paintAtFeet(g, tombSprite(), fx, fy, 2);
      return;
    }
    const o = BT.offsets[u.id] || { x: 0, y: 0 };
    const done = !canAct(state, u) && !BT.offsets[u.id];
    const b = RM || done ? 0 : Math.round(Math.sin(now / 380 + i * 1.7) * 0.8);
    const csp = companionSprite(u),
      top = csp.gh * scaleFor(csp, 2); // the sprite's height above its feet
    groundShadow(g, fx + o.x, fy, 18);
    g.globalAlpha = done ? 0.6 : 1;
    paintAtFeet(g, csp, fx + o.x, fy + o.y + b, 2, { white: (BT.hits[u.id] || 0) > 0.45 });
    g.globalAlpha = 1;
    // guard shield, ward ring, ailment pips, HP and MP bars
    if (u.guardTurn === state.turn) {
      g.fillStyle = "#8fdcff";
      g.fillRect(fx - 16, fy - 22, 2, 10);
      g.fillRect(fx - 17, fy - 21, 4, 8);
    }
    if (warded) {
      g.fillStyle = "rgba(143,220,255,0.35)";
      g.fillRect(fx - 13, fy - 1, 26, 2);
    }
    u.statuses.forEach((x, k) => {
      g.fillStyle = "#1b1424";
      g.fillRect(fx - 9 + k * 5, fy - top - 7, 5, 5);
      g.fillStyle = STATUSES[x.id].color;
      g.fillRect(fx - 8 + k * 5, fy - top - 6, 3, 3);
    });
    const w = 18,
      hmax = maxHpOf(u, state),
      mmax = maxMpOf(u);
    g.fillStyle = "#1b1424";
    g.fillRect(fx - w / 2 - 1, fy + 2, w + 2, 6);
    g.fillStyle = hpColor(u.hp, hmax);
    g.fillRect(fx - w / 2, fy + 3, Math.max(1, Math.round((w * u.hp) / hmax)), 2);
    g.fillStyle = "#4f8ad8";
    g.fillRect(fx - w / 2, fy + 5, Math.round((w * u.mp) / mmax), 2);
    // the one whose decision is being asked for: a pointer at its side, in its colour. The formation is
    // stacked, so above its head would be on the companion behind.
    if (u.id === asked) {
      const ax = fx + 17 + (RM ? 0 : Math.round(Math.sin(now / 160))),
        ay = fy - 16;
      [9, 7, 5, 3, 1].forEach((ph, k) => {
        g.fillStyle = "#1b1424";
        g.fillRect(ax - k - 1, ay - (ph >> 1) - 1, 3, ph + 2);
      });
      g.fillStyle = ATTR[u.attr].color;
      [9, 7, 5, 3, 1].forEach((ph, k) => g.fillRect(ax - k, ay - (ph >> 1), 1, ph));
    }
  });

  // damage numbers
  g.textAlign = "center";
  g.textBaseline = "top";
  BT.floaters = BT.floaters.filter((f) => now - f.t0 < 1000);
  for (const f of BT.floaters) {
    const age = (now - f.t0) / 1000;
    const y = Math.round(f.y - 22 * ease(Math.min(1, age * 1.6)));
    g.globalAlpha = 1 - Math.pow(age, 3);
    g.font = (f.big ? "12px" : "8px") + ' "Press Start 2P", monospace';
    g.fillStyle = "#1b1424";
    [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [1, 1],
    ].forEach(([dx, dy]) => g.fillText(f.text, f.x + dx, y + dy));
    g.fillStyle = f.color;
    g.fillText(f.text, f.x, y);
    g.globalAlpha = 1;
  }
}

export async function lunge(id, reach = -40) {
  await tween(dur(230), (t) => {
    BT.offsets[id] = { x: reach * ease(t), y: -Math.round(7 * Math.sin(Math.PI * t)) };
  });
}
export async function retreat(id, reach = -40) {
  await tween(dur(230), (t) => {
    BT.offsets[id] = { x: reach * (1 - ease(t)), y: 0 };
  });
  delete BT.offsets[id];
}
