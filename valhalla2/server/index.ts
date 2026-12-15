// Valhalla 2's server: the database, what the routes use (services.ts), the routes (routes/), and
// sign-in through Heimdall 2.
import express from "express";
import { dirname, join } from "node:path";
import { createAttachmentArchives, dataRoutes } from "@axis2/data-exchange/server";
import { keySource } from "./claude/client.ts";
import { grokKeySource } from "./grok/client.ts";
import { openAiKeySource } from "./openai/client.ts";
import { createDataExchange } from "./data.ts";
import { DB_FILE, openDatabase } from "./db.ts";
import { apiNotFound, onError } from "./http/errors.ts";
import { chatRoutes } from "./routes/chats.ts";
import { companionRoutes } from "./routes/companions.ts";
import { memoryRoutes } from "./routes/memory.ts";
import { messageRoutes } from "./routes/messages.ts";
import { metaRoutes } from "./routes/meta.ts";
import { pictureRoutes } from "./routes/pictures.ts";
import { sceneRoutes } from "./routes/scene.ts";
import { toneRoutes } from "./routes/tone.ts";
import { speechRoutes } from "./routes/speech.ts";
import { PICTURES_DIR } from "./pictures/feature.ts";
import { createServices } from "./services.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 4016);

const db = openDatabase(DB_FILE);
console.log(`Everyone's companions, chats and memory: ${DB_FILE}`);
console.log(`Claude API key: ${keySource()}`);
console.log(`xAI API key: ${grokKeySource()}`);
console.log(`OpenAI API key: ${openAiKeySource()}`);

const services = createServices(db);

// Your data: every companion, chat and memory file as one JSON file, and the pictures as a zip
// that is deleted after 48 hours (the read-aloud audio is left out: it can be read again).
const data = createDataExchange(db, services.memory, {
  picturePath: (file) => services.pictureFiles.path(file),
  removePicture: (file) => services.pictureFiles.remove(file),
  removeSpeech: (file) => services.speechFiles.remove(file),
});
const archives = createAttachmentArchives({
  dir: join(dirname(PICTURES_DIR), "exports"),
  module: "valhalla2",
  list: (owner) => data.pictureFiles(owner),
});
services.onUsersDeleted((ids) => archives.forgetOwners(ids));

const app = express();
app.disable("x-powered-by");

// Liveness check, for whatever starts this.
app.get("/healthz", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "no-store").send("ok");
});

// Every API call is someone signed in to Heimdall 2, writing from Valhalla 2's own page.
app.use("/api", services.auth.sameOriginWrites, services.auth.requireUser, (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
// A profile can be long: 60,000 characters plus settings and prompt texts. A Your data file holds
// every chat.
app.use("/api/data", express.json({ limit: "256mb" }));
app.use("/api", express.json({ limit: "1mb" }));
app.use(
  dataRoutes({
    module: "valhalla2",
    owner: (req) => services.auth.user(req).id,
    exportData: (id) => data.exportData(id),
    importData: (id, file, preview) => data.importData(id, file, preview),
    archives,
  }),
);

for (const routes of [
  metaRoutes,
  companionRoutes,
  chatRoutes,
  messageRoutes,
  memoryRoutes,
  sceneRoutes,
  toneRoutes,
  pictureRoutes,
  speechRoutes,
]) {
  app.use("/api", routes(services));
}

app.use("/api", apiNotFound);
app.use(onError);

const server = app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not listen on ${HOST}:${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Listening on http://${HOST}:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    services.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
