// The cards as the page draws them: the front with its picture, the back with its skills and
// stats, the flip between them, and the drawn picture a card has until it gets a real one.
import { ATTACKS, HIGH, RAR, RORD, skillMeta, skillText, stats, type CardView } from "../shared/rules.ts";
import { icon } from "./icons.ts";

/** Every card, retired ones too, by id. */
export const DEF = new Map<string, CardView>();
/** The cards that can be pulled or met in battle: every card that isn't retired. */
export const LIVE: Map<string, CardView> = new Map();
/** Every card in the album's order: by rarity, then as the cards are listed. */
export let ALBUM: CardView[] = [];

/** Takes in the server's list of cards. */
export function setCards(list: readonly CardView[]): void {
  DEF.clear();
  LIVE.clear();
  for (const c of list) {
    DEF.set(c.id, c);
    if (!c.retired) LIVE.set(c.id, c);
  }
  ALBUM = RORD.flatMap((r) => list.filter((d) => d.r === r));
  drawn.clear();
}

export const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const isHigh = (d: CardView) => HIGH.includes(d.r);

/** A card as one of the player's or a rival's: which card, its stars and evolution. */
export interface Shown {
  id: string;
  s: number;
  e: number;
}

export const nameOf = (c: { id: string; e: number }) => (DEF.get(c.id)?.name ?? c.id) + (c.e ? `+${c.e}` : "");

