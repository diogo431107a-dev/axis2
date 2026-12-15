// Starts Hermod's API and its sender with the settings from the environment (see the README's
// Configuration).
import { userEmail, watchDeletedUsers } from "@axis2/heimdall-client/server";
import { createApp } from "./app.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { mailerFromEnv } from "./mail.ts";
import { startSender } from "./sender.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4017);

const db = openDatabase();
console.log(`Letters database: ${DB_FILE}`);
const { app, letters } = createApp({ db });

// The letters of users deleted in Heimdall go for good: now, and every hour. VACUUM gives the
// space back to the disk.
watchDeletedUsers({
  lastSeq: () => letters.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const removed = letters.forgetOwners(ids, seq);
    for (const { owner, rows } of removed) console.log(`Deleted ${rows} letters of user ${owner}, deleted in Heimdall`);
    if (removed.length > 0) db.exec("VACUUM");
  },
});

// Letters whose day has come go out now, and then every minute.
const sender = startSender({
  letters,
  mailer: mailerFromEnv(),
  findRecipient: (owner) => userEmail(owner),
  publicUrl: process.env.PUBLIC_URL,
});

// Express 5 hands a failure to listen (e.g. the port is taken) to this callback. Exiting with an
// error lets systemd see it (Restart=on-failure) instead of a quiet, successful exit.
const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not listen on ${HOST}:${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Hermod listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  // A letter being sent is finished first, so it isn't sent again after the restart.
  process.on(signal, () => {
    void sender.stop().then(() =>
      server.close(() => {
        db.close();
        process.exit(0);
      }),
    );
  });
}
