// Angel Saga's API, built as an Express app so tests can run it against a stand-in Heimdall 2.
// index.ts starts it with the settings from the environment.
import express, { type Request, type Response } from "express";
import type { DatabaseSync } from "node:sqlite";
import { dataRoutes } from "@axis2/data-exchange/server";
import { heimdall2Auth, type Heimdall2Options } from "@axis2/heimdall2-client/server";
import { createDataExchange } from "./data.ts";
import { HeroError, createHeroes, type Hero, type Heroes } from "./heroes.ts";
import { createSaves, parseState, parseSummary } from "./saves.ts";

export interface AppOptions {
  db: DatabaseSync;
  /** Overrides for the Heimdall 2 client, e.g. a stand-in's address in tests. */
  heimdall2?: Heimdall2Options;
}

export function createApp(options: AppOptions): { app: express.Express; heroes: Heroes } {
  const heroes = createHeroes(options.db);
  const saves = createSaves(options.db);
  const data = createDataExchange(options.db);
  const auth = heimdall2Auth({ module: "angelsaga", ...options.heimdall2 });
  const app = express();
  app.disable("x-powered-by");

  // Liveness check for the installer and monitoring. Every module answers it.
  app.get("/healthz", (_req, res) => {
    res.type("text/plain").set("Cache-Control", "no-store").send("ok");
  });

  // ---- The API: everything needs a Heimdall 2 session on a plan that includes Angel Saga ------

  app.use("/api", auth.sameOriginWrites, auth.requireUser, (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  // Bodies are read only once the user is known. A whole game is a few tens of kilobytes; this
  // leaves room to grow.
  app.use("/api", express.json({ limit: "512kb" }));

  /** Heimdall 2's id for whoever is signed in. Never sent to the page or shown. */
  const owner = (req: Request) => auth.user(req).id;

  const heroView = (h: Hero) => ({ heroName: h.heroName, avatar: h.avatar });

  /** Answers a HeroError with its status and message; anything else is a real failure. */
  function fail(res: Response, err: unknown) {
    if (err instanceof HeroError) return void res.status(err.status).json({ error: err.message });
    throw err;
  }

  // Who is signed in, for their Account page: their Heimdall 2 account (name, username, plan, and
  // where to manage it), and their hero, or null before they have made one.
  app.get("/api/me", (req, res) => {
    const user = auth.user(req);
    const hero = heroes.heroOf(user.id);
    res.json({ ...user, accountUrl: auth.publicUrl, hero: hero && heroView(hero) });
  });

  // The first visit: the player names their hero.
  app.post("/api/hero", (req, res) => {
    const { heroName, avatar } = (req.body ?? {}) as { heroName?: unknown; avatar?: unknown };
    try {
      const hero = heroes.createHero(owner(req), heroName, avatar);
      console.log(`User ${owner(req)} made a hero, ${hero.heroName}`);
      res.status(201).json(heroView(hero));
    } catch (err) {
      fail(res, err);
    }
  });

  // Starting over: a new hero, with a new name and look, takes the player's place, and the game
  // goes. The old hero stays in the Hall of Fame as a legacy if the player asks and it is past the
  // first boss. There is no deleting a hero.
  app.put("/api/hero", (req, res) => {
    const { heroName, avatar, keepLegacy } = (req.body ?? {}) as {
      heroName?: unknown;
      avatar?: unknown;
      keepLegacy?: unknown;
    };
    if (typeof keepLegacy !== "boolean") {
      return void res.status(400).json({ error: "Expected { heroName, avatar, keepLegacy }" });
    }
    try {
      const hero = heroes.startOver(owner(req), heroName, avatar, keepLegacy);
      console.log(`User ${owner(req)} started over as ${hero.heroName}${keepLegacy ? ", keeping a legacy" : ""}`);
      res.json(heroView(hero));
    } catch (err) {
      fail(res, err);
    }
  });

  // The Hall of Fame. A player with a hero also gets their own row, and their legacies are marked.
  app.get("/api/ranking", (req, res) => {
    const by = req.query.by === "level" ? "level" : "fame";
    res.json(saves.ranking(by, owner(req)));
  });

  /** The player's hero, or a 409 asking the page to make one first. */
  function requireHero(req: Request, res: Response): Hero | null {
    const hero = heroes.heroOf(owner(req));
    if (!hero) res.status(409).json({ error: "Make your hero first", code: "no-hero" });
    return hero;
  }

  // The saved game, with the hero's name and look as they are now (they are kept with the hero).
  app.get("/api/save", (req, res) => {
    const hero = requireHero(req, res);
    if (!hero) return;
    const found = saves.load(hero.id);
    if (!found) return void res.status(404).json({ error: "No saved game yet" });
    res.json(withHero(found, hero));
  });

  function withHero(save: { revision: number; state: Record<string, unknown> }, h: Hero) {
    const hero = (save.state.hero ?? {}) as Record<string, unknown>;
    return { revision: save.revision, state: { ...save.state, hero: { ...hero, name: h.heroName, avatar: h.avatar } } };
  }

  app.put("/api/save", (req, res) => {
    const { baseRevision, state, summary } = (req.body ?? {}) as {
      baseRevision?: unknown;
      state?: unknown;
      summary?: unknown;
    };
    const game = parseState(state);
    const numbers = parseSummary(summary);
    if (typeof baseRevision !== "number" || !Number.isInteger(baseRevision) || baseRevision < 0 || !game || !numbers) {
      return void res.status(400).json({ error: "Expected { baseRevision, state, summary }" });
    }
    const hero = requireHero(req, res);
    if (!hero) return;
    const result = saves.save(hero.id, baseRevision, game, numbers);
    if (result.ok) return void res.json({ revision: result.revision });
    // Saved from another tab or device first, or started over there (no game yet).
    res.status(409).json({
      error: "This game was saved from somewhere else",
      ...(result.current && withHero(result.current, hero)),
    });
  });

  // Your data: the player's heroes and their games, as one JSON file. Games are played, not
  // written, so there is no import (405).
  app.use(
    dataRoutes({
      module: "angelsaga",
      owner: (req) => auth.user(req).id,
      exportData: (id) => data.exportData(id),
    }),
  );

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  return { app, heroes };
}
