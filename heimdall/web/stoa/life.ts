// The result: every number, chart and note on the page, worked out from the answers.
import { unit } from "./ask.ts";
import { CITIES, type City } from "./cities.ts";
import { ageAt, iso, isoWithDay } from "./dates.ts";
import { $, addDays, dec, esc, fill, num, picture, plural, span } from "./dom.ts";
import {
  DAY,
  YEAR,
  budget,
  climax,
  estimate,
  km,
  perYear,
  typical,
  type Budget,
  type Estimate,
  type Guessable,
  type Profile,
  type Sex,
  type Use,
} from "./engine.ts";
import { PEOPLE, PETS, PLANETS, STARS } from "./facts.ts";
import { ageNow, answers, given, show, view } from "./state.ts";

/** The answers, with a typical number for each one that is missing. */
type Full = Profile & Record<Exclude<Guessable, "climax">, number>;
type Timer = ReturnType<typeof setTimeout> | undefined;

const town = (c: City) => c.name.split(",")[0]!;

/* ---------- The porch ---------- */
/** The visitor's statue: width over height of each picture. */
const STATUE = { man: 0.479, woman: 0.359 };
const who = (sex: Sex | null | undefined) => (sex === "f" ? "woman" : "man");
// Drawn over the painting: the hour's light, a ruler of decades along the marble, and the visitor standing at their place on it.
function porch(svg: SVGElement, frac: number, total: number, sex?: Sex) {
  const W = svg.clientWidth,
    H = svg.clientHeight;
  if (!W) return;
  const dark = 0.5 * (1 + Math.cos(frac * 2 * Math.PI)) * 0.5,
    slim = W < 700,
    id = svg.id;
  const g = Math.min(W - 48, 1180),
    x0 = (W - g) / 2,
    X = (a: number) => x0 + (g * a) / total,
    ry = H - 42,
    vx = X(frac * total),
    vy = ry - (slim ? 30 : 46),
    sh = H * (slim ? 0.34 : 0.46);
  let s = `<defs><linearGradient id="${id}t" x2="${slim ? 0 : 0.55}" y2="1"><stop stop-color="#0d0a07" stop-opacity=".8"/><stop offset=".34" stop-color="#0d0a07" stop-opacity=".56"/><stop offset=".62" stop-color="#0d0a07" stop-opacity="0"/></linearGradient><linearGradient id="${id}b" x2="0" y2="1"><stop stop-color="#0d0a07" stop-opacity="0"/><stop offset=".6" stop-color="#0d0a07" stop-opacity=".85"/></linearGradient></defs>`;
  s += `<rect width="${W}" height="${H}" fill="#0d0a07" opacity="${sex ? dark.toFixed(2) : 0}"/><rect width="${W}" height="${H}" fill="url(#${id}t)"/>`;
  const stand = (who: keyof typeof STATUE, x: number, y: number) => {
    const w = sh * STATUE[who];
    return `<ellipse cx="${x}" cy="${y - 3}" rx="${w * 0.62}" ry="${sh * 0.035}" fill="#0d0a07" opacity=".7"/><image href="${picture(`${who}.webp`)}" x="${x - w * 0.46}" y="${y - sh}" width="${w}" height="${sh}"/>`;
  };
  if (!sex) {
    if (!slim) s += stand("woman", W * 0.52, H * 0.9) + stand("man", W * 0.64, H * 0.9);
    fill(svg, s);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    return;
  }
  s += `<rect y="${H - 120}" width="${W}" height="120" fill="url(#${id}b)"/><line x1="${x0}" x2="${x0 + g}" y1="${ry}" y2="${ry}" stroke="#876a49" stroke-width="2" stroke-dasharray="3 6"/><line x1="${x0}" x2="${vx}" y1="${ry}" y2="${ry}" stroke="#c9963e" stroke-width="5"/>`;
  for (let a = 0; a < total - 1; a += 10)
    s += `<line x1="${X(a)}" x2="${X(a)}" y1="${ry - 10}" y2="${ry + 4}" stroke="${a <= frac * total ? "#efe5cb" : "#b2966a"}" stroke-width="2"/><text x="${X(a)}" y="${ry + 24}" text-anchor="middle" font-size="15" fill="#efe5cb" font-family="Commissioner,sans-serif">${a}</text>`;
  s +=
    stand(who(sex), Math.max(sh * 0.2, Math.min(W - sh * 0.32, vx)), vy) +
    `<path d="M${vx - 7} ${ry - 20}H${vx + 7}L${vx} ${ry - 6}Z" fill="#c9963e"/>`;
  fill(svg, s);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
}

