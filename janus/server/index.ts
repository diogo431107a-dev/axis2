import express, { type ErrorRequestHandler } from "express";
import { findUser, heimdallAuth, userNames, watchDeletedUsers } from "@axis2/heimdall-client/server";
import { dataFileName, dataRoutes, sendDataFileError, sendDownload } from "@axis2/data-exchange/server";
import {
  LIMITS,
  USER_HEADER,
  type ApiError,
  type Person,
  type Share,
  type ShareResult,
  type Vault,
} from "../shared/protocol.ts";
import { readKeepassCsv, toKeepassCsv } from "./csv.ts";
import { createDataExchange } from "./data.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { KeyError, loadKey } from "./keys.ts";
import { createSealer } from "./seal.ts";
import { KeyMismatchError, VaultError, createVault, type VaultStore } from "./vault.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4007);

const db = openDatabase(DB_FILE);
console.log(`Vault database: ${DB_FILE}`);

// Refuses to start if the key is missing, or isn't the one the database was made with. Those are
// problems with the installation, not bugs: one line in the journal says what to do.
function openVault(): { vault: VaultStore; data: ReturnType<typeof createDataExchange> } {
  try {
    const sealer = createSealer(loadKey());
    return { vault: createVault(db, sealer), data: createDataExchange(db, sealer) };
  } catch (err) {
    if (!(err instanceof KeyError || err instanceof KeyMismatchError)) throw err;
    console.error(`Janus can't start: ${err.message}`);
    process.exit(1);
  }
}
const { vault, data } = openVault();

// The vaults of users deleted from Heimdall go for good: checked now and every hour. The last
// deletion seen is saved with the vaults, so each one is handled once. VACUUM gives the space
// back to the disk.
const deletedUsers = watchDeletedUsers({
  lastSeq: () => vault.lastDeletedSeq(),
  onDeleted(ids, seq) {
    const removed = vault.forgetOwners(ids, seq);
    for (const { owner, entries, groups } of removed) {
      console.log(`Deleted ${entries} entries and ${groups} groups of ${owner}, deleted from Heimdall`);
    }
    if (removed.length > 0) db.exec("VACUUM");
  },
});

// Entries in the recycle bin go for good after 30 days: checked now and once a day.
function purge() {
  const purged = vault.purge();
  if (purged > 0) console.log(`Purged ${purged} entries from the recycle bin`);
}
purge();
setInterval(purge, 24 * 60 * 60_000).unref();

const auth = heimdallAuth({ module: "janus" });
const app = express();
app.disable("x-powered-by");

// Liveness check for the installer and monitoring. Every module answers it.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

app.use("/api", auth.sameOriginWrites, auth.requireUser, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  // A page names the user (their Heimdall id) whose vault it shows. If someone else has signed in since (in another
  // tab), its changes must not land in their vault: 409 makes it reload as the new user.
  const expected = req.get(USER_HEADER);
  if (expected !== undefined && expected !== auth.user(req).id) {
    return void res.status(409).json({ error: "Someone else is signed in now", code: "other-user" } satisfies ApiError);
  }
  next();
});
// Bodies are read only once the user is known: anyone could send large ones otherwise.
// A data file holds a whole vault, attachments included; anything else is at most one entry and its
// attachments. The limits on attachments (LIMITS) are set so that both fit.
app.use(["/api/data", "/api/data.csv"], express.json({ limit: "64mb" }));
app.use("/api", express.json({ limit: "10mb" }));

const owner = (req: express.Request) => auth.user(req).id;

// The signed-in user
app.get("/api/me", auth.me);

