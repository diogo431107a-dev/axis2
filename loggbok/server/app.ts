// Loggbok's API, built as an Express app so tests can run it against a stand-in Heimdall 2.
// index.ts starts it with the settings from the environment.
import express from "express";
import type { DatabaseSync } from "node:sqlite";
import { heimdall2Auth, type Heimdall2Options } from "@axis2/heimdall2-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import { createNotes, type NoteFields, type Notes } from "./notes.ts";

export interface AppOptions {
  db: DatabaseSync;
  /** Overrides for the Heimdall 2 client, e.g. a stand-in's address in tests. */
  heimdall2?: Heimdall2Options;
}

const NOT_FOUND = { error: "Note not found" };

// Title and content from a request body, or null if they aren't strings.
function noteFields(body: unknown): NoteFields | null {
  const { title, content } = (body ?? {}) as Partial<Record<keyof NoteFields, unknown>>;
  return typeof title === "string" && typeof content === "string" ? { title, content } : null;
}

export function createApp(options: AppOptions): { app: express.Express; notes: Notes } {
  const notes = createNotes(options.db);
  const auth = heimdall2Auth({ module: "loggbok", ...options.heimdall2 });
  const app = express();
  app.disable("x-powered-by");

  // Liveness check for the installer and monitoring. Every module answers it.
  app.get("/healthz", (_req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store").send("ok");
  });

  // ---- The API: everything needs a Heimdall 2 session on a plan that includes Loggbok ---------

  app.use("/api", auth.sameOriginWrites, auth.requireUser, (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  // Bodies are read only once the user is known. An imported data file can hold every note.
  app.use("/api/data", express.json({ limit: "64mb" }));
  app.use("/api", express.json({ limit: "1mb" }));

  /** Heimdall 2's id for whoever is signed in. */
  const owner = (req: express.Request) => auth.user(req).id;

  // The signed-in user: name, plan and where to manage their account.
  app.get("/api/me", auth.me);

  // List / search. Each note comes with a preview of its content; GET /api/notes/:id has all of it.
  app.get("/api/notes", (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    res.json(notes.listNotes(owner(req), q));
  });

  // Read one note
  app.get("/api/notes/:id", (req, res) => {
    const note = notes.findNote(req.params.id, owner(req));
    if (!note) return void res.status(404).json(NOT_FOUND);
    res.json(note);
  });

  // Create
  app.post("/api/notes", (req, res) => {
    const fields = noteFields(req.body);
    if (!fields) return void res.status(400).json({ error: "title and content must be strings" });
    res.status(201).json(notes.createNote(owner(req), fields));
  });

  // Update. With baseUpdatedAt (the version the editor started from), a note saved since (from
  // another tab or device) answers 409 with that newer version instead of being overwritten.
  app.put("/api/notes/:id", (req, res) => {
    const fields = noteFields(req.body);
    if (!fields) return void res.status(400).json({ error: "title and content must be strings" });
    const { baseUpdatedAt } = req.body as { baseUpdatedAt?: unknown };
    if (baseUpdatedAt !== undefined && typeof baseUpdatedAt !== "string") {
      return void res.status(400).json({ error: "baseUpdatedAt must be a string" });
    }
    const updated = notes.updateNote(req.params.id, owner(req), fields, baseUpdatedAt ?? null);
    if (updated) return void res.json(updated);
    const current = notes.findNote(req.params.id, owner(req));
    if (!current) return void res.status(404).json(NOT_FOUND);
    res.status(409).json({ error: "This note was changed somewhere else", note: current });
  });

  // Your data: every note as one JSON file, and that file imported back in its place.
  app.use(
    dataRoutes({
      module: "loggbok",
      owner: (req) => auth.user(req).id,
      exportData: (id) => notes.exportData(id),
      importData: (id, file, preview) => notes.importData(id, file, preview),
    }),
  );

  // Delete
  app.delete("/api/notes/:id", (req, res) => {
    if (!notes.deleteNote(req.params.id, owner(req))) return void res.status(404).json(NOT_FOUND);
    res.status(204).end();
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  return { app, notes };
}