/* ---------- The life clock: born at midnight, gone by 11:59 PM ---------- */
function face() {
  const c = 300,
    rad = (h: number, r: number): [number, number] => {
      const a = (h / 12) * 2 * Math.PI;
      return [c + r * Math.sin(a), c - r * Math.cos(a)];
    };
  const arc = (h: number, r: number) => {
    if (h >= 11.999) return `M${c} ${c - r}A${r} ${r} 0 1 1 ${c - 0.1} ${c - r}`;
    const [x, y] = rad(h, r);
    return `M${c} ${c - r}A${r} ${r} 0 ${h > 6 ? 1 : 0} 1 ${x} ${y}`;
  };
  const H = E.frac * 24,
    am = Math.min(12, H),
    pm = Math.max(0, H - 12),
    ser = 'font-family="GFS Didot,Didot,Times New Roman,serif"';
  let s = `<defs><linearGradient id="ck1" x2="1" y2="1"><stop stop-color="#b2966a"/><stop offset=".35" stop-color="#5b4430"/><stop offset=".6" stop-color="#876a49"/><stop offset="1" stop-color="#1a130d"/></linearGradient><linearGradient id="ck2" x1="1" y1="1" x2="0" y2="0"><stop stop-color="#b2966a"/><stop offset=".5" stop-color="#33261a"/><stop offset="1" stop-color="#0d0a07"/></linearGradient><radialGradient id="ck3" cx=".42" cy=".36" r=".72"><stop stop-color="#e3d3ae"/><stop offset=".6" stop-color="#cdb98d"/><stop offset=".88" stop-color="#a88c60"/><stop offset="1" stop-color="#6f5536"/></radialGradient><radialGradient id="ck4"><stop stop-color="#6f5536" stop-opacity=".55"/><stop offset="1" stop-color="#6f5536" stop-opacity="0"/></radialGradient></defs>`;
  s += `<circle cx="306" cy="310" r="288" fill="#0d0a07" opacity=".55"/><circle cx="${c}" cy="${c}" r="290" fill="url(#ck1)"/><circle cx="${c}" cy="${c}" r="272" fill="url(#ck2)"/><circle cx="${c}" cy="${c}" r="260" fill="url(#ck3)"/><ellipse cx="420" cy="410" rx="120" ry="84" fill="url(#ck4)"/><ellipse cx="170" cy="200" rx="70" ry="96" fill="url(#ck4)"/>`;
  for (let i = 0; i < 60; i++) {
    const [x, y] = rad(i / 5, 252),
      [u, v] = rad(i / 5, i % 5 ? 244 : 236);
    s += `<path d="M${x} ${y}L${u} ${v}" stroke="#1f1610" stroke-width="${i % 5 ? 1.4 : 4}"/>`;
  }
  "XII I II III IIII V VI VII VIII IX X XI"
    .split(" ")
    .forEach(
      (n, i) =>
        (s += `<text transform="rotate(${i * 30} ${c} ${c})" x="${c}" y="${c - 190}" text-anchor="middle" font-size="42" fill="#1f1610" ${ser}>${n}</text>`),
    );
  for (const [r, h, off, tint] of [
    [166, am, 0, "#a8701f"],
    [122, pm, 12, "#34495a"],
  ] as const) {
    s +=
      `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#6f5536" stroke-width="1.2" opacity=".7"/>` +
      (h > 0 ? `<path d="${arc(h, r)}" fill="none" stroke="${tint}" stroke-width="9"/>` : "");
    for (const q of [0, 3, 6, 9]) {
      const [x, y] = rad(q, r - 19);
      s += `<text x="${x}" y="${y + 5}" text-anchor="middle" font-size="15" fill="#3b2b1c" ${ser}>${Math.round(((q + off) / 24) * E.total)}</text>`;
    }
  }
  s += `<path d="M118 372l26 -14 12 10 24 -19 9 6 22 -15M405 86l-9 30 11 14 -8 26" fill="none" stroke="#4e3a29" stroke-width="1.5" opacity=".65"/>`;
  const shade = (d: string) =>
      `<g transform="translate(4 6)" opacity=".3">${d.replace(/fill="[^"]+"/g, 'fill="#0d0a07"')}</g>`,
    hand = (id: string, d: string) => `<g id="${id}s">${shade(d)}</g><g id="${id}">${d}</g>`;
  s +=
    hand(
      "hh",
      `<path d="M${c - 6} ${c + 26}L${c - 7} ${c - 84}Q${c - 21} ${c - 100} ${c} ${c - 144}Q${c + 21} ${c - 100} ${c + 7} ${c - 84}L${c + 6} ${c + 26}Z" fill="#1a130d"/>`,
    ) +
    hand(
      "mh",
      `<path d="M${c - 4.5} ${c + 36}L${c - 4.5} ${c - 160}Q${c - 13} ${c - 176} ${c} ${c - 226}Q${c + 13} ${c - 176} ${c + 4.5} ${c - 160}L${c + 4.5} ${c + 36}Z" fill="#1a130d"/>`,
    ) +
    hand("sh", `<path d="M${c - 1.3} ${c + 56}V${c - 238}H${c + 1.3}V${c + 56}Z" fill="#5b4430"/>`);
  s += `<circle cx="${c}" cy="${c}" r="13" fill="url(#ck1)"/><circle cx="${c}" cy="${c}" r="4" fill="#0d0a07"/><path d="M92 196Q150 84 282 62Q176 118 128 232Z" fill="#efe5cb" opacity=".1"/>`;
  fill($("clock"), s);
  $("clock").setAttribute("aria-label", `An old clock showing ${clock(E.frac)}, the time in your life`);
  hands(E.frac);
}
// Hour and minute hands stand at the life's time. The thin hand ticks real seconds.
function hands(f: number) {
  const t = Math.floor(f * 86400),
    set = (id: string, a: number) => {
      for (const k of [id, id + "s"]) $(k).setAttribute("transform", `rotate(${a} 300 300)`);
    };
  set("hh", t / 120);
  set("mh", t / 10);
}
let turn: number | null = null;
function ticking() {
  const now = Date.now(),
    sec = Math.floor((now - new Date(now).getTimezoneOffset() * 6e4) / 1000);
  turn ??= sec - (sec % 60); // keeps counting up, so the hand never swings back at 60
  for (const k of ["sh", "shs"]) $(k).style.transform = `rotate(${(sec - turn) * 6}deg)`;
  const per = E.total * YEAR * 60,
    f = E.frac + (now - +E.now) / 1000 / (per * 1440),
    left = (1 - ((f * 1440) % 1)) * per;
  $("ticks").textContent =
    `It is ${clock(f)}. The thin hand ticks real seconds. It takes ${num(per)} of them to move the minute hand once, and ${num(left)} are left until it does.`;
}
const beat = () => {
  if (view === "life" && !document.hidden) {
    hands(E.frac + (Date.now() - +E.now) / 864e5 / (E.total * YEAR));
    ticking();
  }
  setTimeout(beat, 1000 - (Date.now() % 1000) + 4);
};

