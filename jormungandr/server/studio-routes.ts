// The card studio's API, under /api/studio: admins only, everyone else gets 403. app.ts mounts it
// after Heimdall has checked the session.
import express, { type Request, type Response } from "express";
import { StoreError } from "./store.ts";
import type { Studio } from "./studio.ts";

export function studioRoutes(studio: Studio, isAdmin: (req: Request) => boolean): express.Router {
  const r = express.Router();

  r.use((req, res, next) => {
    if (!isAdmin(req)) return void res.status(403).json({ error: "The studio is for admins" });
    next();
  });

  /** Answers a StoreError with its status and message; anything else is a real failure. */
  async function answer(res: Response, work: () => unknown) {
    try {
      const out = await work();
      if (out === undefined) res.status(204).end();
      else res.json(out);
    } catch (err) {
      if (!(err instanceof StoreError)) throw err;
      res.status(err.status).json({ error: err.message });
    }
  }

  const stage = (req: Request) => Number(req.params.stage);
  const body = (req: Request) => (req.body ?? {}) as Record<string, unknown>;

  // Everything the studio page starts with. The cards themselves come from GET /api/cards.
  r.get("/", (_req, res) => {
    res.json({
      hasKey: studio.hasKey,
      settings: studio.settings(),
      prompts: studio.allPrompts(),
      takes: studio.listTakes(),
    });
  });

  r.put("/settings", (req, res) => answer(res, () => studio.setSettings(req.body)));
  r.post("/checkpoint", (req, res) => answer(res, () => studio.chooseCheckpoint(body(req).link)));

  r.post("/cards", (req, res) => answer(res, () => studio.createCard(body(req).card)));
  r.put("/cards/:id", (req, res) =>
    answer(res, () => studio.updateCard(req.params.id!, body(req).card, body(req).inGame)),
  );

  r.put("/prompts/:card/:stage", (req, res) =>
    answer(res, () => ({ prompt: studio.setPrompt(req.params.card!, stage(req), body(req).prompt ?? null) })),
  );

  r.get("/estimate/:card/:stage", (req, res) =>
    answer(res, async () => ({ buzz: await studio.estimate(req.params.card!, stage(req)) })),
  );

  r.get("/takes", (_req, res) => {
    res.json({ takes: studio.listTakes() });
  });
  r.post("/takes", (req, res) =>
    answer(res, () => studio.generate(String(body(req).card ?? ""), Number(body(req).stage))),
  );
  // An uploaded picture, kept as it is among the stage's takes: { card, stage, name, image: base64 }.
  r.post("/uploads", (req, res) =>
    answer(res, () => {
      const { card, stage, name, image } = body(req);
      if (typeof image !== "string" || !/^[A-Za-z0-9+/=\s]+$/.test(image)) {
        throw new StoreError(400, "Expected { card, stage, name, image: base64 of the picture }");
      }
      return studio.uploadTake(String(card ?? ""), Number(stage), String(name ?? ""), Buffer.from(image, "base64"));
    }),
  );
  r.get("/takes/:id/image", (req, res) => {
    const file = studio.takeFile(Number(req.params.id));
    if (!file) return void res.status(404).json({ error: "No such picture" });
    // A take never changes, so the browser may keep it.
    res.set("Cache-Control", "private, max-age=31536000, immutable");
    res.type(file.type).sendFile(file.path, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: "No such picture" });
    });
  });
  r.post("/takes/:id/use", (req, res) => answer(res, () => ({ url: studio.useTake(Number(req.params.id)) })));
  r.delete("/takes/:id", (req, res) => answer(res, () => studio.removeTake(Number(req.params.id))));

  // The card set: every card and prompt as one file, and such a file brought in (?preview=1: only count).
  r.get("/set", (_req, res) => {
    res.set("Content-Disposition", 'attachment; filename="jormungandr-cards.json"');
    res.json(studio.exportSet());
  });
  r.put("/set", (req, res) => answer(res, () => studio.importSet(req.body, req.query.preview === "1")));

  return r;
}
