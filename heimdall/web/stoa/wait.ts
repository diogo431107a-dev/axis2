// The long wait: 24 seconds with the passages, before the numbers. Nothing really needs loading. It is
// there to let the visitor arrive, so it must look like honest work: no jokes, and no way to skip it.
import { CITIES } from "./cities.ts";
import { iso } from "./dates.ts";
import { $, num, still } from "./dom.ts";
import { YEAR, km, type Estimate } from "./engine.ts";
import { PASSAGES } from "./facts.ts";
import { answers, given, show } from "./state.ts";

const LENGTH = 24_000;
const SHOWN = 4;
const FADE = 900;

/** How far the bar is at each moment, both 0 to 1: it runs, slows down and runs again, as real work does. */
const PACE: readonly (readonly [time: number, done: number])[] = [
  [0, 0],
  [0.05, 0.04],
  [0.13, 0.16],
  [0.27, 0.25],
  [0.33, 0.37],
  [0.42, 0.42],
  [0.55, 0.61],
  [0.63, 0.65],
  [0.72, 0.79],
  [0.84, 0.85],
  [0.93, 0.95],
  [1, 1],
];

function paceAt(t: number): number {
  const i = Math.max(
    1,
    PACE.findIndex(([time]) => time >= t),
  );
  const [t0, d0] = PACE[i - 1]!;
  const [t1, d1] = PACE[i]!;
  return d0 + ((d1 - d0) * (t - t0)) / (t1 - t0);
}

/** What is being worked on, and until when. Each line gets how far its own part is, 0 to 1. */
function steps(e: Estimate): readonly (readonly [until: number, line: (p: number) => string])[] {
  const country = given.countries.find(([code]) => code === answers.country)?.[1];
  const who = answers.sex === "f" ? "women" : "men";
  const weeks = Math.floor((e.age * YEAR) / 7);
  const place = (name: string | null | undefined) => CITIES.find((c) => c.name === name);
  const from = place(answers.home);
  const to = place(answers.dream);
  const way = from && to && from !== to ? km(from, to) : null;
  const town = (name: string) => name.split(",")[0];
  return [
    [
      0.13,
      (p) =>
        `Reading the life tables for ${who}${country ? `, ${country}` : ", world average"}: age ${Math.round(p * 100)} of 100`,
    ],
    [0.27, (p) => `Fitting the survival curve: pass ${1 + Math.floor(p * 39.9)} of 40`],
    [0.42, () => "Weighing sleep, work and habits against the tables"],
    [
      0.55,
      (p) =>
        answers.born
          ? `Laying out the calendar from ${answers.born}: week ${num(p * weeks)} of ${num(weeks)}`
          : `Laying out the calendar: week ${num(p * weeks)} of ${num(weeks)}`,
    ],
    [
      0.72,
      (p) =>
        way && from && to
          ? `Measuring the way from ${town(from.name)} to ${town(to.name)}: ${num(p * way)} km`
          : `Measuring distances between ${num(p * CITIES.length)} cities`,
    ],
    [0.84, () => `Placing the Moon, the planets and the nearest stars for ${iso(e.now)}`],
    [0.95, () => "Setting the clock"],
    [1.01, () => "Drawing the page"],
  ];
}

export function wait(e: Estimate, done: () => void): void {
  show("wait");
  const lines = steps(e);
  const t0 = Date.now();
  // Another passage first at each visit, and four far apart in the list.
  const first = Math.floor(Math.random() * PASSAGES.length);
  let shown = -1;
  const tick = () => {
    const elapsed = Date.now() - t0;
    const t = Math.min(1, elapsed / LENGTH);
    const k = Math.min(SHOWN - 1, Math.floor(t * SHOWN));
    if (k !== shown) {
      shown = k;
      const [words, source] = PASSAGES[(first + k * 7) % PASSAGES.length]!;
      $("wq").textContent = words;
      $("ws").textContent = source;
    }
    $("passage").classList.toggle("out", k < SHOWN - 1 && ((k + 1) * LENGTH) / SHOWN - elapsed < FADE);
    const i = lines.findIndex(([until]) => t < until);
    const from = i > 0 ? lines[i - 1]![0] : 0;
    const [until, line] = lines[i]!;
    const percent = Math.floor(paceAt(t) * 100);
    $("wt").textContent = line(Math.min(1, (t - from) / (until - from)));
    $("bar").setAttribute("aria-valuenow", String(percent));
    $("bar").querySelector("s")!.style.width = `${percent}%`;
    $("w1").setAttribute("y", String(82 + 112 * t));
    $("w2").setAttribute("y", String(420 - 112 * t));
    $("jet").setAttribute("height", String(Math.max(0, 206 - 112 * t)));
    if (elapsed < LENGTH + 500) return;
    clearInterval(timer);
    done();
  };
  const timer = setInterval(tick, still ? 500 : 60);
  tick();
}