/* ---------- The life itself ---------- */
/** The notes behind the numbers, by the data-pop of their element. Made anew with the page. */
const POP = new Map<string, string>();
/** Numbers that keep counting: the value when the page was made, and how much it changes a day. */
const LIVE: [value: number, perDay: number][] = [];
let E: Estimate;
let B: Budget;
let P: Full;
let route: { a: string; b: string; d: number };
let walked: { x: number; back: boolean };
/** The time in a life, the only 12-hour clock of the suite: born at midnight, gone by 11:59 PM. */
const clock = (f: number) => {
  const s = Math.min(86399, Math.floor(f * 86400)),
    h = Math.floor(s / 3600);
  return `${h % 12 || 12}:${String(Math.floor(s / 60) % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const COL: Record<Use, string> = {
  sleep: "#34495a",
  work: "#8a3b2d",
  screen: "#73546a",
  care: "#7d9173",
  yours: "#c08a2b",
};
const NAME: Record<Use, string> = {
  sleep: "Asleep",
  work: "At work",
  screen: "On screens",
  care: "Eating, washing, chores",
  yours: "Yours",
};
const live = (v: number, perDay: number) => {
  LIVE.push([v, perDay]);
  return `<span data-live="${LIVE.length - 1}">${num(v)}</span>`;
};

export function life() {
  const typically = (k: Guessable) => answers[k] ?? typical(k, ageNow(), answers.sex);
  P = {
    ...answers,
    sleep: typically("sleep"),
    screen: typically("screen"),
    work: typically("work"),
    friends: typically("friends"),
    books: typically("books"),
    coffee: typically("coffee"),
  };
  E = estimate(P);
  B = budget(P, E);
  POP.clear();
  LIVE.length = 0;
  show("life");
  const me = given.name,
    born = E.birth,
    now = E.now,
    dl = E.age * YEAR,
    dr = E.left * YEAR,
    sp = E.total / 24;
  const at = (f: number) => addDays(born, f * E.total * YEAR);
  $("h1").textContent = `It is ${clock(E.frac).replace(" ", "\u00a0")} in your life, ${me}`;
  $("lede").textContent =
    `You were born at midnight and, by this estimate, the day ends at 11:59 PM around the age of ${Math.round(E.total)}. Each mark on the marble is ten years, and the statue stands where you are.`;

  /* single day */
  const wentPast = (f: number) => f < E.frac;
  $("dayp").textContent = `One hour on this clock is ${span(sp)}. One minute is ${plural((sp * YEAR) / 60, "day")}. `;
  face();
  const walkF = 1 / E.total,
    f18 = 18 / E.total,
    d2: [string, string][] = [
      [clock(walkF), "you took your first steps, more or less"],
      [clock(7 / E.total), "you could read, and probably asked too many questions"],
      [clock(f18), E.age >= 18 ? "you became an adult, at least on paper" : "you become an adult, at least on paper"],
      [
        "12:00 PM",
        `${wentPast(0.5) ? "noon was on" : "noon falls on"} ${iso(at(0.5))}, when you ${wentPast(0.5) ? "were" : "are"} ${ageAt(born, at(0.5))}`,
      ],
      [
        "6:00 PM",
        `${wentPast(0.75) ? "the sun went" : "the sun goes"} down on ${iso(at(0.75))}. The evening can be the best part`,
      ],
      [clock(E.frac + 1 / E.total), "is where the hand will be a year from today"],
    ];
  fill(
    $("dial"),
    d2
      .map(
        ([t, p]) =>
          `<div><div class="n">${t}</div><p>${esc(p).replace(/\d{4}-\d\d-\d\d/g, '<span class="nowrap">$&</span>')}</p></div>`,
      )
      .join(""),
  );

  /* ledger */
  const U: [string, number][] = [
    ["Years", 1 / YEAR],
    ["Months", 12 / YEAR],
    ["Weeks", 1 / 7],
    ["Days", 1],
    ["Hours", 24],
    ["Minutes", 1440],
    ["Seconds", 86400],
  ];
  const uN: Record<string, string> = {
    Years: `Lived: today minus your birth date. Left: the estimate of ${dec(E.total)} years minus your age.`,
    Months: "Twelve to a year. An average month is 30.4 days.",
    Weeks: `One week is ${(100 / ((E.total * YEAR) / 7)).toFixed(3)}% of your estimated life.`,
    Days: "Counted from your birth date, leap days included.",
    Hours: `About ${num(dr * (24 - P.sleep))} of the hours left are waking ones, at ${dec(P.sleep)} hours of sleep a night.`,
    Minutes: "Days times 1,440.",
    Seconds: `Days times 86,400. A billion seconds is ${dec(1e9 / 86400 / YEAR)} years.`,
  };
  fill(
    $("ledger"),
    '<div class="st hd"><span></span><span>Lived</span><span>Left, probably</span></div>' +
      U.map(([n, r]) => {
        POP.set(n, uN[n]!);
        return `<button class="st" data-pop="${n}"><b>${n}</b><span class="n">${live(dl * r, r)}</span><span class="n">${live(dr * r, -r)}</span></button>`;
      }).join(""),
  );

  /* body */
  const bpm = [76, 72, 66, 62][P.move ?? 1]!,
    steps = [3800, 5500, 7500, 9500][P.move ?? 1]!,
    awake = 24 - P.sleep;
  const BODY: [name: string, perDay: number, note: string][] = [
    [
      "Heartbeats",
      bpm * 1440,
      `About ${bpm} a minute around the clock, based on how often you exercise. Fitter hearts beat more slowly.`,
    ],
    ["Breaths", 15 * 1440, "Fifteen a minute. Adults at rest take 12 to 20, and children more."],
    [
      "Litres of blood pumped",
      7200,
      `A resting heart moves about 5 litres a minute. So far that would fill ${dec((dl * 7200) / 2.5e6)} Olympic pools.`,
    ],
    ["Blinks", awake * 60 * 15, `Fifteen a minute, only while awake (${dec(awake)} hours a day for you).`],
    [
      "Steps",
      steps,
      `About ${num(steps)} a day, based on your exercise. So far that is ${num(dl * steps * 0.00075)} km, at 75 cm a step.`,
    ],
    ["Dreams", 4, "About four a night, roughly one for each stretch of REM sleep. Most are forgotten by breakfast."],
    [
      "Words spoken",
      15900,
      `About 15,900 a day, the average in a 2007 study that recorded people’s daily talk. So far, some ${num((dl * 15900) / 90000)} novels’ worth.`,
    ],
    ["Laughs", 17, "About 17 a day, the average in a small study where adults kept count."],
    ["Meals", 3, "Three a day. Snacks are between you and the fridge."],
    ["Cups of coffee", P.coffee, `${dec(P.coffee)} a day, as you answered, counted from age 15.`],
    [
      "Centimetres of hair grown",
      0.035,
      "The length one hair would reach if never cut. Scalp hair grows about a third of a millimetre a day.",
    ],
  ];
  const special: Record<string, [number, number]> = {};
  if (P.climax != null && E.age >= 18) {
    special.Orgasms = climax(P.climax, E, P.sex);
    BODY.splice(8, 0, [
      "Orgasms",
      (P.climax * perYear(P.sex)) / YEAR,
      `From your ${dec(P.climax)} a ${unit(P.sex)} today, counted since 18. The pace follows a curve by age: steady until 25, then easing off by about 3% a year.`,
    ]);
  }
  const adult = Math.max(0, (E.age - 15) * YEAR);
  fill(
    $("body"),
    BODY.map(([n, r, t]) => {
      POP.set(n, t);
      const [had, rest] = special[n] || [n === "Cups of coffee" ? adult * r : dl * r, dr * r];
      return `<button class="st" data-pop="${n}"><b>${n}</b><span class="n">${live(had, r)}</span><span class="lf">${live(rest, -r)} to go</span><i data-css="--w:${(100 * had) / (had + rest || 1)}%"></i></button>`;
    }).join(""),
  );

  /* walk */
  const city = (n: string | null | undefined) => CITIES.find((c) => c.name === n);
  const ath = city("Athens, Greece")!;
  const rome = city("Rome, Italy")!;
  const from = city(P.home) || ath;
  let to = city(P.dream) || ath;
  if (to === from) to = from === ath ? rome : ath;
  route = { a: town(from), b: town(to), d: Math.max(5, km(from, to)) };
  $("walkh").textContent = `If you had ${sailing() ? "sailed" : "walked"} every day, from ${route.a} to ${route.b}`;
  walk();

  /* where the hours go */
  const y = B.years,
    ks: Use[] = ["sleep", "work", "screen", "care", "yours"];
  $("whereh").textContent = `Of ${dec(E.left)} years left, ${dec(y.yours)} are really yours`;
  $("wherep").textContent =
    `Take away sleep, work, screens and the business of staying alive, at today’s pace.${B.over ? " Your hours added up to more than 24 a day, so they were squeezed to fit. Impressive, though." : ""} This is your average day, midnight to midnight.`;
  const sw = {
    sleep: `${dec(B.day.sleep)} hours a night, for every year left. So far you have slept about ${span((E.age * B.day.sleep) / 24)}.`,
    work: y.work
      ? `Your weekly hours with five weeks off a year, counted for ${span(B.workYears)}, until 65 or a little past it.`
      : "No working hours in your answers.",
    screen: `${dec(B.day.screen)} hours a day, every year left. That is ${num((B.day.screen * YEAR) / (24 - B.day.sleep))} full waking days a year.`,
    care: "A flat three and a half hours a day, roughly what time-use surveys find for eating, washing and housework.",
    yours: `What remains after the other four. It comes to ${num(y.yours * YEAR * 24)} hours, and grows once work stops.`,
  };
  ks.forEach((k) => POP.set(k, sw[k]));
  fill(
    $("strip"),
    ks
      .filter((k) => B.day[k] > 0.05)
      .map(
        (k) =>
          `<button data-pop="${k}" aria-label="${NAME[k]}, ${dec(B.day[k])} hours a day" data-css="--w:${B.day[k] / 0.24}%;--c:${COL[k]};${k === "care" || k === "yours" ? "--t:#281d14" : ""}">${B.day[k] > 1.9 ? dec(B.day[k]) + " h" : ""}</button>`,
      )
      .join(""),
  );
  fill(
    $("where"),
    ks
      .map(
        (k) =>
          `<button class="st ${k === "yours" ? "yours" : ""}" data-pop="${k}"><b>${NAME[k]}</b><span class="n">${span(y[k])}</span><i data-css="--w:${(100 * y[k]) / E.left}%;--c:${COL[k]}"></i></button>`,
      )
      .join(""),
  );
  trade();

  /* counts */
  const end = E.end,
    cnt = (per: number, off = 0) => Math.max(0, Math.floor(dr / per + off));
  const loop = (fn: (year: number) => number) => {
      let n = 0;
      for (let y = now.getFullYear(); y <= end.getFullYear(); y++) n += fn(y);
      return n;
    },
    inR = (d: Date) => (d > now && d <= end ? 1 : 0);
  const leap = loop((y) => (y % 4 === 0 && (y % 100 || y % 400 === 0) ? inR(new Date(y, 1, 29)) : 0)),
    f13 = loop((y) => {
      let n = 0;
      for (let m = 0; m < 12; m++) {
        const d = new Date(y, m, 13);
        if (d.getDay() === 5) n += inR(d);
      }
      return n;
    });
  const wc = loop((y) => ((y - 2026) % 4 === 0 ? inR(new Date(y, 5, 15)) : 0)),
    oly = loop((y) => ((y - 2028) % 4 === 0 ? inR(new Date(y, 6, 20)) : 0)),
    bd = loop((y) => inR(new Date(y, born.getMonth(), born.getDate())));
  const fr = P.friends,
    bk = P.books;
  const C: [name: string, count: number, note: string][] = [
    ["Summers", Math.round(E.left), "One for each year left, rounded."],
    ["Birthdays", bd, `Birthdays between today and ${iso(end)}, the estimated end.`],
    ["Mondays", cnt(7), "Days left divided by seven."],
    ["Full moons", cnt(29.53), "One every 29.5 days."],
    [
      "Evenings with people you like",
      E.left * 12 * fr,
      `Your ${dec(fr)} a month. One more each month would add ${num(E.left * 12)}.`,
    ],
    ["Books", E.left * bk, `Your ${dec(bk)} a year. One more each year would add ${num(E.left)}.`],
    ["World Cups", wc, "The men’s tournament, every four years from 2030."],
    ["Summer Olympics", oly, "Every four years from 2028."],
    ["Leap days", leap, "Every 29 February until the estimated end."],
    ["Friday the 13ths", f13, "Checked one month at a time on the real calendar. There are one to three a year."],
  ];
  fill(
    $("counts"),
    C.map(([n, v, t], i) => {
      POP.set(n, t);
      const k = Math.floor(v);
      return `<button class="st" data-pop="${n}" data-css="--q:${["#d3a24c", "#c98d7c", "#a3b38f", "#9db4bd"][i % 4]}"><span class="n">${num(k)}</span><b>${n}</b>${k && k <= 110 ? `<span class="tal">${"<s></s>".repeat(k)}</span>` : ""}</button>`;
    }).join(""),
  );

  /* milestones */
  const M: [Date, string][] = [];
  const add = (n: number, t: string) => {
    if (n > 0 && n < E.total * YEAR) M.push([addDays(born, n), t]);
  };
  for (let n = 5000; n < 45000; n += 2500) add(n, `Day ${num(n)}`);
  for (let n = 1; n < 4; n += 0.5) add((n * 1e9) / 86400, n === 1 ? "One billion seconds" : `${n} billion seconds`);
  for (let n = 1000; n < 6000; n += 500) add(n * 7, `Week ${num(n)}`);
  for (let n = 1; n < 10; n++) add((n * 1e5) / 24, `${n}00,000 hours`);
  for (let n = 10; n < 60; n += 10) add((n * 1e6) / 1440, `${n} million minutes`);
  for (let n = 300; n < 1200; n += 100) {
    const d = new Date(born);
    d.setMonth(d.getMonth() + n);
    if (d < end) M.push([d, `Month ${num(n)}`]);
  }
  M.push([at(0.5), "Noon. Half the estimate"]);
  for (let n = 1; n < 6; n++)
    add((n * 1e9) / (bpm * 1440), n === 1 ? "One billion heartbeats" : `${n} billion heartbeats`);
  M.sort((a, b) => +a[0] - +b[0]);
  const k = M.findIndex((m) => m[0] > now),
    c0 = k < 0 ? M.length : k;
  const row = (m: [Date, string], c: "past" | "now" | "next") =>
    `<div class="${c}"><span class="n">${m[1]}</span><span>${iso(m[0])}${c === "past" ? ". You were " + ageAt(born, m[0]) : c === "now" ? "" : `, in ${span((+m[0] - +now) / DAY / YEAR)}`}</span></div>`;
  fill(
    $("miles"),
    M.slice(Math.max(0, c0 - 3), c0)
      .map((m) => row(m, "past"))
      .join("") +
      row([now, `Today, day ${num(dl + 1)}`], "now") +
      M.slice(c0, c0 + 9)
        .map((m) => row(m, "next"))
        .join(""),
  );

  /* animals: only the ones they live with */
  const pets = P.pets || [];
  $("petband").hidden = !pets.length;
  $("peth").textContent = pets.length === 1 ? `Your life in ${PETS[pets[0]!]!.one} time` : "Your life in animal time";
  fill(
    $("pets"),
    pets
      .map((k) => {
        const { one, years: yrs } = PETS[k]!,
          r = E.total / yrs,
          mine = E.age / r,
          lives = E.left / yrs,
          T: [string, string, string][] = [
            [
              span(mine),
              `old, if you were a ${one}`,
              `You are ${Math.round(E.frac * 100)}% of the way through your estimated ${dec(E.total)} years. The same point in a ${one}’s life, at about ${yrs} years, is ${span(mine)}.`,
            ],
            [
              live(dl * r, r),
              `${one} days you have lived`,
              `Your ${num(dl)} days, times ${dec(r)}. That is how many of their days fit the same share of life.`,
            ],
            [
              span(r / YEAR),
              `of theirs for each day of yours`,
              `Your estimate of ${dec(E.total)} years divided by about ${yrs}. ${r > 2 ? `Eight hours out of the house feels like ${dec(r * 8)} of theirs.` : "You two age at nearly the same speed."}`,
            ],
            lives >= 1
              ? [
                  dec(lives),
                  `${one} ${dec(lives) === "1" ? "lifetime" : "lifetimes"} in the years you have left`,
                  `${dec(E.left)} years divided by about ${yrs}.`,
                ]
              : [
                  span(yrs),
                  `is what a young ${one} can expect`,
                  `You have about ${dec(E.left)} years left by the estimate. A young ${one} may well outlive you, so it is worth choosing who would take over.`,
                ],
          ];
        return `<div class="pet">${pets.length > 1 ? `<h3>${PETS[k]!.label.split(",")[0]}</h3>` : ""}${T.map(
          ([a, b, t], i) => {
            POP.set(k + i, t);
            return `<button class="st" data-pop="${k + i}"><span class="n">${a}</span>${b}</button>`;
          },
        ).join("")}</div>`;
      })
      .join(""),
  );

  /* cosmos */
  const s1 = [...STARS].reverse().find((s) => s[0] <= E.age),
    s2 = STARS.find((s) => s[0] > E.age);
  const sd = s2 && addDays(born, s2[0] * YEAR),
    sy = sd?.getFullYear();
  $("starp").textContent =
    `Light that left Earth the day you were born is still going. ${s1 ? `It has already passed ${s1[1]}` : "It hasn’t reached a star yet"}${s2 ? `, and gets to ${s2[1]} around ${sy}` : ""}. Your whole life so far is a bubble of light ${dec(E.age)} light-years deep.`;
  const by = born.getFullYear() + born.getMonth() / 12,
    wi = Math.max(
      1,
      PEOPLE.findIndex((w) => w[0] >= by),
    ),
    wa = PEOPLE[wi - 1]!,
    wb = PEOPLE[wi] ?? wa,
    wp = wa[1] + ((wb[1] - wa[1]) * (by - wa[0])) / (wb[0] - wa[0]);
  const COS: [name: string, value: number, perDay: number, note: string][] = [
    [
      "Kilometres you have travelled around the Sun",
      dl * 2.5727e6,
      2.5727e6,
      `Earth moves at about 107,000 km an hour. You have finished ${Math.floor(E.age)} laps.`,
    ],
    [
      "Kilometres around the centre of the galaxy",
      dl * 1.9e7,
      1.9e7,
      "The Sun carries us along at about 220 km a second. One lap takes some 230 million years.",
    ],
    [
      "Centimetres the Moon has drifted away",
      E.age * 3.8,
      3.8 / YEAR,
      "It leaves at 3.8 cm a year, measured by bouncing lasers off mirrors left there by astronauts.",
    ],
    [
      "Lightning flashes on Earth",
      dl * 44 * 86400,
      44 * 86400,
      "About 44 a second worldwide, from satellite counts. Most stay inside the clouds.",
    ],
    [
      "Births since yours",
      dl * 3.6e5,
      3.6e5,
      `At today’s pace of about 360,000 a day. When you arrived there were roughly ${wp.toFixed(1)} billion people alive.`,
    ],
    ["Times the Sun rose for you", dl, 1, `One a day. About ${num(dr)} more are on the way.`],
  ];
  fill(
    $("cosmos"),
    COS.map(([n, v, r, t]) => {
      POP.set(n, t);
      return `<button class="st" data-pop="${esc(n)}"><b>${n}</b><span class="n">${live(v, r)}</span></button>`;
    }).join(""),
  );
  fill(
    $("planets"),
    PLANETS.map(([n, d]) => `<div><div class="n">${(dl / d).toFixed(d > 4000 ? 2 : 1)}</div>${n}</div>`).join(""),
  );

  /* lives end to end */
  const Y = now.getFullYear(),
    nz = (Y + 299) / E.total;
  $("zenoh").textContent = `The first Stoic is only ${Math.round(nz)} lives away`;
  fill(
    $("events"),
    [
      [Y - 1969, "the first footprints on the Moon"],
      [Y - 1822, "Brazil’s independence"],
      [Y - 1500, "the Portuguese landing in Brazil"],
      [Y - 180, "the death of Marcus Aurelius"],
      [Y + 2559, "the Great Pyramid of Giza"],
      [300000, "the first of our species"],
    ]
      .map(([a, t]) => `<div><span class="n">${plural(Number(a) / E.total, "life", "lives")}</span>back to ${t}</div>`)
      .join(""),
  );

  /* things nobody puts on a to-do list */
  const leapling = born.getMonth() === 1 && born.getDate() === 29,
    twins = 8.37e9 / (leapling ? 1461 : 365.25),
    half = Math.sqrt(5 * E.total);
  const ODD: [string, string, string][] = [
    [
      dec(half),
      `was your age at the halfway point of life, going by how long it feels. Childhood summers were longer.`.replace(
        "was",
        E.age >= half ? "was" : "will be",
      ),
      `An old idea of the philosopher Paul Janet: each year feels as long as its share of the life you have had. Counted from age five to ${Math.round(E.total)}, half the feeling is used up by ${Math.round(half)}. A theory, not a law. New things are said to slow it down.`,
    ],
    [
      dec(E.age / 10),
      "skeletons worn so far. The one you are sitting on is fairly new.",
      "Bone is taken apart and rebuilt all the time. The whole adult skeleton is renewed in roughly ten years, faster in childhood.",
    ],
    [
      "0",
      "times the nerve cells in the outer layer of your brain have been replaced. The ones reading this were there on your first day.",
      "Skin, blood and bone come and go. The neurons of the cerebral cortex are not normally replaced, so they are as old as you are.",
    ],
    [
      "170,000",
      "years is about how long today’s sunlight spent getting out of the Sun. Then it crossed to your face in eight minutes.",
      "Energy made in the core is absorbed and passed on again and again on its way out. Estimates vary widely; 170,000 years is the one NASA gives.",
    ],
    [
      `${dec(E.age * 0.035)} m`,
      "is how much wider the South Atlantic is than on the day you were born.",
      "South America and Africa move apart by three to four centimetres a year. This uses 3.5.",
    ],
    [
      "13",
      "people have died for each one alive today.",
      "The Population Reference Bureau estimates 117 billion people have ever been born. About 8.4 billion are here now.",
    ],
    [
      `${Math.round(twins / 1e6)} million`,
      "people share your birthday. You have probably met a few and never found out.",
      leapling
        ? "World population divided by 1,461, because yours comes once every four years."
        : "World population divided by 365.25 days.",
    ],
    [
      "230 million",
      "years ago the Sun last passed this spot in the galaxy. Dinosaurs were just getting started.",
      "One lap around the Milky Way takes roughly that long. You are seeing a stretch of the route nobody has ever described.",
    ],
    [
      "1",
      "molecule of Seneca’s last breath, on average, is in the one you are taking now.",
      `A breath holds about 12,500,000,000,000,000,000,000 molecules, and the atmosphere holds about that many breaths. After nearly two thousand years of wind, his is spread through all of it. It assumes perfect mixing, and gives between one and two. You have taken ${num(dl * 15 * 1440)} breaths so far.`,
    ],
  ];
  fill(
    $("odd"),
    ODD.map(([a, b, t], i) => {
      POP.set("odd" + i, t);
      return `<button class="st" data-pop="odd${i}" data-css="--q:${["#d3a24c", "#c98d7c", "#a3b38f", "#9db4bd"][(i + (i >> 1)) % 4]}"><span class="n">${a}</span><span>${b}</span></button>`;
    }).join(""),
  );

  /* estimate */
  const pc = (a: number) => Math.round(E.chance(a) * 100);
  $("rangep").textContent =
    `Everything above uses ${dec(E.total)} years, the average for someone like you. Averages are made of very different people. Eight in ten would leave somewhere between ${Math.round(E.low)} and ${Math.round(E.high)}, and ${pc(E.total)} in a hundred stay longer than the estimate.`;
  const sum = E.left - E.base;
  $("facp").textContent =
    `Someone of your age, sex and country lives to about ${dec(E.age + E.base)} on average. Your answers ${Math.abs(sum) < 0.05 ? "leave that where it was" : sum > 0 ? `add ${span(sum)}` : `take off ${span(-sum)}`}.`;
  fill(
    $("facs"),
    E.factors
      .map(
        (x) =>
          `<div><span>${esc(x.label)}</span><b>${x.years >= 0 ? "+" : "−"}${Math.abs(x.years).toFixed(1)} years</b></div>`,
      )
      .join("") +
      (E.factors.some((x) => x.years < -0.5 && ["smoke", "drink", "move", "sleep"].includes(x.k))
        ? '<p class="soft still-yours">The habits on this list are averages too, and they are the part still up to you.</p>'
        : ""),
  );

  $("endp").textContent =
    `Today is ${isoWithDay(now)}. You have ${plural(24 - now.getHours() - now.getMinutes() / 60, "hour")} of it left, and it is the only day on this page you can do anything with.`;
  ticking();
  POP.set(
    "axis",
    "Time adds up while the modules are in use, with pauses of up to 5 minutes. Every module and device counts, each minute once. It is a rough count.",
  );
  POP.set("today", "The only number here that isn’t an estimate.");
  draw();
}

