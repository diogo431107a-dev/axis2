// The button beside the last passage, which plays a recording. The file is only fetched when it is pressed.
import { $, picture } from "./dom.ts";

const FADE = 2000;

let sound: HTMLAudioElement | undefined;

function label(playing: boolean): void {
  $("listen").textContent = playing ? "Stop" : "Listen";
}

async function toggle(): Promise<void> {
  if (sound && !sound.error && !sound.paused) {
    sound.pause();
    sound.currentTime = 0;
    return;
  }
  $("mute").hidden = true;
  if (!sound || sound.error) {
    sound = new Audio(picture("seneca.mp3"));
    sound.onplay = () => label(true);
    sound.onpause = sound.onended = () => label(false);
  }
  try {
    await sound.play();
  } catch (err) {
    // Pressing Stop before it started is no failure.
    if ((err as Error).name === "AbortError") return;
    console.error("The recording didn't play:", err);
    label(false);
    $("mute").hidden = false;
  }
}

export function offerVoice(): void {
  $("listen").onclick = () => void toggle();
}

/** Fades the recording out on the way to Bifrost, which ends it. */
export function endVoice(): void {
  const s = sound;
  if (!s || s.paused) return;
  const t0 = performance.now();
  const timer = setInterval(() => {
    s.volume = Math.max(0, 1 - (performance.now() - t0) / FADE);
    if (s.volume === 0) clearInterval(timer);
  }, 50);
}
