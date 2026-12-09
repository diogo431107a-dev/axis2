// Tiers decide which modules a user may open. Heimdall 2 alone decides it: GET /whoami tells a
// module whether the user may use it, and their tier only for showing, never for deciding.
//
// Tiers are cumulative: a higher tier opens everything a lower one does. Admin opens every module
// and is never named to anyone who isn't an admin.

export const TIERS = ["free", "1", "2", "3", "admin"] as const;
export type Tier = (typeof TIERS)[number];

/** The tiers anyone can be on or moved to in the admin panel. Admin is granted only by the server command. */
export const PUBLIC_TIERS = ["free", "1", "2", "3"] as const satisfies readonly Tier[];

export const TIER_LABELS: Readonly<Record<Tier, string>> = {
  free: "Free",
  "1": "Tier 1",
  "2": "Tier 2",
  "3": "Tier 3",
  admin: "Admin",
};

export function isTier(value: unknown): value is Tier {
  return typeof value === "string" && (TIERS as readonly string[]).includes(value);
}

export function isPublicTier(value: unknown): value is (typeof PUBLIC_TIERS)[number] {
  return typeof value === "string" && (PUBLIC_TIERS as readonly string[]).includes(value);
}

const rank = (tier: Tier): number => TIERS.indexOf(tier);

/** The higher of two tiers. */
export function higherTier(a: Tier, b: Tier): Tier {
  return rank(a) >= rank(b) ? a : b;
}

/** Whether a user on `tier` may open a module of `moduleTier`. */
export function canOpen(tier: Tier, moduleTier: Tier): boolean {
  return rank(tier) >= rank(moduleTier);
}

/** Whether a module of `moduleTier` is shown to this user at all. Admin modules are hidden from everyone else. */
export function isVisible(tier: Tier, moduleTier: Tier): boolean {
  return tier === "admin" || moduleTier !== "admin";
}

/** The tiers above this one that a user could be moved to, lowest first. None for an admin. */
export function tiersAbove(tier: Tier): Tier[] {
  return PUBLIC_TIERS.filter((t) => rank(t) > rank(tier));
}