// Islanders who chose to sail make 5 knots, about 9 km an hour. Walkers make 5 km an hour.
const sailing = () => P.way === 1,
  pace = () => (sailing() ? 9 : 5);
function walk() {
  const v = pace(),
    /* km a day: one hour at a medium pace */ t = E.age * YEAR * v,
    d = route.d,
    trips = t / d,
    n = Math.floor(trips),
    left = E.left * YEAR * v,
    first = addDays(E.birth, d / v),
    eta = d / v;
  $("walkp").textContent =
    `It is ${num(d)} km in a straight line. ${sailing() ? "Count one hour a day at a medium 5 knots, about 9 km. Assume the wind is kind and the land moves out of your way." : "Count one hour a day at a medium pace, 5 km. Assume the sea is kind and you never lost a shoe."}`;
  $("walkn").textContent = `${num(t)} km`;
  const back = n % 2 === 1,
    x = trips - n;
  fill(
    $("walks"),
    [
      [
        n ? `${num(n)} ${n === 1 ? "arrival" : "arrivals"}` : `${dec(x * 100)}% there`,
        n
          ? `You would have ${sailing() ? "sailed" : "walked"} the distance ${num(n)} ${n === 1 ? "time" : "times"}, there and back. Right now you’d be ${num(back ? (1 - x) * d : x * d)} km from ${route.a}, heading ${back ? "home" : "out"}.`
          : `${num(d - t)} km still to go to ${route.b}.`,
      ],
      [
        first < E.now ? iso(first) : "Still walking",
        first < E.now
          ? `First sight of ${route.b}, aged ${ageAt(E.birth, first)}. Precocious.`
          : "The city is patient.",
      ],
      [
        eta < E.left * YEAR ? iso(addDays(E.now, eta)) : "Longer than you have",
        eta < E.left * YEAR
          ? `When you’d arrive if you left tomorrow. ${plural(eta / YEAR, "year")} ${sailing() ? "at sea" : "on the road"}.`
          : "If you left tomorrow, at an hour a day.",
      ],
      [
        `${num(left)} km`,
        `Still in your ${sailing() ? "sails" : "legs"}. ${dec(left / 40075)} times around the Earth, or ${dec((left / 384400) * 100)}% of the way to the Moon.`,
      ],
    ]
      .map(([a = "", b = ""]) => `<div><span class="n">${esc(a)}</span>${esc(b)}</div>`)
      .join(""),
  );
  POP.set(
    "walk",
    `${v} km for each of your ${num(E.age * YEAR)} days. That is ${dec(t / 40075)} times around the Earth, which is 40,075 km.`,
  );
  walked = { x, back };
  track();
}
function track() {
  const s = $("track"),
    W = s.clientWidth;
  if (!W) return;
  const { x, back } = walked,
    edge = sailing() ? 76 : 60,
    p = 20 + (W - 40) * (back ? 1 - x : x);
  const temple = (cx: number, c: string) =>
    `<g transform="translate(${cx} 108)"><path d="M-20 -44L0 -58L20 -44Z" fill="${c}"/><rect x="-20" y="-43" width="40" height="5" fill="#efe5cb"/>${[-16, -5, 6].map((k) => `<rect x="${k}" y="-37" width="8" height="33" fill="#efe5cb"/>`).join("")}<rect x="-20" y="-4" width="40" height="5" fill="#efe5cb"/></g>`;
  s.setAttribute("viewBox", `0 0 ${W} 150`);
  fill(
    s,
    `<line x1="0" x2="${W}" y1="111" y2="111" stroke="#efe5cb" stroke-width="3"/><line x1="${back ? p : 20}" x2="${back ? W - 20 : p}" y1="111" y2="111" stroke="#c9963e" stroke-width="8"/>${temple(22, "#a9523f")}${temple(W - 22, "#c9963e")}<g transform="translate(${Math.min(W - edge, Math.max(edge, p))} 108) scale(${back ? -1 : 1} 1)">${sailing() ? '<rect x="-2" y="-66" width="4" height="52" fill="#ccb78f"/><path d="M-17 -60H13Q24 -41 13 -22H-17Q-6 -41 -17 -60Z" fill="#efe5cb"/><path d="M-11 -46H19Q20 -41 19 -36H-11Q-10 -41 -11 -46Z" fill="#836747"/><path d="M-30 -24L-24 -15H20L31 -22Q28 -4 17 2H-17Q-28 -4 -30 -24Z" fill="#a3865e"/><path d="M-24 -15H20L24 -17.500L22 -11H-24Z" fill="#efe5cb"/>' : `<image href="${picture(`${who(P.sex)}.webp`)}" x="${-50 * STATUE[who(P.sex)]}" y="-99" width="${100 * STATUE[who(P.sex)]}" height="100"/>`}</g><text x="0" y="142" fill="#efe5cb" font-size="16" font-family="Commissioner,sans-serif">${esc(route.a)}</text><text x="${W}" y="142" text-anchor="end" fill="#efe5cb" font-size="16" font-family="Commissioner,sans-serif">${esc(route.b)}</text>`,
  );
}
function trade() {
  const m = 45,
    H = (E.left * YEAR * m) / 60,
    aw = 24 - B.day.sleep;
  const T: [string, string, string][] = [
    [
      span(H / aw / YEAR),
      "of waking life handed back to you",
      `${num(H)} hours in all, divided into your waking days of ${dec(aw)} hours.`,
    ],
    [num(H / 7), "books, at seven hours each", `${num(H)} hours divided by seven, about right for 300 pages.`],
    [
      num(H / 750),
      `languages like Spanish or French, at about 750 hours each`,
      "Close to what US diplomats are given to learn one. Mandarin or Japanese takes about 2,200.",
    ],
    [
      num((H * pace()) / route.d),
      `${sailing() ? "voyages" : "walks"} from ${route.a} to ${route.b}`,
      `At ${pace()} km an hour over ${num(route.d)} km.`,
    ],
    [num(H / 2), "long, unhurried dinners", "Two hours each."],
    [
      num(H / 400),
      "things you could get rather good at, at 400 hours each",
      "A rule of thumb, not a law: enough practice to enjoy most hobbies.",
    ],
  ];
  fill(
    $("trade"),
    T.map(([a, b, t], i) => {
      POP.set("tr" + i, t);
      return `<button class="st" data-pop="tr${i}"><span class="n">${a}</span>${esc(b)}</button>`;
    }).join(""),
  );
}

