// Starts Skalds with the settings from the environment (see the README's Configuration).
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { BASE } from "../shared/protocol.ts";
import { createApp } from "./app.ts";
import { DB_FILE, openDatabase } from "./db.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4020);

// The installer gives the module's address; Skalds is built for its folder, so they must agree.
if (process.env.PUBLIC_URL) {
  const path = new URL(process.env.PUBLIC_URL).pathname.replace(/\/+$/, "");
  if (path !== BASE) {
    console.error(`PUBLIC_URL is ${process.env.PUBLIC_URL}, but Skalds is built for the folder ${BASE}.`);
    process.exit(1);
  }
}

const db = openDatabase();
console.log(`Posts database: ${DB_FILE}`);
const { app, posts } = createApp({ db });

// Accounts deleted in Heimdall: their posts stay, under the name they had; Skalds forgets the id.
watchDeletedUsers({
  lastSeq: () => posts.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const forgotten = posts.forgetAccounts(ids, seq);
    if (forgotten > 0) console.log(`Forgot ${forgotten} author(s) deleted in Heimdall; their posts stay`);
  },
});

// Deleted posts can be brought back for a few minutes, and are gone for good after a day.
const purge = () => {
  const n = posts.purge();
  if (n > 0) console.log(`Deleted ${n} post(s) for good, a day after they were deleted`);
};
purge();
setInterval(purge, 60 * 60_000).unref();

// Express 5 hands a failure to listen (e.g. the port is taken) to this callback. Exiting with an
// error lets systemd see it (Restart=on-failure) instead of a quiet, successful exit.
const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not listen on ${HOST}:${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Skalds listening on http://${HOST}:${PORT}${BASE}/`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
}
