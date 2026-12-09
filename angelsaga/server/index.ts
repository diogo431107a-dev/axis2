// Starts Angel Saga's API with the settings from the environment (see the README's Configuration).
import { watchDeletedUsers } from "@axis2/heimdall2-client/server";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4002);

const db = openDatabase();
const { app, heroes } = createApp({ db });

// Users deleted in Heimdall 2 are forgotten here too: now, and every hour. Their games go, and
// their heroes stay in the Hall of Fame with no owner, apart from one in play that hadn't beaten
// the first boss.
watchDeletedUsers({
  lastSeq: () => heroes.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const forgotten = heroes.forgetOwners(ids, seq);
    for (const { owner, kept, deleted } of forgotten) {
      const parts = [];
      if (kept.length > 0) parts.push(`${kept.join(", ")} stay in the Hall of Fame`);
      if (deleted.length > 0) parts.push(`${deleted.join(", ")} was deleted, not past the first boss`);
      console.log(`Forgot user ${owner}, deleted in Heimdall 2: ${parts.join("; ")}`);
    }
    // VACUUM gives the space back to the disk.
    if (forgotten.length > 0) db.exec("VACUUM");
  },
});

// Express 5 hands a failure to listen (e.g. the port is taken) to this callback. Exiting with an
// error lets systemd see it (Restart=on-failure) instead of a quiet, successful exit.
const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not listen on ${HOST}:${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Angel Saga listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
}
