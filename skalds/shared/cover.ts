// Each post's cover: shapes drawn from a palette and a seed, so a post always gets the same picture
// and no image is ever uploaded. The author picks the palette and shuffles the seed in the editor.
//
// The SVG is made only from these numbers, never from what anyone typed.

/** Six palettes: background, big circle, half-moon, bars and ring. */
export const PALETTES: readonly (readonly [string, string, string, string])[] = [
  ["#ff5a36", "#1a0b06", "#ffd3c4", "#2340e8"],
  ["#2340e8", "#ffe14d", "#ffffff", "#0b1240"],
  ["#ffe14d", "#151413", "#ff5a36", "#fff8d6"],
  ["#0e3b2e", "#9be3b4", "#f4efe6", "#ff5a36"],
  ["#f2d7e8", "#7a1f5c", "#ff5a36", "#ffffff"],
  ["#151413", "#f1eee9", "#ff5a36", "#8c9cff"],
];

export const SEED_MAX = 999;

/** A palette index that exists. */
export function paletteIndex(value: number): number {
  return Number.isInteger(value) && value >= 0 ? value % PALETTES.length : 0;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The cover's SVG markup (320 × 200, cropped by the page to its frame). */
export function coverSvg(palette: number, seed: number): string {
  const c = PALETTES[paletteIndex(palette)]!;
  let s = ((Number.isInteger(seed) ? Math.abs(seed) : 1) || 1) * 9301 + 49297;
  const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const shapes = [
    `<rect width="320" height="200" fill="${c[0]}"/>`,
    `<circle cx="${round(60 + r() * 200)}" cy="${round(40 + r() * 120)}" r="${round(60 + r() * 60)}" fill="${c[1]}"/>`,
  ];
  const x = round(r() * 240);
  const y = round(r() * 120);
  shapes.push(`<path d="M${x} ${round(y + 80)}a60 60 0 0 1 120 0z" fill="${c[2]}"/>`);
  for (let i = 0; i < 5; i++) {
    shapes.push(
      `<rect x="${round(r() * 300)}" y="${round(r() * 190)}" width="${round(8 + r() * 60)}" height="6" rx="3" fill="${c[3]}" opacity=".9"/>`,
    );
  }
  shapes.push(
    `<circle cx="${round(r() * 320)}" cy="${round(r() * 200)}" r="${round(10 + r() * 24)}" fill="none" stroke="${c[3]}" stroke-width="6"/>`,
  );
  return `<svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${shapes.join("")}</svg>`;
}

/** The avatar colour class (av-0 … av-5) for an author, the same on every page. */
export function avatarClass(key: string): string {
  let h = 7;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `av-${h % 6}`;
}
