// Loggbok's API, built as an Express app so tests can run it against a stand-in Heimdall.
// index.ts starts it with the settings from the environment.
import express from "express";
import type { DatabaseSync } from "node:sqlite";
import { findUser, heimdallAuth, userNames, type HeimdallOptions, type UserName } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import { NoteError, createNotes, type NoteFields, type NoteSummary, type Notes, type Share } from "./notes.ts";

export interface AppOptions {
  db: DatabaseSync;
  /** Overrides for the Heimdall client, e.g. a stand-in's address in tests. */
  heimdall?: HeimdallOptions;
}

const NOT_FOUND = { error: "Note not found" };

// Title and content from a request body, or null if they aren't strings.
function noteFields(body: unknown): NoteFields | null {
  const { title, content } = (body ?? {}) as Partial<Record<keyof NoteFields, unknown>>;
  return typeof title === "string" && typeof content === "string" ? { title, content } : null;
}

export function createApp(options: AppOptions): { app: express.Express; notes: Notes } {
  const notes = createNotes(options.db);
  const auth = heimdallAuth({ module: "loggbok", ...options.heimdall });
  const app = express();
  app.disable("x-powered-by");

  // Liveness check for the installer and monitoring. Every module answers it.
  app.get("/healthz", (_req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store").send("ok");
  });

  // ---- The API: everything needs a Heimdall session on a plan that includes Loggbok ---------

  app.use("/api", auth.sameOriginWrites, auth.requireUser, (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  // Bodies are read only once the user is known. An imported data file can hold every note.
  app.use("/api/data", express.json({ limit: "64mb" }));
  app.use("/api", express.json({ limit: "1mb" }));

  /** Heimdall's id for whoever is signed in. */
  const owner = (req: express.Request) => auth.user(req).id;

  const heimdall = { internalUrl: options.heimdall?.internalUrl };

  /**
   * The current names of these Heimdall ids. When Heimdall can't be asked, nobody's names: the
   * page then says "someone" rather than failing to show the notes.
   */
  async function people(ids: Iterable<string>): Promise<Map<string, UserName>> {
    try {
      return await userNames(ids, heimdall);
    } catch (err) {
      console.error("Could not ask Heimdall for names:", err instanceof Error ? err.message : err);
      return new Map();
    }
  }

  /** Notes with their owner's names, for the ones shared with the user. */
  async function withOwners<T extends NoteSummary>(user: string, list: T[]): Promise<T[]> {
    const others = list.filter((n) => n.owner !== user).map((n) => n.owner);
    if (others.length === 0) return list;
    const names = await people(others);
    return list.map((n) => (n.owner === user ? n : { ...n, ownerPerson: names.get(n.owner) ?? null }));
  }

  /** Shares with the current names of the people in them. */
  async function named(shares: Share[]) {
    const names = await people(shares.map((s) => s.username));
    return shares.map((s) => ({ ...s, person: names.get(s.username) ?? null }));
  }

  // The signed-in user: name, plan and where to manage their account.
  app.get("/api/me", auth.me);

  // List / search. Each note comes with a preview of its content; GET /api/notes/:id has all of it.
  app.get("/api/notes", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    res.json(await withOwners(owner(req), notes.listNotes(owner(req), q)));
  });

  // Read one note
  app.get("/api/notes/:id", async (req, res) => {
    const note = notes.findNote(req.params.id, owner(req));
    if (!note) return void res.status(404).json(NOT_FOUND);
    res.json((await withOwners(owner(req), [note]))[0]);
  });

  // Create
  app.post("/api/notes", (req, res) => {
    const fields = noteFields(req.body);
    if (!fields) return void res.status(400).json({ error: "title and content must be strings" });
    res.status(201).json(notes.createNote(owner(req), fields));
  });

  // Update. With baseUpdatedAt (the version the editor started from), a note saved since (from
  // another tab or device) answers 409 with that newer version instead of being overwritten.
  app.put("/api/notes/:id", async (req, res) => {
    const fields = noteFields(req.body);
    if (!fields) return void res.status(400).json({ error: "title and content must be strings" });
    const { baseUpdatedAt } = req.body as { baseUpdatedAt?: unknown };
    if (baseUpdatedAt !== undefined && typeof baseUpdatedAt !== "string") {
      return void res.status(400).json({ error: "baseUpdatedAt must be a string" });
    }
    const updated = notes.updateNote(req.params.id, owner(req), fields, baseUpdatedAt ?? null);
    if (updated) return void res.json((await withOwners(owner(req), [updated]))[0]);
    const current = notes.findNote(req.params.id, owner(req))!;
    res.status(409).json({
      error: "This note was changed somewhere else",
      note: (await withOwners(owner(req), [current]))[0],
    });
  });

  // Sharing. The owner names someone by their exact username or email address; Heimdall says who
  // that is (never a search), and the note keeps their id.
  app.get("/api/notes/:id/shares", async (req, res) => {
    res.json(await named(notes.shares(owner(req), req.params.id)));
  });
  app.post("/api/notes/:id/shares", async (req, res) => {
    const body = (req.body ?? {}) as { q?: unknown; permission?: unknown };
    const q = typeof body.q === "string" ? body.q.trim() : "";
    if (!q || q.length > 320) return void res.status(400).json({ error: "Type a username or an email address" });
    notes.shares(owner(req), req.params.id); // only the owner gets as far as asking Heimdall
    let person;
    try {
      person = await findUser(q, "loggbok", heimdall);
    } catch (err) {
      console.error("Could not ask Heimdall who to share with:", err instanceof Error ? err.message : err);
      return void res.status(503).json({ error: "Heimdall can't be asked right now. Try again in a moment." });
    }
    if (!person) return void res.status(404).json({ error: "No user by that name or address." });
    const shares = notes.putShare(owner(req), req.params.id, person.id, body.permission);
    res.json({ shares: await named(shares), added: person });
  });
  app.put("/api/notes/:id/shares/:person", async (req, res) => {
    const { permission } = (req.body ?? {}) as { permission?: unknown };
    if (!notes.shares(owner(req), req.params.id).some((s) => s.username === req.params.person)) {
      return void res.status(404).json({ error: "The note isn't shared with them" });
    }
    res.json(await named(notes.putShare(owner(req), req.params.id, req.params.person, permission)));
  });
  // "me" takes a note shared with the user off their list.
  app.delete("/api/notes/:id/shares/:person", (req, res) => {
    const person = req.params.person === "me" ? owner(req) : req.params.person;
    notes.removeShare(owner(req), req.params.id, person);
    res.status(204).end();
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
    notes.deleteNote(req.params.id, owner(req));
    res.status(204).end();
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // A refused request about a note answers with its status; anything else is a bug.
  const onError: express.ErrorRequestHandler = (err, _req, res, next) => {
    if (err instanceof NoteError) return void res.status(err.status).json({ error: err.message });
    next(err);
  };
  app.use(onError);

  return { app, notes };
}
