// Jörmungandr's API, built as an Express app so tests can run it against a stand-in Heimdall.
// index.ts starts it with the settings from the environment.
import express, { type Request, type Response } from "express";
import { dataRoutes } from "@axis2/data-exchange/server";
import { heimdallAuth, type HeimdallOptions } from "@axis2/heimdall-client/server";
import { GameError, readGame } from "../shared/save.ts";
import { checkUpload } from "./image-size.ts";
import { StoreError, type Store } from "./store.ts";
import { studioRoutes } from "./studio-routes.ts";
import type { Studio } from "./studio.ts";

export interface AppOptions {
  store: Store;
  /** The card studio, for admins. */
  studio: Studio;
  /** Overrides for the Heimdall client, e.g. a stand-in's address in tests. */
  heimdall?: HeimdallOptions;
}

/** A picture sent as base64 in JSON is about a third larger than the picture. */
const ART_BODY = "30mb";

export function createApp({ store, studio, heimdall }: AppOptions): express.Express {
  const auth = heimdallAuth({ module: "jormungandr", ...heimdall });
  const app = express();
  app.disable("x-powered-by");

  // Liveness check for the installer and monitoring. Every module answers it.
  app.get("/healthz", (_req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store").send("ok");
  });

  // ---- The API: everything needs a Heimdall session on a plan that includes Jörmungandr ------

  app.use("/api", auth.sameOriginWrites, auth.requireUser, (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  // Bodies are read only once the user is known. A picture is the largest thing sent.
  app.use("/api/art", express.json({ limit: ART_BODY }));
  app.use("/api/data", express.json({ limit: "8mb" }));
  app.use("/api/studio/uploads", express.json({ limit: ART_BODY }));
  app.use("/api/studio/set", express.json({ limit: "8mb" }));
  app.use("/api", express.json({ limit: "2mb" }));

  /** Heimdall's id for whoever is signed in. Never shown. */
  const owner = (req: Request) => auth.user(req).id;

  /**
   * Admins look after the cards and their pictures. Heimdall says who is one: the server asks it
   * on every request (/whoami), so the page can't claim it.
   */
  const isAdmin = (req: Request) => auth.user(req).tier === "admin";

  /** Answers a StoreError with its status and message; anything else is a real failure. */
  function answer(res: Response, work: () => void) {
    try {
      work();
    } catch (err) {
      if (!(err instanceof StoreError)) throw err;
      res.status(err.status).json({ error: err.message });
    }
  }

  // Who is signed in: their name, plan and where to manage their account, and whether they may
  // change the cards' pictures.
  app.get("/api/me", (req, res) => {
    res.json({ ...auth.user(req), accountUrl: auth.publicUrl, admin: isAdmin(req) });
  });

  // ---- Cards ---------------------------------------------------------------------------------

  // Every card, retired ones too (players may still own them), with its pictures' addresses, and
  // the cards' version, which goes up with every change.
  app.get("/api/cards", (_req, res) => {
    res.json(store.listCards());
  });

  // A card's picture. Its address carries a hash of the picture, so a browser may keep it for good:
  // a new picture gets a new address.
  app.get("/api/art/:card/:stage", (req, res) => {
    const art = store.artOf(req.params.card, Number(req.params.stage));
    if (!art) return void res.status(404).json({ error: "No such picture" });
    if (req.query.v === art.hash) res.set("Cache-Control", "private, max-age=31536000, immutable");
    res.type(art.type).sendFile(art.path, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: "No such picture" });
    });
  });

  // An admin gives a card's stage a picture: { image: base64 of a JPEG, PNG or WebP } in
  // the proportions of 832 × 1216.
  app.put("/api/art/:card/:stage", (req, res) => {
    if (!isAdmin(req)) return void res.status(403).json({ error: "Only admins change the cards' pictures" });
    const image = (req.body as { image?: unknown } | undefined)?.image;
    if (typeof image !== "string" || !/^[A-Za-z0-9+/=\s]+$/.test(image)) {
      return void res.status(400).json({ error: "Expected { image: base64 of the picture }" });
    }
    answer(res, () => {
      const bytes = Buffer.from(image, "base64");
      checkUpload(bytes);
      const url = store.setArt(req.params.card, Number(req.params.stage), bytes);
      console.log(`User ${owner(req)} gave ${req.params.card} a new picture for stage ${req.params.stage}`);
      res.json({ url });
    });
  });

  // An admin takes a stage's picture away: the card falls back to the stage below, or its drawing.
  app.delete("/api/art/:card/:stage", (req, res) => {
    if (!isAdmin(req)) return void res.status(403).json({ error: "Only admins change the cards' pictures" });
    answer(res, () => {
      if (!store.removeArt(req.params.card, Number(req.params.stage))) {
        return void res.status(404).json({ error: "No such picture" });
      }
      res.status(204).end();
    });
  });

  // ---- The player's game ---------------------------------------------------------------------

  app.get("/api/save", (req, res) => {
    const found = store.load(owner(req));
    if (!found) return void res.status(404).json({ error: "No saved game yet" });
    res.json(found);
  });

  // The whole game, built on the revision the page has. 409 with the newer game when another tab
  // or device saved first, or an import replaced it.
  app.put("/api/save", (req, res) => {
    const { baseRevision, game } = (req.body ?? {}) as { baseRevision?: unknown; game?: unknown };
    if (typeof baseRevision !== "number" || !Number.isInteger(baseRevision) || baseRevision < 0) {
      return void res.status(400).json({ error: "Expected { baseRevision, game }" });
    }
    let checked;
    try {
      checked = readGame(game);
    } catch (err) {
      if (err instanceof GameError) return void res.status(400).json({ error: err.message });
      throw err;
    }
    const result = store.save(owner(req), baseRevision, checked);
    if (result.ok) return void res.json({ revision: result.revision });
    res.status(409).json({ error: "This game was saved from somewhere else", current: result.current });
  });

  // Your data: the player's game as one JSON file, and such a file imported in its place.
  app.use(
    dataRoutes({
      module: "jormungandr",
      owner: (req) => auth.user(req).id,
      exportData: (id) => store.exportData(id),
      importData: (id, file, preview) => store.importData(id, file, preview),
    }),
  );

  // The card studio, for admins.
  app.use("/api/studio", studioRoutes(studio, isAdmin));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  return app;
}
