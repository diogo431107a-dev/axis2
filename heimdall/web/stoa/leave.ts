// The way out: Seneca, and De brevitate vitae 3.1. The words drop onto the page one at a time, then the
// translation appears under them. A button plays it as a recording. It lingers; a click or a key ends it.
import { $, fill, still } from "./dom.ts";
import { LATIN } from "./facts.ts";
import { end } from "./state.ts";
import { endVoice, offerVoice } from "./voice.ts";

const words = LATIN.split(" ");

export function leave(): void {
  end();
  const fin = $("fin");
  offerVoice();
  const later = (ms: number, fn: () => void) => setTimeout(fn, ms);
  const landed = 6800 + (still ? 0 : words.length * 420 + 1300);
  fill(
    $("lat"),
    words
      .map(
        (w, i) =>
          `<span data-css="--d:${(i * 0.42).toFixed(2)}s;--r:${((i * 37) % 50) - 25}deg;--x:${((i * 53) % 90) - 45}px">${w}</span>`,
      )
      .join(" "),
  );
  fin.hidden = false;
  document.body.classList.add("leaving");
  void fin.offsetWidth; // so the fade starts from nothing
  fin.classList.add("on");
  later(3400, () => {
    $("life").hidden = true;
    fin.querySelector("img")?.classList.add("in2");
  });
  later(5000, () => $("leaf").classList.add("in2"));
  later(6800, () => $("lat").classList.add("fall"));
  later(landed, () => $("eng").classList.add("in2"));
  later(landed + 2500, () => {
    const out = (e: Event) => {
      // The button is for listening, and the keyboard has to be able to reach it.
      if ($("listen").contains(e.target as Node) || (e instanceof KeyboardEvent && e.key === "Tab")) return;
      removeEventListener("click", out);
      removeEventListener("keydown", out);
      endVoice();
      for (const e of fin.children) {
        (e as HTMLElement).style.transitionDuration = "2s";
        e.classList.remove("in2");
      }
      later(still ? 0 : 2200, () => location.assign("/bifrost"));
    };
    addEventListener("click", out);
    addEventListener("keydown", out);
  });
}
