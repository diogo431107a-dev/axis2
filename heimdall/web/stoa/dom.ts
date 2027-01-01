// Small helpers for the page: finding elements, filling them in, and writing numbers.
import { DAY, YEAR } from "./engine.ts";

export function $<T extends Element = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`No #${id} on the page`);
  return el as unknown as T;
}

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Fills an element with markup. The page's security policy refuses style="…", so a colour or a width
 * is written as data-css="--w:12%;--c:#fff" and set here.
 */
export function fill(el: Element, markup: string): void {
  el.innerHTML = markup;
  for (const e of el.querySelectorAll<HTMLElement>("[data-css]")) {
    for (const rule of (e.dataset.css ?? "").split(";")) {
      const at = rule.indexOf(":");
      if (at > 0) e.style.setProperty(rule.slice(0, at), rule.slice(at + 1));
    }
  }
}

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const tenth = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** "1,204": rounded down, never below zero. */
export const num = (x: number): string => whole.format(Math.max(0, Math.floor(x)));
/** "12.3", or "123" from a hundred up. */
export const dec = (x: number): string => (Math.abs(x) >= 100 ? whole : tenth).format(x);
/** "1 year", "2.5 years" */
export const plural = (x: number, one: string, many = `${one}s`): string => `${dec(x)} ${dec(x) === "1" ? one : many}`;
/** A span given in years, in the unit that suits it. */
export const span = (years: number): string =>
  years >= 1 ? plural(years, "year") : years * 12 >= 1 ? plural(years * 12, "month") : plural(years * YEAR, "day");

export const addDays = (d: Date, n: number): Date => new Date(+d + n * DAY);

/** The reader asked for no animation. */
export const still = matchMedia("(prefers-reduced-motion:reduce)").matches;

/** Where the page's pictures are: next to its scripts. */
export const picture = (name: string): string => new URL(`./${name}`, import.meta.url).pathname;
