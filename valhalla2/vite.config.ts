import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";

// The About box shows the module's version and Axis 2's, as their package.json files say.
const version = (file: string): string =>
  (JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8")) as { version: string }).version;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __AXIS_VERSIONS__: JSON.stringify({ module: version("./package.json"), suite: version("../package.json") }),
  },
  build: {
    // dist/server holds the compiled API; Caddy serves only this folder.
    outDir: "dist/web",
    emptyOutDir: true,
    // A font small enough to inline would become a data: URI, which the site's CSP refuses.
    assetsInlineLimit: 0,
  },
  server: {
    // Same host as Heimdall 2's dev server (127.0.0.1:4000): cookies ignore the port,
    // so signing in there also signs you in here.
    host: "127.0.0.1",
    port: 5188,
    strictPort: true,
    proxy: {
      // Keep the browser's Host header: the API refuses writes whose Origin doesn't match it.
      "/api": { target: "http://127.0.0.1:4016", changeOrigin: false },
    },
  },
});
