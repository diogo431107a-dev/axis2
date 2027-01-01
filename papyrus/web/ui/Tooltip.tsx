import type { ReactNode } from "react";

/**
 * A short explanation that appears under its contents while they are hovered or have the keyboard's focus.
 * On a phone it starts at the left of the nearest `relative` parent instead, so it never leaves the screen.
 */
export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="group/tip inline-flex sm:relative">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute top-full left-0 z-20 mt-1.5 hidden w-max max-w-56 rounded-md bg-stone-800 px-2.5
          py-1.5 font-sans text-xs leading-snug font-normal text-white shadow-lg
          group-focus-within/tip:block group-hover/tip:block"
      >
        {text}
      </span>
    </span>
  );
}