/* squares: weeks of the whole life, then the days still left, sorted by use */
let weeks: { cols: number; s: number; N: number; L: number } | undefined;
function grid(id: "grid" | "grid2") {
  const c = $<HTMLCanvasElement>(id),
    W = c.clientWidth;
  if (!W) return;
  const wk = id === "grid",
    big = W > 760,
    per = wk ? YEAR / 7 : YEAR,
    L = wk ? Math.floor(E.age * per) : 0,
    N = wk ? Math.ceil(E.total * per) : Math.round(E.left * per);
  const cols = wk ? (big ? 104 : 52) : big ? 200 : 80,
    s = W / cols,
    z = s - Math.max(1, s * 0.16),
    rows = Math.ceil(N / cols),
    dpr = Math.min(2, devicePixelRatio || 1);
  c.height = rows * s * dpr;
  c.width = W * dpr;
  c.style.height = rows * s + "px";
  const x = c.getContext("2d")!;
  x.scale(dpr, dpr);
  const look = getComputedStyle(document.documentElement),
    lived = look.getPropertyValue("--fill"),
    line = look.getPropertyValue("--line"),
    mark = look.getPropertyValue("--mark"),
    ks: Use[] = ["yours", "sleep", "work", "care", "screen"];
  let acc = 0;
  const edges = ks.map((k): [number, Use] => [(acc += (B.years[k] / E.left) * N), k]);
  for (let i = 0; i < N; i++) {
    const X = (i % cols) * s,
      Y = Math.floor(i / cols) * s;
    if (wk && i > L) {
      if (z > 7) {
        x.strokeStyle = line;
        x.lineWidth = 1.5;
        x.strokeRect(X + 0.75, Y + 0.75, z - 1.5, z - 1.5);
        continue;
      }
      x.fillStyle = line;
    } else x.fillStyle = !wk ? COL[(edges.find((e) => i < e[0]) ?? edges[4]!)[1]] : i < L ? lived : mark;
    x.fillRect(X, Y, z, z);
  }
  if (wk) {
    weeks = { cols, s, N, L };
    $("gridh").textContent = `${num(L)} weeks lived, ${num(N - L)} to go`;
  } else
    fill(
      $("key2"),
      ks.map((k) => `<span data-css="--c:${COL[k]}">${NAME[k]}, ${num(B.years[k] * YEAR)} days</span>`).join(""),
    );
}
$("grid").onpointermove = $("grid").onclick = (e: PointerEvent | MouseEvent) => {
  const G = weeks;
  if (!G) return;
  const r = $("grid").getBoundingClientRect(),
    i = Math.floor((e.clientY - r.top) / G.s) * G.cols + Math.floor((e.clientX - r.left) / G.s);
  if (i < 0 || i >= G.N) return;
  const d = addDays(E.birth, i * 7),
    a = ageAt(E.birth, d);
  $("read").textContent =
    `Week ${num(i + 1)}, from ${iso(d)}. ${i < G.L ? `You were ${a}.` : i === G.L ? "You are here." : `You would be ${a}.`}`;
};

