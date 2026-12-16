// Starts Runar with the settings from the environment (see the README's Configuration).
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { BASE } from "../shared/protocol.ts";
import { createApp } from "./app.ts";
import { DB_FILE, openDatabase } from "./db.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4021);

// The installer gives the module's address; Runar is built for its folder, so they must agree.
if (process.env.PUBLIC_URL) {
  const path = new URL(process.env.PUBLIC_URL).pathname.replace(/\/+$/, "");
  if (path !== BASE) {
    console.error(`PUBLIC_URL is ${process.env.PUBLIC_URL}, but Runar is built for the folder ${BASE}.`);
    process.exit(1);
  }
}

const db = openDatabase();
console.log(`Wiki database: ${DB_FILE}`);
const { app, wiki } = createApp({ db });

// Accounts deleted in Heimdall: their edits stay, under the name they had; Runar forgets the id.
watchDeletedUsers({
  lastSeq: () => wiki.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const forgotten = wiki.forgetAccounts(ids, seq);
    if (forgotten > 0) console.log(`Forgot ${forgotten} author(s) deleted in Heimdall; their edits stay`);
  },
});

// Pages an admin deleted can be brought back for 30 days, then go for good with their history.
const purge = () => {
  const n = wiki.purge();
  if (n > 0) console.log(`Deleted ${n} page(s) for good, 30 days after they were deleted`);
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
  console.log(`Runar listening on http://${HOST}:${PORT}${BASE}/`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
}
