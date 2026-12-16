import express, { type ErrorRequestHandler } from "express";
import { dataRoutes } from "@axis2/data-exchange/server";
import { findUser, heimdallAuth, userNames, watchDeletedUsers } from "@axis2/heimdall-client/server";
import {
  USER_HEADER,
  type ApiError,
  type MapSummary,
  type Person,
  type Share,
  type ShareResult,
} from "../shared/protocol.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { StoreError } from "./errors.ts";
import { createDataExchange } from "./data.ts";
import { createMaps } from "./maps.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4010);

const db = openDatabase(DB_FILE);
console.log(`Maps database: ${DB_FILE}`);
const maps = createMaps(db);
const data = createDataExchange(db);

// What belongs to users deleted from Heimdall goes for good: checked now and every hour. The
// last deletion seen is saved with the data, so each one is handled once. VACUUM gives the
// space back to the disk.
const deletedUsers = watchDeletedUsers({
  lastSeq: () => maps.lastDeletedSeq(),
  onDeleted(ids, seq) {
    const removed = maps.forgetOwners(ids, seq);
    for (const { owner, maps: n } of removed) {
      console.log(`Deleted the ${n} maps of ${owner}, deleted from Heimdall`);
    }
    if (removed.length > 0) db.exec("VACUUM");
  },
});

// Nodes and arrows deleted long ago (kept so undo works) go for good, at start-up and daily.
function purge() {
  const purged = maps.purge();
  if (purged > 0) console.log(`Purged old deleted nodes and arrows in ${purged} maps`);
}
purge();
setInterval(purge, 24 * 60 * 60_000).unref();

const auth = heimdallAuth({ module: "mimir" });
const app = express();
app.disable("x-powered-by");

// Liveness check for the installer and monitoring. Every module answers it.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

app.use("/api", auth.sameOriginWrites, auth.requireUser, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // A page names the user whose maps it shows. If someone else has signed in since (in another
  // tab), its changes must not land on their maps: 409 makes it reload as the new user.
  const expected = req.get(USER_HEADER);
  if (expected !== undefined && expected !== auth.user(req).id) {
    return void res.status(409).json({ error: "Someone else is signed in now", code: "other-user" } satisfies ApiError);
  }
  next();
});
// Bodies are read only once the user is known. Your data and an OPML import send whole files; a
// batch of ops at most 2,000 ops (the page keeps its batches under 3 million characters); anything
// else is small.
const fileJson = express.json({ limit: "64mb" });
const opsJson = express.json({ limit: "5mb" });
const smallJson = express.json({ limit: "1mb" });
app.use("/api", (req, res, next) => {
  const parse =
    req.path === "/data" || req.path === "/maps/import" ? fileJson : req.path.endsWith("/ops") ? opsJson : smallJson;
  parse(req, res, next);
});

const owner = (req: express.Request) => auth.user(req).id;

// The signed-in user
app.get("/api/me", auth.me);

/**
 * The current names of these Heimdall ids. When Heimdall can't be asked, nobody's names: the
 * page then says "someone" rather than failing to show the maps.
 */
async function people(ids: Iterable<string>): Promise<Map<string, Person>> {
  try {
    return await userNames(ids);
  } catch (err) {
    console.error("Could not ask Heimdall for names:", err instanceof Error ? err.message : err);
    return new Map();
  }
}

/** Maps with their owner's names, for the ones that are someone else's. */
async function withOwners(user: string, list: MapSummary[]): Promise<MapSummary[]> {
  const others = list.filter((m) => m.owner !== user).map((m) => m.owner);
  if (others.length === 0) return list;
  const names = await people(others);
  return list.map((m) => (m.owner === user ? m : { ...m, ownerPerson: names.get(m.owner) ?? null }));
}

/** Shares with the current names of the people in them. */
async function named(shares: Share[]): Promise<Share[]> {
  const names = await people(shares.map((s) => s.username));
  return shares.map((s) => ({ ...s, person: names.get(s.username) ?? null }));
}

app.get("/api/maps", async (req, res) => {
  res.json(await withOwners(owner(req), maps.list(owner(req))));
});
app.post("/api/maps", (req, res) => {
  res.status(201).json(maps.create(owner(req), req.body));
});
app.get("/api/maps/:id", async (req, res) => {
  const data = maps.load(owner(req), req.params.id);
  res.json({ ...data, map: (await withOwners(owner(req), [data.map]))[0] });
});
app.delete("/api/maps/:id", (req, res) => {
  maps.remove(owner(req), req.params.id);
  res.status(204).end();
});
app.post("/api/maps/:id/move", async (req, res) => {
  res.json(await withOwners(owner(req), maps.move(owner(req), req.params.id, req.body)));
});
app.post("/api/maps/:id/ops", (req, res) => {
  res.json(maps.applyOps(owner(req), req.params.id, req.body));
});
app.get("/api/maps/:id/changes", (req, res) => {
  res.json(maps.changes(owner(req), req.params.id, req.query.since));
});
// Sharing a map. The owner names someone by their exact username or email address; Heimdall says
// who that is (never a search), and the map keeps their id.
app.get("/api/maps/:id/shares", async (req, res) => {
  res.json(await named(maps.shares(owner(req), req.params.id)));
});
app.post("/api/maps/:id/shares", async (req, res) => {
  const body = (req.body ?? {}) as { q?: unknown; permission?: unknown };
  const q = typeof body.q === "string" ? body.q.trim() : "";
  if (!q || q.length > 320) {
    return void res
      .status(400)
      .json({ error: "Type a username or an email address", code: "invalid" } satisfies ApiError);
  }
  maps.shares(owner(req), req.params.id); // only the owner gets as far as asking Heimdall
  let person;
  try {
    person = await findUser(q, "mimir");
  } catch (err) {
    console.error("Could not ask Heimdall who to share with:", err instanceof Error ? err.message : err);
    return void res.status(503).json({ error: "Heimdall can't be asked right now. Try again in a moment." });
  }
  if (!person) {
    return void res
      .status(404)
      .json({ error: "No user by that name or address.", code: "not-found" } satisfies ApiError);
  }
  const shares = maps.putShare(owner(req), req.params.id, person.id, body.permission);
  res.json({ shares: await named(shares), added: person } satisfies ShareResult);
});
app.put("/api/maps/:id/shares/:person", async (req, res) => {
  const { permission } = (req.body ?? {}) as { permission?: unknown };
  if (!maps.shares(owner(req), req.params.id).some((s) => s.username === req.params.person)) {
    return void res.status(404).json({ error: "The map isn't shared with them", code: "not-found" } satisfies ApiError);
  }
  res.json(await named(maps.putShare(owner(req), req.params.id, req.params.person, permission)));
});
// "me" takes a map shared with the user off their list.
app.delete("/api/maps/:id/shares/:person", (req, res) => {
  const person = req.params.person === "me" ? owner(req) : req.params.person;
  maps.removeShare(owner(req), req.params.id, person);
  res.status(204).end();
});

// An OPML file's maps, added as new ones.
app.post("/api/maps/import", (req, res) => {
  res.json(maps.addMaps(owner(req), req.body));
});

// Your data: every map as one JSON file, and that file imported back in its place.
app.use(
  dataRoutes({
    module: "mimir",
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
