import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // dist/server holds the compiled API; Caddy serves only this folder.
    outDir: "dist/web",
    emptyOutDir: true,
    // three.js is most of the game's script, and it is loaded only after sign-in.
    chunkSizeWarningLimit: 600,
  },
  server: {
    // Same host as Heimdall's dev server (127.0.0.1:4000): cookies ignore the port,
    // so signing in there also signs you in here.
    host: "127.0.0.1",
    port: 5192,
    strictPort: true,
    proxy: {
      // Keep the browser's Host header: the API refuses writes whose Origin doesn't match it.
      "/api": { target: "http://127.0.0.1:4019", changeOrigin: false },
    },
  },
});
