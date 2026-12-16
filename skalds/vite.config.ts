import { defineConfig } from "vite";

// Skalds's pages are rendered by its server; Vite builds only their scripts and styles, one entry
// per kind of page, into dist/web. The server reads Vite's manifest to link them.
export default defineConfig({
  base: "/blog/",
  build: {
    outDir: "dist/web",
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      input: {
        public: "web/public.ts",
        editor: "web/editor.ts",
        data: "web/data.ts",
      },
    },
  },
});
