// The installed modules: what the apps page lists, where each one is, and its tier. Accounts has
// none of this in its code. deploy/install.sh writes one file per module into
// /etc/axis2/modules.d/<module>.json (from deploy/modules.conf and the module's package.json), and
// restarts accounts when one changes. MODULES_DIR points elsewhere in development.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isTier, type Tier } from "./tiers.ts";

export interface ModuleEntry {
  /** Its name in deploy/modules.conf, e.g. "calendar". What modules send as /whoami?module=. */
  key: string;
  /** The name users see. */
  name: string;
  /** What it is, in a few words. */
  what: string;
  /** A sentence or two more. */
  about: string;
  /** Its address, e.g. https://calendar.example.com. */
  url: string;
  /** The lowest tier that may open it. */
  tier: Tier;
}

/** Reads every *.json in `dir`. A missing folder means no modules; a broken file is skipped with a warning. */
export function loadModules(dir: string | undefined): Map<string, ModuleEntry> {
  const modules = new Map<string, ModuleEntry>();
  if (!dir) return modules;
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`Could not read ${dir}:`, err);
    return modules;
  }
  for (const file of files.sort()) {
    try {
      const entry = parseModule(JSON.parse(readFileSync(join(dir, file), "utf8")));
      if (entry) modules.set(entry.key, entry);
      else console.warn(`Skipped ${file}: it needs key, url and a tier (free, 1, 2, 3 or admin).`);
    } catch (err) {
      console.warn(`Skipped ${file}:`, err instanceof Error ? err.message : err);
    }
  }
  return modules;
}

export function parseModule(value: unknown): ModuleEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  const key = str(v.key);
  const url = str(v.url);
  if (!/^[a-z0-9-]+$/.test(key) || !isTier(v.tier)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  } catch {
    return null;
  }
  return {
    key,
    name: str(v.name) || key.charAt(0).toUpperCase() + key.slice(1),
    what: str(v.what),
    about: str(v.about),
    url: new URL(url).origin,
    tier: v.tier,
  };
}
