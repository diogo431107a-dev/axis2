// The questions, one at a time, while a column rises beside them.
import { CITIES } from "./cities.ts";
import { ageAt, iso, parseDate } from "./dates.ts";
import { $, addDays, esc, fill } from "./dom.ts";
import { HEALTH, YEAR, typical, type Guessable, type Profile, type Sex } from "./engine.ts";
import { PETS } from "./facts.ts";
import { ageNow, answers, given, knowsCountry, show } from "./state.ts";

type Text = string | (() => string);
type Option = readonly [value: string, label: string];

interface Common {
  k: keyof Profile;
  q: Text;
  /** The line under the question */
  w: string;
  /** "I don't know" is not an answer */
  must?: boolean;
  /** Never kept: asked at each visit */
  always?: boolean;
  adult?: boolean;
}
type Question = Common &
  (
    | { t: "date" }
    | { t: "pick"; o: readonly Option[] }
    | { t: "many"; o: readonly Option[] }
    | { t: "list"; src: () => readonly string[]; miss: string }
    | { t: "num"; k: Guessable; d: number | (() => number); min: number; max: number; s: number }
  );

const choices = (...labels: string[]): Option[] => labels.map((label, i) => [String(i), label]);
export const unit = (sex: Sex | null | undefined): string => (sex === "m" ? "week" : "month");
const cityNames = () => CITIES.map((c) => c.name);
const noCity = "Stoa’s map doesn’t have that place. Pick the nearest larger city.";

const QUESTIONS: readonly Question[] = [
  { k: "born", t: "date", q: "When were you born?", w: "Your midnight. Everything is counted from here." },
  {
    k: "sex",
    t: "pick",
    q: "What is your gender?",
    must: true,
    w: "Women outlive men nearly everywhere, so the numbers depend on this one.",
    o: [
      ["m", "Man"],
      ["f", "Woman"],
    ],
  },
  {
    k: "country",
    t: "list",
    q: "Which country do you live in?",
    w: "Start typing and pick one.",
    src: () => given.countries.map(([, name]) => name),
    miss: "That country isn’t in the tables yet. Pick one with a similar life, or choose I don’t know for the world average.",
  },
  {
    k: "home",
    t: "list",
    q: "Which city is home?",
    w: "The journey starts at this door.",
    src: cityNames,
    miss: noCity,
  },
  {
    k: "dream",
    t: "list",
    q: "Which faraway city would you like to reach?",
    w: "However far it is. Don’t worry, you have been on your way for years.",
    src: cityNames,
    miss: noCity,
  },
  {
    k: "way",
    t: "pick",
    q: "Do you live on an island?",
    w: "Islanders may sail to that city instead of walking.",
    o: choices("No, I’ll walk", "Yes, and I’ll sail", "Yes, but I’ll walk anyway"),
  },
  {
    k: "smoke",
    t: "pick",
    q: "Do you smoke?",
    w: "The habit that moves the estimate most.",
    o: choices("Never have", "I quit", "Some days", "Every day"),
  },
  {
    k: "drink",
    t: "pick",
    q: "Do you drink alcohol?",
    w: "",
    o: choices("No", "Now and then", "Most weeks", "Most days"),
  },
  {
    k: "move",
    t: "pick",
    q: "How often do you exercise?",
    w: "Half an hour or more. A brisk walk counts.",
    o: choices("Hardly ever", "Once or twice a week", "Three or four times a week", "Nearly every day"),
  },
  {
    k: "health",
    t: "many",
    always: true,
    q: "Any of these health issues?",
    w: "Choose all that apply. Heimdall doesn’t keep this answer.",
    o: [...Object.entries(HEALTH).map(([k, [label]]): Option => [k, label]), ["none", "None of these"]],
  },
  {
    k: "sleep",
    t: "num",
    q: "How many hours do you sleep a night?",
    w: "The honest number, not the recommended one.",
    d: 7,
    min: 2,
    max: 14,
    s: 0.5,
  },
  {
    k: "screen",
    t: "num",
    q: "How many hours a day go to screens, for fun?",
    w: "Phone, television, games. Leave out work.",
    d: 3,
    min: 0,
    max: 16,
    s: 0.5,
  },
  {
    k: "work",
    t: "num",
    q: "How many hours a week do you work or study?",
    w: "Include getting there and back.",
    d: 40,
    min: 0,
    max: 100,
    s: 1,
  },
  {
    k: "friends",
    t: "num",
    q: "How many evenings a month do you spend with people you like?",
    w: "Zero is a fine answer. It is also a number that can change.",
    d: 4,
    min: 0,
    max: 31,
    s: 1,
  },
  {
    k: "pets",
    t: "many",
    must: true,
    q: "Do you live with an animal?",
    w: "Choose every kind you have. Their clocks run at another speed.",
    o: [...Object.entries(PETS).map(([k, p]): Option => [k, p.label]), ["none", "No animals"]],
  },
  {
    k: "climax",
    t: "num",
    adult: true,
    always: true,
    q: () => `How many orgasms do you have in a ${unit(answers.sex)}?`,
    w: "Alone or in company, it all counts. Nobody is checking, and Heimdall doesn’t keep this answer.",
    d: () => (answers.sex === "m" ? 2 : 5),
    min: 0,
    max: 100,
    s: 1,
  },
  {
    k: "books",
    t: "num",
    q: "How many books do you finish in a year?",
    w: "Finish, not buy.",
    d: 6,
    min: 0,
    max: 300,
    s: 1,
  },
  {
    k: "coffee",
    t: "num",
    q: "How many cups of coffee a day?",
    w: "Last one. Zero is allowed, if surprising.",
    d: 2,
    min: 0,
    max: 20,
    s: 1,
  },
];

