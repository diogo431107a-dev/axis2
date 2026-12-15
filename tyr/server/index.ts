import express, { type ErrorRequestHandler, type Request } from "express";
import { dataRoutes } from "@axis2/data-exchange/server";
import { heimdall2Auth, watchDeletedUsers } from "@axis2/heimdall2-client/server";
import { USER_HEADER, type ApiError } from "../shared/protocol.ts";
import { createDataExchange } from "./data.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { createStore } from "./dossier.ts";
import { StoreError } from "./errors.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4014);

const db = openDatabase(DB_FILE);
console.log(`Files database: ${DB_FILE}`);
const store = createStore(db);
const data = createDataExchange(store);

// What belongs to users deleted from Heimdall 2 goes for good: checked now and every hour. The
// last deletion seen is saved with the data, so each one is handled once. VACUUM gives the
// space back to the disk.
const deletedUsers = watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted(ids, seq) {
    const removed = store.forgetOwners(ids, seq);
    for (const { owner, entries } of removed) {
      console.log(`Deleted the ${entries} entries of ${owner}, deleted from Heimdall 2`);
    }
    if (removed.length > 0) db.exec("VACUUM");
  },
});

const auth = heimdall2Auth({ module: "tyr" });
const app = express();
app.disable("x-powered-by");

// Liveness check for the installer and monitoring. Every module answers it.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

app.use("/api", auth.sameOriginWrites, auth.requireUser, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // A page names the user whose files it shows. If someone else has signed in since (in another
  // tab), its changes must not land in their drawer: 409 makes it reload as the new user.
  const expected = req.get(USER_HEADER);
  if (expected !== undefined && expected !== auth.user(req).id) {
    return void res.status(409).json({ error: "Someone else is signed in now", code: "other-user" } satisfies ApiError);
  }
  next();
});
// Bodies are read only once the user is known.
app.use("/api", express.json({ limit: "100kb" }));

const owner = (req: Request) => auth.user(req).id;
const saved = { ok: true };

// The signed-in user
app.get("/api/me", auth.me);

app.get("/api/dossier", (req, res) => {
  res.json(store.load(owner(req)));
});

app.post("/api/people", (req, res) => {
  store.openFile(owner(req), req.body);
  res.status(201).json(saved);
});
app.patch("/api/people/:id", (req, res) => {
  store.changeFile(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.delete("/api/people/:id", (req, res) => {
  store.destroyFile(owner(req), req.params.id);
  res.status(204).end();
});

app.post("/api/entries", (req, res) => {
  store.addEntry(owner(req), req.body);
  res.status(201).json(saved);
});
app.post("/api/entries/:id/complete", (req, res) => {
  store.completeEntry(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.patch("/api/entries/:id", (req, res) => {
  store.fileEntry(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.delete("/api/entries/:id", (req, res) => {
  store.discardEntry(owner(req), req.params.id);
  res.status(204).end();
});

app.post("/api/answers", (req, res) => {
  store.addAnswer(owner(req), req.body);
  res.status(201).json(saved);
});

app.post("/api/places", (req, res) => {
  store.addPlace(owner(req), req.body);
  res.status(201).json(saved);
});
app.patch("/api/places/:id", (req, res) => {
  store.changePlace(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.delete("/api/places/:id", (req, res) => {
  store.removePlace(owner(req), req.params.id);
  res.status(204).end();
});

app.post("/api/care", (req, res) => {
  store.addCare(owner(req), req.body);
  res.status(201).json(saved);
});
app.patch("/api/care/:id", (req, res) => {
  store.changeCare(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.post("/api/words", (req, res) => {
  store.addWord(owner(req), req.body);
  res.status(201).json(saved);
});
app.patch("/api/words/:id", (req, res) => {
  store.settleWord(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.post("/api/concerns", (req, res) => {
  store.addConcern(owner(req), req.body);
  res.status(201).json(saved);
});
app.patch("/api/concerns/:id", (req, res) => {
  store.changeConcern(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.post("/api/concerns/:id/review", (req, res) => {
  store.reviewConcern(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.post("/api/corrections", (req, res) => {
  store.addCorrection(owner(req), req.body);
  res.status(201).json(saved);
});
app.post("/api/said-about-me", (req, res) => {
  store.addReport(owner(req), req.body);
  res.status(201).json(saved);
});
app.post("/api/incidents", (req, res) => {
  store.addIncident(owner(req), req.body);
  res.status(201).json(saved);
});
app.patch("/api/incidents/:id", (req, res) => {
  store.changeIncident(owner(req), req.params.id, req.body);
  res.json(saved);
});
app.post("/api/incidents/:id/notes", (req, res) => {
  store.addIncidentNote(owner(req), req.params.id, req.body);
  res.status(201).json(saved);
});

// Your data: the whole drawer as one JSON file. Written by hand and only added to, so there is no
// import (405).
app.use(
  dataRoutes({
    module: "tyr",
    owner: (req) => auth.user(req).id,
    exportData: (id) => data.exportData(id),
  }),
);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "No such API" } satisfies ApiError);
});

// Errors as JSON. StoreError is a refused request; express.json's own errors carry a status.
// Anything else is a bug: logged, and answered without details.
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof StoreError) {
    return void res.status(err.status).json({ error: err.message, code: err.code } satisfies ApiError);
  }
  const status = (err as { status?: unknown }).status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    return void res.status(status).json({ error: (err as Error).message } satisfies ApiError);
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" } satisfies ApiError);
};
app.use(onError);

// Express 5 hands a failure to listen (e.g. the port is taken) to this callback. Exiting with an
// error lets systemd see it (Restart=on-failure) instead of a quiet, successful exit.
const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not listen on ${HOST}:${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    deletedUsers.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