/**
 * The current names of these Heimdall ids. When Heimdall can't be asked, nobody's names: the page
 * then says "someone" rather than failing to show the vault.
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
  const names = await people(shares.map((s) => s.id));
  return shares.map((s) => ({ ...s, person: names.get(s.id) ?? null }));
}

// Groups and entries without their secrets, as the page loads them: the user's own, and those
// shared with them, with their owners' names.
app.get("/api/vault", async (req, res) => {
  const { groups, entries } = vault.load(owner(req));
  const others = groups.filter((g) => g.role !== "owner");
  const names = others.length > 0 ? await people(others.map((g) => g.owner)) : new Map<string, Person>();
  res.json({
    groups: groups.map((g) => (g.role === "owner" ? g : { ...g, ownerPerson: names.get(g.owner) ?? null })),
    entries,
  } satisfies Vault);
});

app.post("/api/groups", (req, res) => {
  res.status(201).json(vault.createGroup(owner(req), req.body));
});
app.patch("/api/groups/:id", (req, res) => {
  res.json(vault.updateGroup(owner(req), req.params.id, req.body));
});
app.delete("/api/groups/:id", (req, res) => {
  vault.deleteGroup(owner(req), req.params.id);
  res.status(204).end();
});

// Sharing a group, and with it everything in it. The owner names someone by their exact username
// or email address; Heimdall says who that is (never a search), and the group keeps their id.
app.get("/api/groups/:id/shares", async (req, res) => {
  res.json(await named(vault.shares(owner(req), req.params.id)));
});
app.post("/api/groups/:id/shares", async (req, res) => {
  const body = (req.body ?? {}) as { q?: unknown; permission?: unknown };
  const q = typeof body.q === "string" ? body.q.trim() : "";
  if (!q || q.length > 320) {
    return void res
      .status(400)
      .json({ error: "Type a username or an email address", code: "invalid" } satisfies ApiError);
  }
  vault.shares(owner(req), req.params.id); // only the owner gets as far as asking Heimdall
  let person;
  try {
    person = await findUser(q, "janus");
  } catch (err) {
    console.error("Could not ask Heimdall who to share with:", err instanceof Error ? err.message : err);
    return void res
      .status(503)
      .json({ error: "Heimdall can't be asked right now. Try again in a moment." } satisfies ApiError);
  }
  if (!person) {
    return void res
      .status(404)
      .json({ error: "No user by that name or address.", code: "not-found" } satisfies ApiError);
  }
  const shares = vault.putShare(owner(req), req.params.id, person.id, body.permission);
  res.json({ shares: await named(shares), added: person } satisfies ShareResult);
});
app.put("/api/groups/:id/shares/:person", async (req, res) => {
  const { permission } = (req.body ?? {}) as { permission?: unknown };
  if (!vault.shares(owner(req), req.params.id).some((s) => s.id === req.params.person)) {
    return void res
      .status(404)
      .json({ error: "The group isn't shared with them", code: "not-found" } satisfies ApiError);
  }
  res.json(await named(vault.putShare(owner(req), req.params.id, req.params.person, permission)));
});
// "me" takes a group shared with the user off their list.
app.delete("/api/groups/:id/shares/:person", (req, res) => {
  const person = req.params.person === "me" ? owner(req) : req.params.person;
  vault.removeShare(owner(req), req.params.id, person);
  res.status(204).end();
});

app.get("/api/security", async (req, res) => {
  res.json(await vault.security(owner(req)));
});

app.post("/api/entries", (req, res) => {
  res.status(201).json(vault.createEntry(owner(req), req.body));
});
app.get("/api/entries/:id", (req, res) => {
  res.json(vault.getEntry(owner(req), req.params.id));
});
app.patch("/api/entries/:id", (req, res) => {
  res.json(vault.updateEntry(owner(req), req.params.id, req.body));
});
// To the recycle bin; with ?purge=1, out of it for good.
app.delete("/api/entries/:id", (req, res) => {
  if (req.query.purge === "1") {
    vault.purgeEntry(owner(req), req.params.id);
    return void res.status(204).end();
  }
  res.json(vault.deleteEntry(owner(req), req.params.id));
});
app.post("/api/entries/:id/restore", (req, res) => {
  res.json(vault.restoreEntry(owner(req), req.params.id));
});
app.post("/api/entries/:id/copy", (req, res) => {
  res.status(201).json(vault.copyEntry(owner(req), req.params.id, req.body));
});
app.get("/api/entries/:id/totp", async (req, res) => {
  res.json(await vault.totpCode(owner(req), req.params.id));
});
app.get("/api/entries/:id/totp/uri", (req, res) => {
  res.json({ uri: vault.totpUri(owner(req), req.params.id) });
});
// An attached file. Always a download: nothing a user attached ever opens as a page of Janus's.
app.get("/api/entries/:id/attachments/:fileId", (req, res) => {
  const { name, bytes } = vault.attachment(owner(req), req.params.id, req.params.fileId);
  res.attachment(name).type("application/octet-stream").set("X-Content-Type-Options", "nosniff").send(bytes);
});

// Your data: the whole vault in plain text as one JSON file, and that file imported back in its
// place.
app.use(
  dataRoutes({
    module: "janus",
    owner: (req) => auth.user(req).id,
    exportData: (id) => data.exportData(id),
    importData: (id, file, preview) => data.importData(id, file, preview),
  }),
);
// KeePassXC's CSV: the vault as KeePassXC writes it, and such a file's entries added (nothing
// changed or deleted). The CSV comes as JSON { csv }, as every write here does.
app.get("/api/data.csv", (req, res) => {
  const csv = toKeepassCsv(data.exportData(owner(req), { attachments: false }));
  sendDownload(res, dataFileName("janus", "csv"), "text/csv; charset=utf-8", csv);
});
app.post("/api/data.csv", (req, res) => {
  const csv = (req.body as { csv?: unknown } | undefined)?.csv;
  if (typeof csv !== "string") return void res.status(400).json({ error: "Send the CSV as { csv }", code: "invalid" });
  try {
    res.json(data.addEntries(owner(req), readKeepassCsv(csv, LIMITS.importEntries), req.query.preview === "1"));
  } catch (err) {
    if (!sendDataFileError(res, err)) throw err;
  }
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "No such API" } satisfies ApiError);
});

// Errors as JSON. VaultError is a refused request; express.json's own errors carry a status.
// Anything else is a bug: logged, and answered without details.
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof VaultError) {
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
