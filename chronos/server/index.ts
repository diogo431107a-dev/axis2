import express, { type ErrorRequestHandler } from "express";
import { findUser, heimdallAuth, userEmail, userNames, watchDeletedUsers } from "@axis2/heimdall-client/server";
import { dataRoutes } from "@axis2/data-exchange/server";
import {
  USER_HEADER,
  type ApiError,
  type Calendar,
  type Person,
  type Share,
  type ShareResult,
} from "../shared/protocol.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { createDataExchange } from "./data.ts";
import { mailerFromEnv } from "./mail.ts";
import { createPush } from "./push.ts";
import { StoreError, createStore } from "./store.ts";
import { createSummaries, startSummarySender } from "./summary.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4005);

const db = openDatabase(DB_FILE);
console.log(`Calendars database: ${DB_FILE}`);
const store = createStore(db);
const data = createDataExchange(db);
// Push notifications: the VAPID contact is Chronos's own address (install.sh sets PUBLIC_URL).
const publicUrl = process.env.PUBLIC_URL ?? "";
const push = createPush(db, { subject: publicUrl.startsWith("https://") ? publicUrl : "https://localhost" });
const pushTimer = push.start();

// The calendars of users deleted in Heimdall go for good: now, and every hour. VACUUM gives the
// space back to the disk.
watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const removed = store.forgetOwners(ids, seq);
    for (const { owner, events } of removed) {
      console.log(`Deleted the calendars (${events} events) of user ${owner}, deleted in Heimdall`);
    }
    if (removed.length > 0) db.exec("VACUUM");
  },
});

// The daily email of those who turned it on: whoever's time has come gets theirs now, and then
// every minute.
const summaries = startSummarySender({
  summaries: createSummaries(db),
  mailer: mailerFromEnv(),
  findRecipient: (id) => userEmail(id),
  publicUrl: process.env.PUBLIC_URL,
});

const auth = heimdallAuth({ module: "chronos" });
const app = express();
app.disable("x-powered-by");

// Liveness check for the installer and monitoring. Every module answers it.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

app.use("/api", auth.sameOriginWrites, auth.requireUser, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // A page names the user whose calendars it shows. If someone else has signed in since (in
  // another tab), its changes must not land in their calendars: 409 makes it reload as the new user.
  const expected = req.get(USER_HEADER);
  if (expected !== undefined && expected !== auth.user(req).id) {
    return void res.status(409).json({ error: "Someone else is signed in now", code: "other-user" } satisfies ApiError);
  }
  next();
});
// Bodies are read only once the user is known. An .ics import or a data file sends a whole file; anything
// else is at most one event (a 20,000-character description and a few short fields).
app.use(["/api/import", "/api/data"], express.json({ limit: "64mb" }));
app.use(express.json({ limit: "1mb" }));

/** Heimdall's id for whoever is signed in. */
const owner = (req: express.Request) => auth.user(req).id;

// The signed-in user: name, plan and where to manage their account.
app.get("/api/me", auth.me);

/**
 * The current names of these Heimdall ids. When Heimdall can't be asked, nobody's names: the
 * page then says "someone" rather than failing to show the calendars.
 */
async function people(ids: Iterable<string>): Promise<Map<string, Person>> {
  try {
    return await userNames(ids);
  } catch (err) {
    console.error("Could not ask Heimdall for names:", err instanceof Error ? err.message : err);
    return new Map();
  }
}

/** Shares with the current names of the people in them. */
async function named(shares: Share[]): Promise<Share[]> {
  const names = await people(shares.map((s) => s.username));
  return shares.map((s) => ({ ...s, person: names.get(s.username) ?? null }));
}

/** Calendars with the names of their owners (when shared with the user) and of the people they're shared with. */
async function withNames(user: string, calendars: Calendar[]): Promise<Calendar[]> {
  const ids = new Set<string>();
  for (const c of calendars) {
    if (c.owner !== user) ids.add(c.owner);
    for (const s of c.shares ?? []) ids.add(s.username);
  }
  if (ids.size === 0) return calendars;
  const names = await people(ids);
  return calendars.map((c) => ({
    ...c,
    ...(c.owner !== user && { ownerPerson: names.get(c.owner) ?? null }),
    ...(c.shares && { shares: c.shares.map((s) => ({ ...s, person: names.get(s.username) ?? null })) }),
  }));
}

