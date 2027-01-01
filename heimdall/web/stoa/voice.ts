// The recording that plays as the words fall. It is an extra: whenever the browser refuses the sound or
// the file doesn't come in time, the way out is the same, in silence.

let file: Promise<ArrayBuffer | null> | undefined;

/** Fetches the recording while the life is being read, so it is there when the words fall. */
export function fetchVoice(): void {
  file ??= fetch(new URL("./seneca.mp3", import.meta.url))
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .catch(() => null);
}

export interface Voice {
  play(): void;
  /** Fades it out over this many seconds. */
  stop(seconds: number): void;
}

/** Call it from the click that leaves: browsers allow sound only from one. */
export function openVoice(): Voice {
  fetchVoice();
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    return { play() {}, stop() {} };
  }
  const volume = ctx.createGain();
  volume.connect(ctx.destination);
  let sound: AudioBuffer | undefined;
  ctx.resume().catch(() => {});
  file
    ?.then(async (data) => {
      // A copy, as decoding empties what it is given.
      if (data) sound = await ctx.decodeAudioData(data.slice(0));
    })
    .catch(() => {});
  return {
    play() {
      // Late would be out of step with the words, so it is now or not at all.
      if (!sound || ctx.state !== "running") return;
      const source = ctx.createBufferSource();
      source.buffer = sound;
      source.connect(volume);
      source.start();
    },
    stop(seconds) {
      volume.gain.setValueAtTime(1, ctx.currentTime);
      volume.gain.linearRampToValueAtTime(0, ctx.currentTime + seconds);
    },
  };
}
