import { useState, type ReactNode } from "react";
import { Dialog } from "./Dialog.tsx";

/** Papyrus's version and Axis 2's, from their package.json files when Vite builds the page. */
declare const __AXIS_VERSIONS__: { module: string; suite: string };

/**
 * Papyrus's logo and name as a button that opens the About box. Every module of Axis 2 opens its
 * About box from its logo at the top left.
 */
export function AboutButton({ className, children }: { className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        title="About Papyrus"
        className={`${className} rounded-lg text-left hover:opacity-75`}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open && (
        <Dialog title="About Papyrus" onClose={() => setOpen(false)}>
          <div className="flex items-center gap-3">
            <img src="/favicon.svg" alt="" className="h-10 w-10" />
            <div>
              <p className="font-serif text-lg font-semibold text-stone-800">Papyrus</p>
              <p className="text-sm text-stone-500">
                A journal: a page for every day, with moods, #tags and “On this day”.
              </p>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            <dt className="text-stone-500">Version</dt>
            <dd className="text-stone-800 tabular-nums">{__AXIS_VERSIONS__.module}</dd>
            <dt className="text-stone-500">Axis 2</dt>
            <dd className="text-stone-800 tabular-nums">{__AXIS_VERSIONS__.suite}</dd>
          </dl>
          {import.meta.env.DEV && (
            <p className="mt-3 text-xs text-stone-400">Development: these are the numbers of the last release.</p>
          )}
        </Dialog>
      )}
    </>
  );
}
