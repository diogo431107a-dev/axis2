// A page's address, made from its title as the prototype did: accents dropped, lower case, every
// run of other characters one "-", at most 60 characters. "Café & Co." → "cafe-co".

/** Addresses Runar uses itself: a page titled so gets "p-" in front ("p-search"). */
export const RESERVED = ["api", "assets", "healthz", "new", "search", "pages", "recent", "deleted", "your-data"];

/** The page shown at /wiki/ itself. */
export const HOME = "home";

export function slugify(title: string): string {
  let s = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  if (!s) s = "page";
  if (RESERVED.includes(s)) s = `p-${s}`;
  return s;
}

/** Whether a string can be a page's address (what slugify makes). */
export const isSlug = (s: string): boolean => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 62;
