import type { Strength } from "../shared/protocol.ts";

// How easily a password is guessed, by zxcvbn: it knows common passwords, names and words (English
// and Portuguese), dates, repeats and keyboard patterns, and estimates how many guesses the
// password takes. Its word lists take some 50 MB, so they are loaded when first needed.

/** zxcvbn's score is 0 to 4: under 10^3, 10^6, 10^8 and 10^10 guesses, and more. */
const CRITICAL = 1;
const WEAK = 3;
/** What comes after this many characters can't make a password weak, and long ones take long to rate. */
const MAX_CHARS = 100;

export type Rate = (password: string, known: string[]) => Strength | null;

let loading: Promise<Rate> | undefined;

async function load(): Promise<Rate> {
  const [{ ZxcvbnFactory }, common, en, ptBr] = await Promise.all([
    import("@zxcvbn-ts/core"),
    import("@zxcvbn-ts/language-common"),
    import("@zxcvbn-ts/language-en"),
    import("@zxcvbn-ts/language-pt-br"),
  ]);
  const zxcvbn = new ZxcvbnFactory({
    graphs: common.adjacencyGraphs,
    dictionary: { ...common.dictionary, ...en.dictionary, ...ptBr.dictionary },
  });
  return (password, known) => {
    const { score } = zxcvbn.check(password.slice(0, MAX_CHARS), known);
    return score <= CRITICAL ? "critical" : score <= WEAK ? "weak" : null;
  };
}

/**
 * The function that rates a password: null when it is strong enough. `known` are words an attacker
 * would try first, such as the username and the site's name.
 */
export function strengthRater(): Promise<Rate> {
  loading ??= load().catch((err: unknown) => {
    loading = undefined; // try again next time
    throw err;
  });
  return loading;
}
