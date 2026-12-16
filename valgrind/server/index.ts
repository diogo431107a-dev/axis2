// Starts Valgrind's API with the settings from the environment (see the README). On the server it
// starts on demand and stops itself when idle (see idle.ts). It keeps nothing: no database, and so
// nothing to delete when Heimdall deletes a user.
import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { listenTarget, stopWhenIdle } from "./idle.ts";

const server = createServer(createApp());
const target = listenTarget();

function stop(code: number) {
  server.close(() => process.exit(code));
  server.closeIdleConnections();
}

server.on("error", (err) => {
  // Exiting with an error lets systemd see it (Restart=on-failure) instead of a quiet exit.
  console.error(`Could not listen: ${err.message}`);
  process.exit(1);
});
server.listen(target, () => {
  console.log(
    "fd" in target ? "Valgrind started by a visit" : `Valgrind listening on http://${target.host}:${target.port}`,
  );
});

const idleMinutes = Number(process.env.IDLE_MINUTES ?? 0);
if ("fd" in target && idleMinutes > 0) {
  stopWhenIdle(server, {
    idleMs: idleMinutes * 60_000,
    onIdle: () => {
      console.log(`No visits for ${idleMinutes} minutes: stopping until the next one`);
      // A clean exit: systemd leaves the service stopped (Restart=on-failure) and keeps listening.
      process.exit(0);
    },
  });
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop(0));
