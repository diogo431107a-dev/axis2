// The engine is the game's rules, and what a future leaderboard will check scores against: the
// same seed and the same commands must give the same run, event for event, anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "./engine.js";

type Cmd = Record<string, unknown>;

/** What the bot reads of a run. The engine is plain JavaScript; this is its shape. */
interface Unit {
  uid: string;
  key: string;
  hp: number;
  maxHp: number;
  mp: number;
  alive: boolean;
}
interface Run {
  phase: string;
  map: { t: number[][]; px: number; py: number; gx: number; gy: number };
  awaiting: { uid: string };
  units: Unit[];
  heroes: Unit[];
  foes: Unit[];
}
const view = (st: unknown) => st as Run;

const STEPS: Record<string, [number, number]> = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };

/** The first step of a shortest walk from the party to the gate. */
function towardGate(st: Run): string {
  const m = st.map;
  const key = (x: number, y: number) => `${x},${y}`;
  const first = new Map<string, string>();
  const queue: [number, number][] = [[m.px, m.py]];
  const seen = new Set([key(m.px, m.py)]);
  while (queue.length) {
    const [x, y] = queue.shift()!;
    if (x === m.gx && y === m.gy) return first.get(key(x, y))!;
    for (const [d, [dx, dy]] of Object.entries(STEPS)) {
      const nx = x + dx;
      const ny = y + dy;
      if (m.t[ny]?.[nx] !== 0 || seen.has(key(nx, ny))) continue;
      seen.add(key(nx, ny));
      first.set(key(nx, ny), first.get(key(x, y)) ?? d);
      queue.push([nx, ny]);
    }
  }
  throw new Error("no road to the gate");
}

/** A plain player: walks to the gate (stepping off it while the ring isn't clear), and in battle
 * hits the weakest foe, or has Lio heal whoever is hurt worst. */
function choose(run: unknown): Cmd {
  const st = view(run);
  if (st.phase === "wave_clear") return { a: "next" };
  if (st.phase === "map") {
    const m = st.map;
    if (m.px === m.gx && m.py === m.gy) {
      const off = Object.entries(STEPS).find(([, [dx, dy]]) => E.canMove(run, dx, dy));
      return { a: "move", d: off![0] };
    }
    return { a: "move", d: towardGate(st) };
  }
  const me = st.units.find((u) => u.uid === st.awaiting.uid)!;
  const hurt = st.heroes.filter((h) => h.alive).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]!;
  if (me.key === "lio" && me.mp >= 7 && hurt.hp < hurt.maxHp * 0.5) return { a: "skill", s: "heal", t: hurt.uid };
  const foe = st.foes.filter((f) => f.alive).sort((a, b) => a.hp - b.hp)[0]!;
  return { a: "atk", t: foe.uid };
}

/** Plays a run to its end; returns the run and every event, in order. */
function play(seed: number) {
  const st = E.createRun(seed);
  const events: unknown[] = [...E.drain(st)];
  for (let i = 0; !st.over; i++) {
    assert.ok(i < 20000, "the run should end");
    events.push(...E.submit(st, choose(st)));
  }
  return { st, events };
}

test("the engine is Valgrind's first", () => {
  assert.equal(E.ENGINE_VERSION, "valgrind-1");
});

test("the same seed and commands give the same run, event for event", () => {
  for (const seed of [1, 42, 20261216, 0xffffffff]) {
    const a = play(seed);
    const b = play(seed);
    assert.deepEqual(b.events, a.events);
    assert.deepEqual(E.exportRun(b.st), E.exportRun(a.st));
  }
});

test("different seeds lay out different roads", () => {
  assert.notDeepEqual(view(E.createRun(1)).map.t, view(E.createRun(2)).map.t);
});

test("a finished run verifies, and its claim is honest", () => {
  for (const seed of [7, 1234567]) {
    const { st } = play(seed);
    const run = E.exportRun(st);
    const check = E.verifyRun(JSON.parse(JSON.stringify(run)));
    assert.equal(check.ok, true);
    assert.equal(check.honest, true);
    assert.deepEqual(check.truth, run.claim);
    assert.ok(run.claim.score >= 0);
  }
});

test("a claim that lies about the score is caught", () => {
  const run = E.exportRun(play(99).st);
  const check = E.verifyRun({ ...run, claim: { ...run.claim, score: run.claim.score + 1000 } });
  assert.equal(check.ok, true);
  assert.equal(check.honest, false);
});

test("forged, unfinished and foreign runs are refused", () => {
  const run = E.exportRun(play(5).st);
  assert.match(E.verifyRun({ ...run, log: [{ a: "move", d: "Q" }] }).reason ?? "", /illegal/);
  assert.equal(E.verifyRun({ ...run, log: run.log.slice(0, 3) }).reason, "run did not finish");
  assert.match(E.verifyRun({ ...run, v: "embergate-2" }).reason ?? "", /version mismatch/);
  assert.equal(E.verifyRun({ ...run, seed: -1 }).reason, "bad seed");
});
