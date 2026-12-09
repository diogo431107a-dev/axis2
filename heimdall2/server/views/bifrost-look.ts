// Bifrost's look: the rainbow bridge over snowy plains, with snow falling. From 1 December to
// 6 January it turns Christmassy: lit pines, a star on the tallest one, red and green.

const svg = (body: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 400" preserveAspectRatio="none">${body}</svg>`,
  )}`;

// Far mountains with snowy tops, and the snow fields from the back to the front.
const MOUNTAINS = `<path d="M0 170 120 110 210 150 330 70 450 140 560 95 690 160 820 80 940 135 1070 60 1190 130 1310 90 1440 140V400H0Z" fill="#c4d4e6"/><path d="M330 70 365 92 350 100 385 112 330 70ZM820 80 858 104 842 110 880 122ZM1070 60 1110 86 1094 92 1134 106Z" fill="#f4f8fc"/>`;
const FIELD_BACK = `<path d="M0 230C240 180 420 205 640 190S1080 160 1440 205V400H0Z" fill="#dfe9f4"/>`;
const FIELD_MIDDLE = `<path d="M0 290C300 245 560 270 820 255S1240 235 1440 265V400H0Z" fill="#edf3f9"/>`;
const FIELD_FRONT = `<path d="M0 345C380 315 760 340 1100 325 1260 318 1360 322 1440 330V400H0Z" fill="#ffffff"/>`;
const DISTANT_PINES = `<path d="M190 205 202 180 214 205ZM205 207 219 176 233 207ZM1180 192 1192 168 1204 192ZM1196 194 1209 164 1222 194Z" fill="#8ea6bd"/>`;

const n = (x: number) => Math.round(x * 10) / 10;

const LIGHT_COLOURS = ["#e53935", "#fbc02d", "#43a047", "#1e88e5"];

/** A pine of three tiers standing at (x, base), with a garland of lights on each tier. */
function litPine(x: number, base: number, height: number, seed: number): string {
  const half = height * 0.28;
  // Each tier: its top, its bottom and its half width at the bottom.
  const tiers: [number, number, number][] = [
    [base - height, base - height * 0.52, half * 0.62],
    [base - height * 0.78, base - height * 0.27, half * 0.82],
    [base - height * 0.56, base, half],
  ];
  let out = `<rect x="${n(x - height * 0.035)}" y="${n(base - height * 0.1)}" width="${n(height * 0.07)}" height="${n(height * 0.1)}" fill="#6b4a32"/>`;
  tiers.forEach(([top, bottom, w], i) => {
    out += `<path d="M${n(x)} ${n(top)} ${n(x + w)} ${n(bottom)} ${n(x - w)} ${n(bottom)}Z" fill="${i % 2 ? "#285240" : "#2f6048"}"/>`;
  });
  tiers.forEach(([top, bottom, w], i) => {
    const count = i + 3;
    for (let k = 1; k < count; k++) {
      const lx = x - w + (2 * w * k) / count;
      const ly = bottom - (bottom - top) * 0.12 - 3 * Math.sin((Math.PI * k) / count);
      const colour = LIGHT_COLOURS[(seed + i + k) % LIGHT_COLOURS.length];
      out += `<circle cx="${n(lx)}" cy="${n(ly)}" r="6" fill="${colour}" opacity=".3"/><circle cx="${n(lx)}" cy="${n(ly)}" r="3" fill="${colour}"/>`;
    }
  });
  return out;
}

/** A five-pointed star centred at (x, y). */
function star(x: number, y: number, r: number): string {
  const points = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.45 : r;
    return `${n(x + d * Math.cos(a))},${n(y + d * Math.sin(a))}`;
  }).join(" ");
  return `<circle cx="${x}" cy="${y}" r="${n(r * 1.7)}" fill="#ffe082" opacity=".35"/><polygon points="${points}" fill="#f6c343" stroke="#d99a00" stroke-width="1.5" stroke-linejoin="round"/>`;
}

// The pines stand on the back field; the middle field hides their feet.
const PINES: [number, number, number][] = [
  [175, 278, 70],
  [212, 278, 100],
  [246, 278, 62],
  [702, 272, 58],
  [1150, 255, 80],
  [1192, 255, 118],
  [1232, 255, 66],
];
const TALLEST = PINES[5] as [number, number, number];

export const HILLS = svg(MOUNTAINS + FIELD_BACK + DISTANT_PINES + FIELD_MIDDLE + FIELD_FRONT);

export const HILLS_CHRISTMAS = svg(
  MOUNTAINS +
    FIELD_BACK +
    PINES.map(([x, base, height], i) => litPine(x, base, height, i)).join("") +
    star(TALLEST[0], TALLEST[1] - TALLEST[2] - 4, 11) +
    FIELD_MIDDLE +
    FIELD_FRONT,
);

