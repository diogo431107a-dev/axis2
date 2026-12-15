// Hermod's API, built as an Express app so tests can run it against a stand-in Heimdall.
// index.ts starts it with the settings from the environment, and the sender beside it.
import express from "express";
import type { DatabaseSync } from "node:sqlite";
import { heimdallAuth, type HeimdallOptions } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import { LetterError, createLetters, type Letters } from "./letters.ts";

export interface AppOptions {
  db: DatabaseSync;
  /** Overrides for the Heimdall client, e.g. a stand-in's address in tests. */
  heimdall?: HeimdallOptions;
  /** The time, for tests. */
  clock?: () => Date;
}

const NOT_FOUND = { error: "Letter not found" };

export function createApp(options: AppOptions): { app: express.Express; letters: Letters } {
  const letters = createLetters(options.db, options.clock);
  const auth = heimdallAuth({ module: "hermod", ...options.heimdall });
  const app = express();
  app.disable("x-powered-by");

  // Liveness check for the installer and monitoring. Every module answers it.
  app.get("/healthz", (_req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store").send("ok");
  });

  // ---- The API: everything needs a Heimdall session on a plan that includes Hermod ----------

  app.use("/api", auth.sameOriginWrites, auth.requireUser, (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  // Bodies are read only once the user is known. An imported data file can hold every letter.
  app.use("/api/data", express.json({ limit: "32mb" }));
  app.use("/api", express.json({ limit: "1mb" }));

  /** Heimdall's id for whoever is signed in. */
  const owner = (req: express.Request) => auth.user(req).id;

  /** Runs a store call, turning its refusals into answers. */
  function answer(res: express.Response, work: () => void) {
    try {
      work();
    } catch (err) {
      if (!(err instanceof LetterError)) throw err;
      res.status(err.status).json(err.body);
    }
  }

  // The signed-in user: name, plan and where to manage their account.
  app.get("/api/me", auth.me);

  // Today's delivery window and the limits, by the server's clock.
  app.get("/api/rules", (_req, res) => {
    res.json(letters.rules());
  });

  // Every letter, waiting and sent. Each comes with a preview of its body.
  app.get("/api/letters", (req, res) => {
    res.json(letters.listLetters(owner(req)));
  });

  app.get("/api/letters/:id", (req, res) => {
    const letter = letters.findLetter(req.params.id, owner(req));
    if (!letter) return void res.status(404).json(NOT_FOUND);
    res.json(letter);
  });

  app.post("/api/letters", (req, res) => {
    answer(res, () => res.status(201).json(letters.createLetter(owner(req), req.body)));
  });

  // With baseUpdatedAt (the version the page started from), a letter saved since then answers
  // 409 with that version instead of being overwritten.
  app.put("/api/letters/:id", (req, res) => {
    const { baseUpdatedAt } = (req.body ?? {}) as { baseUpdatedAt?: unknown };
    if (baseUpdatedAt !== undefined && typeof baseUpdatedAt !== "string") {
      return void res.status(400).json({ error: "baseUpdatedAt must be a string" });
    }
    answer(res, () => res.json(letters.updateLetter(req.params.id, owner(req), req.body, baseUpdatedAt ?? null)));
  });

  // Cancels a waiting letter, or deletes the copy of a sent one.
  app.delete("/api/letters/:id", (req, res) => {
    if (!letters.deleteLetter(req.params.id, owner(req))) return void res.status(404).json(NOT_FOUND);
    res.status(204).end();
  });

  // Your data: every letter as one JSON file, and that file imported back in its place.
  app.use(
    dataRoutes({
      module: "hermod",
      owner: (req) => auth.user(req).id,
      exportData: (id) => letters.exportData(id),
      importData: (id, file, preview) => letters.importData(id, file, preview),
    }),
  );

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  return { app, letters };
}
