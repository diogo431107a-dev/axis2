// What Stoa knows besides its calculations: the passages, the animals and the stars.

/**
 * Passages, word for word from published translations. Never shorten, reword or "improve" one.
 * Seneca: Aubrey Stewart, 1889. Marcus Aurelius: George Long, 1862. Epictetus: Elizabeth Carter, 1758.
 */
export const PASSAGES: readonly (readonly [text: string, source: string])[] = [
  [
    "We do not receive a short life, but we make it a short one, and we are not poor in days, but wasteful of them.",
    "Seneca, On the Shortness of Life, 1",
  ],
  [
    "You fear everything, like mortals as you are, and yet you desire everything as if you were immortals.",
    "Seneca, On the Shortness of Life, 3",
  ],
  ["…one’s whole life must be spent in learning how to live…", "Seneca, On the Shortness of Life, 7"],
  [
    "…no one will give you back your years, no one will restore them to you again…",
    "Seneca, On the Shortness of Life, 8",
  ],
  [
    "…there is no such obstacle to true living as waiting, which loses today while it is depending on the morrow.",
    "Seneca, On the Shortness of Life, 9",
  ],
  [
    "Since it is possible that thou mayest depart from life this very moment, regulate every act and thought accordingly.",
    "Marcus Aurelius, Meditations, 2.11",
  ],
  ["…no man loses any other life than this which he now lives…", "Marcus Aurelius, Meditations, 2.14"],
  ["Do not act as if thou wert going to live ten thousand years.", "Marcus Aurelius, Meditations, 4.17"],
  [
    "Such as are thy habitual thoughts, such also will be the character of thy mind; for the soul is dyed by the thoughts.",
    "Marcus Aurelius, Meditations, 5.16",
  ],
  ["Some things are in our control and others not.", "Epictetus, Enchiridion, 1"],
  [
    "Men are disturbed, not by things, but by the principles and notions which they form concerning things.",
    "Epictetus, Enchiridion, 5",
  ],
];

/** De brevitate vitae 3.1, for the way out. Its translation is in server/views/stoa.ts. */
export const LATIN =
  "Adstricti sunt in continendo patrimonio, simul ad iacturam temporis ventum est, profusissimi in eo cuius unius honesta avaritia est.";

export interface Pet {
  label: string;
  one: string;
  many: string;
  /** Typical years with good care */
  years: number;
}

export const PETS: Readonly<Record<string, Pet>> = {
  dog: { label: "Dog", one: "dog", many: "dogs", years: 11 },
  cat: { label: "Cat", one: "cat", many: "cats", years: 12 },
  parrot: { label: "Parrot", one: "parrot", many: "parrots", years: 45 },
  bird: { label: "Small bird, such as a budgie", one: "budgie", many: "budgies", years: 8 },
  rabbit: { label: "Rabbit", one: "rabbit", many: "rabbits", years: 8 },
  hamster: { label: "Hamster", one: "hamster", many: "hamsters", years: 2 },
  fish: { label: "Goldfish", one: "goldfish", many: "goldfish", years: 12 },
  horse: { label: "Horse", one: "horse", many: "horses", years: 27 },
  tortoise: { label: "Tortoise", one: "tortoise", many: "tortoises", years: 75 },
};

/** Stars by distance, in light-years. */
export const STARS: readonly (readonly [lightYears: number, name: string])[] = [
  [4.2, "Proxima Centauri"],
  [8.6, "Sirius"],
  [11.5, "Procyon"],
  [16.7, "Altair"],
  [25, "Vega"],
  [33.8, "Pollux"],
  [36.7, "Arcturus"],
  [42.9, "Capella"],
  [48.6, "Rasalhague"],
  [51, "Castor"],
  [54.7, "Caph"],
  [65.3, "Aldebaran"],
  [79.3, "Regulus"],
  [82.6, "Alioth"],
  [88.6, "Gacrux"],
  [104, "Alkaid"],
];

/** World population by year, in billions. */
export const PEOPLE: readonly (readonly [year: number, billions: number])[] = [
  [1910, 1.75],
  [1920, 1.9],
  [1930, 2.07],
  [1940, 2.3],
  [1950, 2.49],
  [1960, 3.02],
  [1970, 3.69],
  [1980, 4.44],
  [1990, 5.33],
  [2000, 6.17],
  [2010, 7.02],
  [2020, 7.89],
  [2027, 8.37],
];

/** The planets' years, in days. */
export const PLANETS: readonly (readonly [name: string, days: number])[] = [
  ["Mercury", 87.969],
  ["Venus", 224.7],
  ["Mars", 686.98],
  ["Jupiter", 4332.6],
  ["Saturn", 10759],
  ["Uranus", 30688],
  ["Neptune", 60182],
];
