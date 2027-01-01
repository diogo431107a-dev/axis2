// Stoa's page: the door, the questions, the wait, the life and the way out. The markup is in
// server/views/stoa.ts, the calculations in engine.ts.
import { startAsking } from "./ask.ts";
import { $ } from "./dom.ts";
import { estimate } from "./engine.ts";
import { leave } from "./leave.ts";
import { draw, life, quiet } from "./life.ts";
import { answers, given, knowsCountry, show } from "./state.ts";
import { fetchVoice } from "./voice.ts";
import { wait } from "./wait.ts";

/** Health and orgasms stay in this page. The account's country is already Heimdall's. */
async function keepAnswers(): Promise<void> {
  const { health: _health, climax: _climax, ...kept } = answers;
  if (knowsCountry) delete kept.country;
  const res = await fetch("/stoa/answers", {
    method: "POST",
    body: new URLSearchParams({ csrf: given.csrf, answers: JSON.stringify(kept) }),
    redirect: "error",
  });
  if (!res.ok) throw new Error(`Heimdall answered ${res.status}`);
}

function door(): void {
  show("door");
  draw();
}

function begin(): void {
  startAsking(() => {
    keepAnswers().catch((err: unknown) => {
      console.error("The answers were not kept:", err);
      $("unsaved").hidden = false;
    });
    wait(estimate(answers), () => {
      life();
      fetchVoice();
    });
  }, door);
}

$("begin").onclick = begin;
$("again").onclick = () => {
  quiet();
  leave();
};

let timer: ReturnType<typeof setTimeout> | undefined;
new ResizeObserver(() => {
  clearTimeout(timer);
  timer = setTimeout(draw, 80);
}).observe(document.body);

// Coming back with the browser's Back button to a page that has ended: start over.
addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});

// Whoever has answered before doesn't stop at the door.
if (given.answers) begin();
else door();
