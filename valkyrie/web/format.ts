// Words for numbers and people on the page.

import type { Person } from "../shared/protocol.ts";

/** "1 card", "3 cards". */
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Someone as Heimdall names them now: "Freya Njord (freya)", or "freya" when the name is the username. */
export function who(person: Person | null | undefined): string {
  if (!person) return "someone who no longer has an account";
  return person.name && person.name !== person.username ? `${person.name} (${person.username})` : person.username;
}