const IDK = /^\s*(i\s*(don['’]?t|do not)\s*know|idk|dunno|não sei|nao sei)\s*\.?\s*$/i;
const text = (v: Text) => (typeof v === "string" ? v : v());
const guess = (k: Guessable) => typical(k, ageNow(), answers.sex);
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Only what Heimdall doesn't already have is asked, unless the visitor is changing their answers. */
const onlyNew = given.answers !== null && !given.change;

function questions(): Question[] {
  return QUESTIONS.filter((x) => {
    if (x.k === "country" && knowsCountry) return false;
    if (onlyNew && !x.always && x.k in answers) return false;
    // The intimate one is asked only of known adults.
    return !x.adult || !("born" in answers) || (!!answers.born && ageNow() >= 18);
  });
}

// The list is made once per round, so answering doesn't shorten it; only the birth date can.
let list: Question[] = [];
let step = 0;
let done: () => void = () => {};
let leaveToDoor: () => void = () => {};

export function startAsking(onDone: () => void, onDoor: () => void): void {
  done = onDone;
  leaveToDoor = onDoor;
  list = questions();
  step = 0;
  show("ask");
  ask();
}

function put<K extends keyof Profile>(k: K, v: Profile[K]): void {
  answers[k] = v;
}

const countryCode = (name: string) => given.countries.find(([, n]) => n === name)?.[0] ?? null;
const countryName = (code: string) => given.countries.find(([c]) => c === code)?.[1] ?? "";

function column(n: number): void {
  let s =
    '<rect x="10" y="742" width="180" height="18" fill="#efe5cb"/><rect x="26" y="726" width="148" height="16" fill="#efe5cb"/>';
  const count = list.length;
  // A short round builds from drums as tall as a long one's, not from two giant ones.
  const drums = Math.max(count, 14);
  const dh = 640 / drums;
  const built = Math.round((n / count) * drums);
  for (let i = 0; i < drums; i++) {
    const w = 124 - (i * 27) / drums;
    const x = 100 - w / 2;
    const y = 726 - (i + 1) * dh;
    if (i >= built) {
      if (i === built)
        s += `<rect x="${x}" y="${y}" width="${w}" height="${dh}" fill="none" stroke="#efe5cb90" stroke-width="2" stroke-dasharray="5 6"/>`;
      continue;
    }
    const dark = i < 5;
    s += `<rect x="${x}" y="${y}" width="${w}" height="${dh}" fill="${dark ? "#836747" : "#efe5cb"}"/>`;
    s += `<rect x="${100 + w * 0.18}" y="${y}" width="${w * 0.32}" height="${dh}" fill="${dark ? "#6a5139" : "#e6d9ba"}"/>`;
    if (!dark)
      for (const f of [0.14, 0.32, 0.5, 0.68, 0.86])
        s += `<rect x="${x + w * f}" y="${y}" width="2" height="${dh}" fill="#cdb890"/>`;
    s += `<rect x="${x}" y="${y}" width="${w}" height="1.5" fill="#281d1440"/>`;
  }
  fill($("pillar"), s);
}

function ask(): void {
  const x = list[step]!;
  const field = $("field");
  $("count").textContent = `Question ${step + 1} of ${list.length}`;
  $("q").textContent = text(x.q);
  $("why").textContent = x.w;
  $("err").textContent = "";
  $("idk").hidden = !!x.must;
  $("idk").textContent =
    x.t === "num" ? (answers.born ? "Estimate it for my age" : "Estimate it for me") : "I don’t know";
  $("back").textContent = step ? "Back" : "Back to the door";
  $("next").hidden = x.t === "pick";
  $("next").textContent = step === list.length - 1 ? "Show me my life" : "Next";
  if (x.t === "pick" || x.t === "many") askOptions(field, x);
  else if (x.t === "num") askNumber(field, x);
  else if (x.t === "date") askDate(field);
  else askList(field, x);
  const input = document.getElementById("in");
  (input ?? $("q")).focus({ preventScroll: true });
  column(step);
}

function askOptions(field: HTMLElement, x: Question & { t: "pick" | "many" }): void {
  const v = answers[x.k];
  const chosen = (value: string) =>
    x.t === "pick"
      ? v != null && String(v) === value
      : Array.isArray(v) && (v.length > 0 ? v.includes(value) : value === "none");
  fill(
    field,
    `<div class="opts">${x.o.map(([value, label]) => `<button type="button" data-v="${value}" aria-pressed="${chosen(value)}">${esc(label)}</button>`).join("")}</div>`,
  );
  const buttons = [...field.querySelectorAll("button")];
  for (const b of buttons) {
    b.onclick = () => {
      const value = b.dataset.v ?? "";
      if (x.t === "pick") {
        if (x.k === "sex") {
          // The orgasm question counts weeks for one and months for the other.
          if (answers.sex !== value) delete answers.climax;
          answers.sex = value as Sex;
        } else put(x.k, Number(value));
        return forward();
      }
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(on));
      if (!on) return;
      // "None" and the others exclude each other.
      for (const o of buttons)
        if (o !== b && (value === "none" || o.dataset.v === "none")) o.setAttribute("aria-pressed", "false");
    };
  }
}

function askNumber(field: HTMLElement, x: Question & { t: "num" }): void {
  fill(
    field,
    '<div class="step"><button type="button" aria-label="Less">−</button><input id="in" inputmode="decimal" aria-labelledby="q"><button type="button" aria-label="More">+</button></div>',
  );
  const input = $<HTMLInputElement>("in");
  const start = typeof x.d === "number" ? x.d : x.d();
  input.value = String(answers[x.k] ?? start);
  const move = (by: number) => {
    const n = parseFloat(input.value.replace(",", "."));
    input.value = String(Math.min(x.max, Math.max(x.min, (Number.isNaN(n) ? start : n) + by)));
  };
  const [less, more] = field.querySelectorAll("button");
  less!.onclick = () => move(-x.s);
  more!.onclick = () => move(x.s);
}

function askList(field: HTMLElement, x: Question & { t: "list" }): void {
  fill(field, '<input id="in" aria-labelledby="q" maxlength="60"><div class="opts" id="sug"></div>');
  const input = $<HTMLInputElement>("in");
  const v = answers[x.k];
  input.value = typeof v === "string" ? (x.k === "country" ? countryName(v) : v) : x.k in answers ? "I don’t know" : "";
  const all = x.src().map((name) => [name, norm(name)] as const);
  input.oninput = () => {
    const s = norm(input.value);
    if (!s || IDK.test(input.value)) return fill($("sug"), "");
    const first = all.filter((a) => a[1].startsWith(s));
    const then = all.filter((a) => !a[1].startsWith(s) && a[1].includes(s));
    const names = [...first, ...then].slice(0, 6).map((a) => a[0]);
    fill($("sug"), names.map((n) => `<button type="button">${esc(n)}</button>`).join(""));
    [...$("sug").querySelectorAll("button")].forEach((b, i) => {
      b.onclick = () => {
        keepName(x, names[i]!);
        forward();
      };
    });
  };
}

function keepName(x: Question, name: string): void {
  put(x.k, x.k === "country" ? countryCode(name) : name);
}

// ---- The birth date: typed as YYYY-MM-DD, or picked from a small Monday-first month -----------

function askDate(field: HTMLElement): void {
  fill(
    field,
    '<div class="date"><input id="in" aria-labelledby="q" inputmode="numeric" placeholder="YYYY-MM-DD" maxlength="10"><button type="button" id="cal" aria-expanded="false" aria-controls="month">Calendar</button><div class="month" id="month" hidden></div></div>',
  );
  const input = $<HTMLInputElement>("in");
  input.value = answers.born ?? ("born" in answers ? "I don’t know" : "");
  const box = $("month");
  const open = $("cal");
  const today = new Date();
  const first = iso(addDays(today, -110 * YEAR));
  const last = iso(today);
  let year = 0;
  let month = 0;
  const go = (months: number) => {
    const d = new Date(year, month + months, 1);
    year = d.getFullYear();
    month = d.getMonth();
    drawMonth();
  };
  function drawMonth(): void {
    const label = iso(new Date(year, month, 1)).slice(0, 7);
    const lead = (new Date(year, month, 1).getDay() + 6) % 7;
    const count = new Date(year, month + 1, 0).getDate();
    const chosen = parseDate(input.value);
    let s = `<div class="nav"><button type="button" data-go="-12" aria-label="Previous year">«</button><button type="button" data-go="-1" aria-label="Previous month">‹</button><span aria-live="polite">${label}</span><button type="button" data-go="1" aria-label="Next month">›</button><button type="button" data-go="12" aria-label="Next year">»</button></div><div class="days">`;
    for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) s += `<span>${day}</span>`;
    s += "<span></span>".repeat(lead);
    for (let d = 1; d <= count; d++) {
      const date = `${label}-${String(d).padStart(2, "0")}`;
      const off = date < first || date > last;
      s += `<button type="button" data-day="${date}" aria-label="${date}" aria-pressed="${date === chosen}" ${off ? "disabled" : ""}>${d}</button>`;
    }
    fill(box, `${s}</div>`);
  }
  box.onclick = (e) => {
    const b = (e.target as Element).closest("button");
    if (b?.dataset.go) {
      const by = b.dataset.go;
      go(Number(by));
      box.querySelector<HTMLElement>(`[data-go="${by}"]`)?.focus();
    } else if (b?.dataset.day) {
      input.value = b.dataset.day;
      toggle(false);
      $("next").focus();
    }
  };
  function toggle(on: boolean): void {
    box.hidden = !on;
    open.setAttribute("aria-expanded", String(on));
    if (!on) return;
    const at = parseDate(input.value) ?? `${today.getFullYear() - 31}-01-01`;
    year = Number(at.slice(0, 4));
    month = Number(at.slice(5, 7)) - 1;
    drawMonth();
  }
  open.onclick = () => toggle(box.hidden === true);
  field.onkeydown = (e) => {
    if (e.key !== "Escape" || box.hidden) return;
    toggle(false);
    open.focus();
  };
}

// ---- Moving on ----------------------------------------------------------------------------------

function forward(): void {
  const x = list[step]!;
  if (x.k === "born") {
    // Only now is it known whether the visitor is an adult.
    const adult = !!answers.born && ageNow() >= 18;
    if (!adult) delete answers.climax;
    list = QUESTIONS.filter((q) => list.includes(q) || (q.adult && adult)).filter((q) => !q.adult || adult);
  }
  step++;
  if (step >= list.length) {
    step = list.length - 1;
    return done();
  }
  ask();
  scrollTo(0, 0);
}

function refuse(message: string): void {
  $("err").textContent = message;
  document.getElementById("in")?.focus();
}

/** Reads the field of the question on screen; what isn't an answer gets a line saying why. */
function take(): void {
  const x = list[step]!;
  if (x.t === "pick") return;
  if (x.t === "many") {
    const on = [...$("field").querySelectorAll<HTMLElement>("[aria-pressed=true]")].map((b) => b.dataset.v ?? "");
    if (on.length === 0) return refuse("Choose at least one, even if it is the last one.");
    put(
      x.k,
      on.filter((k) => k !== "none"),
    );
    return forward();
  }
  const raw = $<HTMLInputElement>("in").value.trim();
  if (!raw)
    return refuse(
      x.t === "date"
        ? "Enter a full date, or choose I don’t know."
        : "This one can’t stay empty. I don’t know is a good answer too.",
    );
  if (IDK.test(raw)) {
    put(x.k, x.t === "num" ? guess(x.k) : null);
    return forward();
  }
  if (x.t === "num") {
    const n = Number(raw.replace(",", "."));
    if (Number.isNaN(n) || n < x.min || n > x.max)
      return refuse(`Enter a number from ${x.min} to ${x.max}, or choose the estimate.`);
    put(x.k, n);
  } else if (x.t === "date") {
    const date = parseDate(raw);
    if (!date) return refuse("Enter the date as YYYY-MM-DD, such as 1988-05-14.");
    const age = ageAt(new Date(`${date}T00:00`), new Date());
    if (age < 10 || age >= 110) return refuse("Stoa can only count for ages 10 to 110.");
    answers.born = date;
  } else {
    const s = norm(raw);
    const all = x.src();
    const starts = all.filter((n) => norm(n).startsWith(s));
    const name =
      all.find((n) => norm(n) === s) ??
      all.find((n) => norm(n).split(",")[0] === s) ??
      (starts.length === 1 ? starts[0] : undefined);
    if (!name) return refuse(x.miss);
    keepName(x, name);
  }
  forward();
}

$("form").onsubmit = (e) => {
  e.preventDefault();
  take();
};
$("idk").onclick = () => {
  const x = list[step]!;
  if (x.t !== "num") {
    put(x.k, null);
    return forward();
  }
  $<HTMLInputElement>("in").value = String(guess(x.k));
  $("err").textContent = `About average${answers.born ? " at your age" : ""}. Keep it or change it.`;
  $("next").focus();
};
$("back").onclick = () => {
  if (step === 0) return leaveToDoor();
  step--;
  ask();
};
