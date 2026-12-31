// Small helpers for the page.
import type { EntrySummary, Group, Person } from "../shared/protocol.ts";

/** For matching: lower case, accents removed ("Éclair" → "eclair"). */
export function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * The address to open for an entry's URL field, or null if it isn't a web page. People often
 * type "github.com", so a bare host gets https://. Never javascript: and the like.
 */
export function openableUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** The host name to show for a URL ("github.com"), or the text itself. */
export function hostOf(url: string): string {
  const href = openableUrl(url);
  return href ? new URL(href).host : url;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD HH:MM on a 24-hour clock in this device's time zone, never in the browser's language. */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
export const compareText = (a: string, b: string) => collator.compare(a, b);

/** Groups by id, with their paths of names ("Work › Servers"). */
export function groupPaths(groups: Group[]): Map<string, string[]> {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const paths = new Map<string, string[]>();
  const pathOf = (id: string, seen: Set<string>): string[] => {
    const known = paths.get(id);
    if (known) return known;
    const g = byId.get(id);
    if (!g || seen.has(id)) return [];
    seen.add(id);
    const path = [...(g.parentId ? pathOf(g.parentId, seen) : []), g.name];
    paths.set(id, path);
    return path;
  };
  for (const g of groups) pathOf(g.id, new Set());
  return paths;
}

/** How to name someone: "Ana Lima (ana)". */
export function who(person: Person | null | undefined): string {
  if (!person) return "someone";
  return person.name && person.name !== person.username ? `${person.name} (${person.username})` : person.username;
}

/** The people who share groups with the user, by their id; null when their names aren't known. */
export function ownersOf(groups: Group[]): Map<string, Person | null> {
  const owners = new Map<string, Person | null>();
  for (const g of groups) if (g.role !== "owner") owners.set(g.owner, g.ownerPerson ?? owners.get(g.owner) ?? null);
  return owners;
}

/** The user's own groups that others see: those they share, and every group inside one. */
export function sharedByMe(groups: Group[]): Set<string> {
  const byId = new Map(groups.filter((g) => g.role === "owner").map((g) => [g.id, g]));
  const shared = new Set<string>();
  for (const start of byId.values()) {
    for (let g: Group | undefined = start; g; g = g.parentId ? byId.get(g.parentId) : undefined) {
      if (!g.shared) continue;
      shared.add(start.id);
      break;
    }
  }
  return shared;
}

/** A group to put something in, as a menu offers it. */
export interface GroupChoice {
  id: string;
  /** "Work › Servers", with who shares it or that it is shared */
  label: string;
}

/**
 * The groups something may go in. Something of `owner`'s stays in their groups; something new
 * (null) may also go in a group someone shares with the user to change.
 */
export function groupChoices(groups: Group[], owner: string | null): GroupChoice[] {
  const paths = groupPaths(groups);
  const owners = ownersOf(groups);
  const shared = sharedByMe(groups);
  return groups
    .filter((g) => g.role !== "viewer" && (owner === null || g.owner === owner))
    .map((g) => {
      const path = (paths.get(g.id) ?? [g.name]).join(" › ");
      const mine = g.role === "owner";
      const note = !mine ? ` · shared by ${who(owners.get(g.owner))}` : shared.has(g.id) ? " · shared" : "";
      return { id: g.id, mine, path, label: path + note };
    })
    .sort((a, b) => Number(b.mine) - Number(a.mine) || compareText(a.path, b.path))
    .map(({ id, label }) => ({ id, label }));
}

/**
 * Whether the user may move an entry to a group: both in one person's vault, and theirs to change.
 * Anything else can only be copied there.
 */
export const canMoveTo = (entry: EntrySummary, group: Group): boolean =>
  entry.role !== "viewer" && group.role !== "viewer" && entry.owner === group.owner;

/** What a dragged entry's id travels as. */
export const ENTRY_DRAG_TYPE = "application/x-janus-entry";

/** Whether an entry matches every word of a search, in its title, username, URL or group path. */
export function matches(entry: EntrySummary, words: string[], groupPath: string[] | undefined): boolean {
  const haystack = normalize([entry.title, entry.username, entry.url, ...(groupPath ?? [])].join("\n"));
  return words.every((w) => haystack.includes(w));
}

/** The words of a search box, normalized. */
export const searchWords = (query: string) => normalize(query).split(/\s+/).filter(Boolean);