app.get("/api/calendars", async (req, res) => {
  res.json(await withNames(owner(req), store.calendars(owner(req))));
});
app.post("/api/calendars", (req, res) => {
  res.status(201).json(store.createCalendar(owner(req), req.body));
});
app.patch("/api/calendars/:id", (req, res) => {
  res.json(store.updateCalendar(owner(req), req.params.id, req.body));
});
app.delete("/api/calendars/:id", (req, res) => {
  store.deleteCalendar(owner(req), req.params.id);
  res.status(204).end();
});
app.get("/api/calendars/:id/events", (req, res) => {
  res.json(store.calendarEvents(owner(req), req.params.id));
});
// Sharing. The owner names someone by their exact username or email address; Heimdall says who
// that is (never a search), and the calendar keeps their id.
app.get("/api/calendars/:id/shares", async (req, res) => {
  res.json(await named(store.shares(owner(req), req.params.id)));
});
app.post("/api/calendars/:id/shares", async (req, res) => {
  const body = (req.body ?? {}) as { q?: unknown; permission?: unknown };
  const q = typeof body.q === "string" ? body.q.trim() : "";
  if (!q || q.length > 320) {
    return void res.status(400).json({ error: "Type a username or an email address", code: "invalid" });
  }
  store.shares(owner(req), req.params.id); // only the owner gets as far as asking Heimdall
  let person;
  try {
    person = await findUser(q, "chronos");
  } catch (err) {
    console.error("Could not ask Heimdall who to share with:", err instanceof Error ? err.message : err);
    return void res.status(503).json({ error: "Heimdall can't be asked right now. Try again in a moment." });
  }
  if (!person) return void res.status(404).json({ error: "No user by that name or address.", code: "not-found" });
  const shares = store.putShare(owner(req), req.params.id, person.id, body.permission);
  res.json({ shares: await named(shares), added: person } satisfies ShareResult);
});
app.put("/api/calendars/:id/shares/:person", async (req, res) => {
  const body = (req.body ?? {}) as { permission?: unknown };
  const id = req.params.id;
  if (!store.shares(owner(req), id).some((s) => s.username === req.params.person)) {
    return void res.status(404).json({ error: "The calendar isn't shared with them", code: "not-found" });
  }
  res.json(await named(store.putShare(owner(req), id, req.params.person, body.permission)));
});
// "me" takes a calendar shared with the user off their list.
app.delete("/api/calendars/:id/shares/:person", (req, res) => {
  const person = req.params.person === "me" ? owner(req) : req.params.person;
  store.removeShare(owner(req), req.params.id, person);
  res.status(204).end();
});

app.get("/api/events", (req, res) => {
  res.json(store.events(owner(req), req.query));
});
app.post("/api/events", (req, res) => {
  res.status(201).json(store.createEvent(owner(req), req.body));
});
app.get("/api/events/:id", (req, res) => {
  res.json(store.event(owner(req), req.params.id));
});
app.put("/api/events/:id", (req, res) => {
  res.json(store.putEvent(owner(req), req.params.id, req.body));
});
app.delete("/api/events/:id", (req, res) => {
  store.deleteEvent(owner(req), req.params.id);
  res.status(204).end();
});

app.get("/api/settings", (req, res) => {
  res.json(store.settings(owner(req)));
});
app.put("/api/settings", (req, res) => {
  res.json(store.putSettings(owner(req), req.body));
});

// Push notifications: Chronos's public key for the browser, and the devices they go to.
app.get("/api/push/key", (_req, res) => {
  res.json({ publicKey: push.publicKey });
});
app.get("/api/push/subscriptions", (req, res) => {
  res.json(push.devices(owner(req)));
});
app.post("/api/push/subscriptions", (req, res) => {
  res.status(201).json(push.addDevice(owner(req), req.body));
});
app.delete("/api/push/subscriptions/:id", (req, res) => {
  push.removeDevice(owner(req), req.params.id);
  res.status(204).end();
});
app.post("/api/push/test", async (req, res) => {
  res.json(await push.test(owner(req)));
});

app.post("/api/import", (req, res) => {
  res.json(store.importEvents(owner(req), req.body));
});
// Your data: every calendar with its events, and the settings, as one JSON file, and that file
// imported back in their place.
app.use(
  dataRoutes({
    module: "chronos",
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
    if (err.event) body.event = err.event;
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
  console.log(`Chronos listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  // An email being sent is finished first, so it isn't sent again after the restart.
  process.on(signal, () => {
    pushTimer.stop();
    void summaries.stop().then(() =>
      server.close(() => {
        db.close();
        process.exit(0);
      }),
    );
  });
}
