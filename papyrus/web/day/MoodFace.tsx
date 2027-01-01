import { MOOD_EMOJI, MOOD_HINTS, MOOD_NAMES, type Mood } from "../../shared/protocol.ts";
import { Tooltip } from "../ui/Tooltip.tsx";

/** A mood's emoji in a list: its name shows on hover. */
export function MoodFace({ mood }: { mood: Mood }) {
  return (
    <span role="img" aria-label={`Mood: ${MOOD_NAMES[mood]}`} title={MOOD_NAMES[mood]} className="text-sm leading-none">
      {MOOD_EMOJI[mood]}
    </span>
  );
}

/** The day's mood in the view mode: its emoji, explained on hover, keyboard focus or a tap. */
export function MoodExplained({ mood }: { mood: Mood }) {
  return (
    <Tooltip text={`${MOOD_NAMES[mood]}. ${MOOD_HINTS[mood]}`}>
      <button
        type="button"
        aria-label={`Mood: ${MOOD_NAMES[mood]}. ${MOOD_HINTS[mood]}`}
        className="cursor-help rounded-md text-2xl leading-none focus-visible:outline-2 focus-visible:outline-amber-600 sm:text-3xl"
      >
        {MOOD_EMOJI[mood]}
      </button>
    </Tooltip>
  );
}