/** The picture for an evolution: +3 and +4 keep +2's, and a missing stage falls back to the one below. */
export function pictureFor(d: CardView, e = 0): string | null {
  for (let k = Math.min(e, 2); k >= 0; k--) if (d.art[k]) return d.art[k]!;
  return null;
}

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  return (
    "#" +
    [16, 8, 0]
      .map((sh) =>
        Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

const drawn = new Map<string, string>();

/** A card's picture at an evolution: its own, or a figure drawn from its id, role and kind. */
export function art(d: CardView, e = 0): string {
  const pic = pictureFor(d, e);
  if (pic) return `<img src="${esc(pic)}" alt="" decoding="async">`;
  const kept = drawn.get(d.id);
  if (kept) return kept;
  let x = (hash(d.id) % 2147483646) + 1;
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const c = RAR[d.r].c;
  const bg = mix(c, "#0a0a10", 0.62);
  const glow = mix(c, "#ffffff", 0.38);
  const dk = "#151019";
  const rim = mix(c, "#ffffff", 0.6);
  const sw = 'stroke-width=".9"';
  let g = `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="100" height="100" fill="${bg}"/><circle cx="${(40 + rnd() * 20).toFixed(1)}" cy="${(30 + rnd() * 10).toFixed(1)}" r="${(26 + rnd() * 10).toFixed(1)}" fill="${glow}" opacity=".35"/>`;
  for (let i = 0; i < 10; i++) {
    g += `<circle cx="${(rnd() * 100).toFixed(1)}" cy="${(rnd() * 60).toFixed(1)}" r="${(0.4 + rnd() * 1.1).toFixed(2)}" fill="#fff" opacity="${(0.3 + rnd() * 0.5).toFixed(2)}"/>`;
  }
  g += `<ellipse cx="50" cy="102" rx="58" ry="15" fill="${mix(c, "#000000", 0.75)}"/>`;
  if (d.role === "sup") {
    g += `<line x1="77" y1="30" x2="72" y2="100" stroke="${rim}" stroke-width="2.2"/><circle cx="77.5" cy="27" r="4.6" fill="${glow}"/>`;
  }
  if (d.role === "aoe") {
    for (let i = 0; i < 7; i++) {
      const a = (-Math.PI * (i + 1)) / 8;
      g += `<line x1="50" y1="44" x2="${(50 + Math.cos(a) * 48).toFixed(1)}" y2="${(44 + Math.sin(a) * 48).toFixed(1)}" stroke="${glow}" stroke-width="1.3" opacity=".55"/>`;
    }
  }
  if (d.k === "m") {
    const w = 22 + rnd() * 8;
    const hh = 8 + rnd() * 10;
    g += `<path d="M${50 - w} 100 C${50 - w} 60 ${50 - w * 0.6} 40 50 40 C${50 + w * 0.6} 40 ${50 + w} 60 ${50 + w} 100 Z" fill="${dk}" stroke="${rim}" ${sw}/>`;
    g += `<path d="M40 46 L${(34 - rnd() * 6).toFixed(1)} ${(46 - hh).toFixed(1)} L45 43 Z M60 46 L${(66 + rnd() * 6).toFixed(1)} ${(46 - hh).toFixed(1)} L55 43 Z" fill="${dk}" stroke="${rim}" ${sw}/>`;
    g += `<circle cx="44" cy="55" r="2.3" fill="${glow}"/><circle cx="56" cy="55" r="2.3" fill="${glow}"/>`;
  } else {
    const hr = 11 + rnd() * 2.5;
    const hy = 42;
    const hl = hy + 26 + rnd() * 8;
    if (d.g === "w") {
      g += `<path d="M${50 - hr - 3} ${hy} C${50 - hr - 4} ${hy - hr - 8} ${50 + hr + 4} ${hy - hr - 8} ${50 + hr + 3} ${hy} L${50 + hr + 6} ${hl.toFixed(1)} L${50 - hr - 6} ${hl.toFixed(1)} Z" fill="${dk}" stroke="${rim}" ${sw}/>`;
    }
    g += `<path d="M16 100 C20 74 36 64 50 64 C64 64 80 74 84 100 Z" fill="${dk}" stroke="${rim}" ${sw}/><rect x="45" y="${hy + 8}" width="10" height="${64 - hy - 6}" fill="${dk}"/><circle cx="50" cy="${hy}" r="${hr.toFixed(1)}" fill="${dk}" stroke="${rim}" ${sw}/>`;
    if (d.g === "m" && rnd() > 0.4) {
      g += `<path d="M${(50 - hr).toFixed(1)} ${hy - 2} Q50 ${(hy - hr - 9).toFixed(1)} ${(50 + hr).toFixed(1)} ${hy - 2} Z" fill="${rim}" opacity=".45"/>`;
    }
  }
  if (d.role === "str") {
    g += `<line x1="22" y1="96" x2="38" y2="38" stroke="${rim}" stroke-width="2.4"/><line x1="18" y1="84" x2="35" y2="89" stroke="${rim}" stroke-width="2"/>`;
  }
  if (d.role === "tank") {
    g += `<path d="M58 70 L80 66 L80 86 C80 94 70 99 69 100 C68 99 58 94 58 86 Z" fill="${mix(c, "#000000", 0.4)}" stroke="${rim}" stroke-width="1"/>`;
  }
  const svg = g + "</svg>";
  drawn.set(d.id, svg);
  return svg;
}

export function starsH(n: number): string {
  let h = "";
  for (let i = 0; i < 9; i++) h += `<span class="${i < n ? "on" : ""}">★</span>`;
  return `<div class="stars" aria-label="${n} of 9 stars">${h}</div>`;
}

export function frontH(c: Shown): string {
  const d = DEF.get(c.id)!;
  return `<div class="cd" data-r="${d.r}" style="--rc:${RAR[d.r].c}"><div class="face fr"><div class="art ${isHigh(d) ? "hi" : ""}">${art(d, c.e)}</div><span class="rb">${d.r}</span><div class="cap"><div class="nm">${esc(nameOf(c))}</div><div class="tg">${esc(d.tag)}</div>${starsH(c.s)}</div></div></div>`;
}

export function backH(c: Shown): string {
  const d = DEF.get(c.id)!;
  const [a, df, hp] = stats(d, c.s, c.e);
  const sks = d.sk.length
    ? d.sk
        .map(
          (s) =>
            `<div class="sk"><div class="skh"><b>${esc(s.n)}</b><span class="ch">${icon("coin")}50%</span></div><div>${esc(skillText(s))}</div><div class="skm">${esc(skillMeta(s))}</div></div>`,
        )
        .join("")
    : '<div class="sk none">No skill</div>';
  return `<div class="cd" data-r="${d.r}" style="--rc:${RAR[d.r].c}"><div class="face bk${d.sk.length >= 3 ? " many" : ""}"><div class="bh"><span class="rb">${d.r}</span><span class="bn">${esc(nameOf(c))}</span></div>${sks}<div class="stt"><div><small>ATK</small><b>${a}</b></div><div><small>DEF</small><b>${df}</b></div><div><small>HP</small><b>${hp}</b></div></div><div class="ar">${icon("sword")}${ATTACKS[d.a]}</div><p class="lore">${esc(d.lore)}</p></div></div>`;
}

/** A card that flips over when tapped. */
export const flipH = (c: Shown, w?: string) =>
  `<button class="flip" data-flip aria-label="Flip ${esc(nameOf(c))}" style="${w ? "--w:" + w : ""}"><span class="in" style="display:grid"><span class="side f">${frontH(c)}</span><span class="side b">${backH(c)}</span></span></button>`;
