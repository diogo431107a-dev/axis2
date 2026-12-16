// The pages' scripts and styles, built by Vite into dist/web with hashed names. Vite's manifest
// says which files each entry needs; the server puts them in the pages it renders.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The built browser files: dist/web, next to dist/server when built, in the checkout otherwise. */
export const WEB_DIR =
  [new URL("../web/", import.meta.url), new URL("../dist/web/", import.meta.url)]
    .map((u) => fileURLToPath(u))
    .find((dir) => existsSync(`${dir}.vite/manifest.json`)) ?? fileURLToPath(new URL("../dist/web/", import.meta.url));

interface ManifestChunk {
  file: string;
  css?: string[];
  imports?: string[];
}

export interface EntryFiles {
  scripts: string[];
  styles: string[];
}

export type Entry = "public" | "editor" | "data";

const NOTHING: EntryFiles = { scripts: [], styles: [] };

function load(): Record<string, ManifestChunk> | null {
  try {
    return JSON.parse(readFileSync(`${WEB_DIR}.vite/manifest.json`, "utf8")) as Record<string, ManifestChunk>;
  } catch {
    return null;
  }
}

let warned = false;
let cached: Record<string, ManifestChunk> | null = null;

/**
 * The files an entry needs, as paths under the module's folder ("assets/public-1a2b.js"). Before the
 * first build there are none: the pages still render, unstyled (tests run that way). In development
 * the manifest is read again each time, so `vite build --watch` is picked up.
 */
export function entryFiles(entry: Entry): EntryFiles {
  const manifest = process.env.NODE_ENV === "production" ? (cached ??= load()) : load();
  if (!manifest) {
    if (!warned) console.warn(`No built pages in ${WEB_DIR} yet: run pnpm build (or pnpm dev).`);
    warned = true;
    return NOTHING;
  }
  const chunk = manifest[`web/${entry}.ts`];
  if (!chunk) return NOTHING;
  // Styles can sit on a chunk the entry imports (shared code), at any depth.
  const styles = new Set<string>();
  const seen = new Set<string>();
  const collect = (c: ManifestChunk | undefined) => {
    for (const css of c?.css ?? []) styles.add(css);
    for (const name of c?.imports ?? []) {
      if (seen.has(name)) continue;
      seen.add(name);
      collect(manifest[name]);
    }
  };
  collect(chunk);
  return { scripts: [chunk.file], styles: [...styles] };
}