function curve() {
  const s = $("curve"),
    W = s.clientWidth,
    H = 280,
    l = 44,
    b = 34;
  if (!W) return;
  const a0 = Math.floor(E.age),
    a1 = 105 > a0 + 8 ? 105 : a0 + 10,
    X = (a: number) => l + ((W - l - 12) * (a - a0)) / (a1 - a0),
    Y = (p: number) => 14 + (H - b - 14) * (1 - p);
  let d = "";
  for (let a = E.age; a <= a1; a += 0.5) d += `${d ? "L" : "M"}${X(a).toFixed(1)} ${Y(E.chance(a)).toFixed(1)}`;
  const t = (x: number, y: number, v: string | number, an = "middle", c = "--soft") =>
    `<text x="${x}" y="${y}" text-anchor="${an}" font-size="14" fill="var(${c})" font-family="Commissioner,sans-serif">${v}</text>`;
  let o = "";
  for (const p of [0, 0.5, 1])
    o +=
      `<line x1="${l}" x2="${W - 12}" y1="${Y(p)}" y2="${Y(p)}" stroke="var(--line)"/>` +
      t(l - 6, Y(p) + 5, p * 100 + "%", "end");
  for (let a = Math.ceil(a0 / 10) * 10; a <= a1; a += 10) o += t(X(a), H - 10, a);
  const m = E.total;
  s.setAttribute("viewBox", `0 0 ${W} ${H}`);
  fill(
    s,
    o +
      `<path d="${d}L${X(a1)} ${Y(0)}L${X(E.age)} ${Y(0)}Z" fill="var(--fill)" opacity=".18"/><path d="${d}" fill="none" stroke="var(--fill)" stroke-width="3"/><line x1="${X(m)}" x2="${X(m)}" y1="${Y(E.chance(m))}" y2="${Y(0)}" stroke="var(--mark)" stroke-width="2"/><circle cx="${X(m)}" cy="${Y(E.chance(m))}" r="6" fill="var(--mark)"/>` +
      (X(m) < W - 120
        ? t(X(m) + 12, Y(E.chance(m)) - 10, `Estimate, ${dec(m)}`, "start", "--mark")
        : t(X(m) - 12, Y(E.chance(m)) + 24, `Estimate, ${dec(m)}`, "end", "--mark")) +
      (W < 500
        ? t(l + 8, Y(0) - 30, "Chance of", "start") + t(l + 8, Y(0) - 12, "reaching each age", "start")
        : t(l + 10, Y(0) - 12, "Chance of reaching each age", "start")),
  );
}
function zeno() {
  const s = $("back3"),
    W = s.clientWidth;
  if (!W) return;
  const n = Math.ceil((E.now.getFullYear() + 299) / E.total),
    per = W > 620 ? n : Math.ceil(n / 2),
    g = W / per,
    rows = Math.ceil(n / per),
    rh = 170,
    c = Math.min(26, g * 0.56);
  s.style.height = rows * rh + "px";
  s.setAttribute("viewBox", `0 0 ${W} ${rows * rh}`);
  let o = "";
  for (let r = 0; r < rows; r++)
    o += `<rect y="${r * rh + 14}" width="${W}" height="14" fill="var(--blue)"/><rect y="${r * rh + 128}" width="${W}" height="8" fill="var(--blue)"/>`;
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / per),
      x = g * ((i % per) + 0.5),
      y = r * rh,
      f = i === 0 || i === n - 1;
    o += `<rect x="${x - c / 2}" y="${y + 34}" width="${c}" height="94" fill="${f ? "var(--mark)" : "var(--fill)"}"/><rect x="${x - c * 0.68}" y="${y + 28}" width="${c * 1.36}" height="7" fill="${f ? "var(--mark)" : "var(--fill)"}"/>`;
    if (f)
      o += `<text x="${i ? Math.min(W, x + c / 2) : Math.max(0, x - c / 2)}" y="${y + 158}" text-anchor="${i && i % per > per / 2 ? "end" : "start"}" font-size="16" fill="var(--ink)" font-family="Commissioner,sans-serif">${i ? "You" : "Zeno"}</text>`;
  }
  fill(s, o);
}
export function draw(): void {
  if (view === "door") return porch($<SVGElement>("doorscene"), 0.42, 84);
  if (view !== "life") return;
  porch($<SVGElement>("scene"), E.frac, E.total, P.sex ?? "m");
  grid("grid");
  grid("grid2");
  track();
  curve();
  zeno();
}

