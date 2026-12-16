import express, { type ErrorRequestHandler } from "express";
import { findUser, heimdallAuth, userNames, watchDeletedUsers } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import { USER_HEADER, type ApiError, type Person, type Share, type ShareResult } from "../shared/protocol.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { createDataExchange } from "./data.ts";
import { StoreError, createStore } from "./store.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4004);

const db = openDatabase(DB_FILE);
console.log(`Contacts database: ${DB_FILE}`);
const store = createStore(db);
const data = createDataExchange(db);

// The contacts of users deleted in Heimdall go for good: now, and every hour. VACUUM gives the
// space back to the disk.
watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const removed = store.forgetOwners(ids, seq);
    for (const { owner, contacts } of removed) {
      console.log(`Deleted ${contacts} contacts of user ${owner}, deleted in Heimdall`);
    }
    if (removed.length > 0) db.exec("VACUUM");
  },
});

// Contacts in the recycle bin go for good after 30 days: checked now and once a day.
function purge() {
  const purged = store.purge();
  if (purged > 0) console.log(`Purged ${purged} contacts from the recycle bin`);
}
purge();
setInterval(purge, 24 * 60 * 60_000).unref();

const auth = heimdallAuth({ module: "vinr" });
const app = express();
app.disable("x-powered-by");

// Liveness check for the installer and monitoring. Every module answers it.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

app.use("/api", auth.sameOriginWrites, auth.requireUser, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // A page names the user whose contacts it shows. If someone else has signed in since (in
  // another tab), its changes must not land in their contacts: 409 makes it reload as the new user.
  const expected = req.get(USER_HEADER);
  if (expected !== undefined && expected !== auth.user(req).id) {
    return void res.status(409).json({ error: "Someone else is signed in now", code: "other-user" } satisfies ApiError);
  }
  next();
});
// Bodies are read only once the user is known. An import sends every contact at once; anything
// else is at most one contact (a 20,000-character memo and a few hundred short fields).
app.use(["/api/import", "/api/data"], express.json({ limit: "64mb" }));
app.use(express.json({ limit: "1mb" }));

/** Heimdall's id for whoever is signed in. */
const owner = (req: express.Request) => auth.user(req).id;

// The signed-in user: name, plan and where to manage their account.
app.get("/api/me", auth.me);

/**
 * The current names of these Heimdall ids. When Heimdall can't be asked, nobody's names: the
 * page then says "someone" rather than failing to show the contacts.
 */
async function people(ids: Iterable<string>): Promise<Map<string, Person>> {
  try {
    return await userNames(ids);
  } catch (err) {
    console.error("Could not ask Heimdall for names:", err instanceof Error ? err.message : err);
    return new Map();
  }
}

/** Groups or a contact with their owner's names, for the ones that are someone else's. */
async function withOwners<T extends { owner: string }>(user: string, list: T[]): Promise<T[]> {
  const others = list.filter((x) => x.owner !== user).map((x) => x.owner);
  if (others.length === 0) return list;
  const names = await people(others);
  return list.map((x) => (x.owner === user ? x : { ...x, ownerPerson: names.get(x.owner) ?? null }));
}

/** Shares with the current names of the people in them. */
async function named(shares: Share[]): Promise<Share[]> {
  const names = await people(shares.map((s) => s.username));
  return shares.map((s) => ({ ...s, person: names.get(s.username) ?? null }));
}

app.get("/api/contacts", (req, res) => {
  res.json(store.list(owner(req), req.query));
});
app.post("/api/contacts", (req, res) => {
  res.status(201).json(store.create(owner(req), req.body));
});
app.get("/api/contacts/:id", async (req, res) => {
  res.json((await withOwners(owner(req), [store.get(owner(req), req.params.id)]))[0]);
});
app.put("/api/contacts/:id", (req, res) => {
  res.json(store.put(owner(req), req.params.id, req.body));
});
app.patch("/api/contacts/:id", (req, res) => {
  res.json(store.patch(owner(req), req.params.id, req.body));
});
// To the recycle bin; with ?purge=1, out of it for good.
app.delete("/api/contacts/:id", (req, res) => {
  if (req.query.purge === "1") store.purgeContact(owner(req), req.params.id);
  else store.bin(owner(req), req.params.id);
  res.status(204).end();
});
app.post("/api/contacts/:id/restore", (req, res) => {
  res.json(store.restore(owner(req), req.params.id));
});

app.get("/api/groups", async (req, res) => {
  res.json(await withOwners(owner(req), store.groups(owner(req))));
});
app.post("/api/groups", (req, res) => {
  res.status(201).json(store.createGroup(owner(req), req.body));
});
app.patch("/api/groups/:id", (req, res) => {
  res.json(store.updateGroup(owner(req), req.params.id, req.body));
});
app.delete("/api/groups/:id", (req, res) => {
  store.deleteGroup(owner(req), req.params.id);
  res.status(204).end();
});

// Sharing a group, and with it every contact in it. The owner names someone by their exact
// username or email address; Heimdall says who that is (never a search), and the group keeps
// their id.
app.get("/api/groups/:id/shares", async (req, res) => {
  res.json(await named(store.shares(owner(req), req.params.id)));
});
app.post("/api/groups/:id/shares", async (req, res) => {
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
    person = await findUser(q, "vinr");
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
app.put("/api/groups/:id/shares/:person", async (req, res) => {
  const { permission } = (req.body ?? {}) as { permission?: unknown };
  if (!store.shares(owner(req), req.params.id).some((s) => s.username === req.params.person)) {
    return void res
      .status(404)
      .json({ error: "The group isn't shared with them", code: "not-found" } satisfies ApiError);
  }
  res.json(await named(store.putShare(owner(req), req.params.id, req.params.person, permission)));
});
// "me" takes a group shared with the user, and its contacts, off their list.
app.delete("/api/groups/:id/shares/:person", (req, res) => {
  const person = req.params.person === "me" ? owner(req) : req.params.person;
  store.removeShare(owner(req), req.params.id, person);
  res.status(204).end();
});

app.get("/api/settings", (req, res) => {
  res.json(store.settings(owner(req)));
});
app.put("/api/settings", (req, res) => {
  res.json(store.putSettings(owner(req), req.body));
});

// Your data: every contact, the groups and the settings as one JSON file, and that file imported
// back in their place.
app.use(
  dataRoutes({
    module: "vinr",
    owner: (req) => auth.user(req).id,
    exportData: (id) => data.exportData(id),
    importData: (id, file, preview) => data.importData(id, file, preview),
  }),
);
// Contacts read from a vCard file by the page, added to those here (matching ones filled in).
app.post("/api/import", (req, res) => {
  res.json(store.importAll(owner(req), req.body));
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "No such API" } satisfies ApiError);
});

// Errors as JSON. StoreError is a refused request; express.json's own errors carry a status.
// Anything else is a bug: logged, and answered without details.
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof StoreError) {
    const body: ApiError = { error: err.message, code: err.code };
    if (err.contact) body.contact = err.contact;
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
  console.log(`Vinr listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
