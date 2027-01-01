// What the page knows: what Heimdall gave it, the answers, and which part is showing.
import { DAY, LIFE, YEAR, type Profile } from "./engine.ts";
import { $ } from "./dom.ts";

interface Given {
  name: string;
  /** From the account. Private to Heimdall, which Stoa is part of. */
  country: string | null;
  csrf: string;
  /** The answers kept from an earlier visit */
  answers: Profile | null;
  countries: [code: string, name: string][];
  change: boolean;
}

export const given = JSON.parse(document.body.dataset.stoa ?? "{}") as Given;

/** Whether the account's country is in the life tables. If not, Stoa asks for one with a similar life. */
export const knowsCountry = given.country !== null && LIFE.has(given.country);

export const answers: Profile = { ...given.answers };
if (knowsCountry) answers.country = given.country;

export const ageNow = (): number =>
  answers.born ? (Date.now() - +new Date(`${answers.born}T00:00`)) / DAY / YEAR : 31;

const VIEWS = ["door", "ask", "wait", "life"] as const;
type View = (typeof VIEWS)[number];

export let view: View | "end" = "door";

export function show(v: View): void {
  view = v;
  for (const id of VIEWS) $(id).hidden = id !== v;
  scrollTo(0, 0);
}

/** On the way out: nothing on the page keeps running. */
export function end(): void {
  view = "end";
}
