import express, { type ErrorRequestHandler } from "express";
import { heimdallAuth, watchDeletedUsers } from "@axis2/heimdall-client/server";
import { dataFileName, dataRoutes, sendDataFileError, sendDownload } from "@axis2/data-exchange/server";
import { LIMITS, USER_HEADER, type ApiError } from "../shared/protocol.ts";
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

// A data file holds a whole vault, attachments included; anything else is at most one entry and its
// attachments. The limits on attachments (LIMITS) are set so that both fit.
app.use(["/api/data", "/api/data.csv"], express.json({ limit: "64mb" }));
app.use(express.json({ limit: "10mb" }));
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

const owner = (req: express.Request) => auth.user(req).id;

// The signed-in user
app.get("/api/me", auth.me);

// Groups and entries without their secrets, as the page loads them
app.get("/api/vault", (req, res) => {
  res.json(vault.load(owner(req)));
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