const FLAKES = `radial-gradient(4px 4px at 30px 40px,#fff 60%,transparent 70%),radial-gradient(3px 3px at 140px 120px,#fff 60%,transparent 70%),
radial-gradient(5px 5px at 90px 200px,#fff 60%,transparent 70%),radial-gradient(3px 3px at 210px 60px,#fff 60%,transparent 70%),
radial-gradient(4px 4px at 260px 230px,#fff 60%,transparent 70%)`;

export const BIFROST_CSS = `
body.bifrost{color-scheme:light;--bg:#eef3f8;--card:rgba(255,255,255,.78);--field:rgba(255,255,255,.9);--line:#d2dde9;--text:#1d2b3a;--muted:#55677a;
--accent:#2b7bbf;--accent-text:#fff;--accent-soft:#e3eef8;--danger:#b42318;--danger-soft:#fdecea;--ok:#146c43;--ok-soft:#e7f5ee;
--bridge:linear-gradient(90deg,#ff6b6b,#ffb84d,#7ee081,#4dabf7,#b197fc);
background:url("${HILLS}") bottom/100% 42vh no-repeat fixed,linear-gradient(#bfd3e8 0%,#dce8f3 45%,#f3f7fb 100%) fixed,var(--bg)}
body.bifrost::before{content:"";position:fixed;inset:0;pointer-events:none;background-image:${FLAKES};
background-size:240px 240px,300px 300px,280px 280px,200px 200px,320px 320px;
filter:drop-shadow(0 0 1.5px rgba(70,100,135,.45));animation:snowfall 24s linear infinite}
@keyframes snowfall{to{background-position:0 240px,0 300px,0 280px,0 200px,0 320px}}
.bifrost header,.bifrost main{position:relative;z-index:1}
.bifrost header{background:var(--card);border-bottom-color:rgba(255,255,255,.9);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
box-shadow:0 6px 24px rgba(40,70,100,.1)}
.bifrost header::after{content:"";position:absolute;inset:0 0 auto 0;height:3px;background:var(--bridge)}
.bifrost .card,.bifrost .app{backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-color:rgba(255,255,255,.9);box-shadow:0 12px 40px rgba(40,70,100,.14)}
.bifrost .app.locked{border-color:#b9cadb;background:rgba(255,255,255,.5)}
.bifrost a.app:hover{border-color:var(--accent)}
.bifrost nav a:hover,.bifrost button.link:hover,.bifrost button.secondary:hover,.bifrost .button.secondary:hover{background:rgba(255,255,255,.7)}
.bifrost .about-box{background:#fff;box-shadow:0 20px 60px rgba(40,70,100,.25)}
.bifrost .about-box::backdrop{background:rgba(40,60,80,.25)}
/* Christmas: lit pines, a star, red and green. */
body.bifrost.christmas{--accent:#b3261e;--accent-soft:#e6f2e9;--link:#1f6e3a;
--bridge:repeating-linear-gradient(135deg,#b3261e 0 12px,#fff 12px 18px,#1f7a3a 18px 30px,#fff 30px 36px);
background:url("${HILLS_CHRISTMAS}") bottom/100% 42vh no-repeat fixed,linear-gradient(#bfd3e8 0%,#dce8f3 45%,#f3f7fb 100%) fixed,var(--bg)}
.christmas header::after{height:5px}
.christmas main a:not(.button):not(.app){color:var(--link)}
.christmas a.app:hover{border-color:var(--link)}
.christmas button:not(.secondary):not(.link):not(.brand):not(.close):hover,.christmas .button:not(.secondary):hover{background:#1f7a3a;filter:none}
.christmas .badge{color:#1b4d2c}
body.bifrost.christmas::after{content:"";position:fixed;inset:0;pointer-events:none;
background-image:radial-gradient(3px 3px at 60px 90px,#fff 60%,transparent 70%),radial-gradient(2px 2px at 170px 30px,#fff 60%,transparent 70%),
radial-gradient(3px 3px at 120px 170px,#fff 60%,transparent 70%);background-size:220px 220px,260px 260px,190px 190px;
filter:drop-shadow(0 0 1px rgba(70,100,135,.4));animation:snowfall2 17s linear infinite}
@keyframes snowfall2{to{background-position:20px 220px,-20px 260px,10px 190px}}
@media (prefers-reduced-motion:reduce){body.bifrost::before,body.bifrost.christmas::after{animation:none}}
`;

/** Whether the server's date is between 1 December and 6 January, when Bifrost dresses up. */
export function christmasSeason(ms: number): boolean {
  const d = new Date(ms);
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
}