/* ---------- Live numbers and pop-ups ---------- */
setInterval(() => {
  if (view !== "life" || document.hidden) return;
  const t = (Date.now() - +E.now) / DAY;
  document.querySelectorAll<HTMLElement>("[data-live]").forEach((e) => {
    const [v, r] = LIVE[Number(e.dataset.live)]!,
      s = num(v + r * t);
    if (e.textContent !== s) e.textContent = s;
  });
}, 200);
// Resting on a number brings its note up slowly. A tap, click or keyboard focus brings it at once.
const tip = $("tip");
let tipFor: HTMLElement | null = null,
  resting: HTMLElement | null = null,
  restTimer: Timer,
  settle: Timer,
  mouse: [number, number] | null = null;
const rest = (b: HTMLElement | null) => {
  if (b === resting) return;
  resting = b;
  clearTimeout(restTimer);
  if (tipFor && b !== tipFor) hint(null);
  if (b) restTimer = setTimeout(() => view === "life" && hint(b), 2500);
};
function hint(b: HTMLElement | null) {
  const t = b && POP.get(b.dataset.pop ?? "");
  tipFor = t ? b : null;
  tip.hidden = !t;
  if (!t) return;
  tip.textContent = t;
  const el = b.querySelector(".n") || b,
    r = { ...el.getBoundingClientRect().toJSON(), top: b.getBoundingClientRect().top },
    w = tip.offsetWidth,
    h = tip.offsetHeight;
  tip.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left)) + "px";
  tip.style.top = (r.top - h - 10 > 8 ? r.top - h - 10 : r.bottom + 10) + "px";
}
const spot = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-pop]") : null);
$("life").addEventListener("pointerover", (e) => {
  if (e.pointerType === "mouse") rest(spot(e));
});
$("life").addEventListener("pointermove", (e) => {
  if (e.pointerType === "mouse") {
    mouse = [e.clientX, e.clientY];
    rest(spot(e));
  }
});
$("life").addEventListener("pointerleave", () => {
  mouse = null;
  rest(null);
});
$("life").addEventListener("focusin", (e) => {
  const b = spot(e);
  if (b && b.matches(":focus-visible")) hint(b);
});
$("life").addEventListener("focusout", () => hint(null));
document.addEventListener("click", (e) => {
  if (view === "life") {
    const b = spot(e);
    hint(b && b === tipFor && e.pointerType !== "mouse" ? null : b);
  }
});
addEventListener(
  "scroll",
  () => {
    rest(null);
    if (tipFor) hint(null);
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (mouse && view === "life")
        rest(document.elementFromPoint(...mouse)?.closest<HTMLElement>("[data-pop]") || null);
    }, 150);
  },
  { passive: true },
);
addEventListener("keydown", (e) => {
  if (e.key === "Escape") hint(null);
});

/** No more notes: the page is ending. */
export function quiet(): void {
  rest(null);
  hint(null);
}

beat();
