import express, { type ErrorRequestHandler } from "express";
import { findUser, heimdallAuth, userNames, watchDeletedUsers } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import {
  USER_HEADER,
  type ApiError,
  type Board,
  type Person,
  type Share,
  type ShareResult,
} from "../shared/protocol.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { StoreError, createStore } from "./store.ts";
import { createDataExchange } from "./data.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4009);

const db = openDatabase(DB_FILE);
console.log(`Boards database: ${DB_FILE}`);
const store = createStore(db);
const data = createDataExchange(db);

// What belongs to users deleted from Heimdall goes for good: checked now and every hour. The
// last deletion seen is saved with the data, so each one is handled once. VACUUM gives the
// space back to the disk.
const deletedUsers = watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted(ids, seq) {
    const removed = store.forgetOwners(ids, seq);
    for (const { owner, cards } of removed) {
      console.log(`Deleted the boards (${cards} cards) of ${owner}, deleted from Heimdall`);
    }
    if (removed.length > 0) db.exec("VACUUM");
  },
});

const auth = heimdallAuth({ module: "valkyrie" });
const app = express();
app.disable("x-powered-by");

// Liveness check for the installer and monitoring. Every module answers it.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

app.use("/api", auth.sameOriginWrites, auth.requireUser, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // A page names the user whose boards it shows. If someone else has signed in since (in another
  // tab), its changes must not land on their boards: 409 makes it reload as the new user.
  const expected = req.get(USER_HEADER);
  if (expected !== undefined && expected !== auth.user(req).id) {
    return void res.status(409).json({ error: "Someone else is signed in now", code: "other-user" } satisfies ApiError);
  }
  next();
});
// Bodies are read only once the user is known. An imported data file holds every board; anything
// else is at most one card's fields (a 20,000-character description and a few short ones).
app.use("/api/data", express.json({ limit: "64mb" }));
app.use(express.json({ limit: "1mb" }));

const owner = (req: express.Request) => auth.user(req).id;

// The signed-in user
app.get("/api/me", auth.me);

/**
 * The current names of these Heimdall ids. When Heimdall can't be asked, nobody's names: the
 * page then says "someone" rather than failing to show the boards.
 */
async function people(ids: Iterable<string>): Promise<Map<string, Person>> {
  try {
    return await userNames(ids);
  } catch (err) {
    console.error("Could not ask Heimdall for names:", err instanceof Error ? err.message : err);
    return new Map();
  }
}

/** Boards with their owner's names, for the ones that are someone else's. */
async function withOwners(user: string, list: Board[]): Promise<Board[]> {
  const others = list.filter((b) => b.owner !== user).map((b) => b.owner);
  if (others.length === 0) return list;
  const names = await people(others);
  return list.map((b) => (b.owner === user ? b : { ...b, ownerPerson: names.get(b.owner) ?? null }));
}

/** Shares with the current names of the people in them. */
async function named(shares: Share[]): Promise<Share[]> {
  const names = await people(shares.map((s) => s.username));
  return shares.map((s) => ({ ...s, person: names.get(s.username) ?? null }));
}

app.get("/api/boards", async (req, res) => {
  res.json(await withOwners(owner(req), store.boards(owner(req))));
});
app.post("/api/boards", (req, res) => {
  res.status(201).json(store.createBoard(owner(req), req.body));
});
app.get("/api/boards/:id", async (req, res) => {
  const data = store.board(owner(req), req.params.id);
  res.json({ ...data, board: (await withOwners(owner(req), [data.board]))[0] });
});
app.patch("/api/boards/:id", (req, res) => {
  res.json(store.updateBoard(owner(req), req.params.id, req.body));
});
app.delete("/api/boards/:id", (req, res) => {
  store.deleteBoard(owner(req), req.params.id);
  res.status(204).end();
});
app.post("/api/boards/:id/move", async (req, res) => {
  res.json(await withOwners(owner(req), store.moveBoard(owner(req), req.params.id, req.body)));
});

