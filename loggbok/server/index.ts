// Starts Loggbok's API with the settings from the environment (see the README's Configuration).
import { watchDeletedUsers } from "@axis2/heimdall2-client/server";
import { createApp } from "./app.ts";
import { DB_FILE, openDatabase } from "./db.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4003);

const db = openDatabase();
console.log(`Notes database: ${DB_FILE}`);
const { app, notes } = createApp({ db });

// The notes of users deleted in Heimdall 2 go for good: now, and every hour. VACUUM gives the
// space back to the disk.
watchDeletedUsers({
  lastSeq: () => notes.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const removed = notes.forgetOwners(ids, seq);
    for (const { owner, rows } of removed) console.log(`Deleted ${rows} notes of user ${owner}, deleted in Heimdall 2`);
    if (removed.length > 0) db.exec("VACUUM");
  },
});

// Express 5 hands a failure to listen (e.g. the port is taken) to this callback. Exiting with an
// error lets systemd see it (Restart=on-failure) instead of a quiet, successful exit.
const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not listen on ${HOST}:${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Loggbok listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
}
