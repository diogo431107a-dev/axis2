// Stoa's page: a life clock, in the spirit of the Stoics. It is a full page of its own, without Heimdall's
// header and look. The script in web/stoa fills it in, in the browser.
import { html, type Html } from "../html.ts";
import { ASSETS, STOA_SCRIPT, type StoredAnswers } from "../stoa.ts";
import type { User } from "../users.ts";
import { duration } from "./home.ts";

export interface StoaPage {
  user: User;
  csrf: string;
  answers: StoredAnswers | null;
  /** The countries of the life tables: [code, name]. */
  countries: readonly (readonly [string, string])[];
  /** Ask every question again, starting from the answers kept. */
  change: boolean;
  /** Active time in every module together, and the day counting it began. */
  axis: { ms: number; since: string };
}

export function stoaPage({ user, csrf, answers, countries, change, axis }: StoaPage): Html {
  const data = JSON.stringify({ name: user.name, country: user.country, csrf, answers, countries, change });
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Stoa</title>
<link rel="icon" type="image/webp" href="${ASSETS}tombstone.webp" />
<link rel="stylesheet" href="${ASSETS}stoa.css" />
<script type="module" src="${ASSETS}${STOA_SCRIPT}"></script>
</head>
<body data-stoa="${data}">
<noscript><p class="fine">Stoa needs JavaScript to work out its numbers.</p></noscript>
<main id="door">
  <section class="sky"><svg id="doorscene" aria-hidden="true"></svg>
    <div class="txt">
      <h1>Stoa</h1>
      <p>Life is not short. We waste a lot of it. Answer a few small questions and Stoa will show you, in very large numbers, what you have had and what is probably still yours.</p>
      <div class="acts"><button class="go" id="begin">Begin</button></div>
      <p class="fine">Heimdall keeps your answers, so you are asked only once, and nobody else is shown them. What you say about your health and, if you are an adult, your orgasms is never kept: Stoa asks for it each time. You can delete the rest on the Account page.</p>
    </div>
  </section>
</main>
<main id="ask" hidden>
  <form id="form" novalidate autocomplete="off">
    <p id="count" aria-live="polite"></p>
    <div class="head"><h2 id="q" tabindex="-1"></h2><p id="why" class="soft"></p></div>
    <div id="field"></div>
    <p id="err" role="alert"></p>
    <div class="acts"><button class="go" id="next">Next</button><button class="alt" type="button" id="idk">I don’t know</button><button type="button" id="back">Back</button></div>
  </form>
  <svg id="pillar" viewBox="0 0 200 760" preserveAspectRatio="xMidYMax meet" aria-hidden="true"></svg>
</main>
<main id="wait" hidden>
  <svg viewBox="0 0 300 460" role="img" aria-label="A water clock emptying from one bowl into another">
    <defs><clipPath id="c1"><path d="M52 40H228L204 176Q200 192 184 192H96Q80 192 76 176Z"/></clipPath><clipPath id="c2"><path d="M52 268H228L204 404Q200 420 184 420H96Q80 420 76 404Z"/></clipPath></defs>
    <rect x="0" y="210" width="300" height="14" fill="#efe5cb"/><rect x="14" y="224" width="16" height="222" fill="#efe5cb"/><rect x="270" y="224" width="16" height="222" fill="#efe5cb"/><rect y="446" width="300" height="14" fill="#efe5cb"/>
    <g clip-path="url(#c1)"><rect width="300" height="200" fill="#836747"/><rect x="40" y="62" width="200" height="12" fill="#281d14"/><rect x="60" y="150" width="200" height="8" fill="#281d14"/><rect id="w1" x="0" y="82" width="300" height="130" fill="#ccb78e"/></g>
    <g clip-path="url(#c2)"><rect y="260" width="300" height="200" fill="#6a5139"/><rect x="40" y="290" width="200" height="12" fill="#281d14"/><rect id="w2" x="0" y="420" width="300" height="130" fill="#ccb78e"/></g>
    <rect x="132" y="192" width="36" height="22" fill="#6a5139"/><rect x="148" y="214" width="4" height="200" fill="#ccb78e" id="jet"/>
  </svg>
  <div><div id="passage" aria-live="polite"><blockquote id="wq"></blockquote><p id="ws"></p></div><div id="progress"><i id="bar" role="progressbar" aria-label="Preparing your page" aria-valuemin="0" aria-valuemax="100"><s></s></i><p id="wt"></p></div></div>
</main>
<main id="life" hidden>
  <section class="sky" id="hero"><svg id="scene" role="img" aria-label="A ruined Greek porch above the sea at dusk, with a skull and an hourglass on a marble slab. A statue stands on a ruler of decades at the visitor’s present age."></svg>
    <div class="txt"><h1 id="h1"></h1><p id="lede"></p><p id="unsaved" class="fine" role="status" hidden>Heimdall couldn’t keep your answers this time, so Stoa will ask for them again on your next visit.</p></div></section>
  <section class="band red"><div class="in day"><svg id="clock" viewBox="0 0 600 600" role="img"></svg><div class="dayt"><div class="head"><h2>Your life as a single day</h2><p class="soft" id="dayp"></p></div><p id="ticks"></p><div class="dial" id="dial"></div><p class="soft fine">On the face, the outer ring is your morning and the inner ring your afternoon. The small numbers are your age at that hour.</p></div></div></section>
  <section class="band"><div class="in"><div class="head"><h2 id="gridh"></h2><p class="soft">Each square is one week of your life. Filled means lived. Touch a square to see when it was, or when it would be.</p></div>
    <canvas class="grid" id="grid" role="img" aria-label="Your life in weeks"></canvas><div class="key"><span class="lived">Lived</span><span class="this">This week</span><span class="later">Still to come</span></div><p id="read" aria-live="polite"></p></div></section>
  <section class="band blue"><div class="in"><div class="head"><h2>How much you have had, how much remains</h2><p class="soft">These keep moving while you read. Rest on a number for a moment, or touch it, and it explains itself.</p></div><div class="led" id="ledger"></div></div></section>
  <section class="band"><div class="in"><div class="head"><h2>What your body did without asking you</h2><p class="soft">Resting averages, carried across your whole life, mostly at today’s pace.</p></div><div class="body" id="body"></div></div></section>
  <section class="band blue"><div class="in"><div class="head"><h2 id="walkh"></h2><p class="soft" id="walkp"></p></div>
    <button class="st" data-pop="walk"><span class="n big" id="walkn"></span></button>
    <svg id="track" aria-hidden="true"></svg>
    <div class="trio" id="walks"></div></div></section>
  <section class="band"><div class="in"><div class="head"><h2 id="whereh"></h2><p class="soft" id="wherep"></p></div>
    <div id="strip" role="group" aria-label="Your average day, 24 hours"></div><div class="where" id="where"></div>
    <div class="head"><h3>Every day you have left</h3><p class="soft">One square a day, sorted by where the time goes.</p></div><canvas class="grid" id="grid2" role="img" aria-label="Your remaining days, coloured by how they will be spent"></canvas><div class="key" id="key2"></div>
    <div class="head"><h3>What 45 minutes a day would buy</h3><p class="soft">Taken back from something you don’t much care about.</p></div><div class="trade" id="trade"></div></div></section>
  <section class="band red"><div class="in"><div class="head"><h2>How many more</h2><p class="soft">Things with a number on them, if the estimate holds.</p></div><div class="cnt" id="counts"></div></div></section>
  <section class="band"><div class="in"><div class="head"><h2>Dates for your calendar</h2><p class="soft">Nobody celebrates these. Somebody should.</p></div><div class="ms" id="miles"></div></div></section>
  <section class="band blue" id="petband" hidden><div class="in"><div class="head"><h2 id="peth"></h2><p class="soft">The same sun goes up and down, but it costs them more.</p></div><div id="pets"></div></div></section>
  <section class="band cosmos"><div class="in"><div class="head"><h2>Meanwhile, out there</h2><p class="soft" id="starp"></p></div><div class="body" id="cosmos"></div><div class="head"><h3>Your age elsewhere</h3><p class="soft">Counted in the local years of each planet.</p></div><div class="plan" id="planets"></div></div></section>
  <section class="band"><div class="in"><div class="head"><h2 id="zenoh"></h2><p class="soft">Each column below is one whole life as long as yours, end to end. The first one has Zeno in it, teaching under the painted porch in Athens around 300 BC. The last is you.</p></div><svg id="back3" aria-hidden="true"></svg><div class="ev" id="events"></div></div></section>
  <section class="band blue"><div class="in"><div class="head"><h2>While you were busy</h2><p class="soft">Nobody puts these on a to-do list.</p></div><div class="odd" id="odd"></div></div></section>
  <section class="band"><div class="in"><div class="head"><h2>Nobody knows the hour</h2><p class="soft" id="rangep"></p></div><svg id="curve" role="img" aria-label="Chance of reaching each age"></svg>
    <div class="head"><h3>What moved the estimate</h3><p class="soft" id="facp"></p></div><div class="fac" id="facs"></div>
    <div class="head"><h3>Where the numbers come from</h3><p class="soft">Life expectancy by country and sex is the United Nations’ 2023 estimate (World Population Prospects 2024), stretched into a curve where yearly risk grows steadily with age. Habits and conditions nudge that curve by rounded, approximate amounts in line with large health studies. It is a rough guess about people like you, not a prediction about you, and it is not medical advice. Body figures are textbook averages, or rough guesses where no good one exists. Orgasms start from your own answer and follow a curve by age, built on approximate survey figures for how often adults have sex and how often it ends in one, plus a guess for time alone. Distances are straight lines over land and sea. City positions are from GeoNames (CC BY 4.0). Animal lifespans are typical figures for well-kept pets. Estimates offered during the questions are rough averages by age.</p></div></div></section>
  <section class="band blue" id="axis"><div class="in"><div class="head"><h2>Your time in Axis</h2></div>
    <button class="st" data-pop="axis"><span class="n big">${duration(axis.ms)}</span>in Axis since ${axis.since}</button>
    <p id="well">Was that time well spent?</p></div></section>
  <section class="band red" id="end"><div class="in"><h2>And one last number</h2><button class="st" data-pop="today"><span class="n">1</span></button><p id="endp"></p><div class="acts"><button class="alt" id="again">Leave the porch</button></div></div></section>
</main>
<div id="tip" role="tooltip" hidden></div>
<div id="fin" hidden><img src="${ASSETS}seneca.webp" alt="A rain-wet marble statue of Seneca, seated in thought beside an open scroll"><div id="leaf"><p id="lat" lang="la"></p><div id="eng"><p>Men covetously guard their property from waste, but when it comes to waste of time, they are most prodigal of that of which it would become them to be sparing.</p><cite>Seneca, De brevitate vitae, 3.1</cite></div><button class="alt" id="listen" aria-describedby="mute">Listen</button><p id="mute" role="status" hidden>The recording couldn’t be played.</p></div></div>
</body>
</html>`;
}