// Sharing a board. The owner names someone by their exact username or email address; Heimdall
// says who that is (never a search), and the board keeps their id.
app.get("/api/boards/:id/shares", async (req, res) => {
  res.json(await named(store.shares(owner(req), req.params.id)));
});
app.post("/api/boards/:id/shares", async (req, res) => {
  const body = (req.body ?? {}) as { q?: unknown; permission?: unknown };
  const q = typeof body.q === "string" ? body.q.trim() : "";
  if (!q || q.length > 320) {
    return void res
      .status(400)
      .json({ error: "Type a username or an email address", code: "invalid" } satisfies ApiError);
  }
  store.shares(owner(req), req.params.id); // only the owner gets as far as asking Heimdall
  let person;
  try {
    person = await findUser(q, "valkyrie");
  } catch (err) {
    console.error("Could not ask Heimdall who to share with:", err instanceof Error ? err.message : err);
    return void res.status(503).json({ error: "Heimdall can't be asked right now. Try again in a moment." });
  }
  if (!person) {
    return void res
      .status(404)
      .json({ error: "No user by that name or address.", code: "not-found" } satisfies ApiError);
  }
  const shares = store.putShare(owner(req), req.params.id, person.id, body.permission);
  res.json({ shares: await named(shares), added: person } satisfies ShareResult);
});
app.put("/api/boards/:id/shares/:person", async (req, res) => {
  const { permission } = (req.body ?? {}) as { permission?: unknown };
  if (!store.shares(owner(req), req.params.id).some((s) => s.username === req.params.person)) {
    return void res
      .status(404)
      .json({ error: "The board isn't shared with them", code: "not-found" } satisfies ApiError);
  }
  res.json(await named(store.putShare(owner(req), req.params.id, req.params.person, permission)));
});
// "me" takes a board shared with the user off their list.
app.delete("/api/boards/:id/shares/:person", (req, res) => {
  const person = req.params.person === "me" ? owner(req) : req.params.person;
  store.removeShare(owner(req), req.params.id, person);
  res.status(204).end();
});

app.post("/api/lists", (req, res) => {
  res.status(201).json(store.createList(owner(req), req.body));
});
app.patch("/api/lists/:id", (req, res) => {
  res.json(store.updateList(owner(req), req.params.id, req.body));
});
app.delete("/api/lists/:id", (req, res) => {
  store.deleteList(owner(req), req.params.id);
  res.status(204).end();
});
app.post("/api/lists/:id/move", (req, res) => {
  res.json(store.moveList(owner(req), req.params.id, req.body));
});

app.post("/api/labels", (req, res) => {
  res.status(201).json(store.createLabel(owner(req), req.body));
});
app.patch("/api/labels/:id", (req, res) => {
  res.json(store.updateLabel(owner(req), req.params.id, req.body));
});
app.delete("/api/labels/:id", (req, res) => {
  store.deleteLabel(owner(req), req.params.id);
  res.status(204).end();
});

app.post("/api/cards", (req, res) => {
  res.status(201).json(store.createCard(owner(req), req.body));
});
app.get("/api/cards/:id", (req, res) => {
  res.json(store.card(owner(req), req.params.id));
});
app.patch("/api/cards/:id", (req, res) => {
  res.json(store.patchCard(owner(req), req.params.id, req.body));
});
app.delete("/api/cards/:id", (req, res) => {
  store.deleteCard(owner(req), req.params.id);
  res.status(204).end();
});
app.post("/api/cards/:id/move", (req, res) => {
  res.json(store.moveCard(owner(req), req.params.id, req.body));
});
app.post("/api/cards/:id/items", (req, res) => {
  res.status(201).json(store.createItem(owner(req), req.params.id, req.body));
});

app.patch("/api/items/:id", (req, res) => {
  res.json(store.updateItem(owner(req), req.params.id, req.body));
});
app.delete("/api/items/:id", (req, res) => {
  store.deleteItem(owner(req), req.params.id);
  res.status(204).end();
});
app.post("/api/items/:id/move", (req, res) => {
  res.json(store.moveItem(owner(req), req.params.id, req.body));
});

// Your data: every board as one JSON file, and that file imported back in their place.
app.use(
  dataRoutes({
    module: "valkyrie",
    owner: (req) => auth.user(req).id,
    exportData: (id) => data.exportData(id),
    importData: (id, file, preview) => data.importData(id, file, preview),
  }),
);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "No such API" } satisfies ApiError);
});

// Errors as JSON. StoreError is a refused request; express.json's own errors carry a status.
// Anything else is a bug: logged, and answered without details.
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof StoreError) {
    const body: ApiError = { error: err.message, code: err.code };
    if (err.card) body.card = err.card;
    return void res.status(err.status).json(body);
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
