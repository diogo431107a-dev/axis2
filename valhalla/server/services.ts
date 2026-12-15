// Everything the routes use, made once as the server starts. Each router (routes/) is handed this
// and nothing else, so a new area of the API is a new router plus, at most, a line here.
//
// An optional feature (pictures, reading aloud) starts itself in its own feature.ts and is null
// here when the server has no key for it.
import type { Request } from "express";
import { heimdallAuth } from "@axis2/heimdall-client/server";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createBusy } from "./busy.ts";
import { createChats } from "./chat/chats.ts";
import { readOnItsApi, runMemoryFor } from "./chat/write.ts";
import { id as checkId } from "./check.ts";
import { createCompanions } from "./companions.ts";
import { config } from "./config.ts";
import { STATE_DIR } from "./db.ts";
import { createLikes } from "./likes.ts";
import { createScheduler } from "./memory/scheduler.ts";
import { createMemoryService } from "./memory/service.ts";
import { createMemory } from "./memory/store.ts";
import { startPictures } from "./pictures/feature.ts";
import { createPictures, knownFiles } from "./pictures/store.ts";
import { createPins, pinsOf } from "./pins.ts";
import { createQuiet } from "./quiet.ts";
import type { Remembered } from "./scene/context.ts";
import { createScenes, momentRequest } from "./scene/sheet.ts";
import { startSpeech } from "./speech/feature.ts";
import { createTones } from "./tone/store.ts";
import type { Companion, Message } from "../shared/protocol.ts";
import { closeCutShortRuns, removeGoneUsers } from "./startup.ts";
import { needScenes } from "./companions.ts";

export function createServices(db: DatabaseSync) {
  closeCutShortRuns(db);

  const memory = createMemory(db, config.memory);
  const memoryService = createMemoryService(db, memory, config.memory);
  const scheduler = createScheduler({
    db,
    memory,
    limits: config.memory,
    run: runMemoryFor,
    maxIterations: config.memoryIterations,
    idleMinutes: config.idleMinutes,
    cleanup: config.cleanup,
    partTokens: config.windowTokens,
  });
  scheduler.start();

  // Until 2026-12-15 Valhalla kept daily copies of its database here, on the same disk. Axis 2's
  // nightly backup (deploy/backup/) keeps it now, off the server too, so the old copies go.
  rmSync(join(STATE_DIR, "backups"), { recursive: true, force: true });

  const pictures = startPictures(db);
  // A deleted user's pictures go with their companions; their files go right after.
  // What else keeps something of a user's outside the database (the Your data zip) is told too.
  const forgetters: ((ids: readonly string[]) => void)[] = [];
  const stopDeletedUsers = removeGoneUsers(
    db,
    () => {
      const swept = pictures.files.sweep(knownFiles(db));
      if (swept > 0) console.log(`Deleted ${swept} picture file(s) of deleted users`);
    },
    (ids) => {
      for (const forget of forgetters) forget(ids);
    },
  );
  const speech = startSpeech(db);

  const auth = heimdallAuth({ module: "valhalla" });

  /** The signed-in person's own companions and chats. Made per request: they hold no state. */
  function ownedBy(req: Request) {
    // Everything belongs to the Heimdall id, which never changes.
    const { id: owner } = auth.user(req);
    const companions = createCompanions(db, owner, config.defaults);
    const chats = createChats(db, owner, companions, config.swipeAsk);
    return {
      owner,
      companions,
      chats,
      pictures: createPictures(db, owner),
      pins: createPins(db, owner, chats),
      likes: createLikes(db, chats),
      quiet: createQuiet(db, companions),
    };
  }

  /** What a companion remembers, as the scene reading takes it. */
  const remembered = (companionId: string): Remembered => ({
    files: memory.files(companionId),
    pins: pinsOf(db, companionId),
  });

  /** What is asked about the moment at the end of `path`. Only a companion with memory has a scene. */
  const moment = (companion: Companion, path: readonly Message[]) =>
    momentRequest(needScenes(companion), remembered(companion.id), path, config.scene.tokens);

  /** The signed-in person's companion named by `:id` in the path. */
  const companionOf = (req: Request) => ownedBy(req).companions.get(checkId(req.params.id));

  return {
    db,
    auth,
    /** One reply at a time per chat. */
    busy: createBusy(),
    memory,
    memoryService,
    scheduler,
    pictureFiles: pictures.files,
    painter: pictures.painter,
    checkpoints: pictures.checkpoints,
    speechFiles: speech.files,
    speech: speech.speech,
    /** Moments worked out for pictures, kept. */
    scenes: createScenes({ db, read: readOnItsApi }),
    /** How each line of a reply is said aloud, kept. */
    tones: createTones({ db, read: readOnItsApi }),
    remembered,
    moment,
    /** Also forgets these users' things kept outside the database, when they are deleted. */
    onUsersDeleted: (forget: (ids: readonly string[]) => void) => void forgetters.push(forget),
    ownedBy,
    companionOf,
    /** Stops the timers, so the process can end. */
    stop() {
      stopDeletedUsers();
      scheduler.stop();
    },
  };
}

export type Services = ReturnType<typeof createServices>;
