// Copies what tsc doesn't (Stoa's pictures, recording, fonts and stylesheet) from web/stoa to dist/web/stoa, next to
// the scripts. `pnpm build` runs it from the checkout, after tsc.
// Usage: node server/copy-assets.ts
import { cpSync } from "node:fs";

cpSync(new URL("../web/stoa/", import.meta.url), new URL("../dist/web/stoa/", import.meta.url), {
  recursive: true,
  filter: (file) => !file.endsWith(".ts"),
});
