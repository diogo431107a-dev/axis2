import { MOOD_EMOJI, MOOD_HINTS, MOOD_NAMES, type Mood } from "../../shared/protocol.ts";
import { MOOD_COLORS } from "../colors.ts";
import { Tooltip } from "../ui/Tooltip.tsx";

const MOODS: Mood[] = [1, 2, 3, 4, 5];

interface MoodPickerProps {
  mood: Mood | null;
  disabled: boolean;
  /** null: the chosen mood was clicked again, to clear it */
  onChange: (mood: Mood | null) => void;
}

/** The day's mood, from Awful to Great. Clicking the chosen one again clears it. */
export function MoodPicker({ mood, disabled, onChange }: MoodPickerProps) {
  return (
    <div role="group" aria-label="Mood" className="relative flex flex-wrap gap-1.5">
      {MOODS.map((m) => {
        const chosen = m === mood;
        return (
          <Tooltip key={m} text={chosen ? `${MOOD_HINTS[m]} Click to clear.` : MOOD_HINTS[m]}>
            <button
              type="button"
              disabled={disabled}
              aria-pressed={chosen}
              onClick={() => onChange(chosen ? null : m)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors
              disabled:opacity-50 ${
                chosen
                  ? `${MOOD_COLORS[m].soft} ${MOOD_COLORS[m].text} border-current font-medium`
                  : "border-stone-200 bg-white text-stone-500 hover:border-stone-300 hover:text-stone-700"
              }`}
            >
              <span className="text-base leading-none" aria-hidden>
                {MOOD_EMOJI[m]}
              </span>
              {MOOD_NAMES[m]}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
