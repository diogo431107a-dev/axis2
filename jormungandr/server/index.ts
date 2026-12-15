// Starts Jörmungandr's API with the settings from the environment (see the README's
// Configuration). On the server it starts on demand and stops itself when idle (see idle.ts).
import { createServer } from "node:http";
import { watchDeletedUsers } from "@axis2/heimdall-client/server";
import { createApp } from "./app.ts";
import { createCivitai, loadCivitaiKey } from "./civitai.ts";
import { ART_DIR, DB_FILE, TAKES_DIR, openDatabase } from "./db.ts";
import { listenTarget, stopWhenIdle } from "./idle.ts";
import { STARTER_CARDS } from "./starter.ts";
import { createStore } from "./store.ts";
import { createStudio } from "./studio.ts";

const db = openDatabase();
console.log(`Database: ${DB_FILE}`);
const store = createStore(db, ART_DIR);
const seeded = store.seedIfEmpty(STARTER_CARDS);
if (seeded) console.log(`Wrote the ${seeded} starter cards`);

// The card studio makes pictures on CivitAI when there is a key; without one it still edits cards
// and prompts. Pictures the last run stopped in the middle of are picked up again.
const key = loadCivitaiKey();
const studio = createStudio({ db, store, takesFolder: TAKES_DIR, civitai: key ? createCivitai({ token: key }) : null });
console.log(key ? "The studio makes pictures on CivitAI" : "No CivitAI key: the studio makes no pictures");
const resumed = studio.resume();
if (resumed) console.log(`Picking up ${resumed} pictures the last run left unfinished`);

// The games of users deleted in Heimdall go for good: now, and every hour while it runs. A
// sleeping Jörmungandr catches up when it wakes (axis2-jormungandr.timer wakes it daily).
const deleted = watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted: (ids, seq) => {
    const n = store.forgetOwners(ids, seq);
    if (n > 0) {
      console.log(`Deleted the games of ${n} users deleted in Heimdall`);
      db.exec("VACUUM");
    }
  },
});

const server = createServer(createApp({ store, studio }));
const target = listenTarget();

function stop(code: number) {
  deleted.stop();
  server.close(() => {
    db.close();
    process.exit(code);
  });
  server.closeIdleConnections();
}

server.on("error", (err) => {
  // Exiting with an error lets systemd see it (Restart=on-failure) instead of a quiet exit.
  console.error(`Could not listen: ${err.message}`);
  process.exit(1);
});
server.listen(target, () => {
  console.log(
    "fd" in target ? "Jörmungandr started by a visit" : `Jörmungandr listening on http://${target.host}:${target.port}`,
  );
});

const idleMinutes = Number(process.env.IDLE_MINUTES ?? 0);
if ("fd" in target && idleMinutes > 0) {
  stopWhenIdle(server, {
    idleMs: idleMinutes * 60_000,
    // Not while the studio waits for CivitAI: the picture would be lost until the next start.
    busy: studio.busy,
    onIdle: () => {
      console.log(`No visits for ${idleMinutes} minutes: stopping until the next one`);
      deleted.stop();
      db.close();
      // A clean exit: systemd leaves the service stopped (Restart=on-failure) and keeps listening.
      process.exit(0);
    },
  });
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop(0));
