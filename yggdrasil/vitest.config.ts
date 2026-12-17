import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      // The API, against a temporary database.
      { test: { name: "server", environment: "node", include: ["server/**/*.test.ts"] } },
      // Browser code whose tests need Node (node:sqlite makes the files it reads).
      { test: { name: "node", environment: "node", include: ["web/**/*.node.test.ts"] } },
      // The browser code that has no React in it: model, text, search, io. happy-dom gives it DOMParser.
      {
        test: {
          name: "web",
          environment: "happy-dom",
          include: ["web/**/*.test.ts", "shared/**/*.test.ts"],
          exclude: ["web/**/*.node.test.ts"],
        },
      },
    ],
  },
});
