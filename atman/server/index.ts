// Starts Atman with the settings from the environment (see the README's Configuration).
import { createServer } from "node:http";
import { watchDeletedUsers } from "@axis2/heimdall2-client/server";
import { createApp } from "./app.ts";
import { openDb, Store } from "./store.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4001);
const PUBLIC_URL = process.env.PUBLIC_URL ?? `http://${HOST}:${PORT}`;

const store = new Store(openDb());
const app = createApp({ store });

const server = createServer((req, res) => {
  app.handle(req, res).catch((err: unknown) => {
    console.error("Request failed:", err);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Internal server error");
  });
});

// Users deleted in Heimdall 2 lose their GTD system here too: now, and every hour.
watchDeletedUsers({
  lastSeq: () => store.lastDeletedSeq(),
  onDeleted: (ids, seq) => store.deleteOwners(ids, seq),
});

server.listen(PORT, HOST, () => {
  console.log(`Atman listening on http://${HOST}:${PORT}, public address ${PUBLIC_URL}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
